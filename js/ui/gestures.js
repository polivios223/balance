// Touch gestures: a sideways swipe on a screen, and pulling a sheet down to close it.

const SWIPE_MIN = 56;
const SWIPE_MAX_MS = 700;

function scrollsSideways(el, stopAt) {
  for (let node = el; node && node !== stopAt; node = node.parentElement) {
    if (node.scrollWidth > node.clientWidth + 4) {
      const overflow = getComputedStyle(node).overflowX;
      if (overflow === "auto" || overflow === "scroll") return true;
    }
  }
  return false;
}

/** Calls onSwipe("next" | "prev") for a quick, mostly horizontal swipe on `el`. */
export function onSideSwipe(el, onSwipe) {
  let start = null;
  el.addEventListener("touchstart", (event) => {
    start = null;
    if (event.touches.length !== 1 || scrollsSideways(event.target, el)) return;
    const t = event.touches[0];
    start = { x: t.clientX, y: t.clientY, at: event.timeStamp };
  }, { passive: true });
  el.addEventListener("touchend", (event) => {
    if (!start) return;
    const t = event.changedTouches[0];
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    const quick = event.timeStamp - start.at < SWIPE_MAX_MS;
    start = null;
    if (quick && Math.abs(dx) >= SWIPE_MIN && Math.abs(dx) > Math.abs(dy) * 2) onSwipe(dx < 0 ? "next" : "prev");
  }, { passive: true });
  el.addEventListener("touchcancel", () => {
    start = null;
  }, { passive: true });
}

const PULL_START = 10;
const PULL_CLOSE = 110;
const PULL_FLICK = 0.55; // px per ms

/**
 * Lets the top sheet inside `root` be dragged down. `canPull()` says whether the
 * sheet may be dismissed; `onRelease(sheetEl, offset, close)` finishes the move.
 */
export function onSheetPull(root, { canPull, onRelease }) {
  let pull = null;
  let swallowClickUntil = 0;

  root.addEventListener("touchstart", (event) => {
    pull = null;
    const sheet = event.target.closest?.(".sheet");
    if (!sheet || event.touches.length !== 1 || !canPull()) return;
    const body = event.target.closest(".sheet__body");
    if (body && body.scrollTop > 0) return;
    const t = event.touches[0];
    pull = { sheet, x: t.clientX, y: t.clientY, at: event.timeStamp, active: false, offset: 0 };
  }, { passive: true });

  root.addEventListener("touchmove", (event) => {
    if (!pull) return;
    const t = event.touches[0];
    const dx = t.clientX - pull.x;
    const dy = t.clientY - pull.y;
    if (!pull.active) {
      if (dy > PULL_START && dy > Math.abs(dx) * 1.2) pull.active = true;
      else if (dy < -PULL_START || Math.abs(dx) > PULL_START * 2) pull = null;
      if (!pull?.active) return;
    }
    if (event.cancelable) event.preventDefault();
    pull.offset = Math.max(0, dy - PULL_START);
    pull.sheet.style.transform = `translateY(${pull.offset}px)`;
  }, { passive: false });

  const finish = (event) => {
    if (!pull) return;
    const done = pull;
    pull = null;
    if (!done.active) return;
    swallowClickUntil = performance.now() + 400;
    const speed = done.offset / Math.max(1, event.timeStamp - done.at);
    onRelease(done.sheet, done.offset, done.offset > PULL_CLOSE || (done.offset > 30 && speed > PULL_FLICK));
  };
  root.addEventListener("touchend", finish, { passive: true });
  root.addEventListener("touchcancel", finish, { passive: true });

  // A drag that ends on a button must not press it.
  root.addEventListener("click", (event) => {
    if (performance.now() < swallowClickUntil) {
      event.stopPropagation();
      event.preventDefault();
    }
  }, true);
}
