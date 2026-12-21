// How entries read as a list: the Activity screen and an account's own history.
// Pure functions over the saved entries. Nothing here calculates a balance or
// stores anything; the figures of a month still come from calc.js alone.

import { isMonthKey, monthKeyOf, toInputText, yearOf } from "./format.js";

export const TYPE_FILTERS = Object.freeze([
  { value: "all", label: "All" },
  { value: "expense", label: "Expenses" },
  { value: "income", label: "Income" },
  { value: "transfer", label: "Transfers" },
  { value: "fixed", label: "Fixed" },
  { value: "adjust", label: "Adjustments" },
]);

const TYPE_WORDS = { expense: "expense", income: "income", transfer: "transfer", fixed: "fixed expense", adjust: "balance adjustment" };
const TYPE_VALUES = TYPE_FILTERS.map((t) => t.value);

/** Looks names up once, so a long list is not searched again for every entry. */
export function makeResolver(state) {
  const accounts = new Map(state.accounts.map((a) => [a.id, a]));
  const sources = new Map(state.sources.map((s) => [s.id, s]));
  const categories = new Map();
  const fixed = new Map();
  return {
    account: (id) => accounts.get(id) ?? null,
    source: (id) => sources.get(id) ?? null,
    // A category belongs to its month, a fixed expense to its year.
    category(key, id) {
      if (!categories.has(key)) categories.set(key, new Map((state.months[key]?.categories ?? []).map((c) => [c.id, c])));
      return categories.get(key).get(id) ?? null;
    },
    fixed(year, id) {
      if (!fixed.has(year)) fixed.set(year, new Map((state.years[String(year)]?.fixed ?? []).map((f) => [f.id, f])));
      return fixed.get(year).get(id) ?? null;
    },
  };
}

/**
 * What an entry does to one account, in cents: negative when money leaves it,
 * positive when money arrives, null when the entry does not touch that account.
 * Mirrors the account changes in calc.js.
 */
export function accountEffect(entry, accountId) {
  if (!accountId) return null;
  if (entry.type === "transfer") {
    if (entry.accountId === accountId) return -entry.amount;
    if (entry.toAccountId === accountId) return entry.amount;
    return null;
  }
  if (entry.accountId !== accountId) return null;
  if (entry.type === "income") return entry.amount;
  if (entry.type === "expense") return -entry.amount;
  if (entry.type === "fixed") return entry.paidBy === "me" ? -entry.amount : null;
  if (entry.type === "adjust") return entry.direction === "down" ? -entry.amount : entry.amount;
  return null;
}

const marker = (entry) => (entry.inOpening ? "Already in the opening amount" : entry.summary ? "Monthly total (imported)" : "");

/**
 * One entry as a line of a list.
 *   title, detail  what it is and where the money was
 *   signed         the amount as shown, in cents (0 sign = shown without a sign)
 *   tone           "out" | "in" | "neutral": how the amount is coloured
 * With `accountId` the line is written from that account's point of view.
 */
export function describeEntry(state, entry, { accountId = null, resolver = makeResolver(state) } = {}) {
  const key = monthKeyOf(entry.date);
  const name = (id) => resolver.account(id)?.name ?? "";
  const base = { id: entry.id, date: entry.date, type: entry.type, note: entry.note || "", amount: entry.amount };
  const effect = accountId ? accountEffect(entry, accountId) : null;

  if (entry.type === "expense") {
    const category = resolver.category(key, entry.categoryId);
    return {
      ...base,
      title: category?.name ?? "Uncategorised",
      detail: marker(entry) || (accountId ? "Expense" : name(entry.accountId)),
      iconName: category?.icon ?? "circle-help",
      color: category?.color ?? "c1",
      signed: -entry.amount,
      tone: "out",
    };
  }
  if (entry.type === "income") {
    const source = resolver.source(entry.sourceId);
    return {
      ...base,
      title: source?.name ?? "Income",
      detail: marker(entry) || (accountId ? "Other income" : name(entry.accountId)),
      iconName: source?.icon ?? "hand-coins",
      color: source?.color ?? "c3",
      signed: entry.amount,
      tone: "in",
    };
  }
  if (entry.type === "transfer") {
    const route = `${name(entry.accountId)} → ${name(entry.toAccountId)}`;
    const common = { ...base, detail: route, iconName: "arrow-left-right", color: "c1" };
    // Seen from one account it comes or goes; seen overall it is neither income nor an expense.
    if (effect !== null) return { ...common, title: effect < 0 ? "Transfer sent" : "Transfer received", signed: effect, tone: effect < 0 ? "out" : "in" };
    return { ...common, title: "Transfer", signed: 0, tone: "neutral" };
  }
  if (entry.type === "fixed") {
    const item = resolver.fixed(yearOf(key), entry.fixedId);
    const common = { ...base, title: item?.name ?? "Fixed expense", iconName: item?.icon ?? "repeat", color: item?.color ?? "c7" };
    if (entry.paidBy === "parents") return { ...common, detail: "Fixed · Paid by parents", signed: 0, tone: "neutral" };
    return { ...common, detail: accountId ? "Fixed · Paid by me" : `Fixed · Paid by me · ${name(entry.accountId)}`, signed: -entry.amount, tone: "out" };
  }
  // adjust: a correction of one account, never income or an expense
  const down = entry.direction === "down";
  return {
    ...base,
    title: "Balance adjustment",
    detail: accountId ? (down ? "Decrease" : "Increase") : `${name(entry.accountId)} · ${down ? "decrease" : "increase"}`,
    iconName: "sliders-horizontal",
    color: "c7",
    signed: down ? -entry.amount : entry.amount,
    tone: "neutral",
  };
}

/** Everything about an entry that a search can match, in lower case. */
export function searchText(state, entry, resolver = makeResolver(state)) {
  const line = describeEntry(state, entry, { resolver });
  const names = [entry.accountId, entry.toAccountId].map((id) => resolver.account(id)?.name ?? "");
  const payer = entry.type === "fixed" ? (entry.paidBy === "parents" ? "paid by parents" : "paid by me") : "";
  return [line.title, line.detail, line.note, TYPE_WORDS[entry.type] ?? "", payer, ...names, toInputText(entry.amount)]
    .join(" ")
    .toLowerCase();
}

/**
 * The entries that match, newest day first. Within a day the entry added last
 * comes first, which is the reverse of the order they are stored in.
 *   monthKey   "2026-12", or null for every month
 *   type       one of TYPE_FILTERS' values
 *   accountId  only entries that involve this account (either side of a transfer)
 *   query      free text; every word must match
 */
export function filterEntries(state, { monthKey = null, type = "all", accountId = null, query = "" } = {}) {
  const wantedType = TYPE_VALUES.includes(type) ? type : "all";
  const wantedMonth = isMonthKey(monthKey) ? monthKey : null;
  const words = String(query ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  const resolver = words.length ? makeResolver(state) : null;
  const picked = [];
  state.entries.forEach((entry, index) => {
    if (wantedMonth && monthKeyOf(entry.date) !== wantedMonth) return;
    if (wantedType !== "all" && entry.type !== wantedType) return;
    if (accountId && entry.accountId !== accountId && entry.toAccountId !== accountId) return;
    if (words.length) {
      const text = searchText(state, entry, resolver);
      if (!words.every((word) => text.includes(word))) return;
    }
    picked.push({ entry, index });
  });
  picked.sort((a, b) => (a.entry.date < b.entry.date ? 1 : a.entry.date > b.entry.date ? -1 : b.index - a.index));
  return picked.map((p) => p.entry);
}

/** An account's own history in a month: only entries that change its balance. */
export function accountEntries(state, accountId, monthKey) {
  return filterEntries(state, { monthKey, accountId }).filter((entry) => accountEffect(entry, accountId) !== null);
}

/** Splits an already ordered list into days: [{ date, entries }]. */
export function groupByDate(entries) {
  const groups = [];
  for (const entry of entries) {
    const last = groups[groups.length - 1];
    if (last && last.date === entry.date) last.entries.push(entry);
    else groups.push({ date: entry.date, entries: [entry] });
  }
  return groups;
}

/** The first `limit` entries of a list, and how many were left out. */
export function takePage(entries, limit) {
  const size = Math.max(1, Math.floor(Number(limit) || 1));
  return { shown: entries.slice(0, size), hidden: Math.max(0, entries.length - size) };
}
