const baseUrlInput = document.getElementById("base-url");
const tokenInput = document.getElementById("token");
const connBadge = document.getElementById("conn-badge");
const connLabel = document.getElementById("conn-label");
const saveStatus = document.getElementById("save-status");
const actionStatus = document.getElementById("action-status");

const btnTheme = document.getElementById("btn-theme");
const iconSun = document.getElementById("icon-sun");
const iconMoon = document.getElementById("icon-moon");

const btnToggleConfig = document.getElementById("btn-toggle-config");
const configSection = document.getElementById("config-section");
const configSummary = document.getElementById("config-summary");
const configSummaryUrl = document.getElementById("config-summary-url");

const btnToggleToken = document.getElementById("btn-toggle-token");
const iconEye = document.getElementById("icon-eye");
const iconEyeOff = document.getElementById("icon-eye-off");

const btnSave = document.getElementById("btn-save");
const btnOpenApp = document.getElementById("btn-open-app");

const profileCard = document.getElementById("profile-card");
const profileAvatar = document.getElementById("profile-avatar");
const profileName = document.getElementById("profile-name");
const profileSub = document.getElementById("profile-sub");
const pageContextBadge = document.getElementById("page-context-badge");
const resumeBadge = document.getElementById("resume-badge");
const atsPill = document.getElementById("ats-pill");

const actionButtons = [
  document.getElementById("btn-fill"),
  document.getElementById("btn-ai"),
  document.getElementById("btn-log"),
];

const DEFAULT_URL = "http://127.0.0.1:34821";
let currentBaseUrl = DEFAULT_URL;
let isConnected = false;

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
  btnTheme.title = isDark ? "Switch to light theme" : "Switch to dark theme";
  btnTheme.setAttribute("aria-label", btnTheme.title);
}

function setBanner(el, msg, kind = "info") {
  if (!msg) {
    el.hidden = true;
    el.textContent = "";
    el.className = "status-banner";
    return;
  }
  el.hidden = false;
  el.textContent = msg;
  el.className = kind === "info" ? "status-banner" : `status-banner ${kind}`;
}

function setBadge(state, label) {
  connLabel.textContent = label;
  connBadge.className = state === "ok" ? "conn-badge ok" : state === "err" ? "conn-badge err" : "conn-badge off";
}

function setConfigExpanded(expanded) {
  configSection.hidden = !expanded;
  configSummary.hidden = expanded || !isConnected;
  btnToggleConfig.setAttribute("aria-expanded", String(expanded));
}

function computeInitials(name, email) {
  const source = (name || email || "A").trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

function renderConnected(profile, usedBaseUrl) {
  isConnected = true;
  currentBaseUrl = (usedBaseUrl || baseUrlInput.value.trim() || DEFAULT_URL).replace(/\/+$/, "");
  configSummaryUrl.textContent = currentBaseUrl;
  setBadge("ok", "Connected");

  const displayName = profile.fullName || profile.email || "Almanac User";
  const subLine = profile.headline || profile.email || "Synced locally";
  profileAvatar.textContent = computeInitials(profile.fullName, profile.email);
  profileName.textContent = displayName;
  profileSub.textContent = subLine;
  resumeBadge.hidden = !profile.hasBaseResume;
  profileCard.hidden = false;
  setBanner(saveStatus, "");
  setConfigExpanded(false);
}

function renderDisconnected(badgeLabel = "Disconnected") {
  isConnected = false;
  profileCard.hidden = true;
  setBadge(badgeLabel === "Error" ? "err" : "off", badgeLabel);
  setConfigExpanded(true);
}

function setActionsBusy(busy, activeBtn = null) {
  for (const btn of actionButtons) {
    btn.disabled = busy;
    const chevron = btn.querySelector(".action-chevron, .ai-tag");
    const existingSpinner = btn.querySelector(".spinner");
    if (busy && btn === activeBtn) {
      if (chevron) chevron.hidden = true;
      if (!existingSpinner) {
        const sp = document.createElement("span");
        sp.className = "spinner";
        sp.setAttribute("aria-hidden", "true");
        btn.appendChild(sp);
      }
    } else {
      if (chevron) chevron.hidden = false;
      if (existingSpinner) existingSpinner.remove();
    }
  }
}

function renderPageMeta(meta) {
  if (!meta?.ok) {
    atsPill.hidden = true;
    pageContextBadge.textContent = "Ready on active tab";
    return;
  }
  const ats = String(meta.ats || "").trim();
  const company = String(meta.company || "").trim();
  const role = String(meta.role || "").trim();

  if (ats) {
    atsPill.textContent = ats;
    atsPill.hidden = false;
  } else {
    atsPill.hidden = true;
  }

  if (ats && company) {
    pageContextBadge.textContent = `${ats} · ${company}`;
    pageContextBadge.title = role ? `${role} at ${company}` : `${ats} · ${company}`;
  } else if (company || role) {
    pageContextBadge.textContent = company || role;
    pageContextBadge.title = role ? `${role}${company ? ` · ${company}` : ""}` : company;
  } else {
    pageContextBadge.textContent = ats ? `${ats} job page detected` : "Ready on active tab";
  }
}

async function detectActivePageMeta() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id || !/^https?:\/\//i.test(tab.url || "")) {
      renderPageMeta(null);
      return;
    }
    chrome.tabs.sendMessage(tab.id, { type: "ALMANAC_GET_PAGE_META" }, (res) => {
      if (chrome.runtime.lastError || !res?.ok) {
        renderPageMeta(null);
        return;
      }
      renderPageMeta(res);
    });
  } catch {
    renderPageMeta(null);
  }
}

async function init() {
  const stored = await chrome.storage.local.get(["baseUrl", "token", "theme"]);
  applyTheme(stored.theme);

  currentBaseUrl = (stored.baseUrl || DEFAULT_URL).replace(/\/+$/, "");
  baseUrlInput.value = currentBaseUrl;
  configSummaryUrl.textContent = currentBaseUrl;
  tokenInput.value = stored.token || "";

  void detectActivePageMeta();

  if (stored.token) {
    setBadge("off", "Checking…");
    chrome.runtime.sendMessage({ type: "ALMANAC_TEST_CONNECTION" }, (res) => {
      if (res?.ok && res.profile) {
        renderConnected(res.profile, res.usedBaseUrl);
      } else {
        renderDisconnected("Disconnected");
        if (res?.error) {
          setBanner(saveStatus, res.error, "err");
        }
      }
    });
  } else {
    renderDisconnected("Not paired");
  }
}

btnTheme.addEventListener("click", async () => {
  const stored = await chrome.storage.local.get(["theme"]);
  const next = getEffectiveTheme(stored.theme) === "dark" ? "light" : "dark";
  await chrome.storage.local.set({ theme: next });
  applyTheme(next);
});

window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", async () => {
  const stored = await chrome.storage.local.get(["theme"]);
  if (!stored.theme || stored.theme === "system") {
    applyTheme("system");
  }
});

btnToggleConfig.addEventListener("click", () => {
  setConfigExpanded(configSection.hidden);
});

configSummary.addEventListener("click", () => {
  setConfigExpanded(true);
});

btnToggleToken.addEventListener("click", () => {
  const revealing = tokenInput.type === "password";
  tokenInput.type = revealing ? "text" : "password";
  iconEye.hidden = revealing;
  iconEyeOff.hidden = !revealing;
  const label = revealing ? "Hide pairing token" : "Show pairing token";
  btnToggleToken.title = label;
  btnToggleToken.setAttribute("aria-label", label);
});

btnOpenApp.addEventListener("click", () => {
  void chrome.tabs.create({ url: currentBaseUrl });
});

btnSave.addEventListener("click", async () => {
  const baseUrl = (baseUrlInput.value.trim() || DEFAULT_URL).replace(/\/+$/, "");
  const token = tokenInput.value.trim();
  if (!token) {
    setBanner(saveStatus, "Paste your pairing token first.", "err");
    tokenInput.focus();
    return;
  }

  btnSave.disabled = true;
  await chrome.storage.local.set({ baseUrl, token });
  setBadge("off", "Testing…");
  setBanner(saveStatus, "Testing connection to Almanac…", "info");

  chrome.runtime.sendMessage({ type: "ALMANAC_TEST_CONNECTION", config: { baseUrl, token } }, (res) => {
    btnSave.disabled = false;
    if (res?.ok && res.profile) {
      renderConnected(res.profile, res.usedBaseUrl || baseUrl);
      setBanner(actionStatus, `Connected as ${res.profile.fullName || res.profile.email || "Almanac User"}.`, "ok");
    } else {
      renderDisconnected("Error");
      setBanner(saveStatus, res?.error || "Could not connect to Almanac.", "err");
    }
  });
});

async function triggerActiveTab(messageType, btn) {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) {
    setBanner(actionStatus, "No active tab found.", "err");
    return;
  }
  setActionsBusy(true, btn);
  setBanner(
    actionStatus,
    messageType === "ALMANAC_TRIGGER_AI"
      ? "Drafting tailored AI answers…"
      : messageType === "ALMANAC_TRIGGER_LOG"
        ? "Logging application to Pipeline…"
        : "Filling profile fields…",
    "info",
  );

  const finish = (res, fallbackErr = "Cannot access this page.") => {
    setActionsBusy(false);
    if (!res) {
      setBanner(actionStatus, fallbackErr, "err");
      return;
    }
    setBanner(actionStatus, res.message || res.error || "Done.", res.ok ? "ok" : "err");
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
