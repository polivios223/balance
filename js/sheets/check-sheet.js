// Month-end check: compare what the app worked out with what the accounts really hold,
// and settle each difference as a forgotten entry or as a plain balance adjustment.

import { monthSummary } from "../calc.js";
import { formatMoney, formatSigned, monthKeyOf, monthName, parseAmount, toInputText } from "../format.js";
import { addEntry } from "../model.js";
import { dispatch, getState } from "../store.js";
import { esc, toast } from "../ui/dom.js";
import { badge, formError } from "../ui/parts.js";
import { openSheet, refreshSheet } from "../ui/sheet.js";
import { openEntrySheet } from "./entry.js";

/** `date` is the day new entries get (today for the current month). `focusId`: the account to bring into view. */
export function openCheckSheet(key, date, focusId = null) {
  const first = monthSummary(getState(), key);
  const blocked = first.unassigned !== 0;
  const texts = Object.fromEntries(first.accounts.map((a) => [a.account.id, toInputText(a.closing)]));
  let error = "";

  const rowsNow = () => monthSummary(getState(), key).accounts
    .filter((a) => !a.account.archived || a.closing !== 0)
    .map((a) => {
      const real = parseAmount(texts[a.account.id] ?? "", { allowNegative: true });
      return { ...a, real, diff: real === null ? null : real - a.closing };
    });

  const settle = (id, how) => {
    const row = rowsNow().find((r) => r.account.id === id);
    if (!row || !row.diff) return;
    const amount = Math.abs(row.diff);
    if (how === "adjust") {
      const result = dispatch((state) => addEntry(state, {
        type: "adjust", date, amount, accountId: id, direction: row.diff > 0 ? "up" : "down", note: "Balance check",
      }));
      if (!result.ok) {
        error = result.message;
        refreshSheet();
        return;
      }
      error = "";
      toast(`${row.account.name} adjusted`);
      return;
    }
    openEntrySheet({ type: row.diff > 0 ? "income" : "expense", date, prefill: { amountText: toInputText(amount), accountId: id } });
  };

  // Adjustments are not listed on the month page; this is the one place to take them back.
  const undoAll = () => {
    const result = dispatch((state) => ({
      ...state,
      entries: state.entries.filter((e) => !(e.type === "adjust" && monthKeyOf(e.date) === key)),
    }));
    if (result.ok) toast("Adjustments removed");
  };

  const adjustedLine = () => {
    const m = monthSummary(getState(), key);
    if (!m.adjustments.length) return "";
    return `
      <div class="check__adjusted">
        <span>Adjusted this month <span class="num">${formatSigned(m.adjusted)}</span></span>
        <button class="link-btn" data-action="undo-adjustments">Undo</button>
      </div>`;
  };

  const difference = (row) => {
    if (row.real === null) return `<p class="check__note neg">Not a valid amount.</p>`;
    if (row.diff === 0) return "";
    const more = row.diff > 0;
    return `
      <div class="check__diff">
        <p class="check__note">${formatMoney(Math.abs(row.diff))} ${more ? "more" : "less"} than the app expects</p>
        <div class="check__actions">
          <button class="btn btn--ghost btn--sm" data-action="${more ? "as-income" : "as-expense"}" data-id="${esc(row.account.id)}">${more ? "Log as income" : "Log as expense"}</button>
          <button class="btn btn--ghost btn--sm" data-action="adjust" data-id="${esc(row.account.id)}">Just adjust</button>
        </div>
      </div>`;
  };

  const render = () => {
    if (blocked) {
      return `<p class="sheet__text">${esc(monthName(key))} holds imported monthly totals that are not tied to an account, so the app cannot work out what each account should hold. Use this check on months you log yourself.</p>`;
    }
    const rows = rowsNow();
    const open = rows.filter((r) => r.diff !== 0).length;
    const list = rows.map((row) => `
      <div class="check__row">
        <div class="check__top">
          ${badge(row.account.icon, row.account.color)}
          <label class="check__name" for="check-${esc(row.account.id)}">${esc(row.account.name)}<span class="row__hint">App says ${formatMoney(row.closing)}</span></label>
          <input class="input input--amount check__input" id="check-${esc(row.account.id)}" type="text" inputmode="decimal" name="${esc(row.account.id)}" value="${esc(texts[row.account.id] ?? "")}" autocomplete="off" aria-label="Real balance of ${esc(row.account.name)}">
        </div>
        ${difference(row)}
      </div>`).join("");
    return `
      <p class="sheet__text">Type what each account really holds right now. Where it differs from the app, log what you forgot, or just adjust the balance. An adjustment is not counted as income or an expense, which suits investments that moved.</p>
      <div class="check">${list}</div>
      ${adjustedLine()}
      ${formError(error)}
      <p class="check__status ${open ? "is-off" : "is-ok"}" aria-live="polite">${open ? `${open} ${open === 1 ? "account differs" : "accounts differ"}` : "Everything matches."}</p>
      <button class="btn btn--primary btn--block" data-action="sheet-close">Done</button>`;
  };

  openSheet({
    title: "Check balances",
    tall: true,
    render,
    actions: {
      adjust: (el) => settle(el.dataset.id, "adjust"),
      "undo-adjustments": undoAll,
      "as-expense": (el) => settle(el.dataset.id, "entry"),
      "as-income": (el) => settle(el.dataset.id, "entry"),
    },
    onMount: (sheetEl) => {
      if (!focusId) return;
      const field = [...sheetEl.querySelectorAll(".check__input")].find((input) => input.name === focusId);
      focusId = null; // only the first time the sheet appears
      if (!field) return;
      field.focus({ preventScroll: true });
      field.select();
      // Once the sheet has settled in place; while it slides in, positions are off.
      requestAnimationFrame(() => field.scrollIntoView({ block: "nearest" }));
    },
    onInput: (el, event) => {
      if (!(el.name in texts)) return;
      texts[el.name] = el.value;
      // Repaint once typing in the field is finished, so the keyboard is not interrupted.
      if (event.type === "change") refreshSheet();
    },
    onKey: (event) => {
      if (event.key === "Enter" && event.target instanceof HTMLInputElement) event.target.blur();
    },
  });
}
