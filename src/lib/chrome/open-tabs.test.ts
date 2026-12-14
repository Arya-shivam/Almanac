import { describe, expect, it } from "vitest";

import { classifyChromeTab, parseSnssSessionBuffer } from "./open-tabs";

/** Helper that encodes one Chromium SNSS command record cleanly. */
function makeCommand(id: number, payload: Buffer): Buffer {
  const header = Buffer.alloc(3);
  header.writeUInt16LE(payload.length + 1, 0);
  header.writeUInt8(id, 2);
  return Buffer.concat([header, payload]);
}

function makeUpdateNavPayload(tabId: number, navIndex: number, url: string, title: string): Buffer {
  const urlBuf = Buffer.from(url, "utf8");
  const urlPad = (4 - (urlBuf.length % 4)) % 4;
  const titleBuf = Buffer.from(title, "utf16le");
  const titlePad = (4 - (titleBuf.length % 4)) % 4;

  const body = Buffer.alloc(8 + 4 + urlBuf.length + urlPad + 4 + titleBuf.length + titlePad);
  let p = 0;
  body.writeInt32LE(tabId, p);
  p += 4;
  body.writeInt32LE(navIndex, p);
  p += 4;
  body.writeUInt32LE(urlBuf.length, p);
  p += 4;
  urlBuf.copy(body, p);
  p += urlBuf.length + urlPad;
  body.writeUInt32LE(title.length, p);
  p += 4;
  titleBuf.copy(body, p);

  const pickleLen = Buffer.alloc(4);
  pickleLen.writeUInt32LE(body.length, 0);
  return Buffer.concat([pickleLen, body]);
}

function makeTabClosedPayload(tabId: number): Buffer {
  const b = Buffer.alloc(4);
  b.writeInt32LE(tabId, 0);
  return b;
}

describe("parseSnssSessionBuffer", () => {
  it("extracts open tabs and excludes closed tabs from a Chromium SNSS stream", () => {
    const magic = Buffer.alloc(8);
    magic.write("SNSS", 0, "ascii");
    magic.writeUInt32LE(1, 4);

    const openJob = makeCommand(
      6,
      makeUpdateNavPayload(10, 0, "https://boards.greenhouse.io/stripe/jobs/123", "Staff Engineer — Stripe"),
    );
    const closedTab = makeCommand(
      6,
      makeUpdateNavPayload(11, 0, "https://jobs.lever.co/acme/456", "Backend Engineer — Acme"),
    );
    const closeCmd = makeCommand(16, makeTabClosedPayload(11));
    const openStudy = makeCommand(
      6,
      makeUpdateNavPayload(12, 0, "https://gobyexample.com/goroutines", "Go by Example: Goroutines"),
    );

    const parsed = parseSnssSessionBuffer(Buffer.concat([magic, openJob, closedTab, closeCmd, openStudy]));
    expect(parsed.map((t) => t.url)).toEqual([
      "https://boards.greenhouse.io/stripe/jobs/123",
      "https://gobyexample.com/goroutines",
    ]);
    expect(parsed[0]?.title).toBe("Staff Engineer — Stripe");
    expect(parsed[1]?.title).toBe("Go by Example: Goroutines");
  });
});

describe("classifyChromeTab", () => {
  const vault = new Set(["takeuforward.org"]);

  it("identifies ATS portals and career URLs as job tabs", () => {
    expect(classifyChromeTab("https://boards.greenhouse.io/stripe/jobs/123", "Backend Role", vault).category).toBe("job");
    expect(classifyChromeTab("https://acme.com/careers/senior-go", "Senior Go Engineer", vault).category).toBe("job");
    expect(classifyChromeTab("https://www.linkedin.com/jobs/view/999", "Software Engineer", vault).category).toBe("job");
  });

  it("identifies vault sites, docs, and tech tutorials as study tabs (never nagged)", () => {
    expect(classifyChromeTab("https://takeuforward.org/strivers-a2z-dsa-course", "Striver DSA", vault).category).toBe("study");
    expect(classifyChromeTab("https://go.dev/doc/effective_go", "Effective Go", vault).category).toBe("study");
    expect(classifyChromeTab("https://www.youtube.com/watch?v=123", "Distributed Systems Architecture Lecture", vault).category).toBe("study");
  });

  it("ignores entertainment and everyday noise tabs", () => {
    expect(classifyChromeTab("https://www.youtube.com/watch?v=999", "Funny Cat Compilation", vault).category).toBe("other");
    expect(classifyChromeTab("https://netflix.com/watch/1", "Netflix", vault).category).toBe("other");
  });
});
