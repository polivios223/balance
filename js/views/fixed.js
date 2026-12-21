// The Fixed screen: yearly costs, split into twelfths, with who paid each one.

import { icon } from "../icons.js";
import { fixedStatus } from "../calc.js";
import { formatMoney } from "../format.js";
import { addFixedItem, ensureYear, removeFixedItem, updateFixedItem } from "../model.js";
import { openEntrySheet } from "../sheets/entry.js";
import { openItemEditor } from "../sheets/item-editor.js";
import { dispatch, getState } from "../store.js";
import { euro, esc, pct, toast } from "../ui/dom.js";
import { currentMonthKey, getUI, setUI } from "../ui/nav.js";
import { badge, card, entryRow, fitClass, money, navRow, switcher } from "../ui/parts.js";
import { openSheet } from "../ui/sheet.js";
import { defaultDateFor } from "./month.js";

function splitBar(row, total) {
  return `
    <span class="split" role="img" aria-label="Paid by me ${formatMoney(row.paidMe)}, by parents ${formatMoney(row.paidParents)}, left ${formatMoney(row.left)}">
      <span class="split__seg series-1" data-w="${pct(row.paidMe, total).toFixed(1)}"></span>
      <span class="split__seg series-2" data-w="${pct(row.paidParents, total).toFixed(1)}"></span>
    </span>`;
}

function statusText(row) {
  if (row.item.annual === 0) return "No amount set";
  if (row.paid === 0) return "Not paid yet";
  if (row.left > 0) return `${formatMoney(row.left)} left to pay`;
  if (row.paidParents > 0 && row.paidMe === 0) return "Paid by parents";
  if (row.paidParents > 0) return "Paid, partly by parents";
  return "Paid by me";
}

/** Whose colour the status line takes: the payer's once it is paid, none while something is owed. */
function statusTone(row) {
  if (row.item.annual === 0 || row.paid === 0) return "";
  if (row.left > 0) return " is-due";
  if (row.paidParents > 0 && row.paidMe === 0) return " is-parents";
  if (row.paidParents > 0) return " is-mixed";
  return " is-me";
}

/** A bar says something only while part is unpaid or two payers share the cost. */
const needsBar = (row) => (row.paid > 0 && row.left > 0) || (row.paidMe > 0 && row.paidParents > 0);

function hero(f, year) {
  const total = Math.max(f.annual, f.paidMe + f.paidParents);
  const text = formatMoney(f.annual);
  return `
    <section class="hero">
      <span class="hero__label">Total for ${year}</span>
      <span class="hero__value num${fitClass(text)}" data-top="Total" data-count-key="fixed-annual" data-count="${f.annual}">${euro(text)}</span>
      <span class="hero__note"><span class="num">${formatMoney(f.monthly)}</span> counted in every month</span>
      ${splitBar(f, total)}
      <dl class="hero__pair hero__pair--three">
        <div><dt><span class="swatch-key series-1"></span>Paid by me</dt><dd class="num">${euro(formatMoney(f.paidMe))}</dd></div>
        <div><dt><span class="swatch-key series-2"></span>By parents</dt><dd class="num">${euro(formatMoney(f.paidParents))}</dd></div>
        <div><dt><span class="swatch-key swatch-key--track"></span>Left</dt><dd class="num">${euro(formatMoney(f.left))}</dd></div>
      </dl>
    </section>`;
}

function itemRow(row) {
  const total = Math.max(row.item.annual, row.paid);
  return `
    <button class="fixed-item" data-action="open-item" data-id="${esc(row.item.id)}">
      ${badge(row.item.icon, row.item.color)}
      <span class="fixed-item__text">
        <span class="fixed-item__top">
          <span class="cat__name">${esc(row.item.name)}</span>
          ${money(row.item.annual, { cls: "row__value" })}
        </span>
        <span class="fixed-item__bottom">
          <span class="fixed-item__status${statusTone(row)}">${esc(statusText(row))}</span>
          <span><span class="num">${formatMoney(row.monthly)}</span>/month</span>
        </span>
        ${needsBar(row) ? splitBar(row, total) : ""}
      </span>
    </button>`;
}

function editItem(year, item) {
  const payments = item ? fixedStatus(getState(), year).items.find((i) => i.item.id === item.id)?.entries.length ?? 0 : 0;
  openItemEditor({
    noun: "fixed expense",
    item,
    withAnnual: true,
    defaults: { icon: "repeat", color: "c7" },
    save: (values) => (state) => (item ? updateFixedItem(state, year, item.id, values) : addFixedItem(state, year, values)),
    remove: item && {
      label: "Remove",
      confirmBody: payments
        ? `It will be removed from ${year} together with its ${payments} logged payment${payments === 1 ? "" : "s"}. Other years are not changed.`
        : `It will be removed from ${year}. Other years are not changed.`,
      run: (state) => removeFixedItem(state, year, item.id),
      doneMessage: "Fixed expense removed",
    },
  });
}

function paymentDate(year) {
  const current = currentMonthKey();
  return Number(current.slice(0, 4)) === year ? defaultDateFor(current) : `${year}-01-01`;
}

function openItemSheet(year, id) {
  const find = () => fixedStatus(getState(), year).items.find((i) => i.item.id === id);
  if (!find()) return;
  const handle = openSheet({
    title: find().item.name,
    tall: true,
    render: () => {
      const row = find();
      if (!row) return `<p class="empty">This fixed expense was removed.</p>`;
      const total = Math.max(row.item.annual, row.paid);
      const payments = row.entries.length
        ? `<div class="entries entries--flat">${row.entries.map((e) => entryRow(getState(), e)).join("")}</div>`
        : `<p class="empty">No payments logged in ${year}.</p>`;
      return `
        <div class="item-summary">
          ${badge(row.item.icon, row.item.color, { size: "lg" })}
          <div>
            <div class="item-summary__value"><span class="num">${euro(formatMoney(row.item.annual))}</span> <span class="item-summary__unit">a year</span></div>
            <div class="item-summary__label"><span class="num">${formatMoney(row.monthly)}</span> a month · ${esc(statusText(row))}</div>
          </div>
        </div>
        ${splitBar(row, total)}
        <h3 class="sheet__sub">Payments in ${year}</h3>
        ${payments}
        <button class="btn btn--primary btn--block" data-action="log">${icon("plus", { size: 18 })}<span>Log a payment</span></button>
        <button class="btn btn--ghost btn--block" data-action="edit">${icon("pencil", { size: 18 })}<span>Edit name, amount or icon</span></button>`;
    },
    actions: {
      log: () => openEntrySheet({ type: "fixed", date: paymentDate(year), fixedId: id }),
      edit: () => {
        const row = find();
        if (row) editItem(year, row.item);
      },
      "edit-entry": (el) => {
        const entry = getState().entries.find((e) => e.id === el.dataset.id);
        if (entry) openEntrySheet({ entry });
      },
    },
    onMount: () => {
      // The item was removed from its editor: leave its (now empty) sheet too.
      if (!find()) setTimeout(() => handle.close(), 0);
    },
  });
}

export function render() {
  const { fixedYear: year } = getUI();
  const f = fixedStatus(getState(), year);
  const head = switcher({ label: String(year), sub: "Fixed expenses", prevAction: "prev-fixed-year", nextAction: "next-fixed-year" });
  const add = `<section class="card card--bare">${navRow({ action: "add-fixed", iconName: "plus", plain: true, label: "Add fixed expense" })}</section>`;
  const years = Object.keys(getState().years);
  if (!getState().years[String(year)] && years.length > 0) {
    return `${head}${card({
      cls: "card--bare",
      body: `<p class="empty">${year} has not been set up yet. It starts with a copy of the nearest year's list, which you can then change.</p>`,
    })}<button class="btn btn--primary btn--block" data-action="start-year">Set up ${year}</button>`;
  }
  if (f.items.length === 0) {
    return `${head}${card({
      cls: "card--bare",
      body: `<p class="empty">No fixed expenses for ${year}. Add the costs you pay once or a few times a year, such as insurance or car service. Each month will count one twelfth of the total.</p>`,
    })}${add}`;
  }
  return `
    ${head}
    ${hero(f, year)}
    ${card({ title: "Yearly costs", aside: `<span class="card__count">${f.items.length} ${f.items.length === 1 ? "item" : "items"}</span>`, body: `<div class="fixed-list">${f.items.map(itemRow).join("")}</div>${navRow({ action: "add-fixed", iconName: "plus", plain: true, label: "Add fixed expense" })}` })}
    <p class="footnote">Log a payment when one is made and choose who paid. A payment by your parents still counts as your expense, but leaves your accounts untouched.</p>`;
}

export const actions = {
  "prev-fixed-year": () => setUI({ fixedYear: getUI().fixedYear - 1 }),
  "next-fixed-year": () => setUI({ fixedYear: getUI().fixedYear + 1 }),
  "start-year": () => {
    const result = dispatch((state) => ensureYear(state, getUI().fixedYear));
    if (!result.ok) toast(result.message, { tone: "error" });
  },
  "add-fixed": () => editItem(getUI().fixedYear, null),
  "open-item": (el) => openItemSheet(getUI().fixedYear, el.dataset.id),
};
