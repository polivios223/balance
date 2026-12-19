// Keeps this device and the file in the user's private repository in step.
// Data is always saved on the device first; syncing happens around it.

import { getState, replaceState, subscribe } from "../store.js";
import { sanitizeState, ValidationError } from "../model.js";
import { checkRepo, isValidRepo, isValidToken, readFile, SyncError, writeFile } from "./github.js";
import { decide, decodePayload, encodePayload } from "./payload.js";

const CONFIG_KEY = "balance:sync:v1";
const SAFETY_KEY = "balance:state:before-sync";
const FILE_PATH = "balance-data.json";
const PUSH_DELAY_MS = 10_000;

let config = null; // { repo, token, passphrase, lastSha, salt, dirty, changedAt, syncedAt }
let status = { phase: "idle", message: "" };
let applyingRemote = false;
let running = null;
let rerun = false;
let timer = null;
const listeners = new Set();

function saveConfig(next) {
  config = next;
  try {
    if (next) localStorage.setItem(CONFIG_KEY, JSON.stringify(next));
    else localStorage.removeItem(CONFIG_KEY);
  } catch (error) {
    console.warn("Could not save sync settings", error);
  }
}

function setStatus(phase, message = "") {
  status = { phase, message };
  for (const listener of listeners) listener();
}

export const isConnected = () => config !== null;
export const getSyncInfo = () => ({
  connected: config !== null,
  repo: config?.repo ?? "",
  encrypted: Boolean(config?.passphrase),
  syncedAt: config?.syncedAt ?? null,
  pending: Boolean(config?.dirty),
  ...status,
});

export function onSyncChange(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Sets aside the data that is about to be replaced, so it can be brought back from Settings. */
function keepSafetyCopy(state) {
  try {
    localStorage.setItem(SAFETY_KEY, JSON.stringify({ savedAt: new Date().toISOString(), state }));
  } catch (error) {
    console.warn("Could not keep a safety copy", error);
  }
}

function readSafetyCopy() {
  try {
    const saved = JSON.parse(localStorage.getItem(SAFETY_KEY) ?? "null");
    if (!saved || typeof saved !== "object") return null;
    const savedAt = typeof saved.savedAt === "string" && !Number.isNaN(Date.parse(saved.savedAt)) ? saved.savedAt : null;
    return { savedAt, state: sanitizeState(saved.state) };
  } catch (error) {
    console.warn("The set-aside copy could not be read", error);
    return null;
  }
}

/** Describes the copy set aside the last time sync replaced this device's data, or null. */
export function getSafetyCopy() {
  const copy = readSafetyCopy();
  return copy && { savedAt: copy.savedAt, entries: copy.state.entries.length, months: Object.keys(copy.state.months).length };
}

/**
 * Brings the set-aside copy back and sets the current data aside in its place,
 * so restoring can itself be undone. When connected, the restored data syncs as the newest.
 */
export function restoreSafetyCopy() {
  const copy = readSafetyCopy();
  if (!copy) return false;
  const current = getState();
  replaceState(copy.state);
  if (current !== null) keepSafetyCopy(current);
  else localStorage.removeItem(SAFETY_KEY);
  return true;
}

function adopt(state) {
  applyingRemote = true;
  try {
    replaceState(state);
  } finally {
    applyingRemote = false;
  }
}

async function push(target, remoteSha, salt) {
  const savedAt = new Date().toISOString();
  const changedAt = config.changedAt;
  const text = await encodePayload(getState(), { savedAt, passphrase: target.passphrase, salt });
  const sha = await writeFile({ ...target, path: FILE_PATH, text, sha: remoteSha });
  // A change made while saving keeps the device marked as having unsent data.
  const dirty = config.changedAt !== changedAt;
  saveConfig({ ...config, lastSha: sha, syncedAt: savedAt, dirty, salt: target.passphrase ? JSON.parse(text).encrypted.salt : null });
}

async function runOnce() {
  const target = { repo: config.repo, token: config.token, passphrase: config.passphrase };
  const file = await readFile({ ...target, path: FILE_PATH });
  const remote = file ? { sha: file.sha, ...(await decodePayload(file.text, target.passphrase)) } : null;
  const local = { hasData: getState() !== null, dirty: config.dirty, changedAt: config.changedAt, lastSha: config.lastSha };
  const action = decide(local, remote);
  if (action === "push") {
    await push(target, remote?.sha ?? null, remote?.salt ?? config.salt);
    return "sent";
  }
  if (action === "pull") {
    if (local.hasData && local.dirty) {
      // Newer data elsewhere replaces unsent changes here: keep a copy, just in case.
      keepSafetyCopy(getState());
    }
    adopt(remote.state);
    saveConfig({ ...config, lastSha: remote.sha, salt: remote.salt, dirty: false, syncedAt: new Date().toISOString() });
    return "received";
  }
  if (action === "none" && remote) saveConfig({ ...config, syncedAt: new Date().toISOString() });
  return "same";
}

function describe(error) {
  if (error instanceof SyncError || error instanceof ValidationError) return error.message;
  console.error("Sync failed", error);
  return "Sync failed unexpectedly.";
}

/** Runs a sync now. Resolves "sent" | "received" | "same" | "failed" | "off". Never throws. */
export function syncNow() {
  if (!config) return Promise.resolve("off");
  if (running) {
    rerun = true;
    return running;
  }
  clearTimeout(timer);
  setStatus("syncing");
  running = (async () => {
    try {
      let outcome;
      try {
        outcome = await runOnce();
      } catch (error) {
        if (!(error instanceof SyncError) || error.kind !== "conflict") throw error;
        outcome = await runOnce(); // the file moved under us: read it again and decide afresh
      }
      setStatus("idle");
      return outcome;
    } catch (error) {
      setStatus(error instanceof SyncError && error.kind === "offline" ? "offline" : "error", describe(error));
      return "failed";
    } finally {
      running = null;
      if (rerun) {
        rerun = false;
        schedule(0);
      }
    }
  })();
  return running;
}

function schedule(delay = PUSH_DELAY_MS) {
  clearTimeout(timer);
  timer = setTimeout(() => syncNow(), delay);
}

/**
 * First step of connecting. Checks the repository and any data already in it.
 * Resolves { needsChoice, remote: { savedAt, entries, months } | null }. Throws SyncError / ValidationError.
 */
export async function prepareConnection({ repo, token, passphrase }) {
  if (!isValidRepo(repo)) throw new ValidationError("Write the repository as username/name, for example anna/balance-data.");
  if (!isValidToken(token)) throw new ValidationError("That does not look like a GitHub access key.");
  const info = await checkRepo({ repo, token });
  if (!info.private) throw new ValidationError("This repository is public. Use a private repository for your data.");
  const file = await readFile({ repo, token, path: FILE_PATH });
  if (!file) {
    if (getState() === null) throw new ValidationError("There is no synced data in this repository yet. Connect first on the device that has your data.");
    return { needsChoice: false, remote: null };
  }
  const remote = await decodePayload(file.text, passphrase);
  return {
    needsChoice: getState() !== null,
    remote: { savedAt: remote.savedAt, entries: remote.state.entries.length, months: Object.keys(remote.state.months).length },
  };
}

/** Second step: store the connection and do the first sync. `keep`: "device" | "synced". */
export async function connect({ repo, token, passphrase }, keep) {
  const now = new Date().toISOString();
  const previous = getState();
  if (keep === "synced" && previous !== null) {
    keepSafetyCopy(previous);
    adopt(null);
  }
  // "device": pretend the local copy is the newest so it replaces the synced one.
  saveConfig({ repo, token, passphrase, lastSha: keep === "device" ? "" : null, salt: null, dirty: true, changedAt: now, syncedAt: null });
  const outcome = await syncNow();
  if (outcome === "failed") {
    const message = status.message;
    if (getState() === null && previous !== null) adopt(previous);
    saveConfig(null);
    setStatus("idle");
    throw new SyncError("other", message || "The first sync failed.");
  }
  return outcome;
}

export function disconnect() {
  clearTimeout(timer);
  saveConfig(null);
  setStatus("idle");
}

export function initSync() {
  try {
    const saved = JSON.parse(localStorage.getItem(CONFIG_KEY) ?? "null");
    const usable = saved && typeof saved === "object" && isValidRepo(saved.repo) && isValidToken(saved.token);
    config = usable
      ? {
          repo: saved.repo,
          token: saved.token,
          passphrase: typeof saved.passphrase === "string" ? saved.passphrase : "",
          lastSha: typeof saved.lastSha === "string" ? saved.lastSha : null,
          salt: typeof saved.salt === "string" ? saved.salt : null,
          dirty: saved.dirty === true,
          changedAt: typeof saved.changedAt === "string" ? saved.changedAt : null,
          syncedAt: typeof saved.syncedAt === "string" ? saved.syncedAt : null,
        }
      : null;
  } catch (error) {
    console.warn("Could not read sync settings", error);
    config = null;
  }
  subscribe(() => {
    if (!config || applyingRemote) return;
    saveConfig({ ...config, dirty: true, changedAt: new Date().toISOString() });
    schedule();
  });
  document.addEventListener("visibilitychange", () => {
    if (config && (document.visibilityState === "visible" || config.dirty)) syncNow();
  });
  window.addEventListener("online", () => syncNow());
  if (config) syncNow();
}
