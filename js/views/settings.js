// Settings: accounts, income sources, backup, and erasing everything.

import { icon } from "../icons.js";
import { exportBackup, pickBackupFile, shareFile } from "../backup.js";
import { buildExcelFile } from "../export-excel.js";
import { formatMoney, parseAmount, toInputText } from "../format.js";
import {
  addAccount, addSource, isAccountUsed, removeAccount, removeSource, setSalary, updateAccount, updateSource,
} from "../model.js";
import { openItemEditor } from "../sheets/item-editor.js";
import { openSyncSheet } from "../sheets/sync-sheet.js";
import { disconnect, getSafetyCopy, getSyncInfo, isConnected, restoreSafetyCopy, syncNow } from "../sync/engine.js";
import { dispatch, getPref, getState, hasData, replaceState, setPref } from "../store.js";
import { esc, toast } from "../ui/dom.js";
import { setUI } from "../ui/nav.js";
import { badge, card, chip, formError } from "../ui/parts.js";
import { closeAllSheets, closeSheet, confirmSheet, openSheet, refreshSheet } from "../ui/sheet.js";

export const APP_VERSION = "1.9.0";

function listRows(items, action, { showArchived = false } = {}) {
  return items.map((item) => `
    <button class="row row--tap" data-action="${action}" data-id="${esc(item.id)}">
      ${badge(item.icon, item.color)}
      <span class="row__name">${esc(item.name)}${showArchived && item.archived ? `<span class="row__hint">Archived</span>` : ""}</span>
      <span class="row__end faint">${icon("pencil", { size: 16 })}</span>
    </button>`).join("");
}

function editAccount(account) {
  const used = account ? isAccountUsed(getState(), account.id) : false;
  let invest = account?.invest === true;
  openItemEditor({
    noun: "account",
    item: account,
    defaults: { icon: "wallet", color: "c1" },
    extra: () => `
      <div class="field">
        <button class="switch switch--row${invest ? " is-on" : ""}" data-action="toggle-invest" role="switch" aria-checked="${invest}">
          <span class="switch__label">Investment account<span class="row__hint">Shows its deposits and profit or loss on the Year page</span></span>
          <span class="switch__track"><span class="switch__thumb"></span></span>
        </button>
      </div>`,
    actions: {
      "toggle-invest": () => {
        invest = !invest;
        refreshSheet();
      },
    },
    save: (values) => (state) => (account
      ? updateAccount(state, account.id, { ...values, archived: false, invest })
      : addAccount(state, { ...values, invest })),
    remove: account && {
      label: used ? "Archive" : "Delete",
      confirmBody: used
        ? "This account has history, so it is archived instead of deleted: past months keep adding up, and it no longer appears when you add entries. Saving it again brings it back."
        : "This account has no history and will be deleted.",
      run: (state) => removeAccount(state, account.id),
      doneMessage: used ? "Account archived" : "Account deleted",
    },
  });
}

function editSource(source) {
  openItemEditor({
    noun: "income source",
    item: source,
    defaults: { icon: "hand-coins", color: "c3" },
    save: (values) => (state) => (source ? updateSource(state, source.id, values) : addSource(state, values)),
    remove: source && {
      label: "Delete",
      confirmBody: "The income source will be deleted. This only works when no income is logged under it.",
      run: (state) => removeSource(state, source.id),
      doneMessage: "Income source deleted",
    },
  });
}

function salaryCard(state) {
  const account = state.accounts.find((a) => a.id === state.salary.accountId);
  const value = state.salary.amount > 0 ? `${formatMoney(state.salary.amount)}${account ? ` into ${esc(account.name)}` : ""}` : "Not set";
  return card({
    title: "Monthly salary",
    body: `
      <p class="card__text">Added to the opening balances when a new month starts, so each month opens with last month's remaining amount plus your salary.</p>
      <div class="rows">
        <button class="row row--tap" data-action="edit-salary">
          ${badge("briefcase", "c3")}
          <span class="row__name">${value}</span>
          <span class="row__end faint">${icon("pencil", { size: 16 })}</span>
        </button>
      </div>`,
  });
}

function editSalary() {
  let amountText = getState().salary.amount > 0 ? toInputText(getState().salary.amount) : "";
  let accountId = getState().salary.accountId;
  let error = "";
  const save = () => {
    const amount = parseAmount(amountText === "" ? "0" : amountText);
    if (amount === null) {
      error = "Enter the salary amount, for example 1500.";
      refreshSheet();
      return;
    }
    const result = dispatch((state) => setSalary(state, { amount, accountId }));
    if (!result.ok) {
      error = result.message;
      refreshSheet();
      return;
    }
    closeSheet();
    toast("Salary saved");
  };
  openSheet({
    title: "Monthly salary",
    render: () => `
      <p class="sheet__text">The fixed income you receive every month. It applies to months that start from now on; months already set up keep their own figure.</p>
      <label class="field">
        <span class="field__label">Amount per month (€)</span>
        <input class="input" type="text" inputmode="decimal" name="amount" value="${esc(amountText)}" placeholder="0" autocomplete="off">
      </label>
      <div class="field"><span class="field__label">Arrives in</span><div class="chips">${getState().accounts.filter((a) => !a.archived).map((a) =>
        chip({ action: "pick", id: a.id, label: a.name, iconName: a.icon, color: a.color, selected: a.id === accountId })).join("")}</div></div>
      ${formError(error)}
      <button class="btn btn--primary btn--block" data-action="save">Save</button>`,
    actions: {
      pick: (el) => {
        accountId = el.dataset.id;
        error = "";
        refreshSheet();
      },
      save,
    },
    onInput: (el) => {
      if (el.name === "amount") amountText = el.value;
    },
    onKey: (event) => {
      if (event.key === "Enter" && event.target instanceof HTMLInputElement) save();
    },
  });
}

/** Asks before replacing existing data, then loads the chosen backup. Shared with the welcome screen. */
export async function importBackupFlow() {
  let next;
  try {
    next = await pickBackupFile();
  } catch (error) {
    toast(error.message, { tone: "error" });
    return false;
  }
  if (!next) return false;
  if (hasData()) {
    const yes = await confirmSheet({
      title: "Replace everything with this backup?",
      body: `The backup has ${next.entries.length} entries across ${Object.keys(next.months).length} months. Everything now in the app will be replaced.`,
      confirmLabel: "Replace",
      danger: true,
    });
    if (!yes) return false;
  }
  try {
    replaceState(next);
  } catch (error) {
    console.error("Could not store the imported backup", error);
    toast("The backup could not be saved on this device.", { tone: "error" });
    return false;
  }
  closeAllSheets();
  toast("Backup imported");
  return true;
}

function syncStatusLine(info) {
  if (info.phase === "syncing") return "Syncing…";
  if (info.phase === "offline") return "No connection. Changes are saved here and sync when you are back online.";
  if (info.phase === "error") return info.message;
  const when = info.syncedAt
    ? new Date(info.syncedAt).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
    : null;
  if (info.pending) return "Changes waiting to sync.";
  return when ? `Up to date. Last synced ${when}.` : "Connected.";
}

const shortWhen = (iso) => (iso
  ? new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
  : "an unknown time");

/** Offered after sync has replaced this device's data with a newer version from elsewhere. */
function restoreRow() {
  const copy = getSafetyCopy();
  if (!copy) return "";
  return `
    <button class="row row--tap" data-action="sync-restore">
      ${badge("rotate-ccw", "c4")}
      <span class="row__name">Restore previous version<span class="row__hint">What this device had before sync replaced it on ${esc(shortWhen(copy.savedAt))}</span></span>
    </button>`;
}

function syncCard() {
  const info = getSyncInfo();
  if (!info.connected) {
    return card({
      title: "Sync",
      body: `
        <p class="card__text">See the same data on your phone and computer. It is kept in one file in a private GitHub repository of yours, and each device updates it automatically.</p>
        <button class="btn btn--ghost btn--block" data-action="sync-connect">${icon("repeat", { size: 18 })}<span>Connect sync</span></button>
        <div class="rows">${restoreRow()}</div>`,
    });
  }
  return card({
    title: "Sync",
    body: `
      <div class="rows">
        <div class="row">${badge(info.encrypted ? "lock" : "repeat", info.phase === "error" ? "c2" : "c3")}<span class="row__name">${esc(info.repo)}<span class="row__hint">${info.encrypted ? "Encrypted with your passphrase" : "Private repository, not encrypted"}</span></span></div>
      </div>
      <p class="card__text${info.phase === "error" ? " neg" : " faint"}" aria-live="polite">${esc(syncStatusLine(info))}</p>
      <div class="btn-row">
        <button class="btn btn--primary" data-action="sync-now" ${info.phase === "syncing" ? "disabled" : ""}>${icon("rotate-ccw", { size: 18 })}<span>Sync now</span></button>
        <button class="btn btn--ghost" data-action="sync-disconnect">Disconnect</button>
      </div>
      <div class="rows">${restoreRow()}</div>`,
  });
}

function backupNote() {
  const last = getPref("lastExport", null);
  return last ? `Last backup saved on ${esc(last)}.` : "No backup saved yet.";
}

export function render() {
  const state = getState();
  const addBtn = (action, label) =>
    `<button class="link-btn link-btn--row" data-action="${action}">${icon("plus", { size: 16 })}<span>${label}</span></button>`;
  return `
    <header class="page-head"><div class="page-head__text"><h1 class="page-head__title">Settings</h1></div></header>
    ${salaryCard(state)}
    ${card({ title: "Accounts", body: `<div class="rows">${listRows(state.accounts, "edit-account", { showArchived: true })}</div>${addBtn("add-account", "Add account")}` })}
    ${card({ title: "Other income sources", body: `<div class="rows">${listRows(state.sources, "edit-source")}</div>${addBtn("add-source", "Add income source")}` })}
    ${syncCard()}
    ${card({
      title: "Backup",
      body: `
        <p class="card__text">${isConnected() ? "A backup file is an extra copy you control, separate from sync." : "Your data is stored only on this device. Save a backup file to iCloud Drive or OneDrive now and then, so a lost or reset phone does not take your records with it."}</p>
        <p class="card__text faint">${backupNote()}</p>
        <div class="btn-row">
          <button class="btn btn--primary" data-action="export">${icon("download", { size: 18 })}<span>Save backup</span></button>
          <button class="btn btn--ghost" data-action="import">${icon("upload", { size: 18 })}<span>Import</span></button>
        </div>`,
    })}
    ${card({
      title: "Excel",
      body: `
        <p class="card__text">Get everything as an Excel file: every payment, each month's totals, expenses per category and your fixed expenses.</p>
        <button class="btn btn--ghost btn--block" data-action="export-excel">${icon("file-text", { size: 18 })}<span>Export to Excel</span></button>`,
    })}
    ${card({
      title: "Privacy",
      body: `
        <div class="rows">
          <div class="row">${badge("shield-check", "c3")}<span class="row__name">${isConnected() ? "On this device and in your private repository" : "Stays on this device"}<span class="row__hint">${isConnected() ? "Sent only to your own GitHub repository. No bank connection. Works offline." : "No account, no server, no bank connection. Works offline."}</span></span></div>
        </div>`,
    })}
    ${card({
      title: "Danger zone",
      body: `<button class="btn btn--danger-ghost btn--block" data-action="erase">${icon("trash-2", { size: 18 })}<span>Erase all data</span></button>`,
    })}
    <p class="footnote">Balance ${APP_VERSION} · Icons by Phosphor (MIT)</p>`;
}

export const actions = {
  "edit-salary": () => editSalary(),
  "add-account": () => editAccount(null),
  "edit-account": (el) => {
    const account = getState().accounts.find((a) => a.id === el.dataset.id);
    if (account) editAccount(account);
  },
  "add-source": () => editSource(null),
  "edit-source": (el) => {
    const source = getState().sources.find((s) => s.id === el.dataset.id);
    if (source) editSource(source);
  },
  export: async () => {
    try {
      const outcome = await exportBackup(getState());
      if (outcome === "cancelled") return;
      setPref("lastExport", new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }));
      toast(outcome === "shared" ? "Backup ready to save" : "Backup downloaded");
      setUI({});
    } catch (error) {
      console.error("Backup failed", error);
      toast("The backup could not be created.", { tone: "error" });
    }
  },
  "export-excel": async () => {
    try {
      const outcome = await shareFile(buildExcelFile(getState()), "Balance export");
      if (outcome !== "cancelled") toast(outcome === "shared" ? "Excel file ready to save" : "Excel file downloaded");
    } catch (error) {
      console.error("Excel export failed", error);
      toast("The Excel file could not be created.", { tone: "error" });
    }
  },
  import: () => importBackupFlow(),
  "sync-connect": () => openSyncSheet(),
  "sync-now": async () => {
    const outcome = await syncNow();
    if (outcome === "received") toast("Newer data loaded");
    else if (outcome === "sent") toast("Changes synced");
    else if (outcome === "same") toast("Already up to date");
  },
  "sync-restore": async () => {
    const copy = getSafetyCopy();
    if (!copy) return;
    const yes = await confirmSheet({
      title: "Restore the previous version?",
      body: `This brings back what this device had before sync replaced it on ${shortWhen(copy.savedAt)}: ${copy.entries} entries across ${copy.months} months. ${isConnected() ? "It then syncs to your other devices as the newest version. " : ""}What you see now is set aside, so you can switch back the same way.`,
      confirmLabel: "Restore",
    });
    if (!yes) return;
    try {
      if (restoreSafetyCopy()) toast("Previous version restored");
    } catch (error) {
      console.error("Could not restore", error);
      toast("The previous version could not be restored.", { tone: "error" });
    }
  },
  "sync-disconnect": async () => {
    const yes = await confirmSheet({
      title: "Disconnect sync?",
      body: "This device stops syncing and forgets the access key. The data stays on this device and in your repository.",
      confirmLabel: "Disconnect",
    });
    if (!yes) return;
    disconnect();
    toast("Sync disconnected");
  },
  erase: async () => {
    const yes = await confirmSheet({
      title: "Erase all data?",
      body: isConnected()
        ? "Every month, payment, account and setting will be deleted from this device, and sync will be disconnected here. The copy in your repository is not touched. Save a backup first if you may want it back."
        : "Every month, payment, account and setting will be deleted from this phone. This cannot be undone. Save a backup first if you may want it back.",
      confirmLabel: "Erase everything",
      danger: true,
    });
    if (!yes) return;
    disconnect();
    replaceState(null);
    toast("All data erased");
  },
};
