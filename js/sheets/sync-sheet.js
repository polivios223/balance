// Connecting this device to the private repository that holds the synced data.

import { icon } from "../icons.js";
import { connect, prepareConnection } from "../sync/engine.js";
import { esc, toast } from "../ui/dom.js";
import { setUI } from "../ui/nav.js";
import { formError } from "../ui/parts.js";
import { closeAllSheets, openSheet, refreshSheet } from "../ui/sheet.js";

const formatWhen = (iso) => (iso
  ? new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
  : "an unknown time");

export function openSyncSheet() {
  const form = { repo: "", token: "", passphrase: "" };
  let error = "";
  let busy = false;
  let choice = null; // remote summary when both this device and the repository have data

  const finish = async (keep) => {
    busy = true;
    error = "";
    refreshSheet();
    try {
      const outcome = await connect(form, keep);
      closeAllSheets();
      setUI({}); // repaint the screen underneath with the new sync status
      toast(outcome === "received" ? "Connected. Synced data loaded." : "Connected. This device's data is now synced.");
    } catch (failure) {
      busy = false;
      error = failure.message;
      refreshSheet();
    }
  };

  const check = async () => {
    if (busy) return;
    busy = true;
    error = "";
    refreshSheet();
    try {
      const found = await prepareConnection(form);
      if (found.needsChoice) {
        busy = false;
        choice = found.remote;
        refreshSheet();
        return;
      }
      await finish(found.remote ? "synced" : "device");
    } catch (failure) {
      busy = false;
      error = failure.message;
      refreshSheet();
    }
  };

  const formView = () => `
    <p class="sheet__text">Your data is kept in one file in a private GitHub repository of yours. This device needs the repository name and an access key that can only reach that repository.</p>
    <label class="field">
      <span class="field__label">Repository</span>
      <input class="input" type="text" name="repo" value="${esc(form.repo)}" placeholder="username/balance-data" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false">
    </label>
    <label class="field">
      <span class="field__label">Access key</span>
      <input class="input" type="password" name="token" value="${esc(form.token)}" placeholder="github_pat_…" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false">
    </label>
    <label class="field">
      <span class="field__label">Passphrase (optional)</span>
      <input class="input" type="password" name="passphrase" value="${esc(form.passphrase)}" placeholder="Leave empty for no encryption" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false">
    </label>
    <p class="sheet__text faint">With a passphrase the file is encrypted before it leaves this device. Use the same one on every device. If you forget it, the synced copy cannot be read; the data on your devices is not affected.</p>
    ${formError(error)}
    <button class="btn btn--primary btn--block" data-action="check" ${busy ? "disabled" : ""}>${busy ? "Connecting…" : "Connect"}</button>`;

  const choiceView = () => `
    <p class="sheet__text">Both this device and the repository already have data. Which one do you want to keep?</p>
    <p class="sheet__text faint">Synced data: ${choice.entries} entries across ${choice.months} months, saved ${esc(formatWhen(choice.savedAt))}.</p>
    ${formError(error)}
    <button class="btn btn--primary btn--block" data-action="keep-synced" ${busy ? "disabled" : ""}>${icon("download", { size: 18 })}<span>Use the synced data here</span></button>
    <button class="btn btn--ghost btn--block" data-action="keep-device" ${busy ? "disabled" : ""}>${icon("upload", { size: 18 })}<span>Replace it with this device's data</span></button>
    <p class="sheet__text faint">The data that is not kept is replaced. A copy of what was on this device is set aside in case you need it.</p>`;

  openSheet({
    title: "Connect sync",
    tall: true,
    render: () => (choice ? choiceView() : formView()),
    actions: {
      check,
      "keep-synced": () => finish("synced"),
      "keep-device": () => finish("device"),
    },
    onInput: (el) => {
      if (el.name in form) form[el.name] = el.name === "passphrase" ? el.value : el.value.trim();
    },
    onKey: (event) => {
      if (event.key === "Enter" && event.target instanceof HTMLInputElement && !choice) check();
    },
  });
}
