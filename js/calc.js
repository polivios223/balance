// All the math. Pure functions over the state; nothing is stored, everything is derived.
//
// How a month works: the opening amount already contains that month's salary.
//   remaining = opening + other income - what was spent (+/- balance adjustments)
// Totals that are kept apart on purpose:
//   spent     - money that left the accounts during the month (drives "remaining")
//   paidByMe  - everything I paid for the month, including items the opening
//               amount already reflects (used for the yearly statistics)
//   income    - salary plus other income (yearly statistics)
//   totalCost - what the month cost regardless of who paid: everyday expenses
//               plus one twelfth of the year's fixed expenses

import { addMonths, makeMonthKey, monthKeyOf, yearOf } from "./format.js";

const sum = (items, pick) => items.reduce((total, item) => total + pick(item), 0);

export function entriesOfMonth(state, key) {
  return state.entries.filter((e) => monthKeyOf(e.date) === key);
}

export function fixedItemsOf(state, year) {
  return state.years[String(year)]?.fixed ?? [];
}

export function annualFixedTotal(state, year) {
  return sum(fixedItemsOf(state, year), (f) => f.annual);
}

/** One twelfth of the year's fixed expenses, in whole cents. */
export function monthlyFixedShare(state, year) {
  return Math.round(annualFixedTotal(state, year) / 12);
}

/** Money that moved without a known account (imported monthly totals). */
function unassignedFlow(entries) {
  return sum(entries, (e) => {
    if (e.accountId || e.inOpening) return 0;
    if (e.type === "income") return e.amount;
    if (e.type === "expense") return -e.amount;
    return 0;
  });
}

function hasUnassigned(entries) {
  return entries.some((e) => !e.accountId && !e.inOpening && (e.type === "income" || e.type === "expense"));
}

const signedAdjustment = (e) => (e.direction === "down" ? -e.amount : e.amount);

function accountDeltas(state, entries) {
  const deltas = Object.fromEntries(state.accounts.map((a) => [a.id, 0]));
  const move = (id, amount) => {
    if (id in deltas) deltas[id] += amount;
  };
  for (const e of entries) {
    if (e.type === "income") move(e.accountId, e.amount);
    else if (e.type === "expense") move(e.accountId, -e.amount);
    else if (e.type === "fixed" && e.paidBy === "me") move(e.accountId, -e.amount);
    else if (e.type === "adjust") move(e.accountId, signedAdjustment(e));
    else if (e.type === "transfer") {
      move(e.accountId, -e.amount);
      move(e.toAccountId, e.amount);
    }
  }
  return deltas;
}

/** The fixed income counted in a month's opening amount. */
export function monthSalary(state, key) {
  const own = state.months[key]?.salary;
  return Number.isSafeInteger(own) ? own : state.salary?.amount ?? 0;
}

function salaryAccountId(state) {
  const wanted = state.salary?.accountId;
  if (state.accounts.some((a) => a.id === wanted)) return wanted;
  return (state.accounts.find((a) => !a.archived) ?? state.accounts[0])?.id ?? null;
}

/**
 * Opening balances for a month.
 *   source "manual"  - typed in by the user
 *   source "carried" - last month's closing balances plus this month's salary, used until the user sets their own
 *   source "none"    - nothing to go on (first month, or last month has totals with no account)
 */
export function monthOpening(state, key, depth = 0) {
  const zero = Object.fromEntries(state.accounts.map((a) => [a.id, 0]));
  const month = state.months[key];
  if (month?.opening) {
    const byAccount = { ...zero, ...month.opening };
    return { byAccount, total: sum(Object.values(byAccount), (v) => v), source: "manual" };
  }
  const prevKey = addMonths(key, -1);
  const prevEntries = entriesOfMonth(state, prevKey);
  const prevMonth = state.months[prevKey];
  const prevHasData = Boolean(prevMonth?.opening) || prevEntries.length > 0;
  if (depth > 240 || !prevMonth || hasUnassigned(prevEntries)) {
    return { byAccount: zero, total: 0, source: "none" };
  }
  const prevOpening = monthOpening(state, prevKey, depth + 1);
  if (!prevHasData && prevOpening.source === "none") {
    return { byAccount: zero, total: 0, source: "none" };
  }
  const deltas = accountDeltas(state, prevEntries);
  const salary = monthSalary(state, key);
  const salaryInto = salaryAccountId(state);
  const byAccount = Object.fromEntries(state.accounts.map((a) =>
    [a.id, prevOpening.byAccount[a.id] + deltas[a.id] + (a.id === salaryInto ? salary : 0)]));
  return { byAccount, total: sum(Object.values(byAccount), (v) => v), source: "carried" };
}

const byDateDesc = (a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0);

export function monthSummary(state, key) {
  const month = state.months[key] ?? { opening: null, categories: [], counters: [] };
  const entries = entriesOfMonth(state, key).slice().sort(byDateDesc);
  const year = yearOf(key);
  const opening = monthOpening(state, key);

  const expenses = entries.filter((e) => e.type === "expense");
  const incomes = entries.filter((e) => e.type === "income");
  const fixedEntries = entries.filter((e) => e.type === "fixed");
  const transfers = entries.filter((e) => e.type === "transfer");
  const adjustments = entries.filter((e) => e.type === "adjust");
  const adjusted = sum(adjustments, signedAdjustment);

  const knownCategoryIds = new Set(month.categories.map((c) => c.id));
  const byCategory = month.categories.map((category) => {
    const own = expenses.filter((e) => e.categoryId === category.id);
    return { category, total: sum(own, (e) => e.amount), entries: own };
  });
  const orphans = expenses.filter((e) => !knownCategoryIds.has(e.categoryId));
  if (orphans.length) {
    byCategory.push({
      category: { id: "__none__", name: "Uncategorised", icon: "circle-help", color: "c1" },
      total: sum(orphans, (e) => e.amount),
      entries: orphans,
    });
  }

  const bySource = state.sources
    .map((source) => {
      const own = incomes.filter((e) => e.sourceId === source.id);
      return { source, total: sum(own, (e) => e.amount), entries: own };
    })
    .filter((row) => row.entries.length > 0);

  const variable = sum(expenses, (e) => e.amount);
  const salary = monthSalary(state, key);
  const otherIncome = sum(incomes, (e) => e.amount);
  const income = salary + otherIncome;
  const live = (e) => !e.inOpening;
  const fixedPaidMe = sum(fixedEntries.filter((e) => e.paidBy === "me"), (e) => e.amount);
  const fixedPaidParents = sum(fixedEntries.filter((e) => e.paidBy === "parents"), (e) => e.amount);
  const fixedShare = monthlyFixedShare(state, year);
  const paidByMe = variable + fixedPaidMe;
  const spent = sum(expenses.filter(live), (e) => e.amount) + fixedPaidMe;
  const received = sum(incomes.filter(live), (e) => e.amount);
  const counters = (month.counters ?? []).map((c) => ({ ...c, total: c.unit * c.count }));

  const deltas = accountDeltas(state, entries);
  const accounts = state.accounts.map((account) => ({
    account,
    opening: opening.byAccount[account.id],
    delta: deltas[account.id],
    closing: opening.byAccount[account.id] + deltas[account.id],
  }));

  return {
    key,
    categories: month.categories,
    hasData: Boolean(month.opening) || entries.length > 0,
    opening,
    salary,
    otherIncome,
    income,
    spent,
    counters,
    bySource,
    variable,
    byCategory,
    fixedEntries,
    fixedPaidMe,
    fixedPaidParents,
    fixedShare,
    transfers,
    adjustments,
    adjusted,
    paidByMe,
    totalCost: variable + fixedShare,
    saved: income - paidByMe,
    remaining: opening.total + received - spent + adjusted,
    accounts,
    unassigned: unassignedFlow(entries),
    entryCount: entries.length,
  };
}

/** Per-item progress of a year's fixed expenses: how much is paid, by whom, and what is left. */
export function fixedStatus(state, year) {
  const payments = state.entries.filter((e) => e.type === "fixed" && yearOf(monthKeyOf(e.date)) === Number(year));
  const items = fixedItemsOf(state, year).map((item) => {
    const own = payments.filter((e) => e.fixedId === item.id).sort(byDateDesc);
    const paidMe = sum(own.filter((e) => e.paidBy === "me"), (e) => e.amount);
    const paidParents = sum(own.filter((e) => e.paidBy === "parents"), (e) => e.amount);
    return {
      item,
      monthly: Math.round(item.annual / 12),
      paidMe,
      paidParents,
      paid: paidMe + paidParents,
      left: Math.max(0, item.annual - paidMe - paidParents),
      entries: own,
    };
  });
  return {
    items,
    annual: sum(items, (i) => i.item.annual),
    monthly: monthlyFixedShare(state, year),
    paidMe: sum(items, (i) => i.paidMe),
    paidParents: sum(items, (i) => i.paidParents),
    left: sum(items, (i) => i.left),
  };
}

/**
 * The year at a glance. A month counts ("active") once it has opening balances or entries.
 * `currentKey` is today's month: it is still in progress, so it is left out of the
 * monthly average whenever finished months exist.
 */
export function yearSummary(state, year, currentKey = null) {
  const months = Array.from({ length: 12 }, (_, index) => {
    const summary = monthSummary(state, makeMonthKey(year, index));
    return { ...summary, active: summary.hasData };
  });
  const active = months.filter((m) => m.active);
  const fixed = fixedStatus(state, year);

  const categoryTotals = new Map();
  for (const month of active) {
    for (const row of month.byCategory) {
      if (row.total === 0) continue;
      const nameKey = row.category.name.toLowerCase();
      const existing = categoryTotals.get(nameKey);
      categoryTotals.set(nameKey, {
        name: row.category.name,
        icon: row.category.icon,
        color: row.category.color,
        total: (existing?.total ?? 0) + row.total,
      });
    }
  }
  const byCategory = [...categoryTotals.values()].sort((a, b) => b.total - a.total);

  const finished = active.filter((m) => m.key !== currentKey);
  const basis = finished.length ? finished : active;
  const averageVariable = basis.length ? Math.round(sum(basis, (m) => m.variable) / basis.length) : 0;

  const income = sum(active, (m) => m.income);
  const salary = sum(active, (m) => m.salary);
  const sourceTotals = new Map();
  for (const month of active) {
    for (const row of month.bySource) {
      sourceTotals.set(row.source.id, { source: row.source, total: (sourceTotals.get(row.source.id)?.total ?? 0) + row.total });
    }
  }
  const paidByMe = sum(active, (m) => m.paidByMe);
  const variable = sum(active, (m) => m.variable);
  return {
    year: Number(year),
    months,
    activeCount: active.length,
    income,
    salary,
    bySource: [...sourceTotals.values()],
    paidByMe,
    variable,
    saved: income - paidByMe,
    fixedShareSoFar: sum(active, (m) => m.fixedShare),
    totalCost: sum(active, (m) => m.totalCost),
    byCategory,
    fixed,
    parentsCovered: fixed.paidParents,
    expensesLogged: paidByMe + fixed.paidParents,
    averageVariable,
    averageBasis: basis.length,
    annualNeed: averageVariable * 12 + fixed.annual,
  };
}

/** Money put into (+) or taken out of (-) one account by an entry; balance adjustments are not deposits. */
function depositOf(e, accountId) {
  if (e.type === "transfer") return (e.toAccountId === accountId ? e.amount : 0) - (e.accountId === accountId ? e.amount : 0);
  if (e.accountId !== accountId) return 0;
  if (e.type === "income") return e.amount;
  if (e.type === "expense" || (e.type === "fixed" && e.paidBy === "me")) return -e.amount;
  return 0;
}

/**
 * One investment account over a year. For each month: the opening balance, the
 * closing balance (the next month's opening), what was deposited, and the
 * net change, which is the profit or loss: closing - opening - deposits.
 */
export function investmentYear(state, accountId, year) {
  const rows = Array.from({ length: 12 }, (_, index) => {
    const key = makeMonthKey(year, index);
    const month = monthSummary(state, key);
    if (!month.hasData || month.opening.source === "none") return { key, known: false };
    const next = monthOpening(state, addMonths(key, 1));
    const opening = month.opening.byAccount[accountId] ?? 0;
    const flows = entriesOfMonth(state, key).filter((e) => depositOf(e, accountId) !== 0);
    const deposits = sum(flows, (e) => depositOf(e, accountId));
    const closing = next.source === "none" ? null : next.byAccount[accountId] ?? 0;
    return { key, known: true, opening, closing, deposits, flows, net: closing === null ? null : closing - opening - deposits };
  });
  const known = rows.filter((r) => r.known);
  const settled = known.filter((r) => r.net !== null);
  return {
    rows,
    hasData: known.length > 0,
    deposits: sum(known, (r) => r.deposits),
    net: sum(settled, (r) => r.net),
    start: known[0]?.opening ?? 0,
    end: settled.length ? settled[settled.length - 1].closing : null,
  };
}

/** Years worth showing in a year switcher: every year with data, plus the current one. */
export function knownYears(state, currentYear) {
  const years = new Set([Number(currentYear)]);
  for (const key of Object.keys(state.years)) years.add(Number(key));
  for (const key of Object.keys(state.months)) years.add(yearOf(key));
  return [...years].sort((a, b) => a - b);
}
