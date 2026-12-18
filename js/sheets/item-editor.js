// One editor for everything that has a name, an icon and a colour:
// categories, accounts, income sources and fixed yearly expenses.

import { icon, PICKER_ICONS } from "../icons.js";
import { parseAmount, toInputText } from "../format.js";
import { COLOR_KEYS, LIMITS } from "../model.js";
import { dispatch } from "../store.js";
import { esc, toast } from "../ui/dom.js";
import { badge, formError } from "../ui/parts.js";
import { closeSheet, confirmSheet, openSheet, refreshSheet } from "../ui/sheet.js";

/**
 * config: {
 *   noun            "category"
 *   item            existing item or null to create
 *   defaults        { icon, color }
 *   withAnnual      show an amount field (value arrives as `annual`); amountLabel / amountError reword it
 *   save(values)    -> (state) => newState
 *   remove          optional { confirmBody, label, run: (state) => newState }
 *   extra           optional (form) => html shown under the fields
 * }
 */
export function openItemEditor(config) {
  const { noun, item = null, defaults = {}, withAnnual = false } = config;
  let form = {
    name: item?.name ?? "",
    icon: item?.icon ?? defaults.icon ?? "tag",
    color: item?.color ?? defaults.color ?? "c1",
    annualText: item && withAnnual ? toInputText(item.annual) : "",
    error: "",
  };
  const set = (patch, { repaint = true } = {}) => {
    form = { ...form, error: "", ...patch };
    if (repaint) refreshSheet();
  };

  const save = () => {
    const values = { name: form.name, icon: form.icon, color: form.color };
    if (withAnnual) {
      const annual = parseAmount(form.annualText);
      if (annual === null) {
        set({ error: config.amountError ?? "Enter the yearly amount, for example 250." });
        return;
      }
      values.annual = annual;
    }
    const result = dispatch(config.save(values));
    if (!result.ok) {
      set({ error: result.message });
      return;
    }
    closeSheet();
    toast(item ? "Changes saved" : `${noun[0].toUpperCase()}${noun.slice(1)} added`);
  };

  const remove = async () => {
    const yes = await confirmSheet({
      title: `${config.remove.label ?? "Delete"} "${item.name}"?`,
      body: config.remove.confirmBody,
      confirmLabel: config.remove.label ?? "Delete",
      danger: true,
    });
    if (!yes) return;
    const result = dispatch(config.remove.run);
    if (!result.ok) {
      set({ error: result.message });
      return;
    }
    closeSheet();
    toast(config.remove.doneMessage ?? "Deleted");
  };

  const render = () => {
    const icons = PICKER_ICONS
      .map((name) => `<button class="pick-icon${name === form.icon ? " is-selected" : ""}" data-action="pick-icon" data-id="${name}" aria-label="${name.replace(/-/g, " ")}" aria-pressed="${name === form.icon}">${icon(name, { size: 20 })}</button>`)
      .join("");
    const colors = COLOR_KEYS
      .map((key) => `<button class="swatch tint-${key}${key === form.color ? " is-selected" : ""}" data-action="pick-color" data-id="${key}" aria-label="Colour ${key.slice(1)}" aria-pressed="${key === form.color}">${key === form.color ? icon("check", { size: 16 }) : ""}</button>`)
      .join("");
    const annual = withAnnual
      ? `<label class="field">
           <span class="field__label">${esc(config.amountLabel ?? "Amount per year (€)")}</span>
           <input class="input" type="text" inputmode="decimal" name="annual" value="${esc(form.annualText)}" placeholder="0" autocomplete="off">
         </label>`
      : "";
    return `
      <div class="editor-preview">${badge(form.icon, form.color, { size: "lg" })}<span>${esc(form.name || `New ${noun}`)}</span></div>
      <label class="field">
        <span class="field__label">Name</span>
        <input class="input" type="text" name="name" value="${esc(form.name)}" maxlength="${LIMITS.name}" autocomplete="off" placeholder="Name">
      </label>
      ${annual}
      <div class="field"><span class="field__label">Colour</span><div class="swatches">${colors}</div></div>
      <div class="field"><span class="field__label">Icon</span><div class="icon-grid">${icons}</div></div>
      ${config.extra ? config.extra() : ""}
      ${item && config.remove ? `<button class="btn btn--danger-ghost btn--block" data-action="delete">${icon("trash-2", { size: 18 })}<span>${esc(config.remove.label ?? "Delete")}</span></button>` : ""}
      <div class="sticky-foot">
        ${formError(form.error)}
        <button class="btn btn--primary btn--block" data-action="save">${item ? "Save changes" : `Add ${esc(noun)}`}</button>
      </div>`;
  };

  openSheet({
    title: item ? `Edit ${noun}` : `New ${noun}`,
    tall: true,
    render,
    actions: {
      "pick-icon": (el) => set({ icon: el.dataset.id }),
      "pick-color": (el) => set({ color: el.dataset.id }),
      save,
      delete: remove,
      ...(config.actions ?? {}),
    },
    onInput: (el) => {
      if (el.name === "name") {
        set({ name: el.value }, { repaint: false });
        const label = document.querySelector(".editor-preview span:last-child");
        if (label) label.textContent = el.value.trim() || `New ${noun}`;
      }
      if (el.name === "annual") set({ annualText: el.value }, { repaint: false });
    },
    onKey: (event) => {
      if (event.key === "Enter" && event.target instanceof HTMLInputElement) save();
    },
  });
}
