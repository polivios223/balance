// Motion that survives the app's "re-render everything" approach: the screen
// is rebuilt from a string on every change, so anything that should move is
// measured before the rebuild and animated from the old value afterwards.

import { formatMoney, formatWholeEuros } from "../format.js";
import { euro } from "./dom.js";

const EASE = "cubic-bezier(0.22, 0.8, 0.26, 1)";
const reduced = typeof window !== "undefined" && window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
const lastCounts = new Map();

/** True when the device asks for less motion, or there is no screen at all (tests). */
export const motionOff = () => !reduced || reduced.matches;

const cardKey = (el, index) => el.querySelector(".card__title")?.textContent.trim() || `#${index}`;

/** Remembers what is on screen right before it is replaced. */
export function capture(viewEl, state) {
  const heights = new Map();
  [...viewEl.children].forEach((el, index) => {
    if (el.classList.contains("card")) heights.set(cardKey(el, index), el.offsetHeight);
  });
  return { heights, entryIds: new Set((state?.entries ?? []).map((e) => e.id)) };
}

function morphHeights(viewEl, heights) {
  [...viewEl.children].forEach((el, index) => {
    if (!el.classList.contains("card")) return;
    const from = heights.get(cardKey(el, index));
    const to = el.offsetHeight;
    if (from === undefined || Math.abs(from - to) < 3) return;
    el.classList.add("is-morphing");
    const run = el.animate([{ height: `${from}px` }, { height: `${to}px` }], { duration: 280, easing: EASE });
    const done = () => el.classList.remove("is-morphing");
    run.onfinish = done;
    run.oncancel = done;
  });
}

function growBars(viewEl) {
  const bars = [...viewEl.querySelectorAll("[data-w]")];
  const targets = bars.map((el) => el.style.width);
  for (const el of bars) {
    el.classList.add("is-growing");
    el.style.width = "0%";
  }
  if (bars.length) void viewEl.offsetWidth;
  bars.forEach((el, i) => {
    el.style.width = targets[i];
  });
}

function countNumbers(viewEl) {
  for (const el of viewEl.querySelectorAll("[data-count-key]")) {
    const key = el.dataset.countKey;
    const to = Number(el.dataset.count);
    const from = lastCounts.get(key);
    lastCounts.set(key, to);
    if (from === undefined || from === to || !Number.isFinite(to)) continue;
    const format = el.dataset.countFmt === "whole" ? formatWholeEuros : formatMoney;
    const final = el.innerHTML;
    const started = performance.now();
    const step = (now) => {
      if (!el.isConnected) return;
      const t = Math.min(1, (now - started) / 480);
      if (t >= 1) {
        el.innerHTML = final;
        return;
      }
      const eased = 1 - (1 - t) ** 3;
      el.innerHTML = euro(format(Math.round((from + (to - from) * eased) / 100) * 100));
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
}

function markNewEntries(viewEl, entryIds) {
  if (!entryIds.size) return;
  for (const el of viewEl.querySelectorAll(".entry[data-id]")) {
    if (!entryIds.has(el.dataset.id)) el.classList.add("is-new");
  }
}

/** Animates from what `capture` saw to what is on screen now. */
export function settle(viewEl, before, { entering }) {
  if (motionOff()) {
    for (const el of viewEl.querySelectorAll("[data-count-key]")) lastCounts.set(el.dataset.countKey, Number(el.dataset.count));
    return;
  }
  if (entering) growBars(viewEl);
  else {
    morphHeights(viewEl, before.heights);
    markNewEntries(viewEl, before.entryIds);
  }
  countNumbers(viewEl);
}

/** Replays one of the screen's entrance animations: "in", "next" or "prev". */
export function playEntrance(viewEl, kind) {
  viewEl.classList.remove("view--still", "view--next", "view--prev");
  if (!kind) {
    viewEl.classList.add("view--still");
    return;
  }
  void viewEl.offsetWidth;
  if (kind !== "in") viewEl.classList.add(`view--${kind}`);
}

export function bump(el) {
  if (!el || motionOff()) return;
  el.animate(
    [{ transform: "scale(1)" }, { transform: "scale(1.24) translateY(-2px)" }, { transform: "scale(1)" }],
    { duration: 340, easing: EASE },
  );
}

/** A quick pop, for a figure that just changed under the finger. */
export function pop(el) {
  if (!el || motionOff()) return;
  el.animate([{ transform: "scale(1.09)" }, { transform: "scale(1)" }], { duration: 160, easing: EASE });
}

/** A sideways shake, for something that was refused. */
export function shake(el) {
  if (!el || motionOff()) return;
  el.animate(
    [0, -9, 8, -6, 4, 0].map((x) => ({ transform: `translateX(${x}px)` })),
    { duration: 360, easing: "ease-out" },
  );
}

export { EASE };
