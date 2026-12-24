(() => {
  if (window.__almanacAutofillInjected) return;
  window.__almanacAutofillInjected = true;

  function setNativeValue(el, value) {
    const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
    if (setter) {
      setter.call(el, value);
    } else {
      el.value = value;
    }
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    el.dispatchEvent(new Event("blur", { bubbles: true }));
  }

  function isVisible(el) {
    if (!el || el.disabled || el.readOnly) return false;
    if (el.type === "hidden" || el.type === "file" || el.type === "checkbox" || el.type === "radio" || el.type === "submit" || el.type === "button") {
      return false;
    }
    const style = window.getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 20 && rect.height > 14;
  }

  function getFieldLabel(el) {
    const parts = [];
    if (el.getAttribute("aria-label")) parts.push(el.getAttribute("aria-label"));
    const labelledBy = el.getAttribute("aria-labelledby");
    if (labelledBy) {
      for (const id of labelledBy.split(/\s+/)) {
        const ref = document.getElementById(id);
        if (ref?.innerText) parts.push(ref.innerText);
      }
    }
    if (el.id) {
      const label = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
      if (label?.innerText) parts.push(label.innerText);
    }
    const parentLabel = el.closest("label");
    if (parentLabel?.innerText) parts.push(parentLabel.innerText);
    const fieldWrap = el.closest(".field, .application-question, [data-field], [class*='question'], [class*='Field'], form > div");
    if (fieldWrap) {
      const heading = fieldWrap.querySelector("label, legend, [class*='label'], [class*='title']");
      if (heading?.innerText) parts.push(heading.innerText);
    }
    if (el.placeholder) parts.push(el.placeholder);
    if (el.name) parts.push(el.name);
    if (el.id) parts.push(el.id);
    if (el.autocomplete) parts.push(el.autocomplete);
    return parts.join(" ").replace(/\s+/g, " ").trim();
  }

  function matchProfileValue(label, profile) {
    const h = label.toLowerCase();
    if (!h) return null;
    if (/\b(linkedin)\b/.test(h)) return profile.linkedin || null;
    if (/\b(github|git repo)\b/.test(h)) return profile.github || null;
    if (/\b(portfolio|personal site|personal website|website|blog|homepage|url)\b/.test(h) && !/\b(company|twitter|x\.com|linkedin|github)\b/.test(h)) {
      return profile.website || null;
    }
    if (/\b(email|e-mail)\b/.test(h)) return profile.email || null;
    if (/\b(phone|mobile|telephone|tel|contact number)\b/.test(h)) return profile.phone || null;
    if (/\b(first[\s_-]?name|given[\s_-]?name|fname)\b/.test(h)) return profile.firstName || null;
    if (/\b(last[\s_-]?name|family[\s_-]?name|surname|lname)\b/.test(h)) return profile.lastName || null;
    if (/\b(full[\s_-]?name|your name|candidate name)\b/.test(h) || /\bname\b/.test(h) && !/\b(company|employer|school|university|preferred|referral|first|last|middle|file|user)\b/.test(h)) {
      return profile.fullName || null;
    }
    if (/\b(current[\s_-]?company|current[\s_-]?employer|organization|org)\b/.test(h)) return profile.currentCompany || null;
    if (/\b(current[\s_-]?title|current[\s_-]?role|job[\s_-]?title)\b/.test(h)) return profile.currentRole || null;
    if (/\b(city)\b/.test(h)) return profile.city || null;
    if (/\b(country)\b/.test(h)) return profile.country || null;
    if (/\b(location|where are you based|address)\b/.test(h)) return profile.location || profile.city || null;
    return null;
  }

  function extractPageMeta() {
    let company = "";
    let role = "";
    let location = "";
    let description = "";

    const ldScripts = document.querySelectorAll('script[type="application/ld+json"]');
    for (const script of ldScripts) {
      try {
        const parsed = JSON.parse(script.textContent || "");
        const list = Array.isArray(parsed) ? parsed : [parsed, ...(Array.isArray(parsed["@graph"]) ? parsed["@graph"] : [])];
        const job = list.find((n) => n && (n["@type"] === "JobPosting" || (Array.isArray(n["@type"]) && n["@type"].includes("JobPosting"))));
        if (job) {
          role = role || String(job.title || "").trim();
          company = company || String(job.hiringOrganization?.name || "").trim();
          const addr = (Array.isArray(job.jobLocation) ? job.jobLocation[0] : job.jobLocation)?.address;
          if (addr) {
            location = location || [addr.addressLocality, addr.addressRegion, addr.addressCountry].filter(Boolean).join(", ");
          }
          description = description || String(job.description || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 3500);
          break;
        }
      } catch {
        // Ignore malformed JSON-LD
      }
    }

    if (!role) {
      const h1 = document.querySelector("h1");
      role = h1?.innerText?.trim() || document.title.split(/[|\-–—]/)[0]?.trim() || "Software Engineer";
    }
    if (!company) {
      const ogSite = document.querySelector('meta[property="og:site_name"]')?.getAttribute("content")?.trim();
      const parts = document.title.split(/[|\-–—@]/).map((s) => s.trim()).filter(Boolean);
      const fromUrl = locationFromAtsHost();
      company = ogSite || fromUrl || (parts.length > 1 ? parts[parts.length - 1] : "") || window.location.hostname;
    }
    if (!description) {
      description = (document.body?.innerText || "").replace(/\s+/g, " ").trim().slice(0, 3000);
    }

    return { company: company.slice(0, 180), role: role.slice(0, 220), location: location.slice(0, 160), description };
  }

  function detectAtsName() {
    const host = window.location.hostname.toLowerCase();
    if (host.includes("greenhouse.io")) return "Greenhouse";
    if (host.includes("lever.co")) return "Lever";
    if (host.includes("ashbyhq.com")) return "Ashby";
    if (host.includes("workable.com")) return "Workable";
    if (host.includes("smartrecruiters.com")) return "SmartRecruiters";
    if (host.includes("myworkdayjobs.com")) return "Workday";
    if (host.includes("workatastartup.com")) return "YC";
    if (host.includes("linkedin.com")) return "LinkedIn";
    return host.replace(/^www\./, "");
  }

  function locationFromAtsHost() {
    const host = window.location.hostname.toLowerCase();
    const seg = window.location.pathname.split("/").filter(Boolean)[0] || "";
    if (/(greenhouse\.io|lever\.co|ashbyhq\.com|workable\.com|smartrecruiters\.com)$/.test(host) && seg) {
      return seg.replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
    }
    return "";
  }

  function sendMessage(msg) {
    return new Promise((resolve) => {
      chrome.runtime.sendMessage(msg, (response) => {
        if (chrome.runtime.lastError) {
          resolve({ ok: false, error: chrome.runtime.lastError.message });
        } else {
          resolve(response || { ok: false, error: "No response from extension." });
        }
      });
    });
  }

  async function runFillProfile(setStatus) {
    setStatus("Loading profile from Almanac…");
    const res = await sendMessage({ type: "ALMANAC_FETCH_PROFILE" });
    if (!res.ok || !res.profile) {
      setStatus(res.error || "Could not load profile.", true);
      return res;
    }
    const inputs = Array.from(document.querySelectorAll("input"));
    let filled = 0;
    for (const el of inputs) {
      if (!isVisible(el)) continue;
      const label = getFieldLabel(el);
      const value = matchProfileValue(label, res.profile);
      if (value && el.value.trim() !== value.trim()) {
        setNativeValue(el, value);
        filled++;
      }
    }
    const msg = filled > 0 ? `Filled ${filled} profile field${filled === 1 ? "" : "s"}.` : "No matching empty profile fields found.";
    setStatus(msg, filled === 0);
    return { ok: true, filled, message: msg };
  }

  async function runAiAnswers(setStatus) {
    const textareas = Array.from(document.querySelectorAll("textarea")).filter(
      (el) => isVisible(el) && !el.value.trim(),
    );
    if (textareas.length === 0) {
      const msg = "No empty textareas found on this page.";
      setStatus(msg, true);
      return { ok: true, answered: 0, message: msg };
    }
    const meta = extractPageMeta();
    const targets = textareas.slice(0, 6);
    let answered = 0;
    for (let i = 0; i < targets.length; i++) {
      const el = targets[i];
      const question = getFieldLabel(el) || "Why are you interested in this role and company?";
      setStatus(`Drafting AI answer ${i + 1}/${targets.length}…`);
      const res = await sendMessage({
        type: "ALMANAC_ANSWER_QUESTION",
        payload: {
          question: question.slice(0, 900),
          company: meta.company,
          role: meta.role,
          pageContext: meta.description.slice(0, 2500),
        },
      });
      if (res.ok && res.answer) {
        setNativeValue(el, res.answer);
        answered++;
      } else if (!res.ok) {
        setStatus(res.error || "AI answer request failed.", true);
        return res;
      }
    }
    const msg = `Filled ${answered} AI answer${answered === 1 ? "" : "s"}.`;
    setStatus(msg, false);
    return { ok: true, answered, message: msg };
  }

  async function runLogApplication(setStatus) {
    setStatus("Logging to Almanac Pipeline…");
    const meta = extractPageMeta();
    const res = await sendMessage({
      type: "ALMANAC_LOG_APPLICATION",
      payload: {
        company: meta.company,
        role: meta.role,
        location: meta.location,
        description: meta.description,
        url: window.location.href,
        status: "SENT",
      },
    });
    if (!res.ok) {
      setStatus(res.error || "Could not log application.", true);
      return res;
    }
    const msg = "Logged in Almanac Pipeline";
    setStatus(`✓ ${msg}`, false);
    return { ...res, message: msg };
  }

  // ── Shadow-DOM Floating Almanac Widget ──
  function brandMarkSvg(prefix, size) {
    return `
      <svg viewBox="0 0 64 64" width="${size}" height="${size}" fill="none" aria-hidden="true" style="display:block;flex-shrink:0;">
        <defs>
          <linearGradient id="${prefix}-bg" x1="8" y1="4" x2="56" y2="60" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="#1E3A8A" />
            <stop offset="52%" stop-color="#2563EB" />
            <stop offset="100%" stop-color="#1D4ED8" />
          </linearGradient>
          <radialGradient id="${prefix}-sheen" cx="0" cy="0" r="1" gradientUnits="userSpaceOnUse" gradientTransform="translate(20 12) rotate(52) scale(48 44)">
            <stop offset="0%" stop-color="#93C5FD" stop-opacity="0.42" />
            <stop offset="55%" stop-color="#60A5FA" stop-opacity="0.06" />
            <stop offset="100%" stop-color="#1E3A8A" stop-opacity="0" />
          </radialGradient>
          <linearGradient id="${prefix}-rim" x1="32" y1="1" x2="32" y2="63" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.5" />
            <stop offset="50%" stop-color="#FFFFFF" stop-opacity="0.08" />
            <stop offset="100%" stop-color="#0F172A" stop-opacity="0.32" />
          </linearGradient>
          <linearGradient id="${prefix}-star" x1="32" y1="11" x2="32" y2="30" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="#FFFFFF" />
            <stop offset="100%" stop-color="#DBEAFE" />
          </linearGradient>
        </defs>
        <rect width="64" height="64" rx="16" fill="url(#${prefix}-bg)" />
        <rect width="64" height="64" rx="16" fill="url(#${prefix}-sheen)" />
        <rect x="0.75" y="0.75" width="62.5" height="62.5" rx="15.25" stroke="url(#${prefix}-rim)" stroke-width="1.5" />
        <circle cx="32" cy="34" r="19" stroke="#FFFFFF" stroke-opacity="0.16" stroke-width="1.5" stroke-dasharray="3 4" />
        <path d="M15.5 46.5C20.2 41.9 25.8 39.5 32 39.5C38.2 39.5 43.8 41.9 48.5 46.5" stroke="#BFDBFE" stroke-opacity="0.6" stroke-width="2.4" stroke-linecap="round" />
        <path d="M19.5 48L29.1 24.4M44.5 48L34.9 24.4" stroke="#FFFFFF" stroke-width="4.4" stroke-linecap="round" stroke-linejoin="round" />
        <path d="M32 10.5L34.25 17.75L41.5 20L34.25 22.25L32 29.5L29.75 22.25L22.5 20L29.75 17.75L32 10.5Z" fill="url(#${prefix}-star)" />
      </svg>
    `;
  }

  const host = document.createElement("div");
  host.id = "almanac-autofill-root";
  const shadow = host.attachShadow({ mode: "open" });

  const style = document.createElement("style");
  style.textContent = `
    :host { all: initial; }
    *, *::before, *::after { box-sizing: border-box; }
    @keyframes alm-spin { to { transform: rotate(360deg); } }
    @keyframes alm-panel-in {
      from { opacity: 0; transform: translateY(6px) scale(0.98); }
      to { opacity: 1; transform: translateY(0) scale(1); }
    }
    @keyframes alm-pulse {
      0%, 100% { box-shadow: 0 0 0 0 rgba(132, 225, 10, 0.5); }
      50% { box-shadow: 0 0 0 4px rgba(132, 225, 10, 0); }
    }

    .wrap {
      position: fixed;
      right: 20px;
      bottom: 20px;
      z-index: 2147483646;
      font-family: "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      gap: 10px;
      -webkit-font-smoothing: antialiased;

      /* Light theme (Almanac default) */
      --paper: #f6f7f9;
      --card-inner: #ffffff;
      --ink: #111318;
      --muted: #646b78;
      --faint: #9ca3af;
      --line-card: #e9ecf0;
      --line-control: #e3e6ec;
      --line-strong: #cdd3dd;
      --hover: #eef0f4;
      --lime: #84e10a;
      --lime-bg: #ecfccb;
      --lime-border: #bef264;
      --lime-text: #2d4a00;
      --info-bg: #eff6ff;
      --info-border: #bfdbfe;
      --info-text: #1d4ed8;
      --danger-bg: #fef2f2;
      --danger-border: #fecaca;
      --danger-text: #b91c1c;
      --glow: radial-gradient(120% 80% at 50% -15%, rgba(29, 99, 255, 0.12) 0%, transparent 72%);
      --shadow-panel:
        inset 0 1px 0 0 rgba(255, 255, 255, 0.92),
        0 2px 6px rgba(15, 23, 42, 0.06),
        0 18px 42px -12px rgba(15, 23, 42, 0.2);
      --shadow-pill:
        inset 0 1px 0 0 rgba(255, 255, 255, 0.95),
        0 2px 6px rgba(15, 23, 42, 0.08),
        0 10px 26px -8px rgba(15, 23, 42, 0.18);
      --shadow-primary:
        inset 0 1px 0 0 rgba(255, 255, 255, 0.34),
        inset 0 -1px 0 0 rgba(15, 23, 42, 0.16),
        0 1px 2px rgba(15, 23, 42, 0.12),
        0 6px 14px -5px rgba(29, 99, 255, 0.45);
      --shadow-card:
        inset 0 1px 0 0 rgba(255, 255, 255, 0.96),
        0 1px 2px rgba(15, 23, 42, 0.05);
      --ai-color: #4f46e5;
      --ai-tile-bg: linear-gradient(135deg, rgba(66, 133, 244, 0.15), rgba(192, 102, 214, 0.15));
      --ai-tile-border: rgba(124, 108, 246, 0.26);
    }

    .wrap[data-theme="dark"] {
      --paper: #131720;
      --card-inner: #1c212e;
      --ink: #f8fafc;
      --muted: #cbd5e1;
      --faint: #94a3b8;
      --line-card: #252c3b;
      --line-control: #30384a;
      --line-strong: #475569;
      --hover: #242b3b;
      --lime-bg: rgba(132, 225, 10, 0.16);
      --lime-border: rgba(132, 225, 10, 0.34);
      --lime-text: #bef264;
      --info-bg: rgba(59, 130, 246, 0.16);
      --info-border: rgba(59, 130, 246, 0.36);
      --info-text: #93c5fd;
      --danger-bg: rgba(239, 68, 68, 0.14);
      --danger-border: rgba(239, 68, 68, 0.35);
      --danger-text: #fca5a5;
      --glow: radial-gradient(120% 80% at 50% -15%, rgba(59, 130, 246, 0.22) 0%, transparent 72%);
      --shadow-panel:
        inset 0 1px 0 0 rgba(255, 255, 255, 0.08),
        0 4px 12px rgba(0, 0, 0, 0.38),
        0 22px 48px -12px rgba(0, 0, 0, 0.65);
      --shadow-pill:
        inset 0 1px 0 0 rgba(255, 255, 255, 0.1),
        0 3px 10px rgba(0, 0, 0, 0.38),
        0 12px 28px -8px rgba(0, 0, 0, 0.55);
      --shadow-card:
        inset 0 1px 0 0 rgba(255, 255, 255, 0.07),
        0 1px 3px rgba(0, 0, 0, 0.32);
      --ai-color: #c4b5fd;
      --ai-tile-bg: linear-gradient(135deg, rgba(66, 133, 244, 0.22), rgba(192, 102, 214, 0.22));
      --ai-tile-border: rgba(167, 139, 250, 0.35);
    }

    .panel {
      width: 276px;
      border-radius: 18px;
      border: 1px solid var(--line-card);
      background-color: var(--paper);
      background-image: var(--glow);
      color: var(--ink);
      padding: 12px;
      box-shadow: var(--shadow-panel);
      display: none;
      flex-direction: column;
      gap: 9px;
      transform-origin: bottom right;
    }

    .panel.open {
      display: flex;
      animation: alm-panel-in 180ms cubic-bezier(0.22, 1, 0.36, 1);
    }

    .hdr {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }

    .hdr-brand {
      display: flex;
      align-items: center;
      gap: 7px;
      min-width: 0;
    }

    .hdr-title {
      font-size: 13px;
      font-weight: 700;
      letter-spacing: -0.02em;
      color: var(--ink);
      line-height: 1.1;
    }

    .ats-pill {
      padding: 1.5px 6px;
      border-radius: 999px;
      border: 1px solid var(--info-border);
      background: var(--info-bg);
      color: var(--info-text);
      font-size: 10px;
      font-weight: 600;
      max-width: 112px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .close-btn {
      appearance: none;
      width: 22px;
      height: 22px;
      padding: 0;
      border-radius: 7px;
      border: 1px solid transparent;
      background: transparent;
      color: var(--faint);
      font-size: 16px;
      line-height: 1;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      transition: background-color 140ms ease, color 140ms ease;
    }

    .close-btn:hover {
      background: var(--hover);
      color: var(--ink);
    }

    .job-card {
      border-radius: 11px;
      border: 1px solid var(--line-card);
      background: var(--card-inner);
      padding: 7px 9px;
      box-shadow: var(--shadow-card);
      display: flex;
      flex-direction: column;
      gap: 2px;
    }

    .job-role {
      font-size: 11.5px;
      font-weight: 650;
      color: var(--ink);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .job-company {
      font-size: 10.5px;
      font-weight: 500;
      color: var(--muted);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .actions {
      display: flex;
      flex-direction: column;
      gap: 7px;
    }

    .btn {
      appearance: none;
      width: 100%;
      display: flex;
      align-items: center;
      gap: 9px;
      padding: 8px 9px;
      border-radius: 11px;
      border: 1px solid var(--line-control);
      background: var(--card-inner);
      color: var(--ink);
      text-align: left;
      cursor: pointer;
      font-family: inherit;
      box-shadow: var(--shadow-card);
      transition: background-color 140ms ease, border-color 140ms ease, transform 100ms ease;
    }

    .btn:hover:not(:disabled) {
      background: var(--hover);
      border-color: var(--line-strong);
    }

    .btn:active:not(:disabled) {
      transform: translateY(0.5px);
    }

    .btn:disabled {
      opacity: 0.65;
      cursor: not-allowed;
    }

    .btn.primary {
      border-color: rgba(29, 99, 255, 0.85);
      background: linear-gradient(180deg, #3b82f6 0%, #1d63ff 100%);
      color: #ffffff;
      box-shadow: var(--shadow-primary);
    }

    .btn.primary:hover:not(:disabled) {
      background: linear-gradient(180deg, #60a5fa 0%, #2563eb 100%);
    }

    /* Shadow-DOM-safe rotating Gemini rainbow border */
    .ai-ring {
      position: relative;
      border-radius: 12px;
      padding: 1.5px;
      overflow: hidden;
      box-shadow: 0 6px 18px -10px rgba(99, 102, 241, 0.42);
    }

    .ai-ring::before {
      content: "";
      position: absolute;
      width: 220%;
      height: 220%;
      left: -60%;
      top: -60%;
      background: conic-gradient(
        #4285f4 0deg,
        #7c6cf6 65deg,
        #c066d6 130deg,
        #ea5b7c 195deg,
        #f59e0b 250deg,
        #34a853 305deg,
        #4285f4 360deg
      );
      animation: alm-spin 4.5s linear infinite;
    }

    .ai-ring:hover::before {
      animation-duration: 2.6s;
    }

    .btn.ai-inner {
      position: relative;
      z-index: 1;
      border: none;
      border-radius: 10.5px;
      background: var(--card-inner);
      box-shadow: none;
    }

    .btn.ai-inner:hover:not(:disabled) {
      border: none;
      background: var(--hover);
    }

    .ico {
      width: 26px;
      height: 26px;
      border-radius: 8px;
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }

    .ico.on-primary {
      background: rgba(255, 255, 255, 0.2);
      color: #ffffff;
    }

    .ico.ai-tile {
      background: var(--ai-tile-bg);
      border: 1px solid var(--ai-tile-border);
      color: var(--ai-color);
    }

    .ico.neutral {
      background: var(--paper);
      border: 1px solid var(--line-card);
      color: var(--ink);
    }

    .copy {
      display: flex;
      flex-direction: column;
      min-width: 0;
      flex: 1;
      gap: 1px;
    }

    .label {
      font-size: 12px;
      font-weight: 650;
      line-height: 1.2;
      letter-spacing: -0.01em;
    }

    .sub {
      font-size: 10.5px;
      font-weight: 450;
      line-height: 1.2;
      color: var(--muted);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .btn.primary .sub {
      color: rgba(255, 255, 255, 0.85);
    }

    .ai-badge {
      font-size: 9.5px;
      font-weight: 700;
      padding: 1.5px 5px;
      border-radius: 5px;
      color: var(--ai-color);
      background: var(--ai-tile-bg);
      border: 1px solid var(--ai-tile-border);
      flex-shrink: 0;
    }

    .status {
      font-size: 11px;
      font-weight: 500;
      line-height: 1.35;
      padding: 6px 8px;
      border-radius: 9px;
      border: 1px solid var(--info-border);
      background: var(--info-bg);
      color: var(--info-text);
      display: none;
    }

    .status.show { display: block; }
    .status.ok {
      border-color: var(--lime-border);
      background: var(--lime-bg);
      color: var(--lime-text);
    }
    .status.err {
      border-color: var(--danger-border);
      background: var(--danger-bg);
      color: var(--danger-text);
    }

    .foot {
      display: flex;
      align-items: center;
      gap: 5px;
      padding: 1px 2px 0;
      font-size: 10px;
      font-weight: 500;
      color: var(--faint);
    }

    .foot-dot {
      width: 5px;
      height: 5px;
      border-radius: 999px;
      background: var(--lime);
    }

    .pill {
      appearance: none;
      display: inline-flex;
      align-items: center;
      gap: 7px;
      padding: 7px 12px 7px 8px;
      border-radius: 999px;
      border: 1px solid var(--line-control);
      background: var(--card-inner);
      color: var(--ink);
      font-family: inherit;
      font-size: 12.5px;
      font-weight: 650;
      letter-spacing: -0.015em;
      cursor: pointer;
      box-shadow: var(--shadow-pill);
      transition: background-color 140ms ease, border-color 140ms ease, transform 120ms ease;
    }

    .pill:hover {
      background: var(--hover);
      border-color: var(--line-strong);
      transform: translateY(-1px);
    }

    .pill:active {
      transform: translateY(0);
    }

    .pill-dot {
      width: 6px;
      height: 6px;
      border-radius: 999px;
      background: var(--lime);
      animation: alm-pulse 2.4s ease-in-out infinite;
    }

    .spinner {
      width: 12px;
      height: 12px;
      border-radius: 999px;
      border: 2px solid currentColor;
      border-top-color: transparent;
      animation: alm-spin 0.7s linear infinite;
      flex-shrink: 0;
    }

    @media (prefers-reduced-motion: reduce) {
      .ai-ring::before,
      .pill-dot,
      .panel.open {
        animation: none !important;
      }
    }
  `;

  const wrap = document.createElement("div");
  wrap.className = "wrap";

  function applyWidgetTheme(storedTheme) {
    if (storedTheme === "light" || storedTheme === "dark") {
      wrap.setAttribute("data-theme", storedTheme);
      return;
    }
    const prefersDark = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
    wrap.setAttribute("data-theme", prefersDark ? "dark" : "light");
  }

  chrome.storage.local.get(["theme"], (res) => {
    applyWidgetTheme(res?.theme);
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.theme) {
      applyWidgetTheme(changes.theme.newValue);
    }
  });

  if (window.matchMedia) {
    window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
      chrome.storage.local.get(["theme"], (res) => {
        if (!res?.theme || res.theme === "system") {
          applyWidgetTheme("system");
        }
      });
    });
  }

  const panel = document.createElement("div");
  panel.className = "panel";
  panel.innerHTML = `
    <div class="hdr">
      <div class="hdr-brand">
        ${brandMarkSvg("alm-hdr", 24)}
        <span class="hdr-title">Almanac</span>
        <span class="ats-pill" data-ats></span>
      </div>
      <button type="button" class="close-btn" data-close aria-label="Close Almanac panel">×</button>
    </div>
    <div class="job-card" data-job-card>
      <div class="job-role" data-job-role>Job application</div>
      <div class="job-company" data-job-company></div>
    </div>
    <div class="actions">
      <button type="button" class="btn primary" data-act="fill">
        <span class="ico on-primary" aria-hidden="true">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" />
            <circle cx="12" cy="7" r="4" />
          </svg>
        </span>
        <span class="copy">
          <span class="label">Fill Profile Fields</span>
          <span class="sub">Name, email, phone, links</span>
        </span>
      </button>

      <div class="ai-ring">
        <button type="button" class="btn ai-inner" data-act="ai">
          <span class="ico ai-tile" aria-hidden="true">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor">
              <path d="M12 2c.6 4.7 3.3 7.4 8 8-4.7.6-7.4 3.3-8 8-.6-4.7-3.3-7.4-8-8 4.7-.6 7.4-3.3 8-8Z" />
              <path d="M19 15c.25 1.85 1.15 2.75 3 3-1.85.25-2.75 1.15-3 3-.25-1.85-1.15-2.75-3-3 1.85-.25 2.75-1.15 3-3Z" opacity="0.8" />
            </svg>
          </span>
          <span class="copy">
            <span class="label">AI Answer Questions</span>
            <span class="sub">From your projects &amp; bio</span>
          </span>
          <span class="ai-badge">AI</span>
        </button>
      </div>

      <button type="button" class="btn" data-act="log">
        <span class="ico neutral" aria-hidden="true">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <rect width="20" height="14" x="2" y="7" rx="2" ry="2" />
            <path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16" />
          </svg>
        </span>
        <span class="copy">
          <span class="label">Log to Pipeline</span>
          <span class="sub">Save as Sent in Almanac</span>
        </span>
      </button>
    </div>
    <div class="status" data-status></div>
    <div class="foot">
      <span class="foot-dot" aria-hidden="true"></span>
      <span>Synced with local Almanac</span>
    </div>
  `;

  const pill = document.createElement("button");
  pill.type = "button";
  pill.className = "pill";
  pill.innerHTML = `${brandMarkSvg("alm-pill", 20)}<span>Almanac</span><span class="pill-dot" aria-hidden="true"></span>`;

  const atsEl = panel.querySelector("[data-ats]");
  const jobRoleEl = panel.querySelector("[data-job-role]");
  const jobCompanyEl = panel.querySelector("[data-job-company]");
  const statusEl = panel.querySelector("[data-status]");
  const actionButtons = Array.from(panel.querySelectorAll("[data-act]"));

  function refreshJobContext() {
    const meta = extractPageMeta();
    const ats = detectAtsName();
    atsEl.textContent = ats;
    jobRoleEl.textContent = meta.role || "Job application";
    jobCompanyEl.textContent = [meta.company, meta.location].filter(Boolean).join(" · ") || ats;
  }

  refreshJobContext();

  const setStatus = (text, isErr = false) => {
    statusEl.textContent = text;
    if (isErr) {
      statusEl.className = "status show err";
    } else if (/^✓|^Filled|^Logged/.test(text)) {
      statusEl.className = "status show ok";
    } else {
      statusEl.className = "status show";
    }
    panel.classList.add("open");
  };

  async function runWithBusy(btn, task) {
    for (const b of actionButtons) b.disabled = true;
    const badge = btn.querySelector(".ai-badge");
    if (badge) badge.style.display = "none";
    const sp = document.createElement("span");
    sp.className = "spinner";
    sp.setAttribute("aria-hidden", "true");
    btn.appendChild(sp);
    try {
      await task();
    } finally {
      sp.remove();
      if (badge) badge.style.display = "";
      for (const b of actionButtons) b.disabled = false;
    }
  }

  pill.addEventListener("click", () => {
    const willOpen = !panel.classList.contains("open");
    if (willOpen) refreshJobContext();
    panel.classList.toggle("open");
  });

  panel.querySelector("[data-close]").addEventListener("click", () => {
    panel.classList.remove("open");
  });

  const fillBtn = panel.querySelector('[data-act="fill"]');
  const aiBtn = panel.querySelector('[data-act="ai"]');
  const logBtn = panel.querySelector('[data-act="log"]');

  fillBtn.addEventListener("click", () => void runWithBusy(fillBtn, () => runFillProfile(setStatus)));
  aiBtn.addEventListener("click", () => void runWithBusy(aiBtn, () => runAiAnswers(setStatus)));
  logBtn.addEventListener("click", () => void runWithBusy(logBtn, () => runLogApplication(setStatus)));

  wrap.appendChild(panel);
  wrap.appendChild(pill);
  shadow.appendChild(style);
  shadow.appendChild(wrap);
  document.documentElement.appendChild(host);

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.type === "ALMANAC_GET_PAGE_META") {
      const meta = extractPageMeta();
      sendResponse({
        ok: true,
        ats: detectAtsName(),
        company: meta.company,
        role: meta.role,
        location: meta.location,
      });
      return false;
    }
    if (msg?.type === "ALMANAC_TRIGGER_FILL") {
      refreshJobContext();
      runWithBusy(fillBtn, () => runFillProfile(setStatus).then(sendResponse));
      return true;
    }
    if (msg?.type === "ALMANAC_TRIGGER_AI") {
      refreshJobContext();
      runWithBusy(aiBtn, () => runAiAnswers(setStatus).then(sendResponse));
      return true;
    }
    if (msg?.type === "ALMANAC_TRIGGER_LOG") {
      refreshJobContext();
      runWithBusy(logBtn, () => runLogApplication(setStatus).then(sendResponse));
      return true;
    }
    return false;
  });
})();
