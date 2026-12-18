// The Year screen: what the year cost, month by month and by category.

import { yearSummary } from "../calc.js";
import { formatMoney, formatWholeEuros, monthName, shortMonth } from "../format.js";
import { getState } from "../store.js";
import { groupedColumns, lineChart } from "../ui/chart.js";
import { esc, pct } from "../ui/dom.js";
import { currentMonthKey, getUI, goToMonth, setUI } from "../ui/nav.js";
import { badge, card, emptyRow, money, switcher } from "../ui/parts.js";

const toEuros = (cents) => cents / 100;

function tile(label, value, note) {
  return `
    <div class="tile">
      <span class="tile__label">${esc(label)}</span>
      <span class="tile__value">${value}</span>
      <span class="tile__note">${esc(note)}</span>
    </div>`;
}

function tiles(y) {
  const months = `${y.activeCount} ${y.activeCount === 1 ? "month" : "months"} logged`;
  return `
    <div class="tiles">
      ${tile("Total income", formatWholeEuros(y.income), months)}
      ${tile("Total expenses", formatWholeEuros(y.expensesLogged), "Fixed expenses included")}
      ${tile("Paid by me", formatWholeEuros(y.paidByMe), "Everyday and fixed")}
      ${tile("Paid by parents", formatWholeEuros(y.parentsCovered), "Fixed expenses")}
    </div>`;
}

function readout(month, parts) {
  const items = parts.map((p) =>
    `<span class="readout__item">${p.key ? `<span class="swatch-key ${p.key}"></span>` : ""}<span class="muted">${esc(p.label)}</span> <span class="num">${p.value}</span></span>`).join("");
  return `<div class="readout" aria-live="polite"><span class="readout__month">${esc(monthName(month.key))}</span>${items}</div>`;
}

function flowChart(y, selected) {
  const month = y.months.find((m) => m.key === selected);
  const legend = `
    <div class="legend">
      <span class="legend__item"><span class="swatch-key series-1"></span>Income</span>
      <span class="legend__item"><span class="swatch-key series-2"></span>Paid by me</span>
    </div>`;
  return card({
    title: "Income and spending",
    aside: legend,
    body: `
      ${readout(month, [
        { key: "series-1", label: "Income", value: formatMoney(month.income) },
        { key: "series-2", label: "Paid", value: formatMoney(month.paidByMe) },
      ])}
      ${groupedColumns({
        points: y.months.map((m) => ({ key: m.key, a: toEuros(m.income), b: toEuros(m.paidByMe) })),
        selected,
        action: "chart-month",
        label: `Income and money paid for each month of ${y.year}`,
      })}`,
  });
}

function balanceChart(y, selected) {
  const points = y.months.map((m) => ({
    key: m.key,
    value: m.opening.source === "manual" ? toEuros(m.opening.total) : null,
  }));
  if (points.filter((p) => p.value !== null).length < 2) return "";
  const month = y.months.find((m) => m.key === selected);
  const value = month.opening.source === "manual" ? formatMoney(month.opening.total) : "not set";
  return card({
    title: "Money at the start of each month",
    body: `
      ${readout(month, [{ key: "series-1", label: "Opening", value }])}
      ${lineChart({ points, selected, action: "chart-month", label: `Total opening balance for each month of ${y.year}` })}`,
  });
}

function monthTable(y) {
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
  return card({
    title: "Month by month",
    body: `
      <table class="table">
        <thead><tr><th scope="col">Month</th><th scope="col">Income</th><th scope="col">Paid</th><th scope="col">Saved</th></tr></thead>
        <tbody>${rows}</tbody>
        <tfoot><tr><th scope="row">Total</th><td>${money(y.income)}</td><td>${money(y.paidByMe)}</td><td>${money(y.saved, { tone: true })}</td></tr></tfoot>
      </table>`,
  });
}

function categoriesCard(y) {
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
  return card({
    title: "Expenses by category",
    aside: money(y.variable, { cls: "card__figure" }),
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
  const active = y.months.filter((m) => m.active);
  const selected = y.months.some((m) => m.key === ui.chartMonth) ? ui.chartMonth : active[active.length - 1].key;
  return `
    ${head}
    ${tiles(y)}
    ${flowChart(y, selected)}
    ${balanceChart(y, selected)}
    ${monthTable(y)}
    ${categoriesCard(y)}`;
}

export const actions = {
  "prev-year": () => setUI({ year: getUI().year - 1, chartMonth: null }),
  "next-year": () => setUI({ year: getUI().year + 1, chartMonth: null }),
  "chart-month": (el) => setUI({ chartMonth: el.dataset.id }),
  "open-month": (el) => goToMonth(el.dataset.id),
};
