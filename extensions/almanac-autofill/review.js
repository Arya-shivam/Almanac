/* Almanac Post Drafter — Review Queue UI
 * Strictly renders all post & draft text via textContent (never innerHTML).
 * Never auto-posts or fills external reply boxes.
 */

const pacingBadge = document.getElementById("pacing-badge");
const capPill = document.getElementById("cap-pill");
const btnResume = document.getElementById("btn-resume");
const btnRefresh = document.getElementById("btn-refresh");
const btnTogglePrefs = document.getElementById("btn-toggle-prefs");
const btnPopout = document.getElementById("btn-popout");
const prefsPanel = document.getElementById("prefs-panel");
const btnTheme = document.getElementById("btn-theme");
const iconSun = document.getElementById("icon-sun");
const iconMoon = document.getElementById("icon-moon");

const settingTone = document.getElementById("setting-tone");
const settingCap = document.getElementById("setting-cap");
const settingNote = document.getElementById("setting-note");
const btnSaveSettings = document.getElementById("btn-save-settings");

const globalBanner = document.getElementById("global-banner");
const pacingWarning = document.getElementById("pacing-warning");
const cardsRoot = document.getElementById("cards-root");
const filterTabs = Array.from(document.querySelectorAll(".filter-tab"));

const URL_IN_DRAFT_RE = /https?:\/\/\S+/i;

let currentFilter = "drafted";
let lastState = null;

function getEffectiveTheme(storedTheme) {
  if (storedTheme === "light" || storedTheme === "dark") return storedTheme;
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function applyTheme(storedTheme) {
  const effective = getEffectiveTheme(storedTheme);
  if (storedTheme === "light" || storedTheme === "dark") {
    document.documentElement.dataset.theme = storedTheme;
  } else {
    delete document.documentElement.dataset.theme;
  }
  const isDark = effective === "dark";
  iconSun.hidden = !isDark;
  iconMoon.hidden = isDark;
}

function showBanner(msg, kind = "info") {
  if (!msg) {
    globalBanner.hidden = true;
    globalBanner.textContent = "";
    return;
  }
  globalBanner.hidden = false;
  globalBanner.textContent = msg;
  globalBanner.className = kind === "info" ? "banner" : `banner ${kind}`;
}

function isSafeHttpsXUrl(rawUrl) {
  try {
    const parsed = new URL(String(rawUrl || ""));
    if (parsed.protocol !== "https:") return false;
    const h = parsed.hostname.toLowerCase();
    return h === "x.com" || h === "www.x.com" || h === "twitter.com" || h === "www.twitter.com";
  } catch {
    return false;
  }
}

function formatTime(ts) {
  if (!ts) return "";
  try {
    return new Date(ts).toLocaleString([], {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

function statusLabel(status) {
  switch (status) {
    case "drafted":
      return "Ready to review";
    case "running":
      return "Drafting via Almanac…";
    case "queued":
      return "Queued";
    case "no_reply":
      return "No reply needed";
    case "failed":
      return "Failed";
    case "skipped":
      return "Skipped";
    default:
      return String(status || "");
  }
}

function matchesFilter(post, filter) {
  if (filter === "all") return true;
  if (filter === "in_progress") return post.status === "queued" || post.status === "running";
  return post.status === filter;
}

function updateCharCounter(el, text) {
  const len = text.length;
  el.textContent = `${len} / 280`;
  el.className = len > 280 ? "char-count over" : len > 250 ? "char-count warn" : "char-count";
}

function buildPostCard(post) {
  const card = document.createElement("article");
  card.className = "post-card";
  card.dataset.postKey = post.postKey;

  /* ── Left Column: Original Post ── */
  const left = document.createElement("div");
  left.className = "post-col";

  const head = document.createElement("div");
  head.className = "post-head";

  const authorWrap = document.createElement("div");
  authorWrap.className = "author-wrap";

  if (post.authorName) {
    const nameEl = document.createElement("span");
    nameEl.className = "author-name";
    nameEl.textContent = post.authorName;
    authorWrap.appendChild(nameEl);
  }
  if (post.authorHandle) {
    const handleEl = document.createElement("span");
    handleEl.className = "author-handle";
    handleEl.textContent = `@${post.authorHandle}`;
    authorWrap.appendChild(handleEl);
  }
  if (post.capturedAt) {
    const timeEl = document.createElement("span");
    timeEl.className = "capture-time";
    timeEl.textContent = `· ${formatTime(post.capturedAt)}`;
    authorWrap.appendChild(timeEl);
  }
  head.appendChild(authorWrap);

  let sourceLink = null;
  const hasSafeUrl = isSafeHttpsXUrl(post.url);
  if (hasSafeUrl) {
    sourceLink = document.createElement("a");
    sourceLink.className = "source-link";
    sourceLink.href = post.url;
    sourceLink.target = "_blank";
    sourceLink.rel = "noopener noreferrer";
    sourceLink.textContent = "Open on X ↗";
    head.appendChild(sourceLink);
  }

  const body = document.createElement("p");
  body.className = "post-body";
  body.textContent = post.text || "";

  left.appendChild(head);
  left.appendChild(body);

  if (post.reason) {
    const reasonEl = document.createElement("p");
    reasonEl.className = "hint-line";
    reasonEl.textContent = `Note: ${post.reason}`;
    left.appendChild(reasonEl);
  }

  /* ── Right Column: Draft / State ── */
  const right = document.createElement("div");
  right.className = "draft-col";

  const statusRow = document.createElement("div");
  statusRow.className = "status-row";

  const statusChip = document.createElement("span");
  statusChip.className = `status-chip ${post.status}`;
  statusChip.textContent = statusLabel(post.status);
  statusRow.appendChild(statusChip);

  const charCount = document.createElement("span");
  charCount.className = "char-count";
  if (post.status === "drafted" || post.draft) {
    updateCharCounter(charCount, post.draft || "");
    statusRow.appendChild(charCount);
  }
  right.appendChild(statusRow);

  let textarea = null;
  const linkWarn = document.createElement("p");
  linkWarn.className = "hint-line warn";
  linkWarn.hidden = true;
  linkWarn.textContent =
    "Heads up: this draft includes a link. Repeated links across replies can trigger X spam filters — keep only if directly requested.";

  if (post.status === "drafted" || (post.status === "skipped" && post.draft)) {
    const boxWrap = document.createElement("div");
    boxWrap.className = "draft-box-wrap";

    textarea = document.createElement("textarea");
    textarea.className = "draft-textarea";
    textarea.value = post.draft || "";
    textarea.setAttribute("aria-label", "Drafted reply");
    linkWarn.hidden = !URL_IN_DRAFT_RE.test(textarea.value);

    textarea.addEventListener("input", () => {
      updateCharCounter(charCount, textarea.value);
      linkWarn.hidden = !URL_IN_DRAFT_RE.test(textarea.value);
    });
    textarea.addEventListener("blur", () => {
      if (textarea.value !== post.draft) {
        post.draft = textarea.value;
        chrome.runtime.sendMessage({
          type: "DRAFTER_UPDATE_DRAFT",
          postKey: post.postKey,
          draft: textarea.value,
        });
      }
    });

    boxWrap.appendChild(textarea);
    right.appendChild(boxWrap);
    right.appendChild(linkWarn);
  } else if (post.status === "failed") {
    const errEl = document.createElement("p");
    errEl.className = "hint-line err";
    errEl.textContent = `${post.errorCode ? `[${post.errorCode}] ` : ""}${post.errorMessage || "Drafting failed."}`;
    right.appendChild(errEl);
  } else if (post.status === "no_reply") {
    const noEl = document.createElement("p");
    noEl.className = "hint-line";
    noEl.textContent = "Skipped automatically — nothing high-signal to add. You can still click Retry if you want a draft.";
    right.appendChild(noEl);
  } else {
    const waitEl = document.createElement("p");
    waitEl.className = "hint-line";
    waitEl.textContent =
      post.status === "running"
        ? "Generating a reply using your configured Almanac AI provider…"
        : "Waiting in queue (processed 1 post at a time).";
    right.appendChild(waitEl);
  }

  /* ── Card Actions ── */
  const actionsRow = document.createElement("div");
  actionsRow.className = "card-actions";

  const leftBtns = document.createElement("div");
  leftBtns.className = "action-group";

  const rightBtns = document.createElement("div");
  rightBtns.className = "action-group";

  async function copyCurrentDraft() {
    const currentText = (textarea ? textarea.value : post.draft || "").trim();
    if (!currentText) return false;
    try {
      await navigator.clipboard.writeText(currentText);
      if (currentText !== post.draft) {
        post.draft = currentText;
        chrome.runtime.sendMessage({
          type: "DRAFTER_UPDATE_DRAFT",
          postKey: post.postKey,
          draft: currentText,
        });
      }
      post.copiedAt = Date.now();
      chrome.runtime.sendMessage({ type: "DRAFTER_MARK_COPIED", postKey: post.postKey });
      return true;
    } catch {
      showBanner("Could not write to clipboard. Select the text and press Ctrl+C.", "err");
      return false;
    }
  }

  async function copyAndOpenOnX(triggerEl, defaultLabel) {
    const copied = await copyCurrentDraft();
    if (copied && triggerEl) {
      triggerEl.textContent = "Copied & opening ↗";
      setTimeout(() => {
        triggerEl.textContent = defaultLabel;
      }, 1600);
    }
    if (hasSafeUrl) {
      if (chrome.tabs && typeof chrome.tabs.create === "function") {
        void chrome.tabs.create({ url: post.url, active: true });
      } else {
        window.open(post.url, "_blank", "noopener,noreferrer");
      }
    }
  }

  if (sourceLink && textarea) {
    sourceLink.title = "Auto-copies your drafted reply and opens this post on X";
    sourceLink.addEventListener("click", (e) => {
      // Only intercept normal left-click; let Ctrl/Cmd/middle-click still copy without blocking
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
        void copyCurrentDraft();
        return;
      }
      e.preventDefault();
      void copyAndOpenOnX(sourceLink, "Open on X ↗");
    });
  }

  if (textarea) {
    if (hasSafeUrl) {
      const openLabel = post.copiedAt ? "Copy & Open again ↗" : "Copy & Open on X ↗";
      const btnCopyOpen = document.createElement("button");
      btnCopyOpen.type = "button";
      btnCopyOpen.className = "btn primary";
      btnCopyOpen.textContent = openLabel;
      btnCopyOpen.addEventListener("click", () => {
        void copyAndOpenOnX(btnCopyOpen, "Copy & Open again ↗");
      });
      leftBtns.appendChild(btnCopyOpen);
    }

    const btnCopy = document.createElement("button");
    btnCopy.type = "button";
    btnCopy.className = hasSafeUrl ? "btn" : "btn primary";
    btnCopy.textContent = post.copiedAt ? "Copy again" : "Copy reply";
    btnCopy.addEventListener("click", async () => {
      const copied = await copyCurrentDraft();
      if (copied) {
        btnCopy.textContent = "Copied!";
        setTimeout(() => {
          btnCopy.textContent = "Copy again";
        }, 1600);
      }
    });
    leftBtns.appendChild(btnCopy);

    const btnSaveEdit = document.createElement("button");
    btnSaveEdit.type = "button";
    btnSaveEdit.className = "btn";
    btnSaveEdit.textContent = "Save edit";
    btnSaveEdit.addEventListener("click", () => {
      post.draft = textarea.value;
      chrome.runtime.sendMessage(
        { type: "DRAFTER_UPDATE_DRAFT", postKey: post.postKey, draft: textarea.value },
        (res) => {
          if (res?.ok) {
            btnSaveEdit.textContent = "Saved";
            setTimeout(() => {
              btnSaveEdit.textContent = "Save edit";
            }, 1200);
          }
        },
      );
    });
    leftBtns.appendChild(btnSaveEdit);
  }

  if (post.status === "failed" || post.status === "no_reply") {
    const btnRetry = document.createElement("button");
    btnRetry.type = "button";
    btnRetry.className = "btn primary";
    btnRetry.textContent = "Retry (uses 0 cap slots)";
    btnRetry.addEventListener("click", () => {
      btnRetry.disabled = true;
      chrome.runtime.sendMessage({ type: "DRAFTER_RETRY_POST", postKey: post.postKey }, () => {
        loadQueue();
      });
    });
    leftBtns.appendChild(btnRetry);
  }

  if (post.status === "skipped") {
    const btnRestore = document.createElement("button");
    btnRestore.type = "button";
    btnRestore.className = "btn";
    btnRestore.textContent = "Restore";
    btnRestore.addEventListener("click", () => {
      chrome.runtime.sendMessage({ type: "DRAFTER_RESTORE_POST", postKey: post.postKey }, () => {
        loadQueue();
      });
    });
    rightBtns.appendChild(btnRestore);
  } else if (post.status !== "running") {
    const btnSkip = document.createElement("button");
    btnSkip.type = "button";
    btnSkip.className = "btn ghost";
    btnSkip.textContent = "Skip";
    btnSkip.addEventListener("click", () => {
      chrome.runtime.sendMessage({ type: "DRAFTER_SKIP_POST", postKey: post.postKey }, () => {
        loadQueue();
      });
    });
    rightBtns.appendChild(btnSkip);
  }

  actionsRow.appendChild(leftBtns);
  actionsRow.appendChild(rightBtns);
  right.appendChild(actionsRow);

  card.appendChild(left);
  card.appendChild(right);
  return card;
}

function renderState(res) {
  if (!res?.ok) {
    showBanner(res?.error || "Could not load Review Queue.", "err");
    return;
  }

  lastState = res;
  const { posts = [], settings, summary, isDraining, lastPauseError } = res;

  if (settings) {
    if (document.activeElement !== settingTone) settingTone.value = settings.tone || "builder";
    if (document.activeElement !== settingCap) settingCap.value = String(settings.dailyCap ?? 25);
    if (document.activeElement !== settingNote) settingNote.value = settings.customNote || "";
  }

  if (summary) {
    const c = summary.counts || {};
    capPill.textContent = `${summary.usedToday} / ${summary.dailyCap} captured today`;
    capPill.className = summary.remainingToday === 0 ? "pill warn" : "pill info";

    const copiedToday = summary.copiedToday || 0;
    const copied10m = summary.copiedLast10m || 0;
    pacingBadge.textContent = `${copiedToday} copied today`;
    pacingBadge.className = copied10m >= 6 ? "pill warn" : copiedToday > 0 ? "pill ok" : "pill neutral";

    if (copied10m >= 6) {
      pacingWarning.hidden = false;
      pacingWarning.textContent = `Pacing reminder: you've copied ${copied10m} replies in the last 10 minutes. Take a short breather between bursts so X doesn't flag rapid reply velocity.`;
    } else {
      pacingWarning.hidden = true;
    }

    document.getElementById("cnt-drafted").textContent = String(c.drafted || 0);
    document.getElementById("cnt-in_progress").textContent = String((c.queued || 0) + (c.running || 0));
    document.getElementById("cnt-failed").textContent = String(c.failed || 0);
    document.getElementById("cnt-no_reply").textContent = String(c.no_reply || 0);
    document.getElementById("cnt-skipped").textContent = String(c.skipped || 0);
    document.getElementById("cnt-all").textContent = String(c.total || 0);

    btnResume.hidden = isDraining || (c.queued || 0) === 0;
  }

  if (lastPauseError) {
    showBanner(`Queue paused: ${lastPauseError}`, "err");
  } else if (isDraining) {
    showBanner("Drafting queued posts one at a time via Almanac…", "info");
  } else {
    showBanner("");
  }

  // Avoid clobbering active textarea editing on live background updates
  if (document.activeElement && document.activeElement.classList.contains("draft-textarea")) {
    return;
  }

  const filtered = posts.filter((p) => matchesFilter(p, currentFilter));
  cardsRoot.replaceChildren();

  if (filtered.length === 0) {
    const empty = document.createElement("div");
    empty.className = "empty-card";
    const h2 = document.createElement("h2");
    const p = document.createElement("p");
    if (currentFilter === "drafted") {
      h2.textContent = "No drafts waiting for review";
      p.textContent = "Open an X search, feed, or bookmarks tab, click the Almanac extension icon, and hit Collect & Draft Visible Posts.";
    } else {
      h2.textContent = "Nothing in this view";
      p.textContent = "Switch tabs above or collect more posts from X.";
    }
    empty.appendChild(h2);
    empty.appendChild(p);
    cardsRoot.appendChild(empty);
    return;
  }

  for (const post of filtered) {
    cardsRoot.appendChild(buildPostCard(post));
  }
}

function loadQueue() {
  chrome.runtime.sendMessage({ type: "DRAFTER_LIST_POSTS" }, (res) => {
    if (chrome.runtime.lastError) {
      showBanner("Extension worker is waking up — click Refresh.", "warn");
      return;
    }
    renderState(res);
  });
}

for (const tab of filterTabs) {
  tab.addEventListener("click", () => {
    currentFilter = tab.dataset.filter || "drafted";
    for (const t of filterTabs) {
      const active = t === tab;
      t.classList.toggle("active", active);
      t.setAttribute("aria-selected", String(active));
    }
    if (lastState) renderState(lastState);
    else loadQueue();
  });
}

btnSaveSettings.addEventListener("click", () => {
  chrome.runtime.sendMessage(
    {
      type: "DRAFTER_SAVE_SETTINGS",
      settings: {
        tone: settingTone.value,
        dailyCap: Number(settingCap.value),
        customNote: settingNote.value,
      },
    },
    (res) => {
      if (res?.ok) {
        showBanner("Drafting preferences saved.", "ok");
        setTimeout(() => loadQueue(), 500);
      }
    },
  );
});

btnResume.addEventListener("click", () => {
  chrome.runtime.sendMessage({ type: "DRAFTER_DRAIN_NOW" }, () => {
    loadQueue();
  });
});

btnRefresh.addEventListener("click", () => loadQueue());

if (btnTogglePrefs && prefsPanel) {
  // Collapse preferences by default in narrow Chrome Side Panel so drafts sit at the top
  const startCollapsed = window.innerWidth <= 620;
  prefsPanel.hidden = startCollapsed;
  btnTogglePrefs.setAttribute("aria-expanded", String(!startCollapsed));
  btnTogglePrefs.addEventListener("click", () => {
    const nextHidden = !prefsPanel.hidden;
    prefsPanel.hidden = nextHidden;
    btnTogglePrefs.setAttribute("aria-expanded", String(!nextHidden));
  });
}

if (btnPopout) {
  btnPopout.addEventListener("click", () => {
    chrome.runtime.sendMessage({ type: "DRAFTER_OPEN_REVIEW" });
  });
}

btnTheme.addEventListener("click", async () => {
  const stored = await chrome.storage.local.get(["theme"]);
  const next = getEffectiveTheme(stored.theme) === "dark" ? "light" : "dark";
  await chrome.storage.local.set({ theme: next });
  applyTheme(next);
});

chrome.runtime.onMessage.addListener((message) => {
  if (message?.type === "DRAFTER_UPDATED") {
    loadQueue();
  }
});

(async () => {
  const stored = await chrome.storage.local.get(["theme"]);
  applyTheme(stored.theme);
  loadQueue();
})();
