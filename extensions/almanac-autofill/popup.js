const $ = (id) => document.getElementById(id);

const baseUrlInput = $("base-url");
const tokenInput = $("token");
const conn = $("conn");
const saveStatus = $("save-status");
const actionStatus = $("action-status");
const drafterStatus = $("drafter-status");
const btnToggleConfig = $("btn-toggle-config");
const configSection = $("config-section");
const btnSave = $("btn-save");
const themeSelect = $("theme");
const tabs = $("tabs");
const tabAutofill = $("tab-autofill");
const tabDrafter = $("tab-drafter");
const panelAutofill = $("panel-autofill");
const panelDrafter = $("panel-drafter");
const btnCollectX = $("btn-collect-x");
const btnOpenReview = $("btn-open-review");

const actionButtons = [$("btn-fill"), $("btn-ai"), $("btn-log")];

const DEFAULT_URL = "http://127.0.0.1:34821";
const X_HOSTS = new Set(["x.com", "www.x.com", "mobile.x.com", "twitter.com", "www.twitter.com", "mobile.twitter.com"]);

let currentBaseUrl = DEFAULT_URL;
let mode = "autofill";
let settingsOpen = false;
let activeTabIsX = false;
let activeTabId = null;
let activeWindowId = null;

function isXUrl(rawUrl) {
  try {
    const parsed = new URL(String(rawUrl || ""));
    return parsed.protocol === "https:" && X_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

/** Settings take the whole popup, so it never grows tall enough to scroll. */
function render() {
  const isDrafter = mode === "drafter";
  tabAutofill.setAttribute("aria-selected", String(!isDrafter));
  tabDrafter.setAttribute("aria-selected", String(isDrafter));
  tabs.hidden = settingsOpen;
  panelAutofill.hidden = settingsOpen || isDrafter;
  panelDrafter.hidden = settingsOpen || !isDrafter;
  configSection.hidden = !settingsOpen;
  btnToggleConfig.setAttribute("aria-expanded", String(settingsOpen));
}

function setMode(next) {
  mode = next;
  render();
}

function setSettingsOpen(open) {
  settingsOpen = open;
  render();
}

function applyTheme(theme) {
  const chosen = theme === "light" || theme === "dark" ? theme : "system";
  themeSelect.value = chosen;
  if (chosen === "system") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = chosen;
}

function setNote(el, msg, kind = "") {
  el.hidden = !msg;
  el.textContent = msg || "";
  el.className = `note ${kind}`.trim();
}

function setConn(kind, label) {
  conn.className = `conn ${kind}`.trim();
  conn.textContent = label;
}

function renderConnected(profile, usedBaseUrl) {
  currentBaseUrl = (usedBaseUrl || baseUrlInput.value.trim() || DEFAULT_URL).replace(/\/+$/, "");
  setConn("ok", "Connected");
  $("account-name").textContent = profile.fullName || profile.email || "Connected";
  $("account").hidden = false;
  $("pair-hint").hidden = true;
  btnSave.textContent = "Save";
  setNote(saveStatus, "");
}

function renderDisconnected(error) {
  setConn("err", "Not connected");
  $("account").hidden = true;
  $("pair-hint").hidden = false;
  btnSave.textContent = "Connect";
  setNote(saveStatus, error, "err");
}

function setBusy(btn, busy) {
  btn.disabled = busy;
  btn.setAttribute("aria-busy", String(busy));
}

function setActionsBusy(busy, activeBtn = null) {
  for (const btn of actionButtons) {
    btn.disabled = busy;
    btn.setAttribute("aria-busy", String(busy && btn === activeBtn));
  }
}

function renderPageMeta(meta) {
  const company = String(meta?.company || "").trim();
  const role = String(meta?.role || "").trim();
  const found = Boolean(meta?.ok && (company || role));
  $("page-title").textContent = found ? role || company : "Open a job application";
  $("page-sub").textContent = found ? (role ? company : "") : "Then fill it in from here.";
}

function renderDrafterState({ summary, lastPauseError }) {
  if (summary) {
    const c = summary.counts || {};
    const ready = c.drafted || 0;
    const drafting = (c.queued || 0) + (c.running || 0);
    $("drafter-count").textContent = String(ready);
    $("drafter-count").hidden = ready === 0;
    $("drafter-title").textContent = ready ? `${ready} ${ready === 1 ? "reply" : "replies"} to review` : "No replies to review";
    btnOpenReview.classList.toggle("primary", ready > 0);
    $("drafter-sub").textContent = [
      drafting && `${drafting} drafting`,
      c.failed && `${c.failed} failed`,
      `${summary.usedToday || 0} of ${summary.dailyCap || 25} posts used today`,
    ]
      .filter(Boolean)
      .join(" · ");
  }
  if (lastPauseError) setNote(drafterStatus, lastPauseError, "err");
}

function refreshDrafterState() {
  chrome.runtime.sendMessage({ type: "DRAFTER_GET_STATE" }, (res) => {
    if (chrome.runtime.lastError || !res?.ok) return;
    renderDrafterState(res);
  });
}

function renderXTabState() {
  btnCollectX.disabled = !activeTabIsX;
  $("collect-label").textContent = activeTabIsX ? "Draft replies to posts on screen" : "Open X to draft replies";
}

async function detectActivePageMeta() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    activeTabId = tab?.id ?? null;
    activeWindowId = tab?.windowId ?? null;
    activeTabIsX = isXUrl(tab?.url);
    renderXTabState();

    if (activeTabIsX) {
      setMode("drafter");
      return;
    }
    if (!tab?.id || !/^https?:\/\//i.test(tab.url || "")) return;
    chrome.tabs.sendMessage(tab.id, { type: "ALMANAC_GET_PAGE_META" }, (res) => {
      renderPageMeta(chrome.runtime.lastError ? null : res);
    });
  } catch {
    renderPageMeta(null);
  }
}

function testConnection(config, done) {
  chrome.runtime.sendMessage({ type: "ALMANAC_TEST_CONNECTION", ...(config ? { config } : {}) }, (res) => {
    const error = chrome.runtime.lastError ? "Could not reach the extension. Close this and try again." : res?.error;
    if (!error && res?.ok && res.profile) {
      renderConnected(res.profile, res.usedBaseUrl);
      done(true);
    } else {
      const message = error || "Could not connect to Almanac.";
      renderDisconnected(message);
      done(false, message);
    }
  });
}

async function init() {
  const stored = await chrome.storage.local.get(["baseUrl", "token", "theme"]);
  applyTheme(stored.theme);
  currentBaseUrl = (stored.baseUrl || DEFAULT_URL).replace(/\/+$/, "");
  baseUrlInput.value = currentBaseUrl;
  tokenInput.value = stored.token || "";

  await detectActivePageMeta();
  refreshDrafterState();

  if (!stored.token) {
    renderDisconnected("");
    setSettingsOpen(true);
    return;
  }
  testConnection(null, (ok, error) => {
    if (!ok) setNote(mode === "drafter" ? drafterStatus : actionStatus, error, "err");
  });
}

chrome.runtime.onMessage.addListener((message) => {
  if (message?.type === "DRAFTER_UPDATED") refreshDrafterState();
});

tabAutofill.addEventListener("click", () => setMode("autofill"));
tabDrafter.addEventListener("click", () => {
  setMode("drafter");
  refreshDrafterState();
});

btnToggleConfig.addEventListener("click", () => setSettingsOpen(!settingsOpen));

themeSelect.addEventListener("change", async () => {
  await chrome.storage.local.set({ theme: themeSelect.value });
  applyTheme(themeSelect.value);
});

$("btn-toggle-token").addEventListener("click", (e) => {
  const revealing = tokenInput.type === "password";
  tokenInput.type = revealing ? "text" : "password";
  $("icon-eye").toggleAttribute("hidden", revealing);
  $("icon-eye-off").toggleAttribute("hidden", !revealing);
  e.currentTarget.title = revealing ? "Hide token" : "Show token";
  e.currentTarget.setAttribute("aria-label", e.currentTarget.title);
});

$("btn-open-app").addEventListener("click", () => {
  void chrome.tabs.create({ url: currentBaseUrl });
});

btnSave.addEventListener("click", async () => {
  const baseUrl = (baseUrlInput.value.trim() || DEFAULT_URL).replace(/\/+$/, "");
  const token = tokenInput.value.trim();
  if (!token) {
    setNote(saveStatus, "Paste your pairing token first.", "err");
    tokenInput.focus();
    return;
  }
  setBusy(btnSave, true);
  await chrome.storage.local.set({ baseUrl, token });
  setNote(saveStatus, "Connecting…");
  testConnection({ baseUrl, token }, (ok) => {
    setBusy(btnSave, false);
    if (!ok) return;
    setNote(actionStatus, "");
    setNote(drafterStatus, "");
    setSettingsOpen(false);
  });
});

btnCollectX.addEventListener("click", () => {
  setBusy(btnCollectX, true);
  setNote(drafterStatus, "Reading the posts on screen…");
  chrome.runtime.sendMessage({ type: "DRAFTER_COLLECT_ACTIVE_TAB", tabId: activeTabId }, (res) => {
    const lost = chrome.runtime.lastError || !res;
    setBusy(btnCollectX, false);
    if (lost) setNote(drafterStatus, "Could not reach the extension. Close this and try again.", "err");
    else if (!res.ok) setNote(drafterStatus, res.error || "Could not read the posts.", "err");
    else {
      setNote(drafterStatus, res.message || "Drafting replies.", "ok");
      refreshDrafterState();
    }
  });
});

btnOpenReview.addEventListener("click", () => {
  // Call chrome.sidePanel.open synchronously inside the user gesture using the cached windowId
  if (chrome.sidePanel && typeof chrome.sidePanel.open === "function" && activeWindowId !== null) {
    chrome.sidePanel
      .open({ windowId: activeWindowId })
      .then(() => {
        window.close();
      })
      .catch(() => {
        chrome.runtime.sendMessage({ type: "DRAFTER_OPEN_REVIEW" });
      });
    return;
  }
  chrome.runtime.sendMessage({ type: "DRAFTER_OPEN_REVIEW" });
});

async function triggerActiveTab(messageType, btn) {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) {
    setNote(actionStatus, "No active tab found.", "err");
    return;
  }
  setActionsBusy(true, btn);
  setNote(
    actionStatus,
    messageType === "ALMANAC_TRIGGER_AI"
      ? "Drafting tailored AI answers…"
      : messageType === "ALMANAC_TRIGGER_LOG"
        ? "Logging application to Pipeline…"
        : "Filling profile fields…",
  );

  const finish = (res, fallbackErr = "Cannot access this page.") => {
    setActionsBusy(false);
    if (!res) {
      setNote(actionStatus, fallbackErr, "err");
      return;
    }
    setNote(actionStatus, res.message || res.error || "Done.", res.ok ? "ok" : "err");
  };

  chrome.tabs.sendMessage(tab.id, { type: messageType }, async (res) => {
    if (chrome.runtime.lastError) {
      try {
        await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["content.js"] });
        chrome.tabs.sendMessage(tab.id, { type: messageType }, (retryRes) => {
          if (chrome.runtime.lastError) {
            finish(null, "Cannot access this page.");
          } else {
            finish(retryRes);
            void detectActivePageMeta();
          }
        });
      } catch {
        finish(null, "Open a supported ATS job page first.");
      }
      return;
    }
    finish(res);
  });
}

document.getElementById("btn-fill").addEventListener("click", (e) => {
  void triggerActiveTab("ALMANAC_TRIGGER_FILL", e.currentTarget);
});
document.getElementById("btn-ai").addEventListener("click", (e) => {
  void triggerActiveTab("ALMANAC_TRIGGER_AI", e.currentTarget);
});
document.getElementById("btn-log").addEventListener("click", (e) => {
  void triggerActiveTab("ALMANAC_TRIGGER_LOG", e.currentTarget);
});

void init();
