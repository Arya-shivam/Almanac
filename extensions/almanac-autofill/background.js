importScripts("drafter-db.js");

const DEFAULT_BASES = ["http://127.0.0.1:34821", "http://localhost:3030"];
const SUPPORTED_X_HOSTS = new Set([
  "x.com",
  "www.x.com",
  "mobile.x.com",
  "twitter.com",
  "www.twitter.com",
  "mobile.twitter.com",
]);
const VALID_TONES = new Set(["builder", "concise", "thoughtful", "hiring"]);

let isDraining = false;
let activeRequestId = null;
let lastPauseError = null;
let bootRecoveryPromise = null;

function isSupportedXUrl(rawUrl) {
  try {
    const parsed = new URL(String(rawUrl || ""));
    return parsed.protocol === "https:" && SUPPORTED_X_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

async function getConfig() {
  const stored = await chrome.storage.local.get(["baseUrl", "token"]);
  const baseUrl = String(stored.baseUrl || DEFAULT_BASES[0]).trim().replace(/\/+$/, "");
  const token = String(stored.token || "").trim();
  return { baseUrl, token };
}

async function getDrafterSettings() {
  const stored = await chrome.storage.local.get(["drafterDailyCap", "drafterTone", "drafterCustomNote"]);
  const dailyCap = AlmanacDrafterDB.clampDailyCap(
    stored.drafterDailyCap ?? AlmanacDrafterDB.DEFAULT_DAILY_CAP,
  );
  const tone = VALID_TONES.has(stored.drafterTone) ? stored.drafterTone : "builder";
  const customNote = String(stored.drafterCustomNote || "").trim().slice(0, 300);
  return { dailyCap, tone, customNote };
}

async function saveDrafterSettings(patch = {}) {
  const current = await getDrafterSettings();
  const next = {
    dailyCap:
      patch.dailyCap !== undefined
        ? AlmanacDrafterDB.clampDailyCap(patch.dailyCap)
        : current.dailyCap,
    tone: VALID_TONES.has(patch.tone) ? patch.tone : current.tone,
    customNote:
      patch.customNote !== undefined
        ? String(patch.customNote || "").trim().slice(0, 300)
        : current.customNote,
  };
  await chrome.storage.local.set({
    drafterDailyCap: next.dailyCap,
    drafterTone: next.tone,
    drafterCustomNote: next.customNote,
  });
  return next;
}

async function callAlmanac(path, options = {}, overrideConfig = null) {
  const cfg = overrideConfig || (await getConfig());
  if (!cfg.token) {
    return {
      ok: false,
      code: "unauthorized",
      error: "Not paired yet. Open Almanac → Settings → Job search to copy your pairing token.",
    };
  }

  const primaryBase = String(cfg.baseUrl || DEFAULT_BASES[0]).trim().replace(/\/+$/, "");
  const candidates = overrideConfig
    ? [primaryBase]
    : [primaryBase, ...DEFAULT_BASES.filter((b) => b !== primaryBase)];

  let lastError = "Could not reach Almanac locally. Make sure Almanac Desktop or dev server is running.";
  const timeoutMs = Number(options.timeoutMs) || 30_000;

  for (const base of candidates) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(`${base}${path}`, {
        method: options.method || "GET",
        headers: {
          Authorization: `Bearer ${cfg.token}`,
          ...(options.body ? { "Content-Type": "application/json" } : {}),
        },
        body: options.body ? JSON.stringify(options.body) : undefined,
        signal: controller.signal,
      });

      const data = await response.json().catch(() => ({}));
      if (response.status === 401) {
        return {
          ok: false,
          code: data.code || "unauthorized",
          error: data.error || "Invalid pairing token. Regenerate or re-copy from Settings → Job search.",
        };
      }
      if (!response.ok) {
        return {
          ok: false,
          code: data.code || `http_${response.status}`,
          error: data.error || `Almanac returned HTTP ${response.status}.`,
        };
      }
      return { ...data, ok: true, usedBaseUrl: base };
    } catch (err) {
      if (err && err.name === "AbortError") {
        return {
          ok: false,
          code: "ai_timeout",
          error: "Drafting timed out waiting for Almanac. Click Retry to try again.",
        };
      }
      lastError = `Could not reach Almanac at ${base}. Make sure Almanac is running.`;
    } finally {
      clearTimeout(timer);
    }
  }

  return { ok: false, code: "unreachable", error: lastError };
}

function broadcastDrafterUpdate() {
  try {
    chrome.runtime.sendMessage({ type: "DRAFTER_UPDATED" }, () => {
      // Ignore "Receiving end does not exist" when no popup/review tab is open.
      void chrome.runtime.lastError;
    });
  } catch {
    // Ignore
  }
}

async function syncStatsToAlmanac(summaryOverride = null) {
  try {
    const cfg = await getConfig();
    if (!cfg.token) return;
    const settings = await getDrafterSettings();
    const summary = summaryOverride || (await AlmanacDrafterDB.getSummary(settings.dailyCap));
    await callAlmanac(
      "/api/extension/drafter-stats",
      {
        method: "POST",
        timeoutMs: 8_000,
        body: {
          day: summary.today,
          capturedToday: summary.usedToday || 0,
          dailyCap: summary.dailyCap || settings.dailyCap,
          draftedToday: summary.draftedToday || 0,
          copiedToday: summary.copiedToday || 0,
          noReplyToday: summary.noReplyToday || 0,
          readyCount: summary.counts?.drafted || 0,
          queuedCount: (summary.counts?.queued || 0) + (summary.counts?.running || 0),
          totalCopiedAllTime: summary.totalCopiedAllTime || 0,
        },
      },
      cfg,
    );
  } catch {
    // Non-blocking best-effort stats sync
  }
}

async function refreshBadge(shouldSyncStats = false) {
  try {
    const settings = await getDrafterSettings();
    const summary = await AlmanacDrafterDB.getSummary(settings.dailyCap);
    const readyCount = summary.counts.drafted || 0;
    if (readyCount > 0) {
      await chrome.action.setBadgeText({ text: readyCount > 99 ? "99+" : String(readyCount) });
      await chrome.action.setBadgeBackgroundColor({ color: "#2563EB" });
    } else {
      await chrome.action.setBadgeText({ text: "" });
    }
    if (shouldSyncStats) {
      void syncStatsToAlmanac(summary);
    }
  } catch {
    // Ignore badge errors
  }
}

async function ensureBootRecovery() {
  if (!bootRecoveryPromise) {
    bootRecoveryPromise = (async () => {
      try {
        await AlmanacDrafterDB.recoverInterruptedRuns(activeRequestId);
        await refreshBadge();
      } catch {
        // Ignore startup recovery errors
      }
    })();
  }
  return bootRecoveryPromise;
}

void ensureBootRecovery();

chrome.runtime.onStartup.addListener(() => {
  bootRecoveryPromise = null;
  void ensureBootRecovery();
});

chrome.runtime.onInstalled.addListener(() => {
  void refreshBadge();
});

function shouldPauseQueueOnErrorCode(code) {
  return (
    code === "unauthorized" ||
    code === "unreachable" ||
    code === "ai_not_configured" ||
    code === "ai_unreachable" ||
    code === "ai_auth_error"
  );
}

function makeRequestId() {
  const rand =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `draft-${Date.now()}-${rand}`;
}

async function drainQueue() {
  await ensureBootRecovery();
  if (isDraining) return;
  isDraining = true;
  lastPauseError = null;
  broadcastDrafterUpdate();

  try {
    while (true) {
      const next = await AlmanacDrafterDB.getNextQueuedPost();
      if (!next) break;

      const settings = await getDrafterSettings();
      const requestId = makeRequestId();
      const runningRecord = await AlmanacDrafterDB.markRunning(next.postKey, requestId);
      if (!runningRecord) continue;

      activeRequestId = requestId;
      broadcastDrafterUpdate();

      const res = await callAlmanac(
        "/api/extension/draft-reply",
        {
          method: "POST",
          timeoutMs: 90_000,
          body: {
            requestId,
            post: {
              key: runningRecord.postKey,
              url: runningRecord.url,
              text: runningRecord.text,
              authorName: runningRecord.authorName,
              authorHandle: runningRecord.authorHandle,
              platform: "x",
            },
            tone: settings.tone,
            customNote: settings.customNote,
          },
        },
      );

      activeRequestId = null;

      if (res.ok && res.type === "result" && res.requestId === requestId) {
        if (res.outcome === "draft" || res.outcome === "no_reply") {
          await AlmanacDrafterDB.completeAttempt(runningRecord.postKey, requestId, {
            outcome: res.outcome,
            text: res.text || "",
            reason: res.reason || "",
          });
        } else {
          await AlmanacDrafterDB.completeAttempt(runningRecord.postKey, requestId, {
            outcome: "failed",
            errorCode: "invalid_ai_output",
            errorMessage: "Received an unrecognized drafting outcome from Almanac.",
          });
        }
      } else {
        const errorCode = res.code || "ai_error";
        const errorMessage = res.error || "Drafting failed. Click Retry to try again.";
        await AlmanacDrafterDB.completeAttempt(runningRecord.postKey, requestId, {
          outcome: "failed",
          errorCode,
          errorMessage,
        });

        if (shouldPauseQueueOnErrorCode(errorCode)) {
          lastPauseError = errorMessage;
          await refreshBadge();
          broadcastDrafterUpdate();
          break;
        }
      }

      await refreshBadge(true);
      broadcastDrafterUpdate();
    }
  } finally {
    activeRequestId = null;
    isDraining = false;
    await refreshBadge(true);
    broadcastDrafterUpdate();
  }
}

async function collectFromActiveTab(explicitTabId) {
  await ensureBootRecovery();

  let tab = null;
  if (typeof explicitTabId === "number") {
    tab = await chrome.tabs.get(explicitTabId).catch(() => null);
  } else {
    const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
    tab = active || null;
  }

  if (!tab?.id || !isSupportedXUrl(tab.url)) {
    return {
      ok: false,
      code: "unsupported_tab",
      error: "Open an X (x.com) search, feed, or bookmarks tab first. No data was captured.",
    };
  }

  let execResults;
  try {
    execResults = await chrome.scripting.executeScript({
      target: { tabId: tab.id, allFrames: false },
      files: ["adapters/x-adapter.js"],
    });
  } catch {
    return {
      ok: false,
      code: "capture_failed",
      error: "Could not read posts from this tab. Reload X and try again.",
    };
  }

  const payload = execResults?.[0]?.result;
  if (!payload || !payload.ok) {
    return {
      ok: false,
      code: "capture_failed",
      error: payload?.error || "Could not read posts from this X tab.",
    };
  }

  const posts = Array.isArray(payload.posts) ? payload.posts : [];
  if (posts.length === 0) {
    const d = payload.diagnostics || {};
    let detail = "No loaded posts with text found in the current view. Scroll a bit and click Collect & draft again.";
    if (d.articlesFound === 0) {
      detail = `No posts found on x.com${d.urlPath || ""} yet. Open Home, Search, Bookmarks, or a Profile feed and wait for posts to load.`;
    } else if (d.articlesFound > 0) {
      const reasons = [];
      if (d.skippedAd) reasons.push(`${d.skippedAd} ad`);
      if (d.skippedNoLink) reasons.push(`${d.skippedNoLink} missing link`);
      if (d.skippedNoText) reasons.push(`${d.skippedNoText} media-only/no text`);
      detail = `Scanned ${d.articlesFound} card${d.articlesFound === 1 ? "" : "s"} (${reasons.join(", ") || "none matched"}). Scroll to text posts and click again.`;
    }
    return {
      ok: false,
      code: "no_posts_found",
      error: detail,
    };
  }

  const settings = await getDrafterSettings();
  const enqueue = await AlmanacDrafterDB.enqueuePostsWithCap(posts, settings.dailyCap);
  await refreshBadge(true);
  broadcastDrafterUpdate();

  if (enqueue.acceptedCount > 0) {
    void drainQueue();
  }

  const summary = await AlmanacDrafterDB.getSummary(settings.dailyCap);
  let message = "";
  if (enqueue.acceptedCount > 0) {
    const extras = [];
    if (enqueue.duplicateCount > 0) extras.push(`${enqueue.duplicateCount} already seen`);
    if (enqueue.cappedCount > 0) extras.push(`${enqueue.cappedCount} skipped (daily cap ${enqueue.dailyCap})`);
    message = `Queued ${enqueue.acceptedCount} new post${enqueue.acceptedCount === 1 ? "" : "s"} from ${payload.pageKind || "X"}${extras.length ? ` (${extras.join(", ")})` : ""}.`;
  } else if (enqueue.cappedCount > 0) {
    message = `Daily cap reached (${enqueue.usedToday}/${enqueue.dailyCap}). Open Review Queue to work through your drafts.`;
  } else {
    message = `All ${enqueue.duplicateCount} visible post${enqueue.duplicateCount === 1 ? "" : "s"} were already collected. Scroll to load newer posts.`;
  }

  return {
    ok: true,
    message,
    pageKind: payload.pageKind || "X",
    enqueue,
    summary,
    isDraining: isDraining || enqueue.acceptedCount > 0,
  };
}

async function openOrFocusReviewTab() {
  const reviewUrl = chrome.runtime.getURL("review.html");
  const existing = await chrome.tabs.query({ url: reviewUrl });
  if (existing.length > 0 && existing[0].id) {
    await chrome.tabs.update(existing[0].id, { active: true });
    if (existing[0].windowId) {
      await chrome.windows.update(existing[0].windowId, { focused: true }).catch(() => {});
    }
    return { ok: true, tabId: existing[0].id };
  }
  const created = await chrome.tabs.create({ url: reviewUrl });
  return { ok: true, tabId: created.id };
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  (async () => {
    await ensureBootRecovery();

    switch (message?.type) {
      case "ALMANAC_TEST_CONNECTION": {
        const res = await callAlmanac("/api/extension/profile", { method: "GET" }, message.config || null);
        sendResponse(res);
        return;
      }
      case "ALMANAC_FETCH_PROFILE": {
        const res = await callAlmanac("/api/extension/profile", { method: "GET" });
        sendResponse(res);
        return;
      }
      case "ALMANAC_ANSWER_QUESTION": {
        const res = await callAlmanac("/api/extension/answer", {
          method: "POST",
          body: message.payload,
        });
        sendResponse(res);
        return;
      }
      case "ALMANAC_LOG_APPLICATION": {
        const res = await callAlmanac("/api/extension/log-application", {
          method: "POST",
          body: message.payload,
        });
        sendResponse(res);
        return;
      }

      /* ─── Post Drafter ─── */
      case "DRAFTER_GET_STATE": {
        const settings = await getDrafterSettings();
        const summary = await AlmanacDrafterDB.getSummary(settings.dailyCap);
        sendResponse({
          ok: true,
          settings,
          summary,
          isDraining,
          lastPauseError,
        });
        return;
      }
      case "DRAFTER_LIST_POSTS": {
        const settings = await getDrafterSettings();
        const [posts, summary] = await Promise.all([
          AlmanacDrafterDB.listAllPosts(),
          AlmanacDrafterDB.getSummary(settings.dailyCap),
        ]);
        sendResponse({
          ok: true,
          posts,
          settings,
          summary,
          isDraining,
          lastPauseError,
        });
        return;
      }
      case "DRAFTER_COLLECT_ACTIVE_TAB": {
        const res = await collectFromActiveTab(message.tabId);
        sendResponse(res);
        return;
      }
      case "DRAFTER_DRAIN_NOW": {
        lastPauseError = null;
        void drainQueue();
        sendResponse({ ok: true });
        return;
      }
      case "DRAFTER_RETRY_POST": {
        const updated = await AlmanacDrafterDB.retryPost(message.postKey);
        if (!updated) {
          sendResponse({ ok: false, error: "Post cannot be retried in its current state." });
          return;
        }
        lastPauseError = null;
        await refreshBadge();
        broadcastDrafterUpdate();
        void drainQueue();
        sendResponse({ ok: true, post: updated });
        return;
      }
      case "DRAFTER_UPDATE_DRAFT": {
        const updated = await AlmanacDrafterDB.updateDraft(message.postKey, message.draft);
        if (!updated) {
          sendResponse({ ok: false, error: "Post not found." });
          return;
        }
        // No broadcast: a re-render here would replace the button the user is about to click.
        sendResponse({ ok: true, post: updated });
        return;
      }
      case "DRAFTER_SKIP_POST": {
        const updated = await AlmanacDrafterDB.skipPost(message.postKey);
        if (!updated) {
          sendResponse({ ok: false, error: "Post not found." });
          return;
        }
        await refreshBadge(true);
        broadcastDrafterUpdate();
        sendResponse({ ok: true, post: updated });
        return;
      }
      case "DRAFTER_RESTORE_POST": {
        const updated = await AlmanacDrafterDB.restoreSkippedPost(message.postKey);
        if (!updated) {
          sendResponse({ ok: false, error: "Post could not be restored." });
          return;
        }
        await refreshBadge(true);
        broadcastDrafterUpdate();
        if (updated.status === "queued") void drainQueue();
        sendResponse({ ok: true, post: updated });
        return;
      }
      case "DRAFTER_MARK_COPIED": {
        const updated = await AlmanacDrafterDB.markCopied(message.postKey);
        await refreshBadge(true);
        broadcastDrafterUpdate();
        sendResponse({ ok: Boolean(updated), post: updated });
        return;
      }
      case "DRAFTER_SAVE_SETTINGS": {
        const settings = await saveDrafterSettings(message.settings || {});
        const summary = await AlmanacDrafterDB.getSummary(settings.dailyCap);
        void syncStatsToAlmanac(summary);
        broadcastDrafterUpdate();
        sendResponse({ ok: true, settings, summary });
        return;
      }
      case "DRAFTER_OPEN_REVIEW": {
        const res = await openOrFocusReviewTab();
        sendResponse(res);
        return;
      }

      default:
        sendResponse({ ok: false, error: "Unknown extension message." });
    }
  })();
  return true;
});
