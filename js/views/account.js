// One account in the month on screen: what it holds, what it opened with, and what moved it.
// Every figure comes from calc.js; this screen has no field that writes a balance directly.

import { accountEntries } from "../activity.js";
import { monthSummary } from "../calc.js";
import { addMonths, formatMoney, monthLabel, monthName } from "../format.js";
import { openCheckSheet } from "../sheets/check-sheet.js";
import { openEntrySheet } from "../sheets/entry.js";
import { openOpeningSheet } from "../sheets/month-sheets.js";
import { getState } from "../store.js";
import { esc, euro } from "../ui/dom.js";
import { ledger } from "../ui/ledger.js";
import { currentMonthKey, getUI, setUI } from "../ui/nav.js";
import { badge, card, emptyState, fitClass, money, navRow, switcher } from "../ui/parts.js";
import { resetActivity } from "./activity.js";
import { defaultDateFor } from "./month.js";

export function render() {
  const state = getState();
  const ui = getUI();
  const key = ui.monthKey;
  const m = monthSummary(state, key);
  const row = m.accounts.find((a) => a.account.id === ui.sub?.id);
  const back = { backAction: "account-back", backLabel: `Back to ${monthLabel(key)}` };
  if (!row) {
    return `${switcher({ label: "Account", ...back })}${card({ cls: "card--bare", body: emptyState({ iconName: "circle-help", title: "This account no longer exists", text: "Go back to the month to see your accounts." }) })}`;
  }
  const { account } = row;
  const entries = accountEntries(state, account.id, key);
  const isCurrent = key === currentMonthKey();
  const text = formatMoney(row.closing);
  const label = isCurrent ? "Current balance" : `Balance at the end of ${monthName(key)}`;
  const source = m.opening.source === "manual" ? "" : m.opening.source === "carried" ? `Carried over from ${monthName(addMonths(key, -1))}` : "Not set yet";
  const imported = m.unassigned !== 0 || m.byCategory.some((c) => c.entries.some((e) => !e.accountId)) || m.bySource.some((s) => s.entries.some((e) => !e.accountId))
    ? `<p class="footnote footnote--left">${esc(monthName(key))} also holds imported amounts that are not tied to any account. They are not part of this list.</p>`
    : "";
  return `
    ${switcher({
      label: account.name,
      lead: badge(account.icon, account.color, { size: "lg" }),
      sub: `${monthLabel(key)}${account.archived ? " · Archived" : ""}`,
      ...back,
    })}
    <section class="hero">
      <span class="hero__label">${esc(label)}</span>
      <span class="hero__value num${fitClass(text)}${row.closing < 0 ? " neg" : ""}" data-top="Balance" data-count-key="account-${esc(account.id)}-${key}" data-count="${row.closing}">${euro(text)}</span>
    </section>
    <section class="card card--bare">
      <div class="row row--static">
        <span class="row__name">Opening balance${source ? `<span class="row__hint">${esc(source)}</span>` : ""}</span>
        <span class="row__end">${money(row.opening, { cls: "row__value" })}</span>
      </div>
      ${navRow({ action: "account-opening", iconName: "pencil", plain: true, label: "Edit opening balances" })}
      ${navRow({ action: "account-check", iconName: "circle-check", plain: true, label: "Check against real balance" })}
    </section>
    ${card({
      title: "Activity",
      aside: entries.length ? `<span class="card__count">${entries.length} ${entries.length === 1 ? "entry" : "entries"}</span>` : "",
      body: `
        ${entries.length
          ? `<div class="led-list">${ledger(state, entries, { accountId: account.id })}</div>`
          : emptyState({ iconName: "receipt", color: account.color, title: `Nothing moved in ${monthName(key)}`, text: `No entry changed ${account.name} in this month.` })}
        ${imported}
        ${navRow({ action: "account-all", iconName: "list", plain: true, label: `All activity of ${account.name}` })}`,
    })}`;
}

export const actions = {
  "account-back": () => setUI({ sub: null }),
  "account-opening": () => openOpeningSheet(getUI().monthKey, getUI().sub?.id ?? null),
  "account-check": () => openCheckSheet(getUI().monthKey, defaultDateFor(getUI().monthKey), getUI().sub?.id ?? null),
  "account-all": () => {
    resetActivity({ accountId: getUI().sub?.id ?? null });
    setUI({ sub: { kind: "activity", from: getUI().sub } });
  },
  "edit-entry": (el) => {
    const entry = getState().entries.find((e) => e.id === el.dataset.id);
    if (entry) openEntrySheet({ entry });
  },
};
