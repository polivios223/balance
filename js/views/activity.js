// The Activity screen: every entry of a month (or of all months) as one dated list,
// with search and filters. It only reads the saved entries; editing goes through
// the same entry sheet as everywhere else.

import { filterEntries, takePage, TYPE_FILTERS } from "../activity.js";
import { icon } from "../icons.js";
import { monthLabel } from "../format.js";
import { openEntrySheet } from "../sheets/entry.js";
import { getState } from "../store.js";
import { esc } from "../ui/dom.js";
import { ledger } from "../ui/ledger.js";
import { getUI, setUI } from "../ui/nav.js";
import { emptyState, segmented, switcher } from "../ui/parts.js";

const PAGE = 80; // rows drawn at a time, however long the history is

const fresh = () => ({ scope: "month", type: "all", accountId: null, query: "", limit: PAGE });
let filters = fresh();

/** Starts again from "everything in this month". Called when the screen is opened from the Month screen. */
export function resetActivity(start = {}) {
  filters = { ...fresh(), ...start };
}

const isFiltered = () => filters.type !== "all" || filters.accountId !== null || filters.query.trim() !== "";

function matching(state) {
  return filterEntries(state, {
    monthKey: filters.scope === "all" ? null : getUI().monthKey,
    type: filters.type,
    accountId: filters.accountId,
    query: filters.query,
  });
}

function listMarkup(state) {
  const entries = matching(state);
  const where = filters.scope === "all" ? "any month" : monthLabel(getUI().monthKey);
  if (!entries.length) {
    return isFiltered()
      ? `${emptyState({ iconName: "search", color: "c1", title: "Nothing matches", text: `No entry in ${where} fits this search and these filters.` })}
         <button class="btn btn--ghost btn--block" data-action="activity-reset">Clear search and filters</button>`
      : emptyState({ iconName: "receipt", color: "c2", title: `Nothing logged in ${where}`, text: "Entries you add with + appear here." });
  }
  const page = takePage(entries, filters.limit);
  const more = page.hidden
    ? `<button class="btn btn--ghost btn--block" data-action="activity-more">Show more (${page.hidden} left)</button>`
    : "";
  const count = `${entries.length} ${entries.length === 1 ? "entry" : "entries"}`;
  return `<p class="led-count" aria-live="polite">${count}</p>${ledger(state, page.shown)}${more}`;
}

function chips(action, options, value, label) {
  return `<div class="filters" role="group" aria-label="${label}">${options.map((o) => `
    <button class="filter${o.value === value ? " is-selected" : ""}" data-action="${action}" data-id="${esc(o.value)}" aria-pressed="${o.value === value}">${esc(o.label)}</button>`).join("")}</div>`;
}

export function render() {
  const state = getState();
  const key = getUI().monthKey;
  // An account that is gone cannot stay selected; a selected one is always offered, even archived and unused.
  if (filters.accountId && !state.accounts.some((a) => a.id === filters.accountId)) filters = { ...filters, accountId: null };
  const used = new Set(state.entries.flatMap((e) => [e.accountId, e.toAccountId]));
  const accounts = state.accounts.filter((a) => !a.archived || used.has(a.id) || a.id === filters.accountId);
  return `
    ${switcher({ label: "Activity", backAction: "activity-back", backLabel: getUI().sub?.from ? "Back to the account" : `Back to ${monthLabel(key)}` })}
    ${segmented({ action: "activity-scope", label: "Period", value: filters.scope, options: [{ value: "month", label: monthLabel(key) }, { value: "all", label: "All months" }] })}
    <label class="search">
      ${icon("search", { size: 18 })}
      <input class="search__input" type="search" name="activity-query" value="${esc(filters.query)}" placeholder="Search entries" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" enterkeyhint="search" aria-label="Search entries">
    </label>
    ${chips("activity-type", TYPE_FILTERS, filters.type, "Type of entry")}
    ${chips("activity-account", [{ value: "", label: "All accounts" }, ...accounts.map((a) => ({ value: a.id, label: a.name }))], filters.accountId ?? "", "Account")}
    <div id="activity-list" class="led-list">${listMarkup(state)}</div>`;
}

/** Typing in the search box redraws the list only, so the keyboard and the caret stay put. */
export function onInput(el) {
  if (el.name !== "activity-query") return;
  filters = { ...filters, query: el.value, limit: PAGE };
  const list = document.getElementById("activity-list");
  if (list) list.innerHTML = listMarkup(getState());
}

const change = (patch) => {
  filters = { ...filters, ...patch, limit: PAGE };
  setUI({});
};

export const actions = {
  // Back leads to where the screen was opened from: an account's own screen, or the month.
  "activity-back": () => setUI({ sub: getUI().sub?.from ?? null }),
  "activity-scope": (el) => change({ scope: el.dataset.id === "all" ? "all" : "month" }),
  "activity-type": (el) => change({ type: el.dataset.id }),
  "activity-account": (el) => change({ accountId: el.dataset.id || null }),
  "activity-reset": () => change({ type: "all", accountId: null, query: "" }),
  "activity-more": () => {
    filters = { ...filters, limit: filters.limit + PAGE };
    setUI({});
  },
  "edit-entry": (el) => {
    const entry = getState().entries.find((e) => e.id === el.dataset.id);
    if (entry) openEntrySheet({ entry });
  },
};
