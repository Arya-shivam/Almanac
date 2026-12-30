// Minimize / maximize / close for the frameless Windows window. Injected into every page,
// and kept outside <body> so open dialogs (which disable body clicks) never block it.
(() => {
  const TAG = "almanac-window-controls";
  const BUTTONS = [
    ["minimize", "Minimize", "M2 6h8"],
    ["toggle_maximize", "Maximize or restore", "M2.5 2.5h7v7h-7z"],
    ["close", "Close", "M2.5 2.5l7 7M9.5 2.5l-7 7"],
  ];

  const host = document.createElement(TAG);
  const root = host.attachShadow({ mode: "closed" });
  const style = document.createElement("style");
  style.textContent = `
    :host { position: fixed; top: 18px; right: 14px; z-index: 2147483647; display: flex; gap: 2px; }
    button { position: relative; display: grid; place-items: center; width: 32px; height: 32px; padding: 0; border: 0;
      border-radius: 10px; background: transparent; color: light-dark(#475569, #cbd5e1); cursor: default; }
    button:hover { background: light-dark(rgb(15 23 42 / .08), rgb(255 255 255 / .12)); }
    button:focus-visible { outline: 2px solid #3265e7; outline-offset: 1px; }
    button.close:hover { background: #e5484d; color: #fff; }
    /* Reaches the screen corner, so a maximized window closes with a flick. */
    button.close::before { content: ""; position: absolute; inset: -18px -14px 0 0; }
    svg { width: 12px; height: 12px; fill: none; stroke: currentColor; stroke-width: 1.2; stroke-linecap: round; stroke-linejoin: round; }
    @media print { :host { display: none; } }
  `;
  root.append(style);

  for (const [command, label, shape] of BUTTONS) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = command;
    button.title = label;
    button.setAttribute("aria-label", label);
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 12 12");
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", shape);
    svg.append(path);
    button.append(svg);
    button.addEventListener("click", () => window.__TAURI_INTERNALS__.invoke(`plugin:window|${command}`));
    root.append(button);
  }

  const mount = () => {
    if (!host.isConnected) document.documentElement.append(host);
  };
  document.addEventListener("DOMContentLoaded", () => {
    mount();
    // React may rebuild <html> after an error; put the controls back if it does.
    new MutationObserver(mount).observe(document, { childList: true });
    new MutationObserver(mount).observe(document.documentElement, { childList: true });
  });
})();
