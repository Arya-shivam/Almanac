import { createRequire } from "node:module";
import { beforeEach, describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const drafterDb = require("../../extensions/almanac-autofill/drafter-db.js");

/** Minimal synchronous-queue IndexedDB mock preserving single-transaction atomicity. */
function createMockIndexedDb() {
  const rows = new Map<string, Record<string, unknown>>();
  let writeLock: Promise<void> = Promise.resolve();

  function makeReq<T>(executor: () => T) {
    const req: {
      result?: T;
      error?: Error;
      onsuccess?: () => void;
      onerror?: () => void;
    } = {};
    queueMicrotask(() => {
      try {
        req.result = executor();
        req.onsuccess?.();
      } catch (err) {
        req.error = err instanceof Error ? err : new Error(String(err));
        req.onerror?.();
      }
    });
    return req;
  }

  const db = {
    objectStoreNames: { contains: () => true },
    transaction(_storeName: string, mode: "readonly" | "readwrite") {
      let pending = 0;
      let finishScheduled = false;
      const tx: {
        oncomplete?: () => void;
        onerror?: () => void;
        onabort?: () => void;
        objectStore: () => unknown;
      } = {
        objectStore() {
          return store;
        },
      };

      // Serialize readwrite transactions like real IndexedDB
      const prevLock = mode === "readwrite" ? writeLock : Promise.resolve();
      let releaseLock!: () => void;
      if (mode === "readwrite") {
        writeLock = new Promise<void>((resolve) => {
          releaseLock = resolve;
        });
      }

      const scheduleComplete = () => {
        if (finishScheduled || pending > 0) return;
        finishScheduled = true;
        queueMicrotask(() => {
          if (pending > 0) {
            finishScheduled = false;
            return;
          }
          tx.oncomplete?.();
          if (mode === "readwrite") releaseLock();
        });
      };

      function wrapOp<T>(fn: () => T) {
        pending += 1;
        const req: {
          result?: T;
          error?: Error;
          onsuccess?: () => void;
          onerror?: () => void;
        } = {};
        prevLock.then(() => {
          queueMicrotask(() => {
            try {
              req.result = fn();
              req.onsuccess?.();
            } catch (err) {
              req.error = err instanceof Error ? err : new Error(String(err));
              req.onerror?.();
              tx.onerror?.();
            } finally {
              pending -= 1;
              scheduleComplete();
            }
          });
        });
        return req;
      }

      const store = {
        get(key: string) {
          return wrapOp(() => {
            const found = rows.get(key);
            return found ? { ...found } : undefined;
          });
        },
        getAll() {
          return wrapOp(() => Array.from(rows.values()).map((r) => ({ ...r })));
        },
        add(record: Record<string, unknown>) {
          return wrapOp(() => {
            const key = String(record.postKey);
            if (rows.has(key)) throw new Error(`Duplicate key: ${key}`);
            rows.set(key, { ...record });
            return key;
          });
        },
        put(record: Record<string, unknown>) {
          return wrapOp(() => {
            const key = String(record.postKey);
            rows.set(key, { ...record });
            return key;
          });
        },
        index(indexName: string) {
          const field =
            indexName === "by_captureDay"
              ? "captureDay"
              : indexName === "by_status"
                ? "status"
                : "capturedAt";
          return {
            count(range: { value: unknown }) {
              return wrapOp(() => {
                let n = 0;
                for (const row of rows.values()) {
                  if (row[field] === range.value) n += 1;
                }
                return n;
              });
            },
            getAll(range: { value: unknown }) {
              return wrapOp(() =>
                Array.from(rows.values())
                  .filter((row) => row[field] === range.value)
                  .map((r) => ({ ...r })),
              );
            },
          };
        },
      };

      return tx;
    },
  };

  return {
    open() {
      return makeReq(() => db);
    },
  };
}

function makePosts(start: number, count: number) {
  return Array.from({ length: count }, (_, i) => {
    const id = String(1000000 + start + i);
    return {
      postKey: `x:${id}`,
      url: `https://x.com/builder/status/${id}`,
      authorName: "Builder",
      authorHandle: "builder",
      text: `Sample engineering post #${start + i}`,
    };
  });
}

describe("Almanac Post Drafter IndexedDB queue", () => {
  let mockIdb: ReturnType<typeof createMockIndexedDb>;

  beforeEach(() => {
    mockIdb = createMockIndexedDb();
    (globalThis as unknown as { IDBKeyRange: { only: (v: unknown) => { value: unknown } } }).IDBKeyRange = {
      only: (value: unknown) => ({ value }),
    };
  });

  it("enforces daily cap atomically (43 of 50 used + 15 new => exactly 7 accepted) and deduplicates", async () => {
    const first = await drafterDb.enqueuePostsWithCap(makePosts(1, 43), 50, {
      indexedDB: mockIdb,
      captureDay: "2026-12-29",
    });
    expect(first.acceptedCount).toBe(43);
    expect(first.usedToday).toBe(43);

    // Overlapping parallel captures trying to insert 15 new posts + duplicates
    const [batchA, batchB] = await Promise.all([
      drafterDb.enqueuePostsWithCap(makePosts(44, 15), 50, {
        indexedDB: mockIdb,
        captureDay: "2026-12-29",
      }),
      drafterDb.enqueuePostsWithCap(makePosts(50, 15), 50, {
        indexedDB: mockIdb,
        captureDay: "2026-12-29",
      }),
    ]);

    expect(batchA.acceptedCount + batchB.acceptedCount).toBe(7);

    // Re-collecting the same posts on a later day must still deduplicate across days
    const nextDayDupes = await drafterDb.enqueuePostsWithCap(makePosts(1, 5), 50, {
      indexedDB: mockIdb,
      captureDay: "2026-12-30",
    });
    expect(nextDayDupes.acceptedCount).toBe(0);
    expect(nextDayDupes.duplicateCount).toBe(5);
  });

  it("recovers interrupted running jobs as failed without auto-retrying, and Retry consumes 0 daily cap slots", async () => {
    await drafterDb.enqueuePostsWithCap(makePosts(1, 2), 25, {
      indexedDB: mockIdb,
      captureDay: "2026-12-29",
    });

    const first = await drafterDb.getNextQueuedPost({ indexedDB: mockIdb });
    await drafterDb.markRunning(first.postKey, "req-attempt-1", { indexedDB: mockIdb });

    // Stale requestId must be ignored
    const stale = await drafterDb.completeAttempt(
      first.postKey,
      "req-wrong",
      { outcome: "draft", text: "Should not apply" },
      { indexedDB: mockIdb },
    );
    expect(stale.applied).toBe(false);

    // Simulate worker restart: running attempt becomes failed (interrupted), unsent post stays queued
    const recovered = await drafterDb.recoverInterruptedRuns(null, { indexedDB: mockIdb });
    expect(recovered).toBe(1);

    const summaryAfterCrash = await drafterDb.getSummary(25, {
      indexedDB: mockIdb,
      captureDay: "2026-12-29",
    });
    expect(summaryAfterCrash.counts.failed).toBe(1);
    expect(summaryAfterCrash.counts.queued).toBe(1);
    expect(summaryAfterCrash.usedToday).toBe(2);

    // Retry re-queues without changing captureDay or consuming another slot
    const retried = await drafterDb.retryPost(first.postKey, { indexedDB: mockIdb });
    expect(retried.status).toBe("queued");
    expect(retried.captureDay).toBe("2026-12-29");

    const summaryAfterRetry = await drafterDb.getSummary(25, {
      indexedDB: mockIdb,
      captureDay: "2026-12-29",
    });
    expect(summaryAfterRetry.usedToday).toBe(2);
    expect(summaryAfterRetry.counts.queued).toBe(2);
  });

  it("stops counting a reply as waiting for review once it's copied", async () => {
    const opts = { indexedDB: mockIdb, captureDay: "2026-12-29" };
    await drafterDb.enqueuePostsWithCap(makePosts(1, 2), 25, opts);
    for (const requestId of ["req-1", "req-2"]) {
      const next = await drafterDb.getNextQueuedPost(opts);
      await drafterDb.markRunning(next.postKey, requestId, opts);
      await drafterDb.completeAttempt(next.postKey, requestId, { outcome: "draft", text: "A reply" }, opts);
    }
    const [first] = await drafterDb.listAllPosts(opts);
    expect((await drafterDb.getSummary(25, opts)).counts.drafted).toBe(2);
    await drafterDb.markCopied(first.postKey, opts);
    const summary = await drafterDb.getSummary(25, opts);
    expect(summary.counts.drafted).toBe(1);
    expect(summary.draftedToday).toBe(2);
    expect(summary.totalCopiedAllTime).toBe(1);
  });

  it("skipping keeps deduplication record and rejects disallowed non-X URLs", async () => {
    const res = await drafterDb.enqueuePostsWithCap(
      [
        { postKey: "x:101", url: "https://x.com/dev/status/101", text: "Legit post" },
        { postKey: "evil:1", url: "https://evil.com/status/1", text: "Bad host" },
        { postKey: "x:102", url: "javascript:alert(1)", text: "XSS link" },
      ],
      25,
      { indexedDB: mockIdb, captureDay: "2026-12-29" },
    );
    expect(res.acceptedCount).toBe(1);

    await drafterDb.skipPost("x:101", { indexedDB: mockIdb });
    const reCollect = await drafterDb.enqueuePostsWithCap(
      [{ postKey: "x:101", url: "https://x.com/dev/status/101", text: "Legit post" }],
      25,
      { indexedDB: mockIdb, captureDay: "2026-12-29" },
    );
    expect(reCollect.acceptedCount).toBe(0);
    expect(reCollect.duplicateCount).toBe(1);
  });
});
