// Touch gestures: dragging a row aside for its buttons, holding for a menu,
// and pulling a sheet down to close it.

const REVEAL = 136; // how far a row opens: the width of its two buttons
const SLOP = 10;

/**
 * Rows marked `.swipe` can be dragged to the right to uncover the buttons
 * behind them. Only one row is open at a time; touching anything else shuts it.
 */
export function onRowSwipe(root) {
  let drag = null;
  let openRow = null;
  let swallowClickUntil = 0;
  const front = (row) => row.querySelector(".entry");

  const settle = (row, open) => {
    const el = front(row);
    if (!el) return;
    el.style.transition = "";
    el.style.transform = open ? `translateX(${REVEAL}px)` : "";
    row.classList.toggle("is-open", open);
    if (open) {
      row.classList.add("is-active");
      openRow = row;
    } else {
      if (openRow === row) openRow = null;
      setTimeout(() => {
        if (!row.classList.contains("is-open")) row.classList.remove("is-active");
      }, 260);
    }
  };
  const closeOpen = () => {
    if (openRow?.isConnected) settle(openRow, false);
    openRow = null;
  };

  root.addEventListener("touchstart", (event) => {
    drag = null;
    const row = event.target.closest?.(".swipe");
    if (openRow && openRow !== row) closeOpen();
    if (!row || event.touches.length !== 1 || event.target.closest(".swipe__actions")) return;
    const t = event.touches[0];
    drag = { row, x: t.clientX, y: t.clientY, base: row === openRow ? REVEAL : 0, active: false, offset: 0 };
  }, { passive: true });

  root.addEventListener("touchmove", (event) => {
    if (!drag) return;
    const t = event.touches[0];
    const dx = t.clientX - drag.x;
    const dy = t.clientY - drag.y;
    if (!drag.active) {
      const sideways = Math.abs(dx) > SLOP && Math.abs(dx) > Math.abs(dy) * 1.5;
      if (sideways && (dx > 0 || drag.base > 0)) drag.active = true;
      else if (Math.abs(dy) > SLOP || Math.abs(dx) > SLOP) drag = null;
      if (!drag?.active) return;
      drag.row.classList.add("is-active");
      front(drag.row).style.transition = "none";
    }
    if (event.cancelable) event.preventDefault();
    const raw = drag.base + dx;
    // Past the buttons the row keeps following, but only a little.
    drag.offset = raw <= REVEAL ? Math.max(0, raw) : REVEAL + (raw - REVEAL) * 0.25;
    front(drag.row).style.transform = `translateX(${drag.offset}px)`;
  }, { passive: false });

  const finish = () => {
    if (!drag) return;
    const done = drag;
    drag = null;
    if (!done.active) return;
    swallowClickUntil = performance.now() + 400;
    settle(done.row, done.offset > REVEAL / 2);
  };
  root.addEventListener("touchend", finish, { passive: true });
  root.addEventListener("touchcancel", finish, { passive: true });

  root.addEventListener("click", (event) => {
    const swallow = () => {
      event.stopPropagation();
      event.preventDefault();
    };
    if (performance.now() < swallowClickUntil) swallow();
    else if (openRow && !event.target.closest(".swipe__actions")) {
      // A tap on an open row, or anywhere else, only shuts it.
      if (openRow.contains(event.target)) swallow();
      closeOpen();
    }
  }, true);

  return { close: closeOpen };
}

const HOLD_MS = 480;

/** Calls onHold(el) when a finger rests on an element marked `data-hold`. */
export function onHold(root, onHoldEl) {
  let timer = null;
  let start = null;
  let swallowClickUntil = 0;
  const cancel = () => {
    clearTimeout(timer);
    timer = null;
    start = null;
  };
  root.addEventListener("touchstart", (event) => {
    cancel();
    const el = event.target.closest?.("[data-hold]");
    if (!el || event.touches.length !== 1) return;
    const t = event.touches[0];
    start = { x: t.clientX, y: t.clientY };
    timer = setTimeout(() => {
      timer = null;
      start = null;
      swallowClickUntil = performance.now() + 1200;
      onHoldEl(el);
    }, HOLD_MS);
  }, { passive: true });
  root.addEventListener("touchmove", (event) => {
    if (!start) return;
    const t = event.touches[0];
    if (Math.abs(t.clientX - start.x) > SLOP || Math.abs(t.clientY - start.y) > SLOP) cancel();
  }, { passive: true });
  root.addEventListener("touchend", cancel, { passive: true });
  root.addEventListener("touchcancel", cancel, { passive: true });
  root.addEventListener("contextmenu", (event) => {
    if (event.target.closest?.("[data-hold]")) event.preventDefault();
  });
  root.addEventListener("click", (event) => {
    if (performance.now() < swallowClickUntil) {
      swallowClickUntil = 0;
      event.stopPropagation();
      event.preventDefault();
    }
  }, true);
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

const span = (touches) => Math.hypot(touches[0].clientX - touches[1].clientX, touches[0].clientY - touches[1].clientY);

/**
 * Two fingers moving together or apart on `root`. While they move, onMove(ratio)
 * gets the current distance over the starting one (below 1: pinched together);
 * onEnd(ratio, point) gets the last ratio and the midpoint between the fingers.
 */
export function onPinch(root, { canPinch, onMove, onEnd }) {
  let pinch = null;
  root.addEventListener("touchstart", (event) => {
    if (event.touches.length !== 2 || !canPinch()) {
      if (event.touches.length > 2) pinch = null;
      return;
    }
    const [a, b] = event.touches;
    pinch = { start: Math.max(1, span(event.touches)), ratio: 1, point: { x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2 } };
  }, { passive: true });
  root.addEventListener("touchmove", (event) => {
    if (!pinch || event.touches.length !== 2) return;
    if (event.cancelable) event.preventDefault();
    pinch.ratio = span(event.touches) / pinch.start;
    onMove(pinch.ratio);
  }, { passive: false });
  const finish = () => {
    if (!pinch) return;
    const done = pinch;
    pinch = null;
    onEnd(done.ratio, done.point);
  };
  root.addEventListener("touchend", finish, { passive: true });
  root.addEventListener("touchcancel", finish, { passive: true });
  // Safari's own pinch would zoom the whole page instead.
  for (const type of ["gesturestart", "gesturechange"]) {
    root.addEventListener(type, (event) => event.preventDefault());
  }
}
