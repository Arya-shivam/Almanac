/* X replies: review drafts one by one.
 * Renders all post and draft text via textContent (never innerHTML).
 * Never auto-posts or fills X's reply box.
 */

const $ = (id) => document.getElementById(id);

const notice = $("notice");
const cardsRoot = $("cards-root");
const prefsPanel = $("prefs-panel");
const btnTogglePrefs = $("btn-toggle-prefs");
const btnResume = $("btn-resume");
const settingTone = $("setting-tone");
const settingCap = $("setting-cap");
const settingNote = $("setting-note");
const themeSelect = $("theme");
const filterTabs = Array.from(document.querySelectorAll("[data-filter]"));

const URL_IN_DRAFT_RE = /https?:\/\/\S+/i;

const FILTERS = {
  ready: (p) => p.status === "drafted" && !p.copiedAt,
  done: (p) => p.status === "drafted" && Boolean(p.copiedAt),
  pending: (p) => p.status === "queued" || p.status === "running" || p.status === "failed",
  skipped: (p) => p.status === "skipped" || p.status === "no_reply",
};

const EMPTY = {
  ready: ["You're all caught up", "On X, click the Almanac icon and draft replies to the posts on screen."],
  done: ["Nothing done yet", "Replies you copy move here."],
  pending: ["Nothing pending", ""],
  skipped: ["Nothing skipped", ""],
};

let currentFilter = "ready";
let lastState = null;
const expanded = new Set();

function send(message) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(message, (res) => {
      resolve(chrome.runtime.lastError ? { ok: false, error: chrome.runtime.lastError.message } : res);
    });
  });
}

function applyTheme(theme) {
  const chosen = theme === "light" || theme === "dark" ? theme : "system";
  themeSelect.value = chosen;
  if (chosen === "system") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = chosen;
}

function setNotice(msg, kind = "") {
  notice.hidden = !msg;
  notice.textContent = msg || "";
  notice.className = `note ${kind}`.trim();
}

function isSafeHttpsXUrl(rawUrl) {
  try {
    const parsed = new URL(String(rawUrl || ""));
    return parsed.protocol === "https:" && /^(www\.)?(x|twitter)\.com$/i.test(parsed.hostname);
  } catch {
    return false;
  }
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function button(label, className, onClick) {
  const btn = el("button", `btn ${className}`.trim(), label);
  btn.type = "button";
  btn.addEventListener("click", () => void onClick(btn));
  return btn;
}

function buildPost(post) {
  const card = el("article", "post card");

  const author = el("div", "author");
  if (post.authorName) author.append(el("strong", "", post.authorName));
  if (post.authorHandle) author.append(el("span", "muted", `@${post.authorHandle}`));
  card.append(author);

  const text = el("p", "post-text", post.text || "");
  card.append(text);
  if (!expanded.has(post.postKey)) {
    text.classList.add("clamped");
    const more = el("button", "more", "Show more");
    more.type = "button";
    more.addEventListener("click", () => {
      expanded.add(post.postKey);
      text.classList.remove("clamped");
      more.remove();
    });
    card.append(more);
  }

  const actions = el("div", "actions");
  const skip = button("Skip", "quiet", async () => {
    await send({ type: "DRAFTER_SKIP_POST", postKey: post.postKey });
    loadQueue();
  });
  const retry = (label) =>
    button(label, "", async (btn) => {
      btn.disabled = true;
      const res = await send({ type: "DRAFTER_RETRY_POST", postKey: post.postKey });
      if (res?.ok) loadQueue();
      else {
        btn.disabled = false;
        setNotice(res?.error || "Could not retry.", "err");
      }
    });

  if (post.status === "drafted") {
    card.append(...draftEditor(post, actions), actions);
    if (!post.copiedAt) actions.append(skip);
  } else if (post.status === "failed") {
    card.append(el("p", "note err", post.errorMessage || "Drafting failed."), actions);
    actions.append(retry("Retry"), skip);
  } else if (post.status === "no_reply") {
    card.append(el("p", "note", post.reason || "The AI had nothing useful to add."), actions);
    actions.append(retry("Draft anyway"));
  } else if (post.status === "skipped") {
    card.append(actions);
    actions.append(
      button("Restore", "", async () => {
        await send({ type: "DRAFTER_RESTORE_POST", postKey: post.postKey });
        loadQueue();
      }),
    );
  } else {
    card.append(el("p", "note", post.status === "running" ? "Drafting now…" : "Waiting its turn"), actions);
    if (post.status === "queued") actions.append(skip);
  }
  return card;
}

function draftEditor(post, actions) {
  const input = el("textarea", "draft");
  input.value = post.draft || "";
  input.setAttribute("aria-label", `Reply to ${post.authorName || post.authorHandle || "this post"}`);

  const hint = el("p", "note");
  const updateHint = () => {
    const over = input.value.length - 280;
    const hasLink = URL_IN_DRAFT_RE.test(input.value);
    hint.textContent =
      over > 0 ? `${over} over X's 280 character limit` : hasLink ? "Has a link. Repeating links in replies can look like spam." : "";
    hint.className = over > 0 ? "note err" : "note warn";
    hint.hidden = !hint.textContent;
  };
  updateHint();

  let timer = null;
  const save = () => {
    clearTimeout(timer);
    if (input.value === post.draft) return;
    post.draft = input.value;
    void send({ type: "DRAFTER_UPDATE_DRAFT", postKey: post.postKey, draft: input.value });
  };
  input.addEventListener("input", () => {
    updateHint();
    clearTimeout(timer);
    timer = setTimeout(save, 400);
  });
  input.addEventListener("blur", save);

  const copy = async () => {
    const value = input.value.trim();
    if (!value) return false;
    save();
    try {
      await navigator.clipboard.writeText(value);
      return true;
    } catch {
      setNotice("Could not copy. Select the reply and press Ctrl+C.", "err");
      return false;
    }
  };
  // Marking it as copied moves the reply to Done, so it comes last.
  const markDone = () => send({ type: "DRAFTER_MARK_COPIED", postKey: post.postKey });

  const canOpen = isSafeHttpsXUrl(post.url);
  if (canOpen) {
    const open = button("Copy and open post", "primary", async () => {
      if (!(await copy())) return;
      await chrome.tabs.create({ url: post.url, active: true });
      await markDone();
    });
    open.title = "Copies the reply and opens the post, ready to paste";
    actions.append(open);
  }
  actions.append(
    button("Copy", canOpen ? "" : "primary", async (btn) => {
      if (!(await copy())) return;
      btn.textContent = "Copied";
      setTimeout(markDone, 700);
    }),
  );
  return [input, hint];
}

function renderState(res) {
  if (!res?.ok) {
    setNotice(res?.error || "Could not load your replies.", "err");
    return;
  }
  lastState = res;
  const { posts = [], settings, summary, isDraining, lastPauseError } = res;

  // While the settings are open, leave what the user is changing alone.
  if (settings && prefsPanel.hidden) {
    settingTone.value = settings.tone || "builder";
    settingCap.value = String(settings.dailyCap ?? 25);
    settingNote.value = settings.customNote || "";
  }

  if (summary) {
    $("usage").textContent = `${summary.usedToday || 0} of ${summary.dailyCap} posts today`;
    btnResume.hidden = isDraining || !summary.counts?.queued;
  }

  if (lastPauseError) {
    setNotice(`Drafting paused. ${lastPauseError}`, "err");
  } else if ((summary?.copiedLast10m || 0) >= 6) {
    setNotice(`${summary.copiedLast10m} replies in 10 minutes. Slow down a little so X doesn't flag it.`, "warn");
  } else {
    setNotice("");
  }

  for (const tab of filterTabs) {
    const name = tab.dataset.filter;
    const count = posts.filter(FILTERS[name]).length;
    tab.querySelector(".count").textContent = count && name !== "done" && name !== "skipped" ? String(count) : "";
    // Pending (still drafting, or failed) only takes up room when there's something in it.
    if (name === "pending") tab.hidden = count === 0 && currentFilter !== name;
    tab.setAttribute("aria-selected", String(name === currentFilter));
  }

  // Don't replace a reply while it's being edited.
  if (document.activeElement?.classList.contains("draft")) return;

  const shown = posts.filter(FILTERS[currentFilter]);
  if (shown.length === 0) {
    const empty = el("div", "empty");
    const [title, hint] = EMPTY[currentFilter];
    empty.append(el("h2", "", title), el("p", "", hint));
    cardsRoot.replaceChildren(empty);
    return;
  }
  cardsRoot.replaceChildren(...shown.map(buildPost));
  for (const more of cardsRoot.querySelectorAll(".more")) {
    const text = more.previousElementSibling;
    if (text.scrollHeight <= text.clientHeight + 1) more.remove();
  }
}

async function loadQueue(retries = 1) {
  const res = await send({ type: "DRAFTER_LIST_POSTS" });
  // The extension's worker may still be waking up.
  if (!res?.ok && retries > 0) {
    setTimeout(() => void loadQueue(retries - 1), 500);
    return;
  }
  renderState(res);
}

function setPrefsOpen(open) {
  prefsPanel.hidden = !open;
  btnTogglePrefs.setAttribute("aria-expanded", String(open));
}

for (const tab of filterTabs) {
  tab.addEventListener("click", () => {
    currentFilter = tab.dataset.filter;
    setPrefsOpen(false);
    if (lastState) renderState(lastState);
    window.scrollTo(0, 0);
  });
}

btnTogglePrefs.addEventListener("click", () => {
  setPrefsOpen(prefsPanel.hidden);
  if (prefsPanel.hidden) void loadQueue();
  else window.scrollTo(0, 0);
});

$("btn-save-settings").addEventListener("click", async () => {
  const res = await send({
    type: "DRAFTER_SAVE_SETTINGS",
    settings: { tone: settingTone.value, dailyCap: Number(settingCap.value), customNote: settingNote.value },
  });
  if (res?.ok) {
    setPrefsOpen(false);
    void loadQueue();
  } else {
    setNotice(res?.error || "Could not save.", "err");
  }
});

themeSelect.addEventListener("change", async () => {
  applyTheme(themeSelect.value);
  await chrome.storage.local.set({ theme: themeSelect.value });
});

btnResume.addEventListener("click", async () => {
  await send({ type: "DRAFTER_DRAIN_NOW" });
  void loadQueue();
});

$("btn-popout").addEventListener("click", () => void send({ type: "DRAFTER_OPEN_REVIEW" }));

chrome.runtime.onMessage.addListener((message) => {
  if (message?.type === "DRAFTER_UPDATED") void loadQueue();
});

chrome.storage.onChanged.addListener((changes) => {
  if (changes.theme) applyTheme(changes.theme.newValue);
});

(async () => {
  const stored = await chrome.storage.local.get(["theme"]);
  applyTheme(stored.theme);
  // Already in a full tab: there's nothing to pop out.
  if (await chrome.tabs.getCurrent()) $("btn-popout").hidden = true;
  void loadQueue();
})();
