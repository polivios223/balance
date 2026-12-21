// Entries as a dated ledger: shared by the Activity screen and an account's own history.

import { describeEntry, groupByDate, makeResolver } from "../activity.js";
import { icon } from "../icons.js";
import { formatMoney, MONTH_NAMES, monthIndexOf, monthKeyOf, todayISO, yearOf } from "../format.js";
import { esc, euro } from "./dom.js";
import { badge } from "./parts.js";

const MINUS = "\u2212";

/** "21 December", with the year when it is not this year's. */
export function dayHeading(isoDate, today = todayISO()) {
  const key = monthKeyOf(isoDate);
  const text = `${Number(isoDate.slice(8, 10))} ${MONTH_NAMES[monthIndexOf(key)]}`;
  return yearOf(key) === yearOf(monthKeyOf(today)) ? text : `${text} ${yearOf(key)}`;
}

/** The amount as it is shown, and as it is read out. */
function amountOf(line) {
  const figure = formatMoney(line.amount);
  if (line.signed === 0) return { text: figure, said: figure };
  return line.signed < 0
    ? { text: `${MINUS}${figure}`, said: `minus ${figure}` }
    : { text: `+${figure}`, said: `plus ${figure}` };
}

function row(line) {
  const amount = amountOf(line);
  const sub = [line.detail, line.note].filter(Boolean).join(" · ");
  // Money in and out is coloured; a transfer is plain; a correction is muted.
  const tone = line.tone === "in" ? " pos" : line.tone === "out" ? " neg" : line.type === "adjust" ? " is-muted" : " is-neutral";
  return `
    <button class="led" data-action="edit-entry" data-id="${esc(line.id)}" aria-label="${esc(`${line.title}, ${sub ? `${sub}, ` : ""}${amount.said}. Edit`)}">
      ${badge(line.iconName, line.color)}
      <span class="led__text">
        <span class="led__main">${esc(line.title)}</span>
        ${sub ? `<span class="led__sub">${esc(sub)}</span>` : ""}
      </span>
      <span class="led__amount num${tone}">${euro(amount.text)}</span>
      <span class="nav-row__chev">${icon("chevron-right", { size: 16 })}</span>
    </button>`;
}

/**
 * Entries grouped under a heading for each day. `entries` must already be in order.
 * With `accountId` each line is written from that account's point of view.
 */
export function ledger(state, entries, { accountId = null } = {}) {
  const resolver = makeResolver(state);
  return groupByDate(entries).map((group) => `
    <section class="led-day">
      <h3 class="led-day__head">${esc(dayHeading(group.date))}</h3>
      <div class="led-day__rows">${group.entries.map((entry) => row(describeEntry(state, entry, { accountId, resolver }))).join("")}</div>
    </section>`).join("");
}
