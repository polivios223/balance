// The Year screen: where the money came from, where it went, month by month and by category.

import { yearSummary } from "../calc.js";
import { icon } from "../icons.js";
import { formatMoney, formatWholeEuros, monthKeyOf, monthName, shortMonth, yearOf } from "../format.js";
import { openEntrySheet } from "../sheets/entry.js";
import { getState } from "../store.js";
import { esc, euro, pct } from "../ui/dom.js";
import { currentMonthKey, getUI, goToMonth, setUI } from "../ui/nav.js";
import { badge, card, emptyRow, emptyState, entryRow, foldCard, money, switcher } from "../ui/parts.js";
import { openSheet } from "../ui/sheet.js";

// Parts take colours in a fixed order; anything past the last slot is grouped.
const SLOTS = ["c1", "c2", "c3", "c4", "c5", "c6", "c7", "c8"];

function withColours(parts, restLabel) {
  if (parts.length <= SLOTS.length) return parts.map((part, i) => ({ ...part, color: SLOTS[i] }));
  const kept = parts.slice(0, SLOTS.length - 1);
  const rest = parts.slice(SLOTS.length - 1).reduce((total, part) => total + part.total, 0);
  return [...kept, { name: restLabel, total: rest }].map((part, i) => ({ ...part, color: SLOTS[i] }));
}

/** A ring split into its parts, with the card's icon in the middle. */
function ring({ parts, total, iconName, color, label }) {
  const live = parts.filter((part) => part.total > 0);
  const gap = live.length > 1 ? 2.2 : 0; // a sliver of the card between neighbours
  let offset = 0;
  const segments = live.map((part) => {
    const share = pct(part.total, total);
    const dash = Math.max(share - gap, 0.6).toFixed(2);
    const circle = `<circle class="ring__seg tint-${part.color}" cx="18" cy="18" r="15" pathLength="100" stroke-dasharray="${dash} 100" stroke-dashoffset="${(-offset).toFixed(2)}"/>`;
    offset += share;
    return circle;
  }).join("");
  return `
    <span class="ring tint-${color}" role="img" aria-label="${esc(label)}">
      <svg viewBox="0 0 36 36" aria-hidden="true"><circle class="ring__track" cx="18" cy="18" r="15"/>${segments}</svg>
      <span class="ring__icon">${icon(iconName, { size: 22 })}</span>
    </span>`;
}

/** One total, a ring split into its parts, and each part named with its amount and share. */
function breakdown({ label, total, iconName, color, parts }) {
  const shares = parts.map((part) => `${part.name} ${formatWholeEuros(part.total)}`).join(", ");
  const rows = parts.map((part) => {
    const inner = `
      <span class="breakdown__dot"></span>
      <span class="breakdown__name">${esc(part.name)}</span>
      <span class="breakdown__share num">${total > 0 ? `${pct(part.total, total).toFixed(0)}%` : "—"}</span>
      <span class="breakdown__amount num">${formatWholeEuros(part.total)}</span>`;
    // A part with an action opens its details.
    return part.action
      ? `<button class="breakdown__row breakdown__row--tap tint-${part.color}" data-action="${part.action}">${inner}<span class="breakdown__chev">${icon("chevron-right", { size: 16 })}</span></button>`
      : `<div class="breakdown__row tint-${part.color}">${inner}</div>`;
  }).join("");
  return card({
    body: `
      <div class="breakdown__head">
        ${ring({ parts, total, iconName, color, label: `${label}: ${shares}` })}
        <div><span class="breakdown__label">${esc(label)}</span><span class="breakdown__total num" data-count-key="year-${esc(label)}" data-count="${total}" data-count-fmt="whole">${euro(formatWholeEuros(total))}</span></div>
      </div>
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
    { name: "Paid by parents", total: y.parentsCovered, action: "parents-detail" },
  ]);
  return breakdown({ label: "Total expenses", total: y.expensesLogged, iconName: "arrow-up-right", color: "c2", parts });
}

/** Everything my parents paid in a year, month by month, newest month first. */
function openParentsSheet(year) {
  const render = () => {
    const state = getState();
    const names = new Map((state.years[String(year)]?.fixed ?? []).map((f) => [f.id, f.name]));
    const paid = state.entries
      .filter((e) => e.type === "fixed" && e.paidBy === "parents" && yearOf(monthKeyOf(e.date)) === Number(year))
      .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
    if (!paid.length) {
      return `<p class="sheet__text">Nothing logged as paid by your parents in ${year}. When you log a fixed expense and choose "My parents" under Who paid, it appears here.</p>`;
    }
    const total = paid.reduce((sum, e) => sum + e.amount, 0);
    const keys = [...new Set(paid.map((e) => monthKeyOf(e.date)))];
    const groups = keys.map((key) => {
      const own = paid.filter((e) => monthKeyOf(e.date) === key);
      return `
        <div class="month-group">
          <div class="month-group__head"><span>${esc(monthName(key))}</span><span class="num">${formatMoney(own.reduce((sum, e) => sum + e.amount, 0))}</span></div>
          <div class="entries entries--flat">${own.map((e) => entryRow(state, e, { title: names.get(e.fixedId) ?? "Fixed expense" })).join("")}</div>
        </div>`;
    }).join("");
    return `
      <div class="item-summary">${badge("users", "c2", { size: "lg" })}<div><span class="breakdown__label">Paid by parents in ${year}</span><span class="item-summary__value num">${formatMoney(total)}</span></div></div>
      ${groups}`;
  };
  openSheet({
    title: "Paid by parents",
    tall: true,
    render,
    actions: {
      "edit-entry": (el) => {
        const entry = getState().entries.find((e) => e.id === el.dataset.id);
        if (entry) openEntrySheet({ entry });
      },
    },
  });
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
    return `${head}${card({ body: emptyState({ iconName: "calendar-days", color: "c3", title: `Nothing logged in ${ui.year} yet`, text: "Payments you add will be summed up here." }) })}`;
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
  "parents-detail": () => openParentsSheet(getUI().year),
};
