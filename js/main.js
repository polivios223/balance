// Entry point: wires the store, the four screens, the tab bar and the "+" button.

import { openEntrySheet } from "./sheets/entry.js";
import { hasData, load, subscribe } from "./store.js";
import { initSync, onSyncChange } from "./sync/engine.js";
import { applyDynamicStyles } from "./ui/dom.js";
import { currentMonthKey, getUI, initNav, setUI } from "./ui/nav.js";
import { closeAllSheets, refreshSheet, isSheetOpen } from "./ui/sheet.js";
import * as fixedView from "./views/fixed.js";
import * as monthView from "./views/month.js";
import * as settingsView from "./views/settings.js";
import * as welcomeView from "./views/welcome.js";
import * as yearView from "./views/year.js";

const VIEWS = { month: monthView, year: yearView, fixed: fixedView, settings: settingsView };

const viewEl = document.getElementById("view");
const tabbarEl = document.getElementById("tabbar");
let paintedTab = null;

function activeView() {
  return hasData() ? VIEWS[getUI().tab] ?? monthView : welcomeView;
}

function render() {
  const ready = hasData();
  const tab = ready ? getUI().tab : "welcome";
  tabbarEl.hidden = !ready;
  viewEl.innerHTML = activeView().render();
  // Replay the entrance animation only when the screen itself changes.
  viewEl.classList.toggle("view--still", tab === paintedTab);
  paintedTab = tab;
  applyDynamicStyles(viewEl);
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
    }
    return;
  }
  if (event.target.closest("[data-action='add']")) {
    const ui = getUI();
    const key = ui.tab === "month" ? ui.monthKey : currentMonthKey();
    openEntrySheet({ type: ui.tab === "fixed" ? "fixed" : "expense", date: monthView.defaultDateFor(key) });
  }
});

load();
initNav(render);
subscribe(onStateChange);
render();
// Sync status shows on the Settings screen only; repaint it when it changes.
onSyncChange(() => {
  if (hasData() && getUI().tab === "settings" && !isSheetOpen()) render();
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
