// Small DOM helpers shared by every view.

const ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

/** Escapes text for safe use inside HTML content and attribute values. */
export function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => ESCAPES[ch]);
}

/**
 * The page's Content-Security-Policy forbids inline style attributes, so
 * sizes that depend on data are written as data attributes and applied here.
 *   data-w="42"  -> width: 42%
 */
export function applyDynamicStyles(root) {
  for (const el of root.querySelectorAll("[data-w]")) {
    const pct = Math.max(0, Math.min(100, Number(el.dataset.w) || 0));
    el.style.width = `${pct}%`;
  }
}

/** Wraps the euro sign of an already formatted amount so large figures can show it smaller. */
export function euro(text) {
  return String(text).replace(/\s?€$/, '<span class="cur">\u00a0€</span>');
}

let toastTimer = null;
let toastAction = null;

/** A short message at the top. `action` ({ label, run }) adds one button, such as Undo. */
export function toast(message, { tone = "info", action = null } = {}) {
  const root = document.getElementById("toast-root");
  if (!root) return;
  if (!root.dataset.wired) {
    root.dataset.wired = "1";
    root.addEventListener("click", (event) => {
      if (!event.target.closest(".toast__action")) return;
      const run = toastAction;
      toastAction = null;
      clearTimeout(toastTimer);
      root.innerHTML = "";
      run?.();
    });
  }
  toastAction = action?.run ?? null;
  const button = action ? `<button class="toast__action">${esc(action.label)}</button>` : "";
  root.innerHTML = `<div class="toast toast--${tone === "error" ? "error" : "info"}${action ? " toast--action" : ""}" role="status"><span>${esc(message)}</span>${button}</div>`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    root.innerHTML = "";
    toastAction = null;
  }, action ? 5500 : 3200);
}

/** Share of `part` in `whole` as a 0-100 number, safe for zero totals. */
export function pct(part, whole) {
  return whole > 0 ? Math.max(0, Math.min(100, (part / whole) * 100)) : 0;
}
