// First start: begin empty or restore a backup file.

import { icon } from "../icons.js";
import { createInitialState } from "../model.js";
import { getLoadError, replaceState } from "../store.js";
import { toast } from "../ui/dom.js";
import { confirmSheet } from "../ui/sheet.js";
import { openSyncSheet } from "../sheets/sync-sheet.js";
import { importBackupFlow } from "./settings.js";

export function render() {
  const problem = getLoadError()
    ? `<p class="welcome__warn" role="alert">${icon("circle-alert", { size: 18 })}<span>The data saved on this device could not be read, so it has been left untouched. Import a backup to continue, or start fresh to replace it.</span></p>`
    : "";
  return `
    <section class="welcome">
      <img class="welcome__logo" src="icons/icon-192.png" width="84" height="84" alt="">
      <h1 class="welcome__title">Balance</h1>
      <p class="welcome__text">Your accounts, expenses and income in one place, with the math done for you. Everything stays on this device unless you turn on sync.</p>
      ${problem}
      <button class="btn btn--primary btn--block" data-action="import-first">${icon("upload", { size: 18 })}<span>Import a backup file</span></button>
      <button class="btn btn--ghost btn--block" data-action="sync-connect">${icon("repeat", { size: 18 })}<span>Connect to synced data</span></button>
      <button class="btn btn--ghost btn--block" data-action="start-fresh">Start fresh</button>
      <p class="footnote">Tip: add this page to your Home Screen first (Share, then Add to Home Screen) and import the file there. The Home Screen app keeps its own data.</p>
    </section>`;
}

export const actions = {
  "import-first": () => importBackupFlow(),
  "sync-connect": () => openSyncSheet(),
  "start-fresh": async () => {
    if (getLoadError()) {
      const yes = await confirmSheet({
        title: "Replace the unreadable data?",
        body: "Starting fresh deletes the data saved on this device that could not be read. If you have a backup file, import it instead.",
        confirmLabel: "Start fresh",
        danger: true,
      });
      if (!yes) return;
    }
    try {
      replaceState(createInitialState());
    } catch (error) {
      console.error("Could not start", error);
      toast("The app could not save on this device.", { tone: "error" });
    }
  },
};
