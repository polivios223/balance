// Settings: accounts, income sources, backup, and erasing everything.

import { icon } from "../icons.js";
import { exportBackup, pickBackupFile, shareFile } from "../backup.js";
import { buildExcelFile } from "../export-excel.js";
import { parseAmount, toInputText } from "../format.js";
import {
  addAccount, addSource, isAccountUsed, removeAccount, removeSource, setSalary, updateAccount, updateSource,
} from "../model.js";
import { openItemEditor } from "../sheets/item-editor.js";
import { openSyncSheet } from "../sheets/sync-sheet.js";
import { disconnect, getSafetyCopy, getSyncInfo, isConnected, restoreSafetyCopy, syncNow } from "../sync/engine.js";
import { dispatch, getPref, getState, hasData, replaceState, setPref } from "../store.js";
import { esc, toast } from "../ui/dom.js";
import { setUI } from "../ui/nav.js";
import { badge, card, chip, formError, money, navRow } from "../ui/parts.js";
import { closeAllSheets, closeSheet, confirmSheet, isSheetOpen, openSheet, refreshSheet } from "../ui/sheet.js";

export const APP_VERSION = "2.0.0";

function listRows(items, action, { showArchived = false } = {}) {
  return items.map((item) => `
    <button class="row row--tap" data-action="${action}" data-id="${esc(item.id)}">
      ${badge(item.icon, item.color)}
      <span class="row__name">${esc(item.name)}${showArchived && item.archived ? `<span class="row__hint">Archived</span>` : ""}</span>
      <span class="nav-row__chev">${icon("pencil", { size: 15 })}</span>
    </button>`).join("");
}

function editAccount(account) {
  const used = account ? isAccountUsed(getState(), account.id) : false;
  openItemEditor({
    noun: "account",
    item: account,
    defaults: { icon: "wallet", color: "c1" },
    save: (values) => (state) => (account
      ? updateAccount(state, account.id, { ...values, archived: false })
      : addAccount(state, values)),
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

/** The few words shown on the Settings row itself. */
function syncShort(info) {
  if (!info.connected) return "Not connected";
  if (info.phase === "syncing") return "Syncing…";
  if (info.phase === "offline") return "Offline";
  if (info.phase === "error") return "Needs attention";
  return info.pending ? "Waiting to sync" : "Up to date";
}

const shortWhen = (iso) => (iso
  ? new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
  : "an unknown time");

/** Offered after sync has replaced this device's data with a newer version from elsewhere. */
function restoreRow() {
  const copy = getSafetyCopy();
  if (!copy) return "";
  return navRow({
    action: "sync-restore", iconName: "rotate-ccw", color: "c4", label: "Restore previous version",
    hint: `What this device had before sync replaced it on ${shortWhen(copy.savedAt)}`,
  });
}

function syncBody() {
  const info = getSyncInfo();
  if (!info.connected) {
    return `
      <p class="sheet__text">See the same data on your phone and computer. It is kept in one file in a private GitHub repository of yours, and each device updates it automatically.</p>
      <button class="btn btn--primary btn--block" data-action="sync-connect">${icon("repeat", { size: 18 })}<span>Connect sync</span></button>
      <div class="rows">${restoreRow()}</div>`;
  }
  return `
    <div class="rows">
      <div class="row row--static">${badge(info.encrypted ? "lock" : "repeat", info.phase === "error" ? "c2" : "c3")}<span class="row__name">${esc(info.repo)}<span class="row__hint">${info.encrypted ? "Encrypted with your passphrase" : "Private repository, not encrypted"}</span></span></div>
    </div>
    <p class="sheet__text${info.phase === "error" ? " neg" : ""}" aria-live="polite">${esc(syncStatusLine(info))}</p>
    <div class="btn-row">
      <button class="btn btn--primary" data-action="sync-now" ${info.phase === "syncing" ? "disabled" : ""}>${icon("rotate-ccw", { size: 18 })}<span>Sync now</span></button>
      <button class="btn btn--ghost" data-action="sync-disconnect">Disconnect</button>
    </div>
    <div class="rows">${restoreRow()}</div>`;
}

function backupNote() {
  const last = getPref("lastExport", null);
  return last ? `Last backup saved on ${esc(last)}.` : "No backup saved yet.";
}

// ---------- sheets behind the rows ----------

let syncSheetOpen = false;
/** True while the sheet that shows live sync status is on screen, so it can be kept current. */
export const showsSyncStatus = () => syncSheetOpen;

const findAccount = (id) => getState().accounts.find((a) => a.id === id);
const findSource = (id) => getState().sources.find((s) => s.id === id);

function openAccountsSheet() {
  openSheet({
    title: "Accounts",
    tall: true,
    render: () => `
      <p class="sheet__text">Where your money is. Tap an account to rename it, change its icon or colour, or archive it.</p>
      <div class="rows">${listRows(getState().accounts, "edit-account", { showArchived: true })}</div>
      ${navRow({ action: "add-account", iconName: "plus", plain: true, label: "Add account" })}`,
    actions: {
      "add-account": () => editAccount(null),
      "edit-account": (el) => {
        const account = findAccount(el.dataset.id);
        if (account) editAccount(account);
      },
    },
  });
}

function openSourcesSheet() {
  openSheet({
    title: "Other income sources",
    tall: true,
    render: () => `
      <p class="sheet__text">Where income other than your salary comes from.</p>
      <div class="rows">${listRows(getState().sources, "edit-source")}</div>
      ${navRow({ action: "add-source", iconName: "plus", plain: true, label: "Add income source" })}`,
    actions: {
      "add-source": () => editSource(null),
      "edit-source": (el) => {
        const source = findSource(el.dataset.id);
        if (source) editSource(source);
      },
    },
  });
}

function openSyncSettings() {
  syncSheetOpen = true;
  openSheet({
    title: "Sync",
    tall: true,
    render: syncBody,
    actions: {
      "sync-connect": () => openSyncSheet(),
      "sync-now": syncNowAction,
      "sync-restore": restoreAction,
      "sync-disconnect": async () => {
        await disconnectAction();
        if (isSheetOpen()) refreshSheet();
      },
    },
    onClose: () => {
      syncSheetOpen = false;
    },
  });
}

function openEncryptionSheet() {
  const info = getSyncInfo();
  const body = !info.connected
    ? `<p class="sheet__text">Encryption protects the synced file. Sync is not connected on this device, so there is no synced file to protect. Your data here stays on this device.</p>
       <p class="sheet__text">When you connect sync you can set a passphrase. The file is then encrypted on this device before it is uploaded.</p>`
    : info.encrypted
      ? `<p class="sheet__text">The synced file is encrypted with your passphrase before it leaves this device. Without the passphrase nobody can read it, GitHub included.</p>
         <p class="sheet__text">Use the same passphrase on every device. If you forget it, the synced copy cannot be read; the data on your devices is not affected.</p>`
      : `<p class="sheet__text">The synced file is not encrypted. It is protected by your repository being private.</p>
         <p class="sheet__text">To turn encryption on: open Sync, disconnect, then connect again and enter a passphrase. Do the same on every other device, with the same passphrase. Your data stays on this device while you do it.</p>`;
  openSheet({
    title: "Sync encryption",
    render: () => `
      <div class="rows"><div class="row row--static">${badge("lock", info.encrypted ? "c3" : "c4")}<span class="row__name">${info.encrypted ? "On" : info.connected ? "Not enabled" : "Sync is off"}</span></div></div>
      ${body}
      ${info.connected || info.encrypted ? `<button class="btn btn--ghost btn--block" data-action="open-sync">Open Sync</button>` : `<button class="btn btn--ghost btn--block" data-action="open-sync">Set up sync</button>`}`,
    actions: {
      "open-sync": () => {
        closeSheet();
        openSyncSettings();
      },
    },
  });
}

function openBackupSheet() {
  openSheet({
    title: "Backup & restore",
    render: () => `
      <p class="sheet__text">${isConnected() ? "A backup file is an extra copy you control, separate from sync." : "Your data is stored only on this device. Save a backup file to iCloud Drive or OneDrive now and then, so a lost or reset phone does not take your records with it."}</p>
      <p class="sheet__text">${backupNote()}</p>
      <div class="btn-row">
        <button class="btn btn--primary" data-action="export">${icon("download", { size: 18 })}<span>Save backup</span></button>
        <button class="btn btn--ghost" data-action="import">${icon("upload", { size: 18 })}<span>Import</span></button>
      </div>
      <p class="sheet__text sheet__text--note">Importing replaces everything in the app with the file's contents, after asking you to confirm.</p>`,
    actions: {
      export: async () => {
        await exportAction();
        if (isSheetOpen()) refreshSheet();
      },
      import: () => importBackupFlow(),
    },
  });
}

function openPrivacySheet() {
  const synced = isConnected();
  openSheet({
    title: "Privacy",
    render: () => `
      <div class="rows"><div class="row row--static">${badge("shield-check", "c3")}<span class="row__name">${synced ? "On this device and in your private repository" : "Stays on this device"}</span></div></div>
      <p class="sheet__text">${synced ? "Your data is sent only to your own GitHub repository. No bank connection. Works offline." : "No account, no server, no bank connection. Works offline."}</p>
      <p class="sheet__text">Every figure is one you typed in. The app has no analytics and loads nothing from other sites.</p>`,
  });
}

// ---------- the screen ----------

function group(title, rows) {
  return card({ title, cls: "card--group", body: `<div class="rows">${rows}</div>` });
}

export function render() {
  const state = getState();
  const info = getSyncInfo();
  const salaryAccount = state.accounts.find((a) => a.id === state.salary.accountId);
  const active = state.accounts.filter((a) => !a.archived).length;
  const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const lastBackup = getPref("lastExport", null);
  return `
    <header class="page-head page-head--plain"><div class="page-head__text"><h1 class="page-head__title">Settings</h1></div></header>
    ${group("Financial preferences", `
      ${navRow({ action: "edit-salary", iconName: "wallet", color: "c3", label: "Monthly salary", hint: state.salary.amount > 0 && salaryAccount ? `Into ${salaryAccount.name}` : "", value: state.salary.amount > 0 ? money(state.salary.amount) : "Not set" })}
      ${navRow({ action: "open-accounts", iconName: "landmark", color: "c1", label: "Accounts", value: count(active, "account", "accounts") })}
      ${navRow({ action: "open-sources", iconName: "layers", color: "c4", label: "Other income sources", value: count(state.sources.length, "source", "sources") })}`)}
    ${group("Data & privacy", `
      ${navRow({ action: "open-sync", iconName: "sync", color: info.phase === "error" || info.phase === "offline" ? "c8" : "c3", label: "Sync", value: esc(syncShort(info)) })}
      ${navRow({ action: "open-encryption", iconName: "lock", color: "c7", label: "Sync encryption", value: !info.connected ? "Sync is off" : info.encrypted ? "On" : "Not enabled" })}
      ${navRow({ action: "open-backup", iconName: "archive", color: "c1", label: "Backup & restore", value: lastBackup ? esc(lastBackup) : "No backup saved" })}
      ${navRow({ action: "export-excel", iconName: "file-text", color: "c6", label: "Export to Excel", hint: "Every payment, month, category and fixed expense" })}
      ${navRow({ action: "open-privacy", iconName: "shield-check", color: "c1", label: "Privacy", value: isConnected() ? "Device and your repository" : "Stays on this device" })}`)}
    ${group("Danger zone", navRow({ action: "erase", iconName: "trash-2", label: "Erase all data", danger: true, plain: true }))}
    ${group("About", `<div class="row row--static">${badge("info", "c1")}<span class="row__name">Version</span><span class="row__end"><span class="num">${APP_VERSION}</span></span></div>`)}
    <p class="footnote">Icons by Phosphor (MIT)</p>`;
}

async function exportAction() {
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
}

async function syncNowAction() {
  const outcome = await syncNow();
  if (outcome === "received") toast("Newer data loaded");
  else if (outcome === "sent") toast("Changes synced");
  else if (outcome === "same") toast("Already up to date");
}

async function restoreAction() {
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
}

async function disconnectAction() {
  const yes = await confirmSheet({
    title: "Disconnect sync?",
    body: "This device stops syncing and forgets the access key. The data stays on this device and in your repository.",
    confirmLabel: "Disconnect",
  });
  if (!yes) return;
  disconnect();
  toast("Sync disconnected");
}

export const actions = {
  "edit-salary": () => editSalary(),
  "open-accounts": () => openAccountsSheet(),
  "open-sources": () => openSourcesSheet(),
  "open-sync": () => openSyncSettings(),
  "open-encryption": () => openEncryptionSheet(),
  "open-backup": () => openBackupSheet(),
  "open-privacy": () => openPrivacySheet(),
  "export-excel": async () => {
    try {
      const outcome = await shareFile(buildExcelFile(getState()), "Balance export");
      if (outcome !== "cancelled") toast(outcome === "shared" ? "Excel file ready to save" : "Excel file downloaded");
    } catch (error) {
      console.error("Excel export failed", error);
      toast("The Excel file could not be created.", { tone: "error" });
    }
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
