// The Month screen: the note the user used to keep by hand, calculated.

import { icon } from "../icons.js";
import { monthSummary, yearSummary } from "../calc.js";
import { addMonths, formatMoney, formatNumber, formatWholeEuros, lastDayOf, monthLabel, monthName, shortMonth, todayISO, toInputText, yearOf } from "../format.js";
import { addCounter, addEntry, removeCounter, removeEntry, setCounterCount, updateCounter } from "../model.js";
import { openEntrySheet } from "../sheets/entry.js";
import { openItemEditor } from "../sheets/item-editor.js";
import { openCheckSheet } from "../sheets/check-sheet.js";
import { openCategoriesSheet, openMonthPicker, openOpeningSheet } from "../sheets/month-sheets.js";
import { dispatch, getState } from "../store.js";
import { esc, euro, pct, toast } from "../ui/dom.js";
import { currentMonthKey, getUI, setUI, toggleExpanded } from "../ui/nav.js";
import { badge, card, emptyRow, emptyState, entryRow, money, switcher } from "../ui/parts.js";
import { menuSheet } from "../ui/sheet.js";
import { flashSaved } from "../ui/tabbar.js";

/** A sensible date for a new entry in the month being viewed. */
export function defaultDateFor(key) {
  const today = todayISO();
  const current = currentMonthKey();
  if (key === current) return today;
  return key < current ? lastDayOf(key) : `${key}-01`;
}

function hero(m) {
  return `
    <section class="hero hero--center${m.remaining < 0 ? " hero--low" : m.remaining > 0 ? " hero--ok" : ""}">
      <span class="hero__label">Remaining</span>
      <span class="hero__value" data-top="Remaining" data-count-key="month-remaining" data-count="${m.remaining}">${euro(formatMoney(m.remaining))}</span>
      <dl class="hero__pills">
        <div class="hero-pill tint-c1">
          <span class="hero-pill__icon">${icon("wallet", { size: 20 })}</span>
          <span class="hero-pill__text"><dt>Opening</dt><dd class="num" data-count-key="month-opening" data-count="${m.opening.total}">${formatMoney(m.opening.total)}</dd></span>
        </div>
        <div class="hero-pill tint-c2">
          <span class="hero-pill__icon">${icon("receipt", { size: 20 })}</span>
          <span class="hero-pill__text"><dt>Expenses</dt><dd class="num" data-count-key="month-spent" data-count="${m.spent}">${formatMoney(m.spent)}</dd></span>
        </div>
      </dl>
    </section>`;
}

function openingNotice(m) {
  if (m.opening.source === "manual") return "";
  const carried = m.opening.source === "carried";
  const title = carried ? "Check your opening balances" : "Set your opening balances";
  const text = carried
    ? `Carried over from ${monthName(addMonths(m.key, -1))}${m.salary > 0 ? `, plus your salary of ${formatMoney(m.salary)}` : ""}.`
    : `What was in your accounts at the start of ${monthName(m.key)}.`;
  return `
    <button class="notice" data-action="edit-opening">
      ${badge("wallet", "c1")}
      <span class="notice__text"><strong>${title}</strong>${esc(text)}</span>
      <span class="notice__cta">${icon("chevron-right", { size: 18 })}</span>
    </button>`;
}

function accountsCard(m, open) {
  const visible = m.accounts.filter((a) => !a.account.archived || a.closing !== 0 || a.delta !== 0);
  const rows = visible.map((a) => `
    <div class="row" data-hold="account" data-id="${esc(a.account.id)}">
      ${badge(a.account.icon, a.account.color)}
      <span class="row__name">${esc(a.account.name)}</span>
      <span class="row__end">
        ${money(a.closing, { cls: "row__value" })}
        <span class="row__delta">Opening ${money(a.opening)}</span>
      </span>
    </div>`).join("");
  const unassigned = m.unassigned !== 0
    ? `<div class="row">
         ${badge("circle-help", "c1")}
         <span class="row__name">Not assigned to an account<span class="row__hint">Imported monthly totals</span></span>
         <span class="row__end">${money(m.unassigned, { signed: true, cls: "row__value" })}</span>
       </div>`
    : "";
  const held = visible.reduce((total, a) => total + a.closing, 0) + m.unassigned;
  const total = `
    <button class="card__total${open ? " is-open" : ""}" data-action="toggle-accounts" aria-expanded="${open}">
      <span>In all accounts</span>
      <span class="card__total-end">${money(held)}<span class="cat__chev">${icon("chevron-down", { size: 18 })}</span></span>
    </button>`;
  if (!open) return card({ title: "Accounts", cls: "card--folded", body: total });
  return card({
    title: "Accounts",
    aside: `<button class="link-btn" data-action="edit-opening">Opening</button>`,
    body: `
      ${total}
      <div class="rows">${rows}${unassigned}</div>
      <button class="link-btn link-btn--row" data-action="check-balances">${icon("circle-check", { size: 16 })}<span>Check against my real balances</span></button>`,
  });
}

function categoryRow(state, row, total, ui) {
  const count = row.entries.length;
  // "Detailed" opens only the categories that have payments, so empty ones stay quiet.
  const open = (ui.detailed && count > 0) || ui.expanded.includes(row.category.id);
  const payments = open
    ? `<div class="entries">${count
      ? row.entries.map((e) => entryRow(state, e, { swipe: true })).join("")
      : `<p class="empty empty--inline">No payments yet.</p>`}</div>`
    : "";
  return `
    <div class="cat${open ? " is-open" : ""} tint-${row.category.color}">
      <button class="cat__head" data-action="toggle-category" data-hold="category" data-id="${esc(row.category.id)}" aria-expanded="${open}">
        ${badge(row.category.icon, row.category.color)}
        <span class="cat__text">
          <span class="cat__name">${esc(row.category.name)}</span>
          <span class="bar"><span class="bar__fill" data-w="${pct(row.total, total).toFixed(1)}"></span></span>
        </span>
        <span class="cat__end">
          ${money(row.total, { cls: row.total === 0 ? "faint" : "row__value" })}
          <span class="cat__count">${count ? `${count} ${count === 1 ? "payment" : "payments"}` : "—"}</span>
        </span>
        <span class="cat__chev">${icon("chevron-down", { size: 16 })}</span>
      </button>
      ${payments}
    </div>`;
}

function expensesCard(state, m, ui) {
  const open = ui.expensesOpen;
  const total = `
    <button class="card__total${open ? " is-open" : ""}" data-action="toggle-expenses" aria-expanded="${open}">
      <span>Total so far</span>
      <span class="card__total-end">${money(m.variable)}<span class="cat__chev">${icon("chevron-down", { size: 18 })}</span></span>
    </button>`;
  if (!open) return card({ title: "Expenses", cls: "card--folded", body: total });
  const rows = m.byCategory.map((row) => categoryRow(state, row, m.variable, ui)).join("");
  const toggle = `
    <button class="switch${ui.detailed ? " is-on" : ""}" data-action="toggle-detailed" role="switch" aria-checked="${ui.detailed}">
      <span class="switch__label">Detailed</span><span class="switch__track"><span class="switch__thumb"></span></span>
    </button>`;
  return card({
    title: "Expenses",
    aside: toggle,
    body: `
      ${total}
      <div class="cats">${rows || emptyRow("This month has no categories yet.")}</div>
      <button class="link-btn link-btn--row" data-action="edit-categories">${icon("sliders-horizontal", { size: 16 })}<span>Edit this month's categories</span></button>`,
  });
}

function countersCard(m) {
  const rows = m.counters.map((c) => `
    <div class="counter">
      <div class="counter__top">
        ${badge(c.icon, c.color)}
        <button class="counter__name" data-action="edit-counter" data-id="${esc(c.id)}" aria-label="Edit ${esc(c.name)}">
          <span>${esc(c.name)}</span>
          <span class="row__hint num">${formatNumber(c.unit)} € × ${c.count} = ${formatMoney(c.total)}</span>
        </button>
        <span class="stepper">
          <button class="stepper__btn" data-action="counter-minus" data-id="${esc(c.id)}" aria-label="One less" ${c.count === 0 ? "disabled" : ""}>${icon("minus", { size: 18 })}</button>
          <span class="stepper__count num" aria-live="polite">${c.count}</span>
          <button class="stepper__btn" data-action="counter-plus" data-id="${esc(c.id)}" aria-label="One more">${icon("plus", { size: 18 })}</button>
        </span>
      </div>
      ${c.count > 0 ? `<button class="counter__book" data-action="book-counter" data-id="${esc(c.id)}"><span>Add to expenses</span><span class="num">${formatMoney(c.total)}</span></button>` : ""}
    </div>`).join("");
  return card({
    title: "Counters",
    cls: "card--quiet",
    body: `
      ${rows || emptyState({ iconName: "car", color: "c1", title: "No counters yet", text: "Count things you pay for later in one go, such as tolls." })}
      <button class="link-btn link-btn--row" data-action="add-counter">${icon("plus", { size: 16 })}<span>Add counter</span></button>`,
  });
}

function incomeCard(state, m, ui) {
  const rows = m.bySource.map((row) => {
    const open = ui.detailed || ui.expanded.includes(row.source.id);
    return `
      <div class="cat${open ? " is-open" : ""} tint-${row.source.color}">
        <button class="cat__head" data-action="toggle-category" data-id="${esc(row.source.id)}" aria-expanded="${open}">
          ${badge(row.source.icon, row.source.color)}
          <span class="cat__text"><span class="cat__name">${esc(row.source.name)}</span></span>
          <span class="cat__end">${money(row.total, { cls: "row__value" })}</span>
          <span class="cat__chev">${icon("chevron-down", { size: 16 })}</span>
        </button>
        ${open ? `<div class="entries">${row.entries.map((e) => entryRow(state, e, { sign: "+", swipe: true })).join("")}</div>` : ""}
      </div>`;
  }).join("");
  return card({
    title: "Other income",
    cls: "card--quiet",
    aside: m.otherIncome > 0 ? money(m.otherIncome, { signed: true, cls: "card__figure" }) : "",
    body: `<div class="cats">${rows || emptyState({ iconName: "coins", color: "c3", title: "Only your salary so far", text: "Extra income you add raises the remaining amount." })}</div>`,
  });
}

/** The Month screen zoomed out: all twelve months of the year, each with what was left and what was spent. */
function overview(state, ui) {
  const year = yearOf(ui.monthKey);
  const current = currentMonthKey();
  const tiles = yearSummary(state, year, current).months.map((m) => {
    const cls = `${m.key === ui.monthKey ? " is-selected" : ""}${m.key === current ? " is-today" : ""}${m.active ? "" : " is-empty"}`;
    const figures = m.active
      ? `<span class="year-tile__value num${m.remaining < 0 ? " neg" : ""}">${formatWholeEuros(m.remaining)}</span>
         <span class="year-tile__sub num">−${formatWholeEuros(m.spent)}</span>`
      : `<span class="year-tile__value faint">—</span><span class="year-tile__sub">&nbsp;</span>`;
    return `
      <button class="year-tile${cls}" data-action="open-month" data-id="${m.key}" aria-label="${esc(monthLabel(m.key))}">
        <span class="year-tile__name">${esc(shortMonth(m.key))}</span>
        ${figures}
      </button>`;
  }).join("");
  return `
    ${switcher({ label: String(year), sub: "Left and spent each month", prevAction: "prev-overview-year", nextAction: "next-overview-year" })}
    <div class="year-grid">${tiles}</div>
    <p class="footnote">Tap a month, or spread two fingers, to open it.</p>`;
}

export function render() {
  const state = getState();
  const ui = getUI();
  if (ui.monthsOverview) return overview(state, ui);
  const m = monthSummary(state, ui.monthKey);
  const isCurrent = ui.monthKey === currentMonthKey();
  return `
    ${switcher({
      label: monthName(ui.monthKey),
      dim: String(yearOf(ui.monthKey)),
      sub: isCurrent ? "" : "Back to this month",
      subAction: "this-month",
      titleAction: "pick-month",
      prevAction: "prev-month",
      nextAction: "next-month",
    })}
    ${hero(m)}
    ${openingNotice(m)}
    ${m.spent === 0 && m.otherIncome === 0 && m.byCategory.every((row) => row.entries.length === 0)
      ? card({ body: emptyState({ iconName: "receipt", color: "c2", title: `Nothing spent in ${monthName(ui.monthKey)} yet`, text: "Tap + below to add your first expense." }) })
      : ""}
    ${expensesCard(state, m, ui)}
    ${accountsCard(m, ui.accountsOpen)}
    ${countersCard(m)}
    ${incomeCard(state, m, ui)}`;
}

function run(change) {
  const result = dispatch(change);
  if (!result.ok) toast(result.message, { tone: "error" });
}

function findCounter(id) {
  const key = getUI().monthKey;
  return getState().months[key]?.counters?.find((c) => c.id === id) ?? null;
}

function editCounter(counter) {
  const key = getUI().monthKey;
  openItemEditor({
    noun: "counter",
    item: counter && { ...counter, annual: counter.unit },
    withAnnual: true,
    amountLabel: "Price of one (€)",
    amountError: "Enter the price of one, for example 2,55.",
    defaults: { icon: "car", color: "c1" },
    save: (values) => (state) => {
      const input = { name: values.name, icon: values.icon, color: values.color, unit: values.annual };
      return counter ? updateCounter(state, key, counter.id, input) : addCounter(state, key, input);
    },
    remove: counter && {
      label: "Remove",
      confirmBody: "The counter and its current tally will be removed from this month. Expenses already added stay.",
      run: (state) => removeCounter(state, key, counter.id),
      doneMessage: "Counter removed",
    },
  });
}

/** Turns a tally into one expense, then starts the count again from zero. */
function bookCounter(counter) {
  const key = getUI().monthKey;
  const total = counter.unit * counter.count;
  openEntrySheet({
    type: "expense",
    date: defaultDateFor(key),
    prefill: {
      amountText: toInputText(total),
      note: `${counter.name} ${formatNumber(counter.unit)} × ${counter.count}`,
    },
    onSaved: () => run((state) => setCounterCount(state, key, counter.id, 0)),
  });
}

const bump = (id, delta) => {
  const counter = findCounter(id);
  if (counter) run((state) => setCounterCount(state, getUI().monthKey, id, counter.count + delta));
};

const findEntry = (id) => getState().entries.find((e) => e.id === id) ?? null;

/** Removes a payment straight away; the message that follows can bring it back. */
function deleteEntry(id) {
  const before = getState();
  if (!findEntry(id)) return;
  const result = dispatch((state) => removeEntry(state, id));
  if (!result.ok) {
    toast(result.message, { tone: "error" });
    return;
  }
  toast("Deleted", { action: { label: "Undo", run: () => run(() => before) } });
}

/** Logs the same payment once more, dated for the month on screen. */
function copyEntry(id) {
  const entry = findEntry(id);
  if (!entry) return;
  const before = getState();
  const { id: _old, ...fields } = entry;
  const result = dispatch((state) => addEntry(state, { ...fields, date: defaultDateFor(getUI().monthKey) }));
  if (!result.ok) {
    toast(result.message, { tone: "error" });
    return;
  }
  flashSaved();
  toast("Added again", { action: { label: "Undo", run: () => run(() => before) } });
}

/** Menus that open when a row is held down. */
export const holds = {
  category: (el) => {
    const key = getUI().monthKey;
    const category = getState().months[key]?.categories?.find((c) => c.id === el.dataset.id);
    if (!category) return;
    menuSheet({
      title: category.name,
      items: [
        { label: `Add an expense in ${category.name}`, iconName: "plus", run: () => openEntrySheet({ type: "expense", date: defaultDateFor(key), prefill: { categoryId: category.id } }) },
        { label: "Edit this month's categories", iconName: "sliders-horizontal", run: () => openCategoriesSheet(key) },
      ],
    });
  },
  account: (el) => {
    const key = getUI().monthKey;
    const account = getState().accounts.find((a) => a.id === el.dataset.id);
    if (!account) return;
    menuSheet({
      title: account.name,
      items: [
        { label: `Add an expense from ${account.name}`, iconName: "plus", run: () => openEntrySheet({ type: "expense", date: defaultDateFor(key), prefill: { accountId: account.id } }) },
        { label: `Move money out of ${account.name}`, iconName: "repeat", run: () => openEntrySheet({ type: "transfer", date: defaultDateFor(key), prefill: { accountId: account.id } }) },
        { label: "Check against my real balances", iconName: "circle-check", run: () => openCheckSheet(key, defaultDateFor(key)) },
      ],
    });
  },
};

export const actions = {
  "open-month": (el) => setUI({ monthKey: el.dataset.id, monthsOverview: false, expanded: [] }),
  "prev-overview-year": () => setUI({ monthKey: addMonths(getUI().monthKey, -12) }),
  "next-overview-year": () => setUI({ monthKey: addMonths(getUI().monthKey, 12) }),
  "pick-month": () => openMonthPicker(getUI().monthKey, (monthKey) => setUI({ monthKey, expanded: [] })),
  "delete-entry": (el) => deleteEntry(el.dataset.id),
  "copy-entry": (el) => copyEntry(el.dataset.id),
  "prev-month": () => setUI({ monthKey: addMonths(getUI().monthKey, -1), expanded: [] }),
  "next-month": () => setUI({ monthKey: addMonths(getUI().monthKey, 1), expanded: [] }),
  "this-month": () => setUI({ monthKey: currentMonthKey(), expanded: [] }),
  "toggle-detailed": () => setUI({ detailed: !getUI().detailed, expanded: [] }),
  "toggle-expenses": () => setUI({ expensesOpen: !getUI().expensesOpen }),
  "toggle-accounts": () => setUI({ accountsOpen: !getUI().accountsOpen }),
  "toggle-category": (el) => toggleExpanded(el.dataset.id),
  "edit-opening": () => openOpeningSheet(getUI().monthKey),
  "edit-categories": () => openCategoriesSheet(getUI().monthKey),
  "add-counter": () => editCounter(null),
  "edit-counter": (el) => {
    const counter = findCounter(el.dataset.id);
    if (counter) editCounter(counter);
  },
  "counter-plus": (el) => bump(el.dataset.id, 1),
  "counter-minus": (el) => bump(el.dataset.id, -1),
  "book-counter": (el) => {
    const counter = findCounter(el.dataset.id);
    if (counter && counter.count > 0) bookCounter(counter);
  },
  "check-balances": () => openCheckSheet(getUI().monthKey, defaultDateFor(getUI().monthKey)),
  "edit-entry": (el) => {
    const entry = getState().entries.find((e) => e.id === el.dataset.id);
    if (entry) openEntrySheet({ entry });
  },
};
