const DEFAULT_BASES = ["http://127.0.0.1:34821", "http://localhost:3030"];

async function getConfig() {
  const stored = await chrome.storage.local.get(["baseUrl", "token"]);
  const baseUrl = String(stored.baseUrl || DEFAULT_BASES[0]).trim().replace(/\/+$/, "");
  const token = String(stored.token || "").trim();
  return { baseUrl, token };
}

async function callAlmanac(path, options = {}, overrideConfig = null) {
  const cfg = overrideConfig || (await getConfig());
  if (!cfg.token) {
    return { ok: false, error: "Not paired yet. Open Almanac → Settings → Job search to copy your pairing token." };
  }

  const primaryBase = String(cfg.baseUrl || DEFAULT_BASES[0]).trim().replace(/\/+$/, "");
  const candidates = overrideConfig
    ? [primaryBase]
    : [primaryBase, ...DEFAULT_BASES.filter((b) => b !== primaryBase)];

  let lastError = "Could not reach Almanac locally. Make sure Almanac Desktop or dev server is running.";

  for (const base of candidates) {
    try {
      const response = await fetch(`${base}${path}`, {
        method: options.method || "GET",
        headers: {
          Authorization: `Bearer ${cfg.token}`,
          ...(options.body ? { "Content-Type": "application/json" } : {}),
        },
        body: options.body ? JSON.stringify(options.body) : undefined,
      });

      const data = await response.json().catch(() => ({}));
      if (response.status === 401) {
        return { ok: false, error: data.error || "Invalid pairing token. Regenerate or re-copy from Settings → Job search." };
      }
      if (!response.ok) {
        return { ok: false, error: data.error || `Almanac returned HTTP ${response.status}.` };
      }
      return { ...data, ok: true, usedBaseUrl: base };
    } catch {
      lastError = `Could not reach Almanac at ${base}. Make sure Almanac is running.`;
    }
  }

  return { ok: false, error: lastError };
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  (async () => {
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
      default:
        sendResponse({ ok: false, error: "Unknown extension message." });
    }
  })();
  return true;
});
