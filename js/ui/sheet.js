// Bottom sheets. A small stack: opening a sheet from a sheet covers the first,
// and closing it brings the first back, re-rendered with fresh data.

import { icon } from "../icons.js";
import { applyDynamicStyles, esc } from "./dom.js";
import { onSheetPull } from "./gestures.js";
import { EASE, motionOff } from "./motion.js";

const stack = [];
let root = null;

// A sheet opened by holding a finger down must not be dismissed when that
// finger lifts over the dimmed area: the first tap there is ignored.
let fingerDown = false;
let ignoreBackdropUntil = 0;
if (typeof document !== "undefined") {
  document.addEventListener("touchstart", () => {
    fingerDown = true;
  }, { passive: true, capture: true });
  const lifted = () => {
    fingerDown = false;
    if (ignoreBackdropUntil === Infinity) ignoreBackdropUntil = performance.now() + 450;
  };
  document.addEventListener("touchend", lifted, { passive: true, capture: true });
  document.addEventListener("touchcancel", lifted, { passive: true, capture: true });
}

function ensureRoot() {
  if (root) return root;
  root = document.getElementById("sheet-root");
  root.addEventListener("click", (event) => {
    const top = stack[stack.length - 1];
    if (!top) return;
    if (event.target.classList.contains("sheet-backdrop")) {
      if (top.dismissible !== false && performance.now() > ignoreBackdropUntil) closeSheet();
      return;
    }
    const target = event.target.closest("[data-action]");
    if (!target || target.disabled) return;
    const name = target.dataset.action;
    if (name === "sheet-close") closeSheet();
    else top.actions?.[name]?.(target, event);
  });
  root.addEventListener("input", (event) => stack[stack.length - 1]?.onInput?.(event.target, event));
  root.addEventListener("change", (event) => stack[stack.length - 1]?.onInput?.(event.target, event));
  document.addEventListener("keydown", (event) => {
    const top = stack[stack.length - 1];
    if (!top) return;
    if (event.key === "Escape" && top.dismissible !== false) closeSheet();
    else top.onKey?.(event);
  });
  onSheetPull(root, {
    canPull: () => stack.length > 0 && stack[stack.length - 1].dismissible !== false,
    onRelease: (sheetEl, offset, close) => {
      if (close) {
        closeSheet({ fromOffset: offset });
        return;
      }
      sheetEl.style.transform = "";
      if (!motionOff()) sheetEl.animate([{ transform: `translateY(${offset}px)` }, { transform: "translateY(0)" }], { duration: 220, easing: EASE });
    },
  });
  return root;
}

/** Lets the sheet that is about to disappear slide away while the app moves on. */
function leave(fromOffset = 0) {
  const backdrop = root?.querySelector(".sheet-backdrop");
  if (!backdrop || motionOff()) return;
  const sheet = backdrop.querySelector(".sheet");
  backdrop.classList.remove("is-entering");
  sheet.classList.remove("is-entering");
  backdrop.classList.add("is-leaving");
  backdrop.setAttribute("aria-hidden", "true");
  document.body.append(backdrop);
  sheet.style.transform = "translateY(100%)";
  sheet.animate([{ transform: `translateY(${fromOffset}px)` }, { transform: "translateY(100%)" }], { duration: 260, easing: EASE });
  const fade = backdrop.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 260, easing: "ease-in", fill: "forwards" });
  const remove = () => backdrop.remove();
  fade.onfinish = remove;
  fade.oncancel = remove;
}

function paint({ animate }) {
  const host = ensureRoot();
  const top = stack[stack.length - 1];
  document.body.classList.toggle("sheet-open", Boolean(top));
  if (!top) {
    host.innerHTML = "";
    return;
  }
  const back = stack.length > 1 ? "chevron-left" : "x";
  host.innerHTML = `
    <div class="sheet-backdrop${animate ? " is-entering" : ""}">
      <section class="sheet${animate ? " is-entering" : ""}${top.tall ? " sheet--tall" : ""}${top.full ? " sheet--full" : ""}" role="dialog" aria-modal="true" aria-labelledby="sheet-title">
        <header class="sheet__head">
          <button class="icon-btn" data-action="sheet-close" aria-label="${stack.length > 1 ? "Back" : "Close"}">${icon(back)}</button>
          <h2 id="sheet-title" class="sheet__title">${esc(top.title)}</h2>
          <span class="sheet__head-end">${top.headEnd ? top.headEnd() : ""}</span>
        </header>
        <div class="sheet__body">${top.render()}</div>
      </section>
    </div>`;
  const el = host.querySelector(".sheet");
  applyDynamicStyles(el);
  top.onMount?.(el);
}

/**
 * Opens a sheet. `config`: { title, render(), actions, onInput, onKey, onMount, onClose, tall, full, dismissible, headEnd }.
 * Returns a handle with refresh() and close().
 */
export function openSheet(config) {
  stack.push(config);
  ignoreBackdropUntil = fingerDown ? Infinity : 0;
  paint({ animate: true });
  return {
    refresh: () => {
      if (stack[stack.length - 1] === config) refreshSheet();
    },
    close: () => {
      if (stack[stack.length - 1] === config) closeSheet();
    },
  };
}

/** Re-renders the top sheet in place, keeping its scroll position. */
export function refreshSheet() {
  const body = root?.querySelector(".sheet__body");
  const scroll = body ? body.scrollTop : 0;
  paint({ animate: false });
  const nextBody = root?.querySelector(".sheet__body");
  if (nextBody) nextBody.scrollTop = scroll;
}

export function closeSheet({ fromOffset = 0 } = {}) {
  if (!stack.length) return;
  if (stack.length === 1) leave(fromOffset);
  const closed = stack.pop();
  closed?.onClose?.();
  paint({ animate: false });
}

export function closeAllSheets() {
  if (!stack.length) return;
  leave();
  while (stack.length) stack.pop()?.onClose?.();
  paint({ animate: false });
}

export const isSheetOpen = () => stack.length > 0;

/** A yes/no question as a sheet. Resolves true when confirmed. */
export function confirmSheet({ title, body, confirmLabel = "Confirm", danger = false }) {
  return new Promise((resolve) => {
    let answer = false;
    openSheet({
      title,
      render: () => `
        <p class="sheet__text">${esc(body)}</p>
        <div class="btn-row">
          <button class="btn btn--ghost" data-action="sheet-close">Cancel</button>
          <button class="btn ${danger ? "btn--danger" : "btn--primary"}" data-action="confirm">${esc(confirmLabel)}</button>
        </div>`,
      actions: {
        confirm: () => {
          answer = true;
          closeSheet();
        },
      },
      onClose: () => resolve(answer),
    });
  });
}

/** A short list of things to do. `items`: [{ label, iconName, run, danger }]. */
export function menuSheet({ title, items }) {
  openSheet({
    title,
    render: () => `<div class="menu">${items.map((item, i) => `
      <button class="menu__row${item.danger ? " menu__row--danger" : ""}" data-action="pick" data-id="${i}">
        <span class="menu__icon">${icon(item.iconName, { size: 20 })}</span><span>${esc(item.label)}</span>
      </button>`).join("")}</div>`,
    actions: {
      pick: (el) => {
        const item = items[Number(el.dataset.id)];
        closeSheet();
        item?.run();
      },
    },
  });
}
