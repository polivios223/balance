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

let toastTimer = null;

export function toast(message, { tone = "info" } = {}) {
  const root = document.getElementById("toast-root");
  if (!root) return;
  root.innerHTML = `<div class="toast toast--${tone === "error" ? "error" : "info"}" role="status">${esc(message)}</div>`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    root.innerHTML = "";
  }, 3200);
}

/** Share of `part` in `whole` as a 0-100 number, safe for zero totals. */
export function pct(part, whole) {
  return whole > 0 ? Math.max(0, Math.min(100, (part / whole) * 100)) : 0;
}
