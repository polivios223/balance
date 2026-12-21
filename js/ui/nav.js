// What the user is currently looking at (tab, month, year, what is expanded).
// Kept apart from the saved data; only "detailed" is remembered between visits.

import { monthKeyOf, todayISO, yearOf } from "../format.js";
import { getPref, setPref } from "../store.js";

const today = todayISO();

let ui = {
  tab: "month",
  monthKey: monthKeyOf(today),
  monthsOverview: false, // the Month screen zoomed out to its whole year
  // A screen reached from the Month screen, shown in its place: { kind: "account", id } or { kind: "activity" }.
  sub: null,
  year: yearOf(monthKeyOf(today)),
  fixedYear: yearOf(monthKeyOf(today)),
  detailed: false,
  expensesOpen: false,
  accountsOpen: true,
  expanded: [],
  yearMonthsOpen: false,
  yearCategoriesOpen: false,
};

let onChange = () => {};

export function initNav(rerender) {
  onChange = rerender;
  ui = {
    ...ui,
    detailed: getPref("detailed", false) === true,
    expensesOpen: getPref("expensesOpen", false) === true,
    accountsOpen: getPref("accountsOpen", true) !== false,
    yearMonthsOpen: getPref("yearMonthsOpen", false) === true,
    yearCategoriesOpen: getPref("yearCategoriesOpen", false) === true,
  };
}

export const getUI = () => ui;

export function setUI(patch) {
  ui = { ...ui, ...patch };
  if ("detailed" in patch) setPref("detailed", ui.detailed);
  for (const name of ["expensesOpen", "accountsOpen", "yearMonthsOpen", "yearCategoriesOpen"]) {
    if (name in patch) setPref(name, ui[name]);
  }
  onChange();
}

export function currentMonthKey() {
  return monthKeyOf(todayISO());
}

export function toggleExpanded(id) {
  const expanded = ui.expanded.includes(id) ? ui.expanded.filter((x) => x !== id) : [...ui.expanded, id];
  setUI({ expanded });
}

export function goToMonth(monthKey) {
  setUI({ tab: "month", monthKey, monthsOverview: false, sub: null, expanded: [] });
  window.scrollTo(0, 0);
}
