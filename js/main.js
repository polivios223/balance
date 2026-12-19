// Entry point: wires the store, the four screens, the tab bar and the "+" button.

import { openEntrySheet } from "./sheets/entry.js";
import { getState, hasData, load, subscribe } from "./store.js";
import { getSyncInfo, initSync, onSyncChange } from "./sync/engine.js";
import { applyDynamicStyles } from "./ui/dom.js";
import { onHold, onRowSwipe } from "./ui/gestures.js";
import { bump, capture, playEntrance, settle } from "./ui/motion.js";
import { currentMonthKey, getUI, initNav, setUI } from "./ui/nav.js";
import { closeAllSheets, refreshSheet, isSheetOpen } from "./ui/sheet.js";
import { initTabbar } from "./ui/tabbar.js";
import { initTopbar } from "./ui/topbar.js";
import * as fixedView from "./views/fixed.js";
import * as monthView from "./views/month.js";
import * as settingsView from "./views/settings.js";
import * as welcomeView from "./views/welcome.js";
import * as yearView from "./views/year.js";

const VIEWS = { month: monthView, year: yearView, fixed: fixedView, settings: settingsView };

const viewEl = document.getElementById("view");
const tabbarEl = document.getElementById("tabbar");
const tabbar = initTabbar(tabbarEl);
const topbar = initTopbar(document.getElementById("topbar"));
const syncbarEl = document.getElementById("syncbar");
let paintedTab = null;
let paintedPlace = null;

// Where in time each screen is, so moving to another month or year can slide the right way.
const PLACE = { month: (ui) => ui.monthKey, year: (ui) => ui.year, fixed: (ui) => ui.fixedYear };

/** Shows the state of sync beside the page title and as a line at the very top. */
function paintSync() {
  const info = getSyncInfo();
  const phase = !info.connected ? "" : info.phase === "idle" ? (info.pending ? "pending" : "") : info.phase;
  for (const dot of viewEl.querySelectorAll("[data-sync-dot]")) dot.dataset.phase = phase;
  syncbarEl.hidden = phase !== "syncing";
}

function activeView() {
  return hasData() ? VIEWS[getUI().tab] ?? monthView : welcomeView;
}

function render() {
  const ready = hasData();
  const tab = ready ? getUI().tab : "welcome";
  tabbarEl.hidden = !ready;
  const place = ready ? PLACE[tab]?.(getUI()) ?? null : null;
  const entering = tab !== paintedTab;
  const moved = !entering && place !== paintedPlace && paintedPlace !== null;
  const before = capture(viewEl, getState());
  viewEl.innerHTML = activeView().render();
  applyDynamicStyles(viewEl);
  // Replay an entrance only when the screen changes, or slides to another month or year.
  playEntrance(viewEl, entering ? "in" : moved ? (place > paintedPlace ? "next" : "prev") : null);
  settle(viewEl, before, { entering: entering || moved });
  paintedTab = tab;
  paintedPlace = place;
  tabbar.setActive(ready ? tab : null);
  topbar.update(viewEl);
  paintSync();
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
  const handler = activeView().actions?.[target.dataset.action];
  if (handler) handler(target, event);
}

viewEl.addEventListener("click", (event) => {
  const target = event.target.closest("[data-action]");
  if (target && !target.disabled) runViewAction(target, event);
});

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
    if (tabButton.dataset.tab !== getUI().tab) {
      setUI({ tab: tabButton.dataset.tab });
      window.scrollTo(0, 0);
      tabbar.expand();
    }
    bump(tabButton.querySelector(".icon"));
    return;
  }
  if (event.target.closest("[data-action='add']")) {
    const ui = getUI();
    const key = ui.tab === "month" ? ui.monthKey : currentMonthKey();
    openEntrySheet({ type: ui.tab === "fixed" ? "fixed" : "expense", date: monthView.defaultDateFor(key) });
  }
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
