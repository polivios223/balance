// The Month screen: the note the user used to keep by hand, calculated.

import { icon } from "../icons.js";
import { monthSummary } from "../calc.js";
import { addMonths, formatMoney, formatNumber, lastDayOf, monthName, todayISO, toInputText, yearOf } from "../format.js";
import { addCounter, removeCounter, removeEntry, setCounterCount, updateCounter } from "../model.js";
import { openEntrySheet } from "../sheets/entry.js";
import { openItemEditor } from "../sheets/item-editor.js";
import { openCheckSheet } from "../sheets/check-sheet.js";
import { openCategoriesSheet, openOpeningSheet } from "../sheets/month-sheets.js";
import { dispatch, getState } from "../store.js";
import { esc, pct, toast } from "../ui/dom.js";
import { confirmSheet } from "../ui/sheet.js";
import { currentMonthKey, getUI, setUI, toggleExpanded } from "../ui/nav.js";
import { badge, card, emptyRow, entryRow, money, switcher } from "../ui/parts.js";

/** A sensible date for a new entry in the month being viewed. */
export function defaultDateFor(key) {
  const today = todayISO();
  const current = currentMonthKey();
  if (key === current) return today;
  return key < current ? lastDayOf(key) : `${key}-01`;
}

function hero(m) {
  return `
    <section class="hero hero--center">
      <span class="hero__label">Remaining</span>
      <span class="hero__value">${formatMoney(m.remaining)}</span>
      <dl class="hero__pills">
        <div class="hero-pill tint-c1">
          <span class="hero-pill__icon">${icon("wallet", { size: 20 })}</span>
          <span class="hero-pill__text"><dt>Opening</dt><dd class="num">${formatMoney(m.opening.total)}</dd></span>
        </div>
        <div class="hero-pill tint-c2">
          <span class="hero-pill__icon">${icon("receipt", { size: 20 })}</span>
          <span class="hero-pill__text"><dt>Expenses</dt><dd class="num">${formatMoney(m.spent)}</dd></span>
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

function accountsCard(m) {
  const visible = m.accounts.filter((a) => !a.account.archived || a.closing !== 0 || a.delta !== 0);
  const rows = visible.map((a) => `
    <div class="row">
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
  return card({
    title: "Accounts",
    aside: `<button class="link-btn" data-action="edit-opening">Opening</button>`,
    body: `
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
      ? row.entries.map((e) => entryRow(state, e)).join("")
      : `<p class="empty empty--inline">No payments yet.</p>`}</div>`
    : "";
  return `
    <div class="cat${open ? " is-open" : ""} tint-${row.category.color}">
      <button class="cat__head" data-action="toggle-category" data-id="${esc(row.category.id)}" aria-expanded="${open}">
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
    body: `
      ${rows || emptyRow("Count things you pay for later in one go, such as tolls. They stay out of your expenses until you add them.")}
      <button class="link-btn link-btn--row" data-action="add-counter">${icon("plus", { size: 16 })}<span>Add counter</span></button>`,
  });
}

function fixedCard(state, m) {
  const year = state.years[String(yearOf(m.key))];
  const names = new Map((year?.fixed ?? []).map((f) => [f.id, f.name]));
  // Only what I paid myself belongs to the month; what my parents paid shows on the Year and Fixed screens.
  const mine = m.fixedEntries.filter((e) => e.paidBy === "me");
  const payments = mine.length
    ? `<div class="entries entries--flat">${mine
      .map((e) => entryRow(state, e, { title: names.get(e.fixedId) ?? "Fixed expense" })).join("")}</div>`
    : "";
  return card({
    title: "Fixed expenses",
    aside: `<button class="link-btn" data-action="go-fixed">See all</button>`,
    body: `
      <div class="rows">
        <div class="row">
          ${badge("repeat", "c7")}
          <span class="row__name">This month's share<span class="row__hint">One twelfth of the yearly total</span></span>
          <span class="row__end">${money(m.fixedShare, { cls: "row__value" })}</span>
        </div>
      </div>
      ${payments}`,
  });
}

function incomeCard(state, m, ui) {
  const rows = m.bySource.map((row) => {
    const open = ui.detailed || ui.expanded.includes(row.source.id);
    return `
      <div class="cat${open ? " is-open" : ""}">
        <button class="cat__head" data-action="toggle-category" data-id="${esc(row.source.id)}" aria-expanded="${open}">
          ${badge(row.source.icon, row.source.color)}
          <span class="cat__text"><span class="cat__name">${esc(row.source.name)}</span></span>
          <span class="cat__end">${money(row.total, { cls: "row__value" })}</span>
          <span class="cat__chev">${icon("chevron-down", { size: 16 })}</span>
        </button>
        ${open ? `<div class="entries">${row.entries.map((e) => entryRow(state, e, { sign: "+" })).join("")}</div>` : ""}
      </div>`;
  }).join("");
  return card({
    title: "Other income",
    aside: m.otherIncome > 0 ? money(m.otherIncome, { signed: true, cls: "card__figure" }) : "",
    body: `<div class="cats">${rows || emptyRow("Nothing besides your salary this month. Extra income you add here raises the remaining amount.")}</div>`,
  });
}

function transfersCard(state, m) {
  if (!m.transfers.length) return "";
  return card({
    title: "Transfers",
    body: `<div class="entries entries--flat">${m.transfers.map((e) => entryRow(state, e)).join("")}</div>`,
  });
}

function adjustmentsCard(state, m) {
  if (!m.adjustments.length) return "";
  const rows = m.adjustments.map((e) => entryRow(state, e, { sign: e.direction === "down" ? "−" : "+" })).join("");
  return card({
    title: "Balance adjustments",
    aside: money(m.adjusted, { signed: true, cls: "card__figure" }),
    body: `
      <p class="card__text">Corrections from checking your real balances. They change Remaining, but are not counted as income or expenses.</p>
      <div class="entries entries--flat">${rows}</div>`,
  });
}

export function render() {
  const state = getState();
  const ui = getUI();
  const m = monthSummary(state, ui.monthKey);
  const isCurrent = ui.monthKey === currentMonthKey();
  return `
    ${switcher({
      label: monthName(ui.monthKey),
      dim: String(yearOf(ui.monthKey)),
      sub: isCurrent ? "" : "Back to this month",
      subAction: "this-month",
      prevAction: "prev-month",
      nextAction: "next-month",
    })}
    ${hero(m)}
    ${openingNotice(m)}
    ${expensesCard(state, m, ui)}
    ${accountsCard(m)}
    ${adjustmentsCard(state, m)}
    ${countersCard(m)}
    ${incomeCard(state, m, ui)}
    ${fixedCard(state, m)}
    ${transfersCard(state, m)}`;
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

export const actions = {
  "prev-month": () => setUI({ monthKey: addMonths(getUI().monthKey, -1), expanded: [] }),
  "next-month": () => setUI({ monthKey: addMonths(getUI().monthKey, 1), expanded: [] }),
  "this-month": () => setUI({ monthKey: currentMonthKey(), expanded: [] }),
  "toggle-detailed": () => setUI({ detailed: !getUI().detailed, expanded: [] }),
  "toggle-expenses": () => setUI({ expensesOpen: !getUI().expensesOpen }),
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
  "go-fixed": () => {
    setUI({ tab: "fixed", fixedYear: yearOf(getUI().monthKey) });
    window.scrollTo(0, 0);
  },
  "check-balances": () => openCheckSheet(getUI().monthKey, defaultDateFor(getUI().monthKey)),
  "edit-entry": async (el) => {
    const entry = getState().entries.find((e) => e.id === el.dataset.id);
    if (!entry) return;
    if (entry.type !== "adjust") {
      openEntrySheet({ entry });
      return;
    }
    const yes = await confirmSheet({
      title: "Remove this adjustment?",
      body: "The account goes back to the balance the app worked out without it.",
      confirmLabel: "Remove",
      danger: true,
    });
    if (yes) run((state) => removeEntry(state, entry.id));
  },
};
