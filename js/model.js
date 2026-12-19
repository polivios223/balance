// State shape and pure state transitions. Nothing here mutates its input.
//
// state = {
//   version, accounts[], sources[],
//   years:  { "2026": { fixed: [{ id, name, icon, annual }] } },
//   salary: { amount, accountId }   fixed income added to the opening balances of each new month
//   months: { "2026-12": { opening: { [accountId]: cents } | null, salary, categories: [...], counters: [...] } },
//   entries: [{ id, type, date, amount, note, ... }]
// }
// Entry types: "expense" (categoryId, accountId), "income" (sourceId, accountId),
// "transfer" (accountId -> toAccountId), "fixed" (fixedId, paidBy "me" | "parents", accountId when "me").
// `summary: true` marks an imported monthly total that has no account.
// `inOpening: true` marks money already reflected in the month's opening amount:
// it counts in the statistics but does not change the remaining amount.
// A counter is a running tally ("tolls: 2,55 x 4") that is turned into an expense when the user chooses.

import { hasIcon } from "./icons.js";
import { isISODate, isMonthKey, monthKeyOf, yearOf } from "./format.js";

export const SCHEMA_VERSION = 1;
export const COLOR_KEYS = Object.freeze(["c1", "c2", "c3", "c4", "c5", "c6", "c7", "c8"]);
export const ENTRY_TYPES = Object.freeze(["expense", "income", "transfer", "fixed", "adjust"]);
export const DIRECTIONS = Object.freeze(["up", "down"]);
export const PAID_BY = Object.freeze(["me", "parents"]);
export const LIMITS = Object.freeze({ name: 40, note: 140, entries: 100_000, list: 200, count: 9999 });

const MAX_AMOUNT = 99_999_999_999;

const DEFAULT_ACCOUNTS = [
  { name: "Cash", icon: "banknote", color: "c3" },
  { name: "Bank", icon: "landmark", color: "c1" },
];
const DEFAULT_SOURCES = [
  { name: "Other", icon: "hand-coins", color: "c1" },
];
const DEFAULT_CATEGORIES = [
  { name: "Groceries", icon: "shopping-cart", color: "c3" },
  { name: "Transport", icon: "fuel", color: "c2" },
  { name: "Shopping", icon: "shopping-bag", color: "c5" },
  { name: "Miscellaneous", icon: "layers", color: "c1" },
];

export function createId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

const withIds = (items) => items.map((item) => ({ id: createId(), ...item }));

export function createInitialState() {
  return {
    version: SCHEMA_VERSION,
    accounts: withIds(DEFAULT_ACCOUNTS).map((a) => ({ ...a, archived: false, invest: false })),
    sources: withIds(DEFAULT_SOURCES),
    salary: { amount: 0, accountId: null },
    years: {},
    months: {},
    entries: [],
    defaultCategories: withIds(DEFAULT_CATEGORIES),
  };
}

// ---------- small helpers ----------

export function cleanName(value) {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, LIMITS.name) : "";
}

function cleanNote(value) {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, LIMITS.note) : "";
}

const cleanIcon = (value, fallback) => (hasIcon(value) ? value : fallback);
const cleanColor = (value, fallback = "c1") => (COLOR_KEYS.includes(value) ? value : fallback);
const isAmount = (value) => Number.isSafeInteger(value) && value > 0 && value <= MAX_AMOUNT;
const isBalance = (value) => Number.isSafeInteger(value) && Math.abs(value) <= MAX_AMOUNT;

export class ValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = "ValidationError";
  }
}

function fail(message) {
  throw new ValidationError(message);
}

function requireName(value, what) {
  const name = cleanName(value);
  if (!name) fail(`Give the ${what} a name.`);
  return name;
}

function requireUniqueName(list, name, what, exceptId = null) {
  const key = name.toLowerCase();
  if (list.some((item) => item.id !== exceptId && item.name.toLowerCase() === key)) {
    fail(`There is already a ${what} called "${name}".`);
  }
}

// ---------- months and years ----------

/** The closest earlier key, or failing that the closest later one. */
function nearestKey(keys, target) {
  const earlier = keys.filter((k) => k < target).sort();
  if (earlier.length) return earlier[earlier.length - 1];
  const later = keys.filter((k) => k > target).sort();
  return later.length ? later[0] : null;
}

/** Adds the month (and its year) if missing. A new month copies the nearest month's categories. */
export function ensureMonth(state, key) {
  if (!isMonthKey(key)) fail("That month is not valid.");
  const withYear = ensureYear(state, yearOf(key));
  if (withYear.months[key]) return withYear;
  const source = nearestKey(Object.keys(withYear.months), key);
  const template = source ? withYear.months[source].categories : withYear.defaultCategories || [];
  const categories = template.map((c) => ({ ...c }));
  // Counters come along too, starting again from zero.
  const counters = (source ? withYear.months[source].counters ?? [] : []).map((c) => ({ ...c, count: 0 }));
  const month = { opening: null, salary: withYear.salary?.amount ?? 0, categories, counters };
  return { ...withYear, months: { ...withYear.months, [key]: month } };
}

/** Adds the year if missing. A new year copies the nearest year's fixed-expense list. */
export function ensureYear(state, year) {
  const yearKey = String(year);
  if (!/^\d{4}$/.test(yearKey)) fail("That year is not valid.");
  if (state.years[yearKey]) return state;
  const source = nearestKey(Object.keys(state.years), yearKey);
  const fixed = source ? state.years[source].fixed.map((f) => ({ ...f })) : [];
  return { ...state, years: { ...state.years, [yearKey]: { fixed } } };
}

function updateMonth(state, key, change) {
  const ready = ensureMonth(state, key);
  return { ...ready, months: { ...ready.months, [key]: change(ready.months[key]) } };
}

/**
 * Saves the opening balances typed for a month. Accounts left out count as zero.
 * `salary` is how much of those balances is this month's fixed income.
 */
export function setOpening(state, key, balances, salary = null) {
  const opening = {};
  for (const account of state.accounts) {
    const value = balances?.[account.id] ?? 0;
    if (!isBalance(value)) fail(`The opening balance for ${account.name} is not valid.`);
    opening[account.id] = value;
  }
  if (salary !== null && (!Number.isSafeInteger(salary) || salary < 0 || salary > MAX_AMOUNT)) {
    fail("The salary amount is not valid.");
  }
  return updateMonth(state, key, (month) => ({ ...month, opening, salary: salary ?? month.salary ?? 0 }));
}

/** The fixed income that every new month starts with, and the account it arrives in. */
export function setSalary(state, input) {
  const amount = input?.amount;
  if (!Number.isSafeInteger(amount) || amount < 0 || amount > MAX_AMOUNT) fail("Enter a valid salary amount.");
  const accountId = state.accounts.some((a) => a.id === input.accountId) ? input.accountId : null;
  if (amount > 0 && !accountId) fail("Choose the account your salary arrives in.");
  return { ...state, salary: { amount, accountId } };
}

// ---------- counters (per month) ----------

function requireUnit(value) {
  if (!Number.isSafeInteger(value) || value <= 0 || value > MAX_AMOUNT) fail("Enter the price of one, for example 2,55.");
  return value;
}

function updateCounters(state, key, change) {
  return updateMonth(state, key, (month) => ({ ...month, counters: change(month.counters ?? []) }));
}

export function addCounter(state, key, input) {
  const name = requireName(input?.name, "counter");
  const unit = requireUnit(input.unit);
  return updateCounters(state, key, (counters) => {
    requireUniqueName(counters, name, "counter");
    if (counters.length >= LIMITS.list) fail("That is too many counters.");
    return [...counters, { id: createId(), name, icon: cleanIcon(input.icon, "ticket"), color: cleanColor(input.color), unit, count: 0 }];
  });
}

export function updateCounter(state, key, id, input) {
  const name = requireName(input?.name, "counter");
  const unit = requireUnit(input.unit);
  return updateCounters(state, key, (counters) => {
    requireUniqueName(counters, name, "counter", id);
    return counters.map((c) =>
      c.id === id ? { ...c, name, unit, icon: cleanIcon(input.icon, c.icon), color: cleanColor(input.color, c.color) } : c);
  });
}

export function removeCounter(state, key, id) {
  return updateCounters(state, key, (counters) => counters.filter((c) => c.id !== id));
}

/** Sets a counter's tally, kept between 0 and the limit. */
export function setCounterCount(state, key, id, count) {
  const next = Math.max(0, Math.min(LIMITS.count, Math.round(Number(count) || 0)));
  return updateCounters(state, key, (counters) => counters.map((c) => (c.id === id ? { ...c, count: next } : c)));
}

export function clearOpening(state, key) {
  return updateMonth(state, key, (month) => ({ ...month, opening: null }));
}

// ---------- categories (per month) ----------

export function addCategory(state, key, input) {
  const name = requireName(input?.name, "category");
  return updateMonth(state, key, (month) => {
    requireUniqueName(month.categories, name, "category");
    if (month.categories.length >= LIMITS.list) fail("That is too many categories.");
    const category = { id: createId(), name, icon: cleanIcon(input.icon, "tag"), color: cleanColor(input.color) };
    return { ...month, categories: [...month.categories, category] };
  });
}

export function updateCategory(state, key, id, input) {
  const name = requireName(input?.name, "category");
  return updateMonth(state, key, (month) => {
    if (!month.categories.some((c) => c.id === id)) fail("That category no longer exists.");
    requireUniqueName(month.categories, name, "category", id);
    const categories = month.categories.map((c) =>
      c.id === id ? { ...c, name, icon: cleanIcon(input.icon, c.icon), color: cleanColor(input.color, c.color) } : c);
    return { ...month, categories };
  });
}

/** Removes a category from one month, together with that month's payments in it. */
export function removeCategory(state, key, id) {
  const next = updateMonth(state, key, (month) => ({
    ...month,
    categories: month.categories.filter((c) => c.id !== id),
  }));
  const entries = next.entries.filter(
    (e) => !(e.type === "expense" && e.categoryId === id && monthKeyOf(e.date) === key));
  return { ...next, entries };
}

// ---------- accounts ----------

export function addAccount(state, input) {
  const name = requireName(input?.name, "account");
  requireUniqueName(state.accounts, name, "account");
  if (state.accounts.length >= LIMITS.list) fail("That is too many accounts.");
  const account = {
    id: createId(), name, icon: cleanIcon(input.icon, "wallet"), color: cleanColor(input.color), archived: false,
    invest: input.invest === true,
  };
  return { ...state, accounts: [...state.accounts, account] };
}

export function updateAccount(state, id, input) {
  const name = requireName(input?.name, "account");
  requireUniqueName(state.accounts, name, "account", id);
  const accounts = state.accounts.map((a) =>
    a.id === id
      ? {
        ...a, name, icon: cleanIcon(input.icon, a.icon), color: cleanColor(input.color, a.color),
        archived: typeof input.archived === "boolean" ? input.archived : a.archived,
        invest: typeof input.invest === "boolean" ? input.invest : a.invest === true,
      }
      : a);
  return { ...state, accounts };
}

export function isAccountUsed(state, id) {
  const inEntries = state.entries.some((e) => e.accountId === id || e.toAccountId === id);
  const inOpenings = Object.values(state.months).some((m) => m.opening && m.opening[id]);
  return inEntries || inOpenings;
}

/** Deletes an unused account. A used one is archived instead, so past months keep adding up. */
export function removeAccount(state, id) {
  if (isAccountUsed(state, id)) {
    return { ...state, accounts: state.accounts.map((a) => (a.id === id ? { ...a, archived: true } : a)) };
  }
  if (state.accounts.filter((a) => !a.archived && a.id !== id).length === 0) fail("Keep at least one account.");
  return { ...state, accounts: state.accounts.filter((a) => a.id !== id) };
}

// ---------- income sources ----------

export function addSource(state, input) {
  const name = requireName(input?.name, "income source");
  requireUniqueName(state.sources, name, "income source");
  if (state.sources.length >= LIMITS.list) fail("That is too many income sources.");
  const source = { id: createId(), name, icon: cleanIcon(input.icon, "hand-coins"), color: cleanColor(input.color) };
  return { ...state, sources: [...state.sources, source] };
}

export function updateSource(state, id, input) {
  const name = requireName(input?.name, "income source");
  requireUniqueName(state.sources, name, "income source", id);
  const sources = state.sources.map((s) =>
    s.id === id ? { ...s, name, icon: cleanIcon(input.icon, s.icon), color: cleanColor(input.color, s.color) } : s);
  return { ...state, sources };
}

export function isSourceUsed(state, id) {
  return state.entries.some((e) => e.type === "income" && e.sourceId === id);
}

export function removeSource(state, id) {
  if (isSourceUsed(state, id)) fail("This source has income logged. Delete or move that income first.");
  if (state.sources.length <= 1) fail("Keep at least one income source.");
  return { ...state, sources: state.sources.filter((s) => s.id !== id) };
}

// ---------- fixed yearly expenses (per year) ----------

function updateYear(state, year, change) {
  const ready = ensureYear(state, year);
  const yearKey = String(year);
  return { ...ready, years: { ...ready.years, [yearKey]: change(ready.years[yearKey]) } };
}

function requireAnnual(value) {
  if (!Number.isSafeInteger(value) || value < 0 || value > MAX_AMOUNT) fail("Enter a valid yearly amount.");
  return value;
}

export function addFixedItem(state, year, input) {
  const name = requireName(input?.name, "fixed expense");
  const annual = requireAnnual(input.annual);
  return updateYear(state, year, (y) => {
    requireUniqueName(y.fixed, name, "fixed expense");
    if (y.fixed.length >= LIMITS.list) fail("That is too many fixed expenses.");
    const item = { id: createId(), name, icon: cleanIcon(input.icon, "repeat"), color: cleanColor(input.color), annual };
    return { ...y, fixed: [...y.fixed, item] };
  });
}

export function updateFixedItem(state, year, id, input) {
  const name = requireName(input?.name, "fixed expense");
  const annual = requireAnnual(input.annual);
  return updateYear(state, year, (y) => {
    requireUniqueName(y.fixed, name, "fixed expense", id);
    const fixed = y.fixed.map((f) =>
      f.id === id ? { ...f, name, annual, icon: cleanIcon(input.icon, f.icon), color: cleanColor(input.color, f.color) } : f);
    return { ...y, fixed };
  });
}

/** Removes a fixed expense from one year, together with that year's payments for it. */
export function removeFixedItem(state, year, id) {
  const next = updateYear(state, year, (y) => ({ ...y, fixed: y.fixed.filter((f) => f.id !== id) }));
  const entries = next.entries.filter(
    (e) => !(e.type === "fixed" && e.fixedId === id && yearOf(monthKeyOf(e.date)) === Number(year)));
  return { ...next, entries };
}

// ---------- entries ----------

/** Returns a clean entry or throws ValidationError. `state` must already contain the entry's month. */
export function normalizeEntry(state, input) {
  if (!input || !ENTRY_TYPES.includes(input.type)) fail("Choose what kind of entry this is.");
  if (!isAmount(input.amount)) fail("Enter an amount greater than zero.");
  if (!isISODate(input.date)) fail("Choose a valid date.");

  const key = monthKeyOf(input.date);
  const hasAccount = (id) => state.accounts.some((a) => a.id === id);
  const base = {
    id: typeof input.id === "string" && input.id ? input.id : createId(),
    type: input.type,
    date: input.date,
    amount: input.amount,
    note: cleanNote(input.note),
  };
  // Entries without an account are allowed only for imported totals and for
  // money that the opening amount already reflects.
  const loose = input.summary === true || input.inOpening === true;

  if (input.type === "expense") {
    if (!state.months[key]?.categories.some((c) => c.id === input.categoryId)) fail("Choose a category.");
    if (!loose && !hasAccount(input.accountId)) fail("Choose the account you paid from.");
    return { ...base, categoryId: input.categoryId, ...accountPart(input, hasAccount) };
  }
  if (input.type === "income") {
    if (!state.sources.some((s) => s.id === input.sourceId)) fail("Choose an income source.");
    if (!loose && !hasAccount(input.accountId)) fail("Choose the account the money went into.");
    return { ...base, sourceId: input.sourceId, ...accountPart(input, hasAccount) };
  }
  if (input.type === "transfer") {
    if (!hasAccount(input.accountId)) fail("Choose the account the money left.");
    if (!hasAccount(input.toAccountId)) fail("Choose the account the money went to.");
    if (input.accountId === input.toAccountId) fail("Choose two different accounts.");
    return { ...base, accountId: input.accountId, toAccountId: input.toAccountId };
  }
  if (input.type === "adjust") {
    // A balance correction: moves one account up or down without counting as income or an expense.
    if (!hasAccount(input.accountId)) fail("Choose the account to adjust.");
    if (!DIRECTIONS.includes(input.direction)) fail("Choose whether the balance goes up or down.");
    return { ...base, accountId: input.accountId, direction: input.direction };
  }
  // fixed
  const year = String(yearOf(key));
  if (!state.years[year]?.fixed.some((f) => f.id === input.fixedId)) fail("Choose which fixed expense this is.");
  if (!PAID_BY.includes(input.paidBy)) fail("Choose who paid.");
  if (input.paidBy === "parents") return { ...base, fixedId: input.fixedId, paidBy: "parents" };
  if (!hasAccount(input.accountId)) fail("Choose the account you paid from.");
  return { ...base, fixedId: input.fixedId, paidBy: "me", accountId: input.accountId };
}

function accountPart(input, hasAccount) {
  if (hasAccount(input.accountId)) return { accountId: input.accountId };
  return {
    ...(input.summary === true ? { summary: true } : {}),
    ...(input.inOpening === true ? { inOpening: true } : {}),
  };
}

export function addEntry(state, input) {
  if (!isISODate(input?.date)) fail("Choose a valid date.");
  if (state.entries.length >= LIMITS.entries) fail("The app is full. Export a backup and remove old data.");
  const ready = ensureMonth(state, monthKeyOf(input.date));
  const entry = normalizeEntry(ready, { ...input, id: createId() });
  return { ...ready, entries: [...ready.entries, entry] };
}

export function updateEntry(state, id, input) {
  if (!state.entries.some((e) => e.id === id)) fail("That entry no longer exists.");
  if (!isISODate(input?.date)) fail("Choose a valid date.");
  const ready = ensureMonth(state, monthKeyOf(input.date));
  const entry = normalizeEntry(ready, { ...input, id });
  return { ...ready, entries: ready.entries.map((e) => (e.id === id ? entry : e)) };
}

export function removeEntry(state, id) {
  return { ...state, entries: state.entries.filter((e) => e.id !== id) };
}

// ---------- import: rebuild a trusted state from untrusted data ----------

function cleanList(raw, build, what) {
  if (!Array.isArray(raw)) fail(`The file has no valid list of ${what}.`);
  if (raw.length > LIMITS.list) fail(`The file has too many ${what}.`);
  const seen = new Set();
  const out = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") fail(`The file has a broken entry in ${what}.`);
    const id = typeof item.id === "string" && item.id.length > 0 && item.id.length <= 64 ? item.id : null;
    const name = cleanName(item.name);
    if (!id || !name || seen.has(id)) fail(`The file has a broken entry in ${what}.`);
    seen.add(id);
    out.push(build(item, id, name));
  }
  return out;
}

/**
 * Validates data read from a backup file and returns a clean state built only
 * from known fields. Throws ValidationError when the file cannot be trusted.
 */
export function sanitizeState(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) fail("This is not a backup file from this app.");
  if (raw.version !== SCHEMA_VERSION) fail("This backup was made by a different version of the app.");

  const accounts = cleanList(raw.accounts, (a, id, name) => ({
    id, name, icon: cleanIcon(a.icon, "wallet"), color: cleanColor(a.color), archived: a.archived === true,
    invest: a.invest === true,
  }), "accounts");
  const sources = cleanList(raw.sources, (s, id, name) => ({
    id, name, icon: cleanIcon(s.icon, "hand-coins"), color: cleanColor(s.color),
  }), "income sources");
  if (accounts.length === 0 || sources.length === 0) fail("The backup needs at least one account and one income source.");
  const cleanCategory = (c, id, name) => ({ id, name, icon: cleanIcon(c.icon, "tag"), color: cleanColor(c.color) });
  const accountIds = new Set(accounts.map((a) => a.id));

  const years = {};
  const rawYears = raw.years && typeof raw.years === "object" ? raw.years : {};
  for (const [yearKey, value] of Object.entries(rawYears)) {
    if (!/^\d{4}$/.test(yearKey)) fail("The backup has an invalid year.");
    years[yearKey] = {
      fixed: cleanList(value?.fixed ?? [], (f, id, name) => {
        if (!Number.isSafeInteger(f.annual) || f.annual < 0 || f.annual > MAX_AMOUNT) fail("A fixed expense has an invalid amount.");
        return { id, name, icon: cleanIcon(f.icon, "repeat"), color: cleanColor(f.color), annual: f.annual };
      }, "fixed expenses"),
    };
  }

  const months = {};
  const rawMonths = raw.months && typeof raw.months === "object" ? raw.months : {};
  for (const [key, value] of Object.entries(rawMonths)) {
    if (!isMonthKey(key)) fail("The backup has an invalid month.");
    let opening = null;
    if (value?.opening && typeof value.opening === "object") {
      opening = {};
      for (const [accountId, cents] of Object.entries(value.opening)) {
        if (!accountIds.has(accountId) || !isBalance(cents)) fail("The backup has an invalid opening balance.");
        opening[accountId] = cents;
      }
    }
    const salary = Number.isSafeInteger(value?.salary) && value.salary >= 0 && value.salary <= MAX_AMOUNT ? value.salary : 0;
    const counters = cleanList(value?.counters ?? [], (c, id, name) => {
      if (!Number.isSafeInteger(c.unit) || c.unit <= 0 || c.unit > MAX_AMOUNT) fail("A counter has an invalid price.");
      const count = Number.isSafeInteger(c.count) && c.count >= 0 && c.count <= LIMITS.count ? c.count : 0;
      return { id, name, icon: cleanIcon(c.icon, "ticket"), color: cleanColor(c.color), unit: c.unit, count };
    }, "counters");
    months[key] = { opening, salary, categories: cleanList(value?.categories ?? [], cleanCategory, "categories"), counters };
  }

  let state = {
    version: SCHEMA_VERSION,
    accounts,
    sources,
    salary: {
      amount: Number.isSafeInteger(raw.salary?.amount) && raw.salary.amount >= 0 && raw.salary.amount <= MAX_AMOUNT ? raw.salary.amount : 0,
      accountId: accountIds.has(raw.salary?.accountId) ? raw.salary.accountId : null,
    },
    years,
    months,
    entries: [],
    defaultCategories: cleanList(raw.defaultCategories ?? [], cleanCategory, "categories"),
  };
  for (const key of Object.keys(months)) state = ensureYear(state, yearOf(key));

  if (!Array.isArray(raw.entries)) fail("The backup has no valid list of entries.");
  if (raw.entries.length > LIMITS.entries) fail("The backup has too many entries.");
  const seen = new Set();
  const entries = raw.entries.map((item) => {
    if (!item || typeof item !== "object" || !isISODate(item.date)) fail("The backup has a broken entry.");
    if (!state.months[monthKeyOf(item.date)]) fail("The backup has an entry in a month it does not describe.");
    const entry = normalizeEntry(state, item);
    if (entry.id.length > 64 || seen.has(entry.id)) fail("The backup has a duplicated entry.");
    seen.add(entry.id);
    return entry;
  });
  return { ...state, entries };
}
