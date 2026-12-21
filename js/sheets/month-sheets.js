// Sheets that belong to one month: its opening balances and its category list.

import { icon } from "../icons.js";
import { entriesOfMonth, monthOpening, monthSalary } from "../calc.js";
import { addMonths, formatMoney, makeMonthKey, monthKeyOf, monthLabel, monthName, parseAmount, shortMonth, todayISO, toInputText, yearOf } from "../format.js";
import { addCategory, clearOpening, ensureMonth, removeCategory, setOpening, updateCategory } from "../model.js";
import { dispatch, getState } from "../store.js";
import { esc, toast } from "../ui/dom.js";
import { badge, formError } from "../ui/parts.js";
import { closeSheet, openSheet, refreshSheet } from "../ui/sheet.js";
import { openItemEditor } from "./item-editor.js";

// ---------- opening balances ----------

/** `focusId`: the account whose field should be ready for typing. */
export function openOpeningSheet(key, focusId = null) {
  const state = getState();
  const opening = monthOpening(state, key);
  const accounts = state.accounts.filter((a) => !a.archived || opening.byAccount[a.id] !== 0);
  let texts = Object.fromEntries(
    accounts.map((a) => [a.id, opening.source === "none" ? "" : toInputText(opening.byAccount[a.id])]));
  let salaryText = toInputText(monthSalary(state, key));
  let error = "";

  const total = () => accounts.reduce((sum, a) => sum + (parseAmount(texts[a.id] || "0", { allowNegative: true }) ?? 0), 0);

  const save = () => {
    const balances = {};
    for (const account of accounts) {
      const cents = parseAmount(texts[account.id] || "0", { allowNegative: true });
      if (cents === null) {
        error = `The amount for ${account.name} is not a valid number.`;
        refreshSheet();
        return;
      }
      balances[account.id] = cents;
    }
    const salary = parseAmount(salaryText === "" ? "0" : salaryText);
    if (salary === null) {
      error = "The salary amount is not a valid number.";
      refreshSheet();
      return;
    }
    const result = dispatch((s) => setOpening(s, key, balances, salary));
    if (!result.ok) {
      error = result.message;
      refreshSheet();
      return;
    }
    closeSheet();
    toast("Opening balances saved");
  };

  const useCarried = () => {
    const result = dispatch((s) => clearOpening(s, key));
    if (!result.ok) {
      error = result.message;
      refreshSheet();
      return;
    }
    closeSheet();
    toast(`Using ${monthName(addMonths(key, -1))}'s remaining amounts`);
  };

  const intro = opening.source === "carried"
    ? `${monthName(addMonths(key, -1))}'s remaining amounts plus your salary. Correct anything that changed, then save.`
    : `What was in each account at the start of ${monthName(key)}, with your salary included?`;

  openSheet({
    title: `Opening balances`,
    tall: true,
    render: () => `
      <p class="sheet__text">${esc(intro)}</p>
      <div class="rows">
        ${accounts.map((a) => `
          <label class="row row--input">
            ${badge(a.icon, a.color)}
            <span class="row__name">${esc(a.name)}</span>
            <input class="input input--amount" type="text" inputmode="decimal" name="${esc(a.id)}" value="${esc(texts[a.id] ?? "")}" placeholder="0" autocomplete="off" aria-label="${esc(a.name)} opening balance">
          </label>`).join("")}
      </div>
      <div class="total-line"><span>Total opening balance</span><span id="opening-total" class="num">${formatMoney(total())}</span></div>
      <label class="row row--input row--plain">
        <span class="row__name">Salary included in these amounts</span>
        <input class="input input--amount" type="text" inputmode="decimal" name="__salary" value="${esc(salaryText)}" placeholder="0" autocomplete="off" aria-label="Salary included in these amounts, in euros">
      </label>
      ${opening.source === "manual" ? `<button class="link-btn link-btn--block" data-action="use-carried">Use last month's remaining amounts instead</button>` : ""}
      <div class="sticky-foot">
        ${formError(error)}
        <button class="btn btn--primary btn--block" data-action="save">Save opening balances</button>
      </div>`,
    actions: { save, "use-carried": useCarried },
    onMount: (sheetEl) => {
      if (!focusId) return;
      const field = [...sheetEl.querySelectorAll(".input--amount")].find((input) => input.name === focusId);
      focusId = null; // only the first time the sheet appears
      if (!field) return;
      field.focus({ preventScroll: true });
      field.select();
      field.scrollIntoView({ block: "center" });
    },
    onInput: (el) => {
      if (el.name === "__salary") {
        salaryText = el.value;
        error = "";
        return;
      }
      if (!(el.name in texts)) return;
      texts = { ...texts, [el.name]: el.value };
      error = "";
      const out = document.getElementById("opening-total");
      if (out) out.textContent = formatMoney(total());
    },
    onKey: (event) => {
      if (event.key === "Enter" && event.target instanceof HTMLInputElement) save();
    },
  });
}

// ---------- categories of one month ----------

function editCategory(key, category) {
  const used = category
    ? entriesOfMonth(getState(), key).filter((e) => e.type === "expense" && e.categoryId === category.id).length
    : 0;
  openItemEditor({
    noun: "category",
    item: category,
    defaults: { icon: "tag", color: "c1" },
    save: (values) => (state) =>
      category ? updateCategory(state, key, category.id, values) : addCategory(state, key, values),
    remove: category && {
      label: "Remove",
      confirmBody: used
        ? `It will be removed from ${monthLabel(key)} together with its ${used} payment${used === 1 ? "" : "s"} in that month. Other months are not changed.`
        : `It will be removed from ${monthLabel(key)}. Other months are not changed.`,
      run: (state) => removeCategory(state, key, category.id),
      doneMessage: "Category removed",
    },
  });
}

export function openCategoriesSheet(key) {
  // Make sure the month exists so its list can be edited even before the first payment.
  if (!getState().months[key]) dispatch((s) => ensureMonth(s, key));
  openSheet({
    title: `Categories`,
    tall: true,
    render: () => {
      const categories = getState().months[key]?.categories ?? [];
      const rows = categories.map((c) => `
        <button class="row row--tap" data-action="edit" data-id="${esc(c.id)}">
          ${badge(c.icon, c.color)}
          <span class="row__name">${esc(c.name)}</span>
          <span class="row__end faint">${icon("pencil", { size: 16 })}</span>
        </button>`).join("");
      return `
        <p class="sheet__text">Categories for ${esc(monthLabel(key))}. Changes apply to this month only; next month starts with a copy of this list.</p>
        <div class="rows">${rows || `<p class="empty">No categories yet.</p>`}</div>
        <button class="btn btn--primary btn--block" data-action="add">${icon("plus", { size: 18 })}<span>Add category</span></button>`;
    },
    actions: {
      add: () => editCategory(key, null),
      edit: (el) => {
        const category = getState().months[key]?.categories.find((c) => c.id === el.dataset.id);
        if (category) editCategory(key, category);
      },
    },
  });
}

/** Twelve months of one year at a time; a dot marks the months that hold payments. */
export function openMonthPicker(currentKey, onPick) {
  let year = yearOf(currentKey);
  const thisMonth = monthKeyOf(todayISO());
  openSheet({
    title: "Go to month",
    render: () => {
      const used = new Set(getState().entries.map((e) => monthKeyOf(e.date)));
      const tiles = Array.from({ length: 12 }, (_, i) => {
        const key = makeMonthKey(year, i);
        const cls = `${key === currentKey ? " is-selected" : ""}${key === thisMonth ? " is-today" : ""}${used.has(key) ? " has-data" : ""}`;
        return `<button class="month-tile${cls}" data-action="pick" data-id="${key}" aria-pressed="${key === currentKey}" aria-label="${esc(monthLabel(key))}">${esc(shortMonth(key))}</button>`;
      }).join("");
      return `
        <div class="month-pick__year">
          <button class="icon-btn" data-action="year-back" aria-label="Previous year">${icon("chevron-left")}</button>
          <strong class="num">${year}</strong>
          <button class="icon-btn" data-action="year-on" aria-label="Next year">${icon("chevron-right")}</button>
        </div>
        <div class="month-pick">${tiles}</div>
        <button class="btn btn--ghost btn--block" data-action="pick" data-id="${thisMonth}">This month</button>`;
    },
    actions: {
      "year-back": () => {
        year -= 1;
        refreshSheet();
      },
      "year-on": () => {
        year += 1;
        refreshSheet();
      },
      pick: (el) => {
        closeSheet();
        onPick(el.dataset.id);
      },
    },
  });
}
