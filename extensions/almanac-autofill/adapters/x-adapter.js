/* Almanac Post Drafter — X / Twitter Read-Only Site Adapter
 *
 * Injected ONLY on explicit user click via chrome.scripting.executeScript().
 * Never mutates the page DOM, never scrolls, never fires network requests,
 * never reads cookies or session tokens, and never touches reply inputs.
 */

(() => {
  const ALLOWED_HOSTS = new Set([
    "x.com",
    "www.x.com",
    "mobile.x.com",
    "twitter.com",
    "www.twitter.com",
    "mobile.twitter.com",
  ]);

  const host = (window.location.hostname || "").toLowerCase();
  if (window.location.protocol !== "https:" || !ALLOWED_HOSTS.has(host)) {
    return {
      ok: false,
      error: "Open an X (x.com) search, feed, or bookmarks tab first.",
    };
  }

  const STATUS_PATH_RE = /^\/([A-Za-z0-9_]{1,30})\/status\/(\d{6,25})(?:\/|$)/;

  function detectPageKind(pathname) {
    const p = String(pathname || "").toLowerCase();
    if (p.startsWith("/search")) return "Search";
    if (p.startsWith("/i/bookmarks")) return "Bookmarks";
    if (p.startsWith("/home")) return "Home feed";
    if (p.startsWith("/explore")) return "Explore";
    if (/^\/[^/]+\/status\/\d+/.test(p)) return "Thread";
    return "X feed";
  }

  function isPromotedTweet(article) {
    const spans = article.querySelectorAll("span");
    for (const span of spans) {
      const txt = (span.textContent || "").trim();
      if (txt === "Ad" || txt === "Promoted") return true;
    }
    return false;
  }

  function extractPermalink(article) {
    // Prefer the anchor wrapping <time> (the post's own timestamp permalink),
    // so quoted tweets inside the card are not mistaken for the outer post.
    const timeAnchors = article.querySelectorAll("a[href*='/status/']");
    let fallbackMatch = null;

    for (const a of timeAnchors) {
      const href = a.getAttribute("href") || "";
      if (/\/(analytics|photo|video|likes|retweets|quotes)\b/i.test(href)) continue;
      let parsed;
      try {
        parsed = new URL(href, "https://x.com");
      } catch {
        continue;
      }
      if (parsed.protocol !== "https:" || !ALLOWED_HOSTS.has(parsed.hostname.toLowerCase())) continue;
      const m = STATUS_PATH_RE.exec(parsed.pathname);
      if (!m) continue;

      const candidate = {
        handle: m[1],
        statusId: m[2],
        url: `https://x.com/${m[1]}/status/${m[2]}`,
      };
      if (a.querySelector("time")) return candidate;
      if (!fallbackMatch) fallbackMatch = candidate;
    }

    return fallbackMatch;
  }

  function extractAuthor(article, fallbackHandle) {
    const userNameBlock = article.querySelector('[data-testid="User-Name"]');
    let authorName = "";
    let authorHandle = fallbackHandle || "";

    if (userNameBlock) {
      const textParts = Array.from(userNameBlock.querySelectorAll("span"))
        .map((s) => (s.textContent || "").trim())
        .filter(Boolean);
      for (const part of textParts) {
        if (!authorName && !part.startsWith("@") && part !== "·") {
          authorName = part;
        }
        if (part.startsWith("@") && part.length > 1) {
          authorHandle = part.slice(1);
          break;
        }
      }
    }

    return {
      authorName: authorName.slice(0, 160),
      authorHandle: authorHandle.slice(0, 120),
    };
  }

  function extractText(article) {
    // Use the first tweetText node (the main post, excluding nested quoted tweet text)
    const textEl = article.querySelector('[data-testid="tweetText"]');
    if (!textEl) return "";
    return (textEl.innerText || textEl.textContent || "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 4000);
  }

  const articles = Array.from(document.querySelectorAll('article[data-testid="tweet"]'));
  const seenIds = new Set();
  const posts = [];

  for (const article of articles) {
    if (isPromotedTweet(article)) continue;
    const link = extractPermalink(article);
    if (!link || seenIds.has(link.statusId)) continue;
    const text = extractText(article);
    if (!text || text.length < 8) continue;

    seenIds.add(link.statusId);
    const author = extractAuthor(article, link.handle);
    posts.push({
      postKey: `x:${link.statusId}`,
      platform: "x",
      url: link.url,
      authorName: author.authorName,
      authorHandle: author.authorHandle,
      text,
    });
  }

  return {
    ok: true,
    platform: "x",
    pageKind: detectPageKind(window.location.pathname),
    scannedCount: articles.length,
    posts,
  };
})();
