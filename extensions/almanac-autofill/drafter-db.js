/* Almanac Post Drafter — IndexedDB Queue, Atomic Daily Cap & State Machine
 * Shared by background.js (via importScripts), popup.js, and review.js.
 */

(function attachDrafterDb(globalScope) {
  const DB_NAME = "almanac_post_drafter";
  const DB_VERSION = 1;
  const STORE_POSTS = "posts";

  const MIN_DAILY_CAP = 5;
  const MAX_DAILY_CAP = 50;
  const DEFAULT_DAILY_CAP = 25;
  const ALLOWED_POST_HOSTS = new Set([
    "x.com",
    "www.x.com",
    "mobile.x.com",
    "twitter.com",
    "www.twitter.com",
    "mobile.twitter.com",
  ]);

  function clampDailyCap(value) {
    const n = Math.round(Number(value));
    if (!Number.isFinite(n)) return DEFAULT_DAILY_CAP;
    return Math.max(MIN_DAILY_CAP, Math.min(MAX_DAILY_CAP, n));
  }

  function localDayKey(date = new Date()) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, "0");
    const d = String(date.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  function isAllowedPostUrl(rawUrl) {
    try {
      const parsed = new URL(String(rawUrl || ""));
      if (parsed.protocol !== "https:") return false;
      return ALLOWED_POST_HOSTS.has(parsed.hostname.toLowerCase());
    } catch {
      return false;
    }
  }

  function sanitizeIncomingPost(raw) {
    if (!raw || typeof raw !== "object") return null;
    const postKey = String(raw.postKey || raw.key || "").trim().slice(0, 200);
    const url = String(raw.url || "").trim().slice(0, 1000);
    const text = String(raw.text || "").replace(/\s+/g, " ").trim().slice(0, 4000);
    if (!postKey || !text || !isAllowedPostUrl(url)) return null;
    return {
      postKey,
      platform: "x",
      url,
      authorName: String(raw.authorName || "").trim().slice(0, 160),
      authorHandle: String(raw.authorHandle || "").replace(/^@+/, "").trim().slice(0, 120),
      text,
    };
  }

  let dbPromise = null;

  function openDb(indexedDbImpl) {
    const idb = indexedDbImpl || globalScope.indexedDB;
    if (!idb) {
      return Promise.reject(new Error("IndexedDB is unavailable in this context."));
    }
    if (!indexedDbImpl && dbPromise) return dbPromise;

    const promise = new Promise((resolve, reject) => {
      const req = idb.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_POSTS)) {
          const store = db.createObjectStore(STORE_POSTS, { keyPath: "postKey" });
          store.createIndex("by_captureDay", "captureDay", { unique: false });
          store.createIndex("by_status", "status", { unique: false });
          store.createIndex("by_capturedAt", "capturedAt", { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error("Failed to open IndexedDB."));
    });

    if (!indexedDbImpl) dbPromise = promise;
    return promise;
  }

  function reqToPromise(req) {
    return new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error("IndexedDB request failed."));
    });
  }

  function txDone(tx) {
    return new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error("IndexedDB transaction failed."));
      tx.onabort = () => reject(tx.error || new Error("IndexedDB transaction aborted."));
    });
  }

  /**
   * Atomically counts today's captured records, skips any existing postKey (across all days),
   * and inserts new posts up to dailyCap within ONE readwrite transaction.
   * Guarantees concurrent captures cannot exceed dailyCap.
   */
  async function enqueuePostsWithCap(rawPosts, dailyCapInput, options = {}) {
    const db = await openDb(options.indexedDB);
    const dailyCap = clampDailyCap(dailyCapInput);
    const nowMs = typeof options.nowMs === "number" ? options.nowMs : Date.now();
    const captureDay = options.captureDay || localDayKey(new Date(nowMs));

    const seenInBatch = new Set();
    const cleaned = [];
    for (const raw of Array.isArray(rawPosts) ? rawPosts : []) {
      const item = sanitizeIncomingPost(raw);
      if (!item || seenInBatch.has(item.postKey)) continue;
      seenInBatch.add(item.postKey);
      cleaned.push(item);
    }

    const tx = db.transaction(STORE_POSTS, "readwrite");
    const store = tx.objectStore(STORE_POSTS);
    const dayIndex = store.index("by_captureDay");

    const existingTodayCount = await reqToPromise(dayIndex.count(IDBKeyRange.only(captureDay)));
    let remaining = Math.max(0, dailyCap - existingTodayCount);

    let acceptedCount = 0;
    let duplicateCount = 0;
    let cappedCount = 0;
    const acceptedKeys = [];

    for (let i = 0; i < cleaned.length; i += 1) {
      const post = cleaned[i];
      const existing = await reqToPromise(store.get(post.postKey));
      if (existing) {
        duplicateCount += 1;
        continue;
      }
      if (remaining <= 0) {
        cappedCount += 1;
        continue;
      }

      const record = {
        postKey: post.postKey,
        platform: post.platform,
        url: post.url,
        authorName: post.authorName,
        authorHandle: post.authorHandle,
        text: post.text,
        capturedAt: nowMs + i,
        captureDay,
        status: "queued",
        requestId: null,
        draft: "",
        reason: "",
        errorCode: null,
        errorMessage: null,
        copiedAt: null,
        updatedAt: nowMs + i,
      };
      store.add(record);
      remaining -= 1;
      acceptedCount += 1;
      acceptedKeys.push(post.postKey);
    }

    await txDone(tx);

    return {
      acceptedCount,
      duplicateCount,
      cappedCount,
      usedToday: existingTodayCount + acceptedCount,
      dailyCap,
      captureDay,
      acceptedKeys,
    };
  }

  async function listAllPosts(options = {}) {
    const db = await openDb(options.indexedDB);
    const tx = db.transaction(STORE_POSTS, "readonly");
    const store = tx.objectStore(STORE_POSTS);
    const all = await reqToPromise(store.getAll());
    await txDone(tx);
    return all.sort((a, b) => (b.capturedAt || 0) - (a.capturedAt || 0));
  }

  async function getSummary(dailyCapInput, options = {}) {
    const all = await listAllPosts(options);
    const today = options.captureDay || localDayKey(new Date(options.nowMs ?? Date.now()));
    const dailyCap = clampDailyCap(dailyCapInput);

    const counts = {
      queued: 0,
      running: 0,
      drafted: 0,
      no_reply: 0,
      failed: 0,
      skipped: 0,
      total: all.length,
    };
    let usedToday = 0;
    let draftedToday = 0;
    let noReplyToday = 0;
    let copiedLast10m = 0;
    let copiedToday = 0;
    let totalCopiedAllTime = 0;
    const nowMs = options.nowMs ?? Date.now();
    const tenMinAgo = nowMs - 10 * 60 * 1000;

    for (const row of all) {
      if (row.captureDay === today) {
        usedToday += 1;
        if (row.status === "drafted" || (row.status === "skipped" && row.draft)) draftedToday += 1;
        if (row.status === "no_reply") noReplyToday += 1;
      }
      // A copied reply is done, so it no longer counts as waiting for review.
      if (row.status in counts && !(row.status === "drafted" && row.copiedAt)) counts[row.status] += 1;
      if (row.copiedAt) {
        totalCopiedAllTime += 1;
        if (localDayKey(new Date(row.copiedAt)) === today) copiedToday += 1;
        if (row.copiedAt >= tenMinAgo) copiedLast10m += 1;
      }
    }

    return {
      today,
      usedToday,
      dailyCap,
      remainingToday: Math.max(0, dailyCap - usedToday),
      counts,
      draftedToday,
      noReplyToday,
      copiedLast10m,
      copiedToday,
      totalCopiedAllTime,
    };
  }

  async function getNextQueuedPost(options = {}) {
    const db = await openDb(options.indexedDB);
    const tx = db.transaction(STORE_POSTS, "readonly");
    const idx = tx.objectStore(STORE_POSTS).index("by_status");
    const queued = await reqToPromise(idx.getAll(IDBKeyRange.only("queued")));
    await txDone(tx);
    if (!queued.length) return null;
    queued.sort((a, b) => (a.capturedAt || 0) - (b.capturedAt || 0));
    return queued[0];
  }

  async function markRunning(postKey, requestId, options = {}) {
    const db = await openDb(options.indexedDB);
    const tx = db.transaction(STORE_POSTS, "readwrite");
    const store = tx.objectStore(STORE_POSTS);
    const record = await reqToPromise(store.get(postKey));
    if (!record || record.status !== "queued") {
      await txDone(tx);
      return null;
    }
    const updated = {
      ...record,
      status: "running",
      requestId,
      errorCode: null,
      errorMessage: null,
      updatedAt: options.nowMs ?? Date.now(),
    };
    store.put(updated);
    await txDone(tx);
    return updated;
  }

  /**
   * Accepts a draft/no_reply/failed outcome ONLY if it matches the persisted attempt's requestId.
   */
  async function completeAttempt(postKey, requestId, result, options = {}) {
    const db = await openDb(options.indexedDB);
    const tx = db.transaction(STORE_POSTS, "readwrite");
    const store = tx.objectStore(STORE_POSTS);
    const record = await reqToPromise(store.get(postKey));
    if (!record || record.status !== "running" || record.requestId !== requestId) {
      await txDone(tx);
      return { applied: false, record: record || null };
    }

    const nowMs = options.nowMs ?? Date.now();
    let updated;
    if (result.outcome === "draft") {
      const draftText = String(result.text || "").trim();
      if (!draftText) {
        updated = {
          ...record,
          status: "failed",
          errorCode: "invalid_ai_output",
          errorMessage: "Model returned an empty draft.",
          updatedAt: nowMs,
        };
      } else {
        updated = {
          ...record,
          status: "drafted",
          draft: draftText,
          reason: String(result.reason || "").trim(),
          errorCode: null,
          errorMessage: null,
          updatedAt: nowMs,
        };
      }
    } else if (result.outcome === "no_reply") {
      updated = {
        ...record,
        status: "no_reply",
        draft: "",
        reason: String(result.reason || "No useful reply to add.").trim(),
        errorCode: null,
        errorMessage: null,
        updatedAt: nowMs,
      };
    } else {
      updated = {
        ...record,
        status: "failed",
        errorCode: String(result.errorCode || "ai_error"),
        errorMessage: String(result.errorMessage || "Drafting failed."),
        updatedAt: nowMs,
      };
    }

    store.put(updated);
    await txDone(tx);
    return { applied: true, record: updated };
  }

  /**
   * On service worker restart or dropped connection, mark stale `running` attempts as failed
   * (`interrupted`) without automatically re-running them, so credits aren't double-spent.
   */
  async function recoverInterruptedRuns(activeRequestId = null, options = {}) {
    const db = await openDb(options.indexedDB);
    const tx = db.transaction(STORE_POSTS, "readwrite");
    const store = tx.objectStore(STORE_POSTS);
    const idx = store.index("by_status");
    const runningRows = await reqToPromise(idx.getAll(IDBKeyRange.only("running")));
    const nowMs = options.nowMs ?? Date.now();
    let recovered = 0;

    for (const row of runningRows) {
      if (activeRequestId && row.requestId === activeRequestId) continue;
      store.put({
        ...row,
        status: "failed",
        errorCode: "interrupted",
        errorMessage: "Drafting was interrupted before completing. Click Retry to try again.",
        updatedAt: nowMs,
      });
      recovered += 1;
    }

    await txDone(tx);
    return recovered;
  }

  /** Retry preserves captureDay so retrying NEVER consumes another daily slot. */
  async function retryPost(postKey, options = {}) {
    const db = await openDb(options.indexedDB);
    const tx = db.transaction(STORE_POSTS, "readwrite");
    const store = tx.objectStore(STORE_POSTS);
    const record = await reqToPromise(store.get(postKey));
    if (!record || (record.status !== "failed" && record.status !== "no_reply")) {
      await txDone(tx);
      return null;
    }
    const updated = {
      ...record,
      status: "queued",
      errorCode: null,
      errorMessage: null,
      updatedAt: options.nowMs ?? Date.now(),
    };
    store.put(updated);
    await txDone(tx);
    return updated;
  }

  async function updateDraft(postKey, draftText, options = {}) {
    const db = await openDb(options.indexedDB);
    const tx = db.transaction(STORE_POSTS, "readwrite");
    const store = tx.objectStore(STORE_POSTS);
    const record = await reqToPromise(store.get(postKey));
    if (!record) {
      await txDone(tx);
      return null;
    }
    const updated = {
      ...record,
      draft: String(draftText || "").slice(0, 2000),
      updatedAt: options.nowMs ?? Date.now(),
    };
    store.put(updated);
    await txDone(tx);
    return updated;
  }

  /** Skipping hides from active review while retaining postKey + captureDay for deduplication. */
  async function skipPost(postKey, options = {}) {
    const db = await openDb(options.indexedDB);
    const tx = db.transaction(STORE_POSTS, "readwrite");
    const store = tx.objectStore(STORE_POSTS);
    const record = await reqToPromise(store.get(postKey));
    if (!record) {
      await txDone(tx);
      return null;
    }
    const updated = {
      ...record,
      status: "skipped",
      updatedAt: options.nowMs ?? Date.now(),
    };
    store.put(updated);
    await txDone(tx);
    return updated;
  }

  async function restoreSkippedPost(postKey, options = {}) {
    const db = await openDb(options.indexedDB);
    const tx = db.transaction(STORE_POSTS, "readwrite");
    const store = tx.objectStore(STORE_POSTS);
    const record = await reqToPromise(store.get(postKey));
    if (!record || record.status !== "skipped") {
      await txDone(tx);
      return null;
    }
    const updated = {
      ...record,
      status: record.draft ? "drafted" : "queued",
      updatedAt: options.nowMs ?? Date.now(),
    };
    store.put(updated);
    await txDone(tx);
    return updated;
  }

  async function markCopied(postKey, options = {}) {
    const db = await openDb(options.indexedDB);
    const tx = db.transaction(STORE_POSTS, "readwrite");
    const store = tx.objectStore(STORE_POSTS);
    const record = await reqToPromise(store.get(postKey));
    if (!record) {
      await txDone(tx);
      return null;
    }
    const nowMs = options.nowMs ?? Date.now();
    const updated = {
      ...record,
      copiedAt: nowMs,
      updatedAt: nowMs,
    };
    store.put(updated);
    await txDone(tx);
    return updated;
  }

  const api = {
    DB_NAME,
    DB_VERSION,
    STORE_POSTS,
    MIN_DAILY_CAP,
    MAX_DAILY_CAP,
    DEFAULT_DAILY_CAP,
    clampDailyCap,
    localDayKey,
    isAllowedPostUrl,
    sanitizeIncomingPost,
    openDb,
    enqueuePostsWithCap,
    listAllPosts,
    getSummary,
    getNextQueuedPost,
    markRunning,
    completeAttempt,
    recoverInterruptedRuns,
    retryPost,
    updateDraft,
    skipPost,
    restoreSkippedPost,
    markCopied,
  };

  globalScope.AlmanacDrafterDB = api;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof self !== "undefined" ? self : globalThis);
