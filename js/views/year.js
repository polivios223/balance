// The Year screen: where the money came from, where it went, month by month and by category.

import { investmentYear, yearSummary } from "../calc.js";
import { icon } from "../icons.js";
import { formatMoney, formatSigned, formatWholeEuros, lastDayOf, monthKeyOf, monthName, shortMonth, todayISO, yearOf } from "../format.js";
import { openEntrySheet } from "../sheets/entry.js";
import { getState } from "../store.js";
import { esc, pct } from "../ui/dom.js";
import { currentMonthKey, getUI, goToMonth, setUI } from "../ui/nav.js";
import { badge, card, emptyRow, entryRow, foldCard, money, switcher } from "../ui/parts.js";
import { openSheet } from "../ui/sheet.js";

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

const wholeSigned = (cents) => formatSigned(Math.round(cents / 100) * 100);
const tone = (cents) => (cents > 0 ? " pos" : cents < 0 ? " neg" : "");

/** One investment account: balances, deposits and profit or loss for each month of the year. */
function investmentCard(state, account, year, open) {
  const inv = investmentYear(state, account.id, year);
  if (!inv.hasData) return "";
  const dash = `<td>—</td>`;
  const rows = inv.rows.map((r) => {
    if (!r.known) return `<tr class="is-empty"><th scope="row">${shortMonth(r.key)}</th>${dash.repeat(4)}</tr>`;
    return `
      <tr data-action="invest-month" data-id="${r.key}" data-account="${esc(account.id)}" tabindex="0" role="button" aria-label="${esc(account.name)} in ${monthName(r.key)}">
        <th scope="row">${shortMonth(r.key)}</th>
        <td class="num">${formatWholeEuros(r.opening)}</td>
        <td class="num">${r.closing === null ? "—" : formatWholeEuros(r.closing)}</td>
        <td class="num">${r.deposits === 0 ? "0 €" : wholeSigned(r.deposits).replace("+", "")}</td>
        <td class="num${r.net === null ? "" : tone(r.net)}">${r.net === null ? "—" : wholeSigned(r.net)}</td>
      </tr>`;
  }).join("");
  const stat = (label, value, cls = "") => `<div><dt>${label}</dt><dd class="num${cls}">${value}</dd></div>`;
  return foldCard({
    title: account.name,
    aside: `<span class="card__figure num${tone(inv.net)}">${wholeSigned(inv.net)}</span>`,
    open,
    action: "toggle-invest",
    body: `
      <dl class="invest-stats">
        ${stat("Profit or loss", wholeSigned(inv.net), tone(inv.net))}
        ${stat("Deposits", formatWholeEuros(inv.deposits))}
        ${stat("Start of year", formatWholeEuros(inv.start))}
        ${stat("Latest balance", inv.end === null ? "—" : formatWholeEuros(inv.end))}
      </dl>
      <table class="table table--dense">
        <thead><tr><th scope="col">Month</th><th scope="col">Opening</th><th scope="col">Closing</th><th scope="col">Deposits</th><th scope="col">Net</th></tr></thead>
        <tbody>${rows}</tbody>
        <tfoot><tr><th scope="row">Total</th><td></td><td></td><td class="num">${formatWholeEuros(inv.deposits)}</td><td class="num${tone(inv.net)}">${wholeSigned(inv.net)}</td></tr></tfoot>
      </table>
      <p class="card__text faint invest-note">Closing is the next month's opening balance. Net is closing minus opening minus deposits. Tap a month to see or add its deposits.</p>`,
  });
}

/** The money that went into or out of an investment account in one month, with a way to add a deposit. */
function openInvestMonthSheet(accountId, key) {
  const render = () => {
    const state = getState();
    const account = state.accounts.find((a) => a.id === accountId);
    const row = investmentYear(state, accountId, yearOf(key)).rows.find((r) => r.key === key);
    if (!account || !row?.known) return `<p class="sheet__text">Nothing to show for this month.</p>`;
    const list = row.flows.length
      ? `<div class="entries entries--flat">${row.flows.map((e) => entryRow(state, e)).join("")}</div>`
      : `<p class="sheet__text faint">No deposits logged this month.</p>`;
    return `
      <dl class="invest-stats">
        <div><dt>Opening</dt><dd class="num">${formatMoney(row.opening)}</dd></div>
        <div><dt>Closing</dt><dd class="num">${row.closing === null ? "—" : formatMoney(row.closing)}</dd></div>
        <div><dt>Deposits</dt><dd class="num">${formatMoney(row.deposits)}</dd></div>
        <div><dt>Net change</dt><dd class="num${row.net === null ? "" : tone(row.net)}">${row.net === null ? "—" : formatSigned(row.net)}</dd></div>
      </dl>
      ${list}
      <button class="btn btn--ghost btn--block" data-action="add-deposit">${icon("plus", { size: 18 })}<span>Add a deposit</span></button>
      <p class="sheet__text faint invest-note">A deposit is a transfer from another account into ${esc(account.name)}. To change the opening or closing balance, edit the opening balances of this month or the next.</p>`;
  };
  const account = getState().accounts.find((a) => a.id === accountId);
  openSheet({
    title: `${account?.name ?? "Investments"} · ${monthName(key)}`,
    tall: true,
    render,
    actions: {
      "edit-entry": (el) => {
        const entry = getState().entries.find((e) => e.id === el.dataset.id);
        if (entry) openEntrySheet({ entry });
      },
      "add-deposit": () => {
        const today = todayISO();
        const date = monthKeyOf(today) === key ? today : lastDayOf(key);
        const from = getState().accounts.find((a) => !a.archived && a.id !== accountId);
        openEntrySheet({ type: "transfer", date, prefill: { accountId: from?.id, toAccountId: accountId } });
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
    return `${head}${card({ body: emptyRow(`Nothing logged in ${ui.year} yet.`) })}`;
  }
  const state = getState();
  const investments = state.accounts.filter((a) => a.invest)
    .map((account) => investmentCard(state, account, ui.year, ui.yearInvestOpen)).join("");
  return `
    ${head}
    ${incomeCard(y)}
    ${expensesCard(y)}
    ${monthTable(y, ui.yearMonthsOpen)}
    ${categoriesCard(y, ui.yearCategoriesOpen)}
    ${investments}`;
}

export const actions = {
  "prev-year": () => setUI({ year: getUI().year - 1 }),
  "next-year": () => setUI({ year: getUI().year + 1 }),
  "toggle-months": () => setUI({ yearMonthsOpen: !getUI().yearMonthsOpen }),
  "toggle-categories": () => setUI({ yearCategoriesOpen: !getUI().yearCategoriesOpen }),
  "open-month": (el) => goToMonth(el.dataset.id),
  "parents-detail": () => openParentsSheet(getUI().year),
  "toggle-invest": () => setUI({ yearInvestOpen: !getUI().yearInvestOpen }),
  "invest-month": (el) => openInvestMonthSheet(el.dataset.account, el.dataset.id),
};
