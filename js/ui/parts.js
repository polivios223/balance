// Reusable pieces of markup. Everything user-typed goes through esc().

import { icon } from "../icons.js";
import { formatDay, formatMoney, formatSigned } from "../format.js";
import { COLOR_KEYS } from "../model.js";
import { esc } from "./dom.js";

const tint = (color) => (COLOR_KEYS.includes(color) ? `tint-${color}` : "tint-c1");

/** Round coloured badge holding an icon; the entity's colour lives here, never in text. */
export function badge(iconName, color, { size = "md" } = {}) {
  const px = size === "sm" ? 16 : size === "lg" ? 22 : 18;
  return `<span class="badge badge--${size} ${tint(color)}">${icon(iconName, { size: px })}</span>`;
}

export function money(cents, { signed = false, tone = false, cls = "" } = {}) {
  const text = signed ? formatSigned(cents) : formatMoney(cents);
  const toneCls = tone ? (cents > 0 ? " pos" : cents < 0 ? " neg" : "") : "";
  return `<span class="num${toneCls}${cls ? ` ${cls}` : ""}">${text}</span>`;
}

export function card({ title = "", aside = "", body, cls = "" }) {
  const head = title || aside
    ? `<header class="card__head"><h2 class="card__title">${esc(title)}</h2><div class="card__aside">${aside}</div></header>`
    : "";
  return `<section class="card ${cls}">${head}${body}</section>`;
}

/** A card that folds down to its header. Tapping the header runs `action`. */
export function foldCard({ title, aside = "", open, action, body }) {
  return `
    <section class="card card--fold${open ? " is-open" : ""}">
      <button class="card__head card__head--fold" data-action="${action}" aria-expanded="${open}">
        <h2 class="card__title">${esc(title)}</h2>
        <span class="card__aside">${aside}<span class="cat__chev">${icon("chevron-down", { size: 18 })}</span></span>
      </button>
      ${open ? body : ""}
    </section>`;
}

export function emptyRow(text) {
  return `<p class="empty">${esc(text)}</p>`;
}

/**
 * Page header: a large title on the left (with an optional dimmed second word)
 * and previous / next buttons on the right.
 */
export function switcher({ label, dim = "", sub = "", subAction = "", prevAction, nextAction }) {
  const subLine = !sub
    ? ""
    : subAction
      ? `<button class="page-head__sub" data-action="${subAction}">${esc(sub)}</button>`
      : `<span class="page-head__sub">${esc(sub)}</span>`;
  return `
    <header class="page-head">
      <div class="page-head__text">
        <h1 class="page-head__title">${esc(label)}${dim ? ` <span>${esc(dim)}</span>` : ""}</h1>
        ${subLine}
      </div>
      <div class="nav-pill">
        <button data-action="${prevAction}" aria-label="Previous">${icon("chevron-left")}</button>
        <button data-action="${nextAction}" aria-label="Next">${icon("chevron-right")}</button>
      </div>
    </header>`;
}

function accountName(state, id) {
  return state.accounts.find((a) => a.id === id)?.name ?? "";
}

/** One line describing where an entry's money came from or went. */
export function entryMeta(state, entry) {
  if (entry.inOpening) return "Already in the opening amount";
  if (entry.summary) return "Monthly total (imported)";
  if (entry.type === "adjust") return `${accountName(state, entry.accountId)} · balance check`;
  if (entry.type === "transfer") return `${accountName(state, entry.accountId)} → ${accountName(state, entry.toAccountId)}`;
  if (entry.type === "fixed" && entry.paidBy === "parents") return "Paid by parents";
  return accountName(state, entry.accountId);
}

/** A single payment line (date, note, account, amount). Tapping it opens the editor. */
export function entryRow(state, entry, { sign = "", title = "" } = {}) {
  const meta = entryMeta(state, entry);
  const main = title || entry.note || meta;
  const sub = [title && entry.note ? entry.note : "", main === meta ? "" : meta].filter(Boolean).join(" · ");
  return `
    <button class="entry" data-action="edit-entry" data-id="${esc(entry.id)}">
      <span class="entry__date num">${formatDay(entry.date)}</span>
      <span class="entry__text">
        <span class="entry__main">${esc(main)}</span>
        ${sub ? `<span class="entry__sub">${esc(sub)}</span>` : ""}
      </span>
      <span class="entry__amount num">${sign}${formatMoney(entry.amount)}</span>
    </button>`;
}

export function chip({ action, id, label, iconName = "", color = "", selected = false }) {
  const mark = iconName ? `<span class="chip__icon ${tint(color)}">${icon(iconName, { size: 16 })}</span>` : "";
  return `<button class="chip${selected ? " is-selected" : ""}" data-action="${action}" data-id="${esc(id)}" aria-pressed="${selected}">${mark}<span>${esc(label)}</span></button>`;
}

/** A square tile with the name underneath, for picking one of a few things at a glance. */
export function pickTile({ action, id, label, iconName, color, selected = false }) {
  return `
    <button class="pick ${tint(color)}${selected ? " is-selected" : ""}" data-action="${action}" data-id="${esc(id)}" aria-pressed="${selected}">
      <span class="pick__tile">${icon(iconName, { size: 28 })}</span>
      <span class="pick__label">${esc(label)}</span>
    </button>`;
}

export function segmented({ action, options, value }) {
  const buttons = options
    .map((o) => `<button class="seg__btn${o.value === value ? " is-selected" : ""}" data-action="${action}" data-id="${esc(o.value)}" aria-pressed="${o.value === value}">${esc(o.label)}</button>`)
    .join("");
  return `<div class="seg" role="group">${buttons}</div>`;
}

export function formError(message) {
  return message ? `<p class="form-error" role="alert">${icon("circle-alert", { size: 16 })}<span>${esc(message)}</span></p>` : "";
}
