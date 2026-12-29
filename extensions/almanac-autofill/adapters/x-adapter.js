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

  const STATUS_USER_RE = /^\/([A-Za-z0-9_]{1,30})\/status(?:es)?\/(\d{6,25})(?:\/|$)/i;
  const STATUS_WEB_RE = /^\/i\/(?:web\/)?status(?:es)?\/(\d{6,25})(?:\/|$)/i;

  function parseStatusFromPath(pathname) {
    const p = String(pathname || "");
    const userMatch = STATUS_USER_RE.exec(p);
    if (userMatch) {
      return {
        handle: userMatch[1],
        statusId: userMatch[2],
        url: `https://x.com/${userMatch[1]}/status/${userMatch[2]}`,
      };
    }
    const webMatch = STATUS_WEB_RE.exec(p);
    if (webMatch) {
      return {
        handle: "",
        statusId: webMatch[1],
        url: `https://x.com/i/web/status/${webMatch[1]}`,
      };
    }
    return null;
  }

  function detectPageKind(pathname) {
    const p = String(pathname || "").toLowerCase();
    if (p.startsWith("/search")) return "Search";
    if (p.startsWith("/i/bookmarks")) return "Bookmarks";
    if (p.startsWith("/home")) return "Home feed";
    if (p.startsWith("/explore")) return "Explore";
    if (STATUS_USER_RE.test(p) || STATUS_WEB_RE.test(p)) return "Thread";
    return "X feed";
  }

  function isPromotedTweet(article) {
    // Only flag genuine X ad markers outside the tweet body and author name
    const spans = article.querySelectorAll("span");
    for (const span of spans) {
      if (span.childElementCount > 0) continue;
      const txt = (span.textContent || "").trim();
      if (txt !== "Ad" && txt !== "Promoted") continue;
      if (span.closest('[data-testid="tweetText"], [data-testid="User-Name"]')) continue;
      return true;
    }
    return false;
  }

  function extractPermalink(article, isFocalFallback) {
    const anchors = Array.from(article.querySelectorAll("a[href*='/status']"));
    let directMatch = null;
    let secondaryMatch = null;

    for (const a of anchors) {
      const href = a.getAttribute("href") || "";
      let parsed;
      try {
        parsed = new URL(href, "https://x.com");
      } catch {
        continue;
      }
      if (parsed.protocol !== "https:" || !ALLOWED_HOSTS.has(parsed.hostname.toLowerCase())) continue;

      const info = parseStatusFromPath(parsed.pathname);
      if (!info) continue;

      // Best match: the timestamp anchor (<a href="/user/status/123"><time>...</time></a>)
      if (a.querySelector("time")) return info;

      const isSubRoute = /\/(analytics|photo|video|likes|retweets|quotes)\b/i.test(parsed.pathname);
      if (!isSubRoute && !directMatch) {
        directMatch = info;
      } else if (!secondaryMatch) {
        secondaryMatch = info;
      }
    }

    if (directMatch) return directMatch;
    if (secondaryMatch) return secondaryMatch;

    // On a single-post/thread page, the focal tweet sometimes omits a self-link
    if (isFocalFallback) {
      return parseStatusFromPath(window.location.pathname);
    }

    return null;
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

  function readNodeText(el) {
    if (!el) return "";
    // Preserve readable text including emoji alt text where present
    const clone = el.cloneNode(true);
    if (clone && typeof clone.querySelectorAll === "function") {
      for (const img of clone.querySelectorAll("img[alt]")) {
        const alt = img.getAttribute("alt") || "";
        img.replaceWith(document.createTextNode(alt));
      }
    }
    return ((clone && clone.textContent) || el.innerText || el.textContent || "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 4000);
  }

  function extractText(article) {
    // 1. Standard tweet body
    const primary = article.querySelector('[data-testid="tweetText"]');
    const primaryText = readNodeText(primary);
    if (primaryText) return primaryText;

    // 2. X Articles / long-form posts
    const articleTitle = readNodeText(article.querySelector('[data-testid="twitter-article-title"]'));
    const longForm = readNodeText(article.querySelector('[data-testid="longformRichTextComponent"]'));
    const combinedArticle = [articleTitle, longForm].filter(Boolean).join(" — ").trim();
    if (combinedArticle) return combinedArticle.slice(0, 4000);

    // 3. Fallback: language-tagged auto-direction text block inside the post (excluding author/UI chrome)
    const langBlocks = Array.from(article.querySelectorAll('div[lang][dir="auto"], div[lang]'));
    for (const block of langBlocks) {
      if (block.closest('[data-testid="User-Name"]')) continue;
      const txt = readNodeText(block);
      if (txt.length >= 3) return txt;
    }

    return "";
  }

  let articles = Array.from(document.querySelectorAll('article[data-testid="tweet"]'));
  if (articles.length === 0) {
    articles = Array.from(document.querySelectorAll('article[role="article"], [data-testid="cellInnerDiv"] article, article'));
  }

  const seenIds = new Set();
  const posts = [];
  const diagnostics = {
    urlPath: window.location.pathname || "/",
    articlesFound: articles.length,
    skippedAd: 0,
    skippedNoLink: 0,
    skippedNoText: 0,
  };

  const pageStatus = parseStatusFromPath(window.location.pathname);

  for (let idx = 0; idx < articles.length; idx += 1) {
    const article = articles[idx];
    if (isPromotedTweet(article)) {
      diagnostics.skippedAd += 1;
      continue;
    }

    const link = extractPermalink(article, Boolean(pageStatus && idx === 0));
    if (!link) {
      diagnostics.skippedNoLink += 1;
      continue;
    }
    if (seenIds.has(link.statusId)) continue;

    const text = extractText(article);
    if (!text || text.length < 3) {
      diagnostics.skippedNoText += 1;
      continue;
    }

    seenIds.add(link.statusId);
    const author = extractAuthor(article, link.handle);
    const canonicalUrl =
      author.authorHandle && link.url.includes("/i/web/status/")
        ? `https://x.com/${author.authorHandle}/status/${link.statusId}`
        : link.url;

    posts.push({
      postKey: `x:${link.statusId}`,
      platform: "x",
      url: canonicalUrl,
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
    diagnostics,
    posts,
  };
})();
