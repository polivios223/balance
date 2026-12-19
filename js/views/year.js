// The Year screen: where the money came from, where it went, month by month and by category.

import { yearSummary } from "../calc.js";
import { formatWholeEuros, monthName, shortMonth } from "../format.js";
import { getState } from "../store.js";
import { esc, pct } from "../ui/dom.js";
import { currentMonthKey, getUI, goToMonth, setUI } from "../ui/nav.js";
import { badge, card, emptyRow, foldCard, money, switcher } from "../ui/parts.js";

// Parts take colours in a fixed order; anything past the last slot is grouped.
const SLOTS = ["c1", "c2", "c3", "c4", "c5", "c6", "c7", "c8"];

function withColours(parts, restLabel) {
  if (parts.length <= SLOTS.length) return parts.map((part, i) => ({ ...part, color: SLOTS[i] }));
  const kept = parts.slice(0, SLOTS.length - 1);
  const rest = parts.slice(SLOTS.length - 1).reduce((total, part) => total + part.total, 0);
  return [...kept, { name: restLabel, total: rest }].map((part, i) => ({ ...part, color: SLOTS[i] }));
}

/** One total, a bar split into its parts, and each part named with its amount and share. */
function breakdown({ label, total, iconName, color, parts }) {
  const shares = parts.map((part) => `${part.name} ${formatWholeEuros(part.total)}`).join(", ");
  const bar = parts
    .filter((part) => part.total > 0)
    .map((part) => `<span class="breakdown__seg tint-${part.color}" data-w="${pct(part.total, total).toFixed(1)}"></span>`)
    .join("");
  const rows = parts.map((part) => `
    <div class="breakdown__row tint-${part.color}">
      <span class="breakdown__dot"></span>
      <span class="breakdown__name">${esc(part.name)}</span>
      <span class="breakdown__share num">${total > 0 ? `${pct(part.total, total).toFixed(0)}%` : "—"}</span>
      <span class="breakdown__amount num">${formatWholeEuros(part.total)}</span>
    </div>`).join("");
  return card({
    body: `
      <div class="breakdown__head">
        ${badge(iconName, color, { size: "lg" })}
        <div><span class="breakdown__label">${esc(label)}</span><span class="breakdown__total num">${formatWholeEuros(total)}</span></div>
      </div>
      <div class="breakdown__bar" role="img" aria-label="${esc(`${label}: ${shares}`)}">${bar}</div>
      <div class="breakdown__rows">${rows}</div>`,
  });
}

function incomeCard(y) {
  const parts = withColours(
    [{ name: "Salary", total: y.salary }, ...y.bySource.map((row) => ({ name: row.source.name, total: row.total }))],
    "More sources",
  );
  return breakdown({ label: "Total income", total: y.income, iconName: "arrow-down-left", color: "c3", parts });
}

function expensesCard(y) {
  const parts = withColours([
    { name: "Paid by me", total: y.paidByMe },
    { name: "Paid by parents", total: y.parentsCovered },
  ]);
  return breakdown({ label: "Total expenses", total: y.expensesLogged, iconName: "arrow-up-right", color: "c2", parts });
}

function monthTable(y, open) {
  const rows = y.months.map((m) => {
    if (!m.active) {
      return `<tr class="is-empty"><th scope="row">${shortMonth(m.key)}</th><td>—</td><td>—</td><td>—</td></tr>`;
    }
    return `
      <tr data-action="open-month" data-id="${m.key}" tabindex="0" role="button" aria-label="Open ${monthName(m.key)}">
        <th scope="row">${shortMonth(m.key)}</th>
        <td>${money(m.income)}</td>
        <td>${money(m.paidByMe)}</td>
        <td>${money(m.saved, { tone: true })}</td>
      </tr>`;
  }).join("");
  return foldCard({
    title: "Month by month",
    open,
    action: "toggle-months",
    body: `
      <table class="table">
        <thead><tr><th scope="col">Month</th><th scope="col">Income</th><th scope="col">Expenses</th><th scope="col">Saved</th></tr></thead>
        <tbody>${rows}</tbody>
        <tfoot><tr><th scope="row">Total</th><td>${money(y.income)}</td><td>${money(y.paidByMe)}</td><td>${money(y.saved, { tone: true })}</td></tr></tfoot>
      </table>`,
  });
}

function categoriesCard(y, open) {
  const top = y.byCategory[0]?.total ?? 0;
  const rows = y.byCategory.map((c) => `
    <div class="cat tint-${c.color}">
      <div class="cat__head cat__head--static">
        ${badge(c.icon, c.color)}
        <span class="cat__text">
          <span class="cat__name">${esc(c.name)}</span>
          <span class="bar"><span class="bar__fill" data-w="${pct(c.total, top).toFixed(1)}"></span></span>
        </span>
        <span class="cat__end">
          ${money(c.total, { cls: "row__value" })}
          <span class="cat__count faint">${pct(c.total, y.variable).toFixed(0)}%</span>
        </span>
      </div>
    </div>`).join("");
  return foldCard({
    title: "Expenses by category",
    aside: money(y.variable, { cls: "card__figure" }),
    open,
    action: "toggle-categories",
    body: `<div class="cats">${rows || emptyRow("No expenses logged this year.")}</div>`,
  });
}

export function render() {
  const ui = getUI();
  const y = yearSummary(getState(), ui.year, currentMonthKey());
  const head = switcher({ label: String(ui.year), sub: "Year overview", prevAction: "prev-year", nextAction: "next-year" });
  if (y.activeCount === 0) {
    return `${head}${card({ body: emptyRow(`Nothing logged in ${ui.year} yet.`) })}`;
  }
  return `
    ${head}
    ${incomeCard(y)}
    ${expensesCard(y)}
    ${monthTable(y, ui.yearMonthsOpen)}
    ${categoriesCard(y, ui.yearCategoriesOpen)}`;
}

export const actions = {
  "prev-year": () => setUI({ year: getUI().year - 1 }),
  "next-year": () => setUI({ year: getUI().year + 1 }),
  "toggle-months": () => setUI({ yearMonthsOpen: !getUI().yearMonthsOpen }),
  "toggle-categories": () => setUI({ yearCategoriesOpen: !getUI().yearCategoriesOpen }),
  "open-month": (el) => goToMonth(el.dataset.id),
};
