// The "add / edit" sheet: amount keypad, then where the money went.

import { icon } from "../icons.js";
import { fixedStatus } from "../calc.js";
import { formatMoney, formatNumber, isISODate, monthKeyOf, monthLabel, parseAmount, toInputText, yearOf } from "../format.js";
import { addEntry, ensureMonth, removeEntry, updateEntry } from "../model.js";
import { dispatch, getPref, getState, setPref } from "../store.js";
import { esc, toast } from "../ui/dom.js";
import { getUI } from "../ui/nav.js";
import { formError, pickTile, segmented } from "../ui/parts.js";
import { pop, shake } from "../ui/motion.js";
import { closeSheet, confirmSheet, openSheet, refreshSheet } from "../ui/sheet.js";
import { flashSaved } from "../ui/tabbar.js";

const TYPES = [
  { value: "expense", label: "Expense" },
  { value: "income", label: "Income" },
  { value: "transfer", label: "Transfer" },
  { value: "fixed", label: "Fixed" },
];
const TYPE_NOUN = { expense: "Expense", income: "Income", transfer: "Transfer", fixed: "Fixed payment", adjust: "Balance adjustment" };
// Laid out like a phone keypad: three columns, with the comma and delete either side of zero.
const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", ",", "0", "back"];
const MAX_WHOLE_DIGITS = 8;

/** Applies one keypad press to the amount text ("12,5"). Pure. */
export function pressKey(text, key) {
  if (key === "back") return text.slice(0, -1);
  const [whole, frac] = text.split(",");
  if (key === ",") return text.includes(",") ? text : `${text === "" ? "0" : text},`;
  if (!/^\d$/.test(key)) return text;
  if (frac !== undefined) return frac.length >= 2 ? text : text + key;
  if (whole === "0") return key;
  return whole.length >= MAX_WHOLE_DIGITS ? text : text + key;
}

/** "1234,5" -> "1.234,5" for the big display. */
function displayAmount(text) {
  if (text === "") return "0";
  const [whole, frac] = text.split(",");
  const grouped = formatNumber(Number(whole || "0") * 100);
  return frac === undefined ? grouped : `${grouped},${frac}`;
}

function activeAccounts(state, keepId) {
  return state.accounts.filter((a) => !a.archived || a.id === keepId);
}

function initialForm(state, { entry, type, date, fixedId, prefill }) {
  if (entry) {
    return {
      editingId: entry.id,
      summary: entry.summary === true,
      inOpening: entry.inOpening === true,
      type: entry.type,
      amountText: toInputText(entry.amount),
      date: entry.date,
      note: entry.note || "",
      categoryId: entry.categoryId ?? null,
      accountId: entry.accountId ?? null,
      toAccountId: entry.toAccountId ?? null,
      sourceId: entry.sourceId ?? null,
      fixedId: entry.fixedId ?? null,
      paidBy: entry.paidBy ?? "me",
      direction: entry.direction ?? "up",
      error: "",
    };
  }
  const remembered = getPref("lastAccount", null);
  const accounts = activeAccounts(state, null);
  const wanted = [prefill?.accountId, remembered].find((id) => accounts.some((a) => a.id === id));
  const accountId = wanted ?? accounts[0]?.id ?? null;
  return {
    editingId: null,
    summary: false,
    inOpening: false,
    type,
    amountText: prefill?.amountText ?? "",
    date,
    note: prefill?.note ?? "",
    categoryId: prefill?.categoryId ?? null,
    accountId,
    toAccountId: null,
    sourceId: state.sources.length === 1 ? state.sources[0].id : null,
    fixedId,
    paidBy: "me",
    direction: "up",
    error: "",
  };
}

/** Imported entries keep their special marks until the user gives them an account. */
function looseFlags(form) {
  return form.accountId ? {} : { summary: form.summary, inOpening: form.inOpening };
}

function toEntryInput(form) {
  const base = { type: form.type, date: form.date, amount: parseAmount(form.amountText) ?? 0, note: form.note };
  if (form.type === "expense") {
    return { ...base, categoryId: form.categoryId, accountId: form.accountId, ...looseFlags(form) };
  }
  if (form.type === "income") {
    return { ...base, sourceId: form.sourceId, accountId: form.accountId, ...looseFlags(form) };
  }
  if (form.type === "transfer") return { ...base, accountId: form.accountId, toAccountId: form.toAccountId };
  if (form.type === "adjust") return { ...base, accountId: form.accountId, direction: form.direction };
  return { ...base, fixedId: form.fixedId, paidBy: form.paidBy, accountId: form.accountId };
}

function accountTiles(state, action, selectedId, excludeId = null) {
  return activeAccounts(state, selectedId)
    .filter((a) => a.id !== excludeId)
    .map((a) => pickTile({ action, id: a.id, label: a.name, iconName: a.icon, color: a.color, selected: a.id === selectedId }))
    .join("");
}

function group(label, inner, { five = false } = {}) {
  return `<div class="field"><span class="field__label">${esc(label)}</span><div class="pick-grid pick-grid--sm${five ? " pick-grid--five" : ""}">${inner}</div></div>`;
}

const empty = (text) => `<span class="faint pick-grid__empty">${text}</span>`;

/** What "full amount" means for the chosen fixed expense: what is still unpaid, or the yearly figure. */
function fullAmountFor(state, form) {
  if (form.type !== "fixed" || !form.fixedId || !isISODate(form.date)) return null;
  const row = fixedStatus(state, yearOf(monthKeyOf(form.date))).items.find((i) => i.item.id === form.fixedId);
  if (!row || row.item.annual <= 0) return null;
  const partLeft = !form.editingId && row.left > 0 && row.left < row.item.annual;
  return { amount: partLeft ? row.left : row.item.annual, label: partLeft ? "Amount left" : "Full amount" };
}

function fieldsFor(state, form) {
  // Preview the entry's month so its own category and fixed lists show, without saving anything yet.
  const key = isISODate(form.date) ? monthKeyOf(form.date) : getUI().monthKey;
  const preview = ensureMonth(state, key);

  if (form.type === "expense") {
    const cats = preview.months[key].categories
      .map((c) => pickTile({ action: "pick-category", id: c.id, label: c.name, iconName: c.icon, color: c.color, selected: c.id === form.categoryId }))
      .join("");
    return group("Category", cats || empty("This month has no categories yet."))
      + group("Paid from", accountTiles(state, "pick-account", form.accountId), { five: true });
  }
  if (form.type === "income") {
    const sources = state.sources
      .map((s) => pickTile({ action: "pick-source", id: s.id, label: s.name, iconName: s.icon, color: s.color, selected: s.id === form.sourceId }))
      .join("");
    return group("Source", sources) + group("Into", accountTiles(state, "pick-account", form.accountId), { five: true });
  }
  if (form.type === "transfer") {
    return group("From", accountTiles(state, "pick-account", form.accountId), { five: true })
      + group("To", accountTiles(state, "pick-to", form.toAccountId, form.accountId), { five: true });
  }
  if (form.type === "adjust") {
    // A correction of one account. It stays a correction: it cannot be turned into income or an expense here.
    const direction = `<div class="field"><span class="field__label">The balance goes</span>${segmented({
      action: "pick-direction",
      value: form.direction,
      options: [{ value: "up", label: "Up" }, { value: "down", label: "Down" }],
    })}</div>`;
    return group("Account", accountTiles(state, "pick-account", form.accountId), { five: true }) + direction
      + `<p class="hint">${icon("info", { size: 16 })}<span>An adjustment changes this account and the remaining amount. It is not counted as income or as an expense.</span></p>`;
  }
  const fixed = preview.years[String(yearOf(key))].fixed
    .map((f) => pickTile({ action: "pick-fixed", id: f.id, label: f.name, iconName: f.icon, color: f.color, selected: f.id === form.fixedId }))
    .join("");
  const payer = `<div class="field"><span class="field__label">Who paid</span>${segmented({
    action: "pick-payer",
    value: form.paidBy,
    options: [{ value: "me", label: "Me" }, { value: "parents", label: "My parents" }],
  })}</div>`;
  const from = form.paidBy === "me"
    ? group("Paid from", accountTiles(state, "pick-account", form.accountId), { five: true })
    : `<p class="hint">${icon("info", { size: 16 })}<span>Counts as your expense, but no account balance changes.</span></p>`;
  const full = fullAmountFor(state, form);
  const fill = full
    ? `<button class="fill-btn" data-action="fill-full">${icon("check", { size: 16 })}<span>${full.label}</span><span class="num">${formatMoney(full.amount)}</span></button>`
    : "";
  return group("Fixed expense", fixed || empty("Add fixed expenses on the Fixed tab first.")) + fill + payer + from;
}

function render(state, form) {
  const keypad = KEYS.map((key) => {
    const label = key === "back" ? icon("delete", { size: 22 }) : key;
    const aria = key === "back" ? "Delete last digit" : key === "," ? "Decimal comma" : key;
    return `<button class="key" data-action="key" data-id="${key}" aria-label="${aria}">${label}</button>`;
  }).join("");
  const typePicker = form.editingId
    ? ""
    : segmented({ action: "set-type", options: TYPES, value: form.type });
  const verb = form.editingId ? "Save changes" : `Add ${TYPE_NOUN[form.type].toLowerCase()}`;
  return `
    <div class="entry-form">
    ${typePicker}
    <div class="amount" aria-live="polite">
      <span id="amount-value" class="amount__value${form.amountText === "" ? " is-empty" : ""}">${displayAmount(form.amountText)}</span>
      <span class="amount__cur">€</span>
    </div>
    <div class="keypad">${keypad}</div>
    ${fieldsFor(state, form)}
    <div class="field-pair">
      <label class="field">
        <span class="field__label">Date</span>
        <input class="input" type="date" name="date" value="${esc(form.date)}" required>
      </label>
      <label class="field field--grow">
        <span class="field__label">Note (optional)</span>
        <input class="input" type="text" name="note" value="${esc(form.note)}" maxlength="140" autocomplete="off" placeholder="What was it?">
      </label>
    </div>
    <div class="sticky-foot">
      ${formError(form.error)}
      <button class="btn btn--primary btn--block" data-action="save">${esc(verb)}</button>
    </div>
    </div>`;
}

/**
 * Opens the sheet. Pass `entry` to edit; otherwise `type`, `date` and (for a
 * fixed payment) `fixedId` set the starting point. `prefill` ({ amountText, note, accountId, categoryId })
 * starts a new entry with values; `onSaved` runs after a successful save.
 */
export function openEntrySheet({ entry = null, type = "expense", date, fixedId = null, prefill = null, onSaved = null } = {}) {
  let form = initialForm(getState(), { entry, type, date, fixedId, prefill });
  const set = (patch, { repaint = true } = {}) => {
    form = { ...form, error: "", ...patch };
    if (repaint) refreshSheet();
  };

  const showAmount = () => {
    const el = document.getElementById("amount-value");
    if (!el) return;
    el.textContent = displayAmount(form.amountText);
    el.classList.toggle("is-empty", form.amountText === "");
  };
  const amountEl = () => document.getElementById("amount-value");
  const press = (key) => {
    const next = pressKey(form.amountText, key);
    // A key that changes nothing (a third decimal, a ninth digit) is refused visibly.
    if (next === form.amountText) {
      if (key !== "back") shake(amountEl());
      return;
    }
    form = { ...form, amountText: next };
    showAmount();
    pop(amountEl());
  };

  const pickFixed = (id) => {
    const state = getState();
    const key = monthKeyOf(form.date);
    const row = isISODate(form.date) ? fixedStatus(state, yearOf(key)).items.find((i) => i.item.id === id) : null;
    const prefill = form.amountText === "" && row && row.left > 0 ? toInputText(row.left) : form.amountText;
    set({ fixedId: id, amountText: prefill });
  };

  const save = () => {
    if (parseAmount(form.amountText) === null || parseAmount(form.amountText) === 0) {
      set({ error: "Enter an amount greater than zero." });
      shake(amountEl()?.parentElement);
      return;
    }
    const input = toEntryInput(form);
    const result = dispatch((state) => (form.editingId ? updateEntry(state, form.editingId, input) : addEntry(state, input)));
    if (!result.ok) {
      set({ error: result.message });
      return;
    }
    if (form.accountId) setPref("lastAccount", form.accountId);
    closeSheet();
    flashSaved();
    onSaved?.();
    const key = monthKeyOf(form.date);
    const where = key === getUI().monthKey ? "" : ` to ${monthLabel(key)}`;
    toast(form.editingId ? "Changes saved" : `${TYPE_NOUN[form.type]} added${where}`);
  };

  const remove = async () => {
    const yes = await confirmSheet({
      title: "Delete this entry?",
      body: "It will be removed and every total will be recalculated.",
      confirmLabel: "Delete",
      danger: true,
    });
    if (!yes) return;
    const result = dispatch((state) => removeEntry(state, form.editingId));
    if (!result.ok) {
      set({ error: result.message });
      return;
    }
    closeSheet();
    toast("Entry deleted");
  };

  openSheet({
    title: form.editingId ? `Edit ${form.type === "adjust" ? "adjustment" : TYPE_NOUN[form.type].toLowerCase()}` : "New entry",
    tall: true,
    full: true, // same height for every entry type, so switching type does not make the sheet jump
    headEnd: () => (form.editingId
      ? `<button class="icon-btn icon-btn--danger" data-action="delete" aria-label="Delete this entry">${icon("trash-2", { size: 20 })}</button>`
      : ""),
    render: () => render(getState(), form),
    actions: {
      "set-type": (el) => set({ type: el.dataset.id }),
      key: (el) => press(el.dataset.id),
      "pick-category": (el) => set({ categoryId: el.dataset.id }),
      "pick-account": (el) => set({
        accountId: el.dataset.id,
        toAccountId: form.toAccountId === el.dataset.id ? null : form.toAccountId,
      }),
      "pick-to": (el) => set({ toAccountId: el.dataset.id }),
      "pick-source": (el) => set({ sourceId: el.dataset.id }),
      "pick-fixed": (el) => pickFixed(el.dataset.id),
      "pick-payer": (el) => set({ paidBy: el.dataset.id }),
      "pick-direction": (el) => set({ direction: el.dataset.id === "down" ? "down" : "up" }),
      "fill-full": () => {
        const full = fullAmountFor(getState(), form);
        if (full) set({ amountText: toInputText(full.amount) });
      },
      save,
      delete: remove,
    },
    onInput: (el) => {
      if (el.name === "note") set({ note: el.value }, { repaint: false });
      // A new date can mean a new month, with its own categories: repaint the choices.
      if (el.name === "date" && isISODate(el.value)) set({ date: el.value });
    },
    onKey: (event) => {
      if (event.target instanceof HTMLInputElement) return;
      if (/^\d$/.test(event.key)) press(event.key);
      else if (event.key === "," || event.key === ".") press(",");
      else if (event.key === "Backspace") press("back");
      else if (event.key === "Enter") save();
    },
  });
}
