// Entry point: wires the store, the four screens, the tab bar and the "+" button.

import { openEntrySheet } from "./sheets/entry.js";
import { canUndo, getState, hasData, load, subscribe, undo } from "./store.js";
import { getSyncInfo, initSync, onSyncChange } from "./sync/engine.js";
import { applyDynamicStyles, toast } from "./ui/dom.js";
import { onHold, onPinch, onRowSwipe } from "./ui/gestures.js";
import { bump, capture, motionOff, playEntrance, settle, EASE } from "./ui/motion.js";
import { currentMonthKey, getUI, initNav, setUI } from "./ui/nav.js";
import { closeAllSheets, refreshSheet, isSheetOpen } from "./ui/sheet.js";
import { initTabbar } from "./ui/tabbar.js";
import { initTopbar } from "./ui/topbar.js";
import * as accountView from "./views/account.js";
import * as activityView from "./views/activity.js";
import * as fixedView from "./views/fixed.js";
import * as monthView from "./views/month.js";
import * as settingsView from "./views/settings.js";
import * as welcomeView from "./views/welcome.js";
import * as yearView from "./views/year.js";

const VIEWS = { month: monthView, year: yearView, fixed: fixedView, settings: settingsView, account: accountView, activity: activityView };

/** The screen on show: a tab, or a screen opened from the Month tab (the tab bar still says Month). */
function screenOf(ui) {
  return ui.tab === "month" && ui.sub && !ui.monthsOverview ? ui.sub.kind : ui.tab;
}

const viewEl = document.getElementById("view");
const tabbarEl = document.getElementById("tabbar");
const tabbar = initTabbar(tabbarEl);
const topbar = initTopbar(document.getElementById("topbar"));
const syncbarEl = document.getElementById("syncbar");
let paintedTab = null;
let paintedPlace = null;
let paintedOverview = false;
let monthScroll = 0; // where the Month screen was, to return there from a screen opened out of it

const tileOf = (key) => viewEl.querySelector(`.year-tile[data-id="${key}"]`);

/** Where a month's tile sits, as a transform origin for the screen. */
function originOf(tile) {
  if (!tile) return "50% 30%";
  const box = tile.getBoundingClientRect();
  const frame = viewEl.getBoundingClientRect();
  return `${box.left + box.width / 2 - frame.left}px ${box.top + box.height / 2 - frame.top}px`;
}

/** Zooms between one month and its year, towards or out of that month's tile, as a calendar does. */
function playZoom(toOverview, origin) {
  viewEl.classList.remove("view--next", "view--prev");
  viewEl.classList.add("view--still");
  if (motionOff()) return;
  viewEl.style.transformOrigin = toOverview ? originOf(tileOf(getUI().monthKey)) : origin;
  const from = toOverview ? "scale(2.4)" : "scale(0.32)";
  const run = viewEl.animate([{ transform: from, opacity: 0 }, { transform: "scale(1)", opacity: 1 }], { duration: 420, easing: EASE });
  const done = () => {
    viewEl.style.transformOrigin = "";
  };
  run.onfinish = done;
  run.oncancel = done;
}

// Where in time each screen is, so moving to another month or year can slide the right way.
const PLACE = { month: (ui) => (ui.monthsOverview ? `all-${ui.monthKey.slice(0, 4)}` : ui.monthKey), year: (ui) => ui.year, fixed: (ui) => ui.fixedYear };
const SUB_SCREENS = ["account", "activity"];

/** Shows the state of sync beside the page title and as a line at the very top. */
function paintSync() {
  const info = getSyncInfo();
  const phase = !info.connected ? "" : info.phase === "idle" ? (info.pending ? "pending" : "") : info.phase;
  for (const dot of viewEl.querySelectorAll("[data-sync-dot]")) dot.dataset.phase = phase;
  syncbarEl.hidden = phase !== "syncing";
}

function activeView() {
  return hasData() ? VIEWS[screenOf(getUI())] ?? monthView : welcomeView;
}

function render() {
  const ready = hasData();
  const tab = ready ? getUI().tab : "welcome";
  const screen = ready ? screenOf(getUI()) : "welcome";
  tabbarEl.hidden = !ready;
  const place = ready ? PLACE[screen]?.(getUI()) ?? null : null;
  const entering = screen !== paintedTab;
  const opening = entering && SUB_SCREENS.includes(screen) && paintedTab === "month";
  const returning = entering && screen === "month" && SUB_SCREENS.includes(paintedTab);
  if (opening) monthScroll = window.scrollY;
  const moved = !entering && place !== paintedPlace && paintedPlace !== null;
  const overview = ready && screen === "month" && getUI().monthsOverview;
  const zoomed = !entering && overview !== paintedOverview;
  const zoomOrigin = zoomed && !overview ? originOf(tileOf(getUI().monthKey)) : "";
  const before = capture(viewEl, getState());
  viewEl.innerHTML = activeView().render();
  applyDynamicStyles(viewEl);
  // Replay an entrance only when the screen changes, zooms, or slides to another month or year.
  if (zoomed) {
    playZoom(overview, zoomOrigin);
    window.scrollTo(0, 0);
  } else playEntrance(viewEl, opening ? "next" : returning ? "prev" : entering ? "in" : moved ? (place > paintedPlace ? "next" : "prev") : null);
  if (opening || (entering && SUB_SCREENS.includes(screen))) window.scrollTo(0, 0);
  else if (returning) window.scrollTo(0, monthScroll);
  settle(viewEl, before, { entering: entering || moved });
  paintedTab = screen;
  paintedPlace = place;
  paintedOverview = overview;
  tabbar.setActive(ready ? tab : null);
  topbar.update(viewEl);
  paintSync();
  for (const button of viewEl.querySelectorAll(".undo-btn")) button.hidden = !canUndo();
  for (const button of tabbarEl.querySelectorAll("[data-tab]")) {
    const on = button.dataset.tab === tab;
    button.classList.toggle("is-active", on);
    if (on) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  }
}

function onStateChange() {
  if (!hasData()) closeAllSheets();
  render();
  if (isSheetOpen()) refreshSheet();
}

function runViewAction(target, event) {
  if (target.dataset.action === "undo") {
    if (undo()) toast("Undone");
    return;
  }
  const handler = activeView().actions?.[target.dataset.action];
  if (handler) handler(target, event);
}

viewEl.addEventListener("click", (event) => {
  const target = event.target.closest("[data-action]");
  if (target && !target.disabled) runViewAction(target, event);
});

// A screen with its own fields (the search box of Activity) hears about typing here.
viewEl.addEventListener("input", (event) => activeView().onInput?.(event.target, event));

// Table rows act as buttons: make them work from the keyboard too.
viewEl.addEventListener("keydown", (event) => {
  if (event.key !== "Enter" && event.key !== " ") return;
  const target = event.target.closest("tr[data-action]");
  if (!target) return;
  event.preventDefault();
  runViewAction(target, event);
});

tabbarEl.addEventListener("click", (event) => {
  const tabButton = event.target.closest("[data-tab]");
  if (tabButton) {
    if (tabButton.dataset.tab === "month" && getUI().tab === "month" && getUI().sub && !getUI().monthsOverview) {
      setUI({ sub: null }); // the Month tab leads back from a screen opened out of it
    } else if (tabButton.dataset.tab === "month" && getUI().tab === "month" && getUI().monthsOverview) {
      setUI({ monthsOverview: false });
    } else if (tabButton.dataset.tab !== getUI().tab) {
      setUI({ tab: tabButton.dataset.tab, sub: null }); // a screen opened out of Month does not outlive leaving the tab
      window.scrollTo(0, 0);
      tabbar.expand();
    }
    bump(tabButton.querySelector(".icon"));
    return;
  }
  if (event.target.closest("[data-action='add']")) {
    const ui = getUI();
    const key = ui.tab === "month" ? ui.monthKey : currentMonthKey();
    // From an account's own screen, a new entry starts on that account.
    const prefill = screenOf(ui) === "account" ? { accountId: ui.sub.id } : null;
    openEntrySheet({ type: ui.tab === "fixed" ? "fixed" : "expense", date: monthView.defaultDateFor(key), prefill });
  }
});

// Two fingers on the Month screen: together for the whole year, apart to go back into a month.
const PINCH_OUT = 0.82;
const PINCH_IN = 1.18;
onPinch(viewEl, {
  canPinch: () => hasData() && screenOf(getUI()) === "month" && !isSheetOpen(),
  onMove: (ratio) => {
    if (motionOff()) return;
    const scale = Math.max(0.72, Math.min(1.22, ratio));
    viewEl.style.transform = `scale(${scale.toFixed(3)})`;
  },
  onEnd: (ratio, point) => {
    const scale = Math.max(0.72, Math.min(1.22, ratio));
    viewEl.style.transform = "";
    const ui = getUI();
    if (!ui.monthsOverview && ratio < PINCH_OUT) {
      setUI({ monthsOverview: true });
      return;
    }
    if (ui.monthsOverview && ratio > PINCH_IN) {
      const tile = document.elementFromPoint(point.x, point.y)?.closest?.(".year-tile");
      setUI({ monthsOverview: false, monthKey: tile?.dataset.id ?? ui.monthKey, expanded: [] });
      return;
    }
    if (!motionOff() && scale !== 1) viewEl.animate([{ transform: `scale(${scale})` }, { transform: "scale(1)" }], { duration: 240, easing: EASE });
  },
});

onRowSwipe(viewEl);
onHold(viewEl, (el) => {
  if (!isSheetOpen()) activeView().holds?.[el.dataset.hold]?.(el);
});

// iOS only shows :active press states once a touch listener exists.
document.addEventListener("touchstart", () => {}, { passive: true });

load();
initNav(render);
subscribe(onStateChange);
render();
// Sync status shows on the Settings screen only; repaint it when it changes.
onSyncChange(() => {
  if (hasData() && getUI().tab === "settings" && !isSheetOpen()) render();
  else paintSync();
  // The sync sheet shows live status too.
  if (settingsView.showsSyncStatus()) refreshSheet();
});
initSync();

if ("serviceWorker" in navigator && location.protocol === "https:") {
  // A Home Screen app is resumed far more often than it is loaded, so look for
  // a new release whenever it comes back, and switch to it once it is ready.
  const hadWorker = Boolean(navigator.serviceWorker.controller);
  let reloadWaiting = false;
  const reloadWhenIdle = () => {
    if (isSheetOpen()) reloadWaiting = true;
    else location.reload();
  };
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (hadWorker) reloadWhenIdle();
  });
  navigator.serviceWorker.register("sw.js").then((registration) => {
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState !== "visible") return;
      if (reloadWaiting) reloadWhenIdle();
      else registration.update().catch(() => {});
    });
  }).catch((error) => console.warn("Offline support unavailable", error));
}
