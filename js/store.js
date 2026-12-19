// The single source of truth. State lives in memory and is saved to this
// device's localStorage after every change. Sending it anywhere is the sync module's job, and only
// when the user has connected it.

import { sanitizeState, ValidationError } from "./model.js";

const STATE_KEY = "balance:state:v1";
const PREFS_KEY = "balance:prefs:v1";

let state = null;
let prefs = {};
let loadError = null;
const listeners = new Set();

// Earlier versions of the data from this visit, newest last, so a change can be taken back.
const UNDO_LIMIT = 30;
let history = [];

function readJSON(key) {
  const text = localStorage.getItem(key);
  return text === null ? null : JSON.parse(text);
}

export function load() {
  try {
    const raw = readJSON(STATE_KEY);
    state = raw === null ? null : sanitizeState(raw);
  } catch (error) {
    // Never overwrite data we could not read: keep it in storage and tell the user.
    console.error("Could not read saved data", error);
    loadError = error;
    state = null;
  }
  try {
    const savedPrefs = readJSON(PREFS_KEY);
    prefs = savedPrefs && typeof savedPrefs === "object" && !Array.isArray(savedPrefs) ? savedPrefs : {};
  } catch (error) {
    console.error("Could not read preferences", error);
    prefs = {};
  }
  if (navigator.storage?.persist) {
    navigator.storage.persist().catch((error) => console.warn("Persistent storage not granted", error));
  }
}

export const getState = () => state;
export const hasData = () => state !== null;
export const getLoadError = () => loadError;

function persist(next) {
  localStorage.setItem(STATE_KEY, JSON.stringify(next));
}

function notify() {
  for (const listener of listeners) listener(state);
}

export function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * Applies a pure change `(state) => newState`. Returns { ok: true } or
 * { ok: false, message } so callers can show the reason next to the form.
 */
export function dispatch(change) {
  try {
    const previous = state;
    const next = change(state);
    persist(next);
    state = next;
    if (previous !== null && next !== previous) history = [...history, previous].slice(-UNDO_LIMIT);
    notify();
    return { ok: true };
  } catch (error) {
    if (error instanceof ValidationError) return { ok: false, message: error.message };
    console.error("Could not save the change", error);
    const full = error?.name === "QuotaExceededError";
    return {
      ok: false,
      message: full
        ? "This device's storage for the app is full. Export a backup, then remove old data."
        : "Something went wrong and the change was not saved.",
    };
  }
}

export const canUndo = () => history.length > 0;

/** Goes back to the data as it was before the last change. Returns false when there is nothing to undo. */
export function undo() {
  if (!history.length) return false;
  const previous = history[history.length - 1];
  try {
    persist(previous);
  } catch (error) {
    console.error("Could not undo", error);
    return false;
  }
  history = history.slice(0, -1);
  state = previous;
  notify();
  return true;
}

/** Replaces everything (first start, import, erase). `next` must already be trusted. */
export function replaceState(next) {
  history = [];
  if (next === null) localStorage.removeItem(STATE_KEY);
  else persist(next);
  state = next;
  loadError = null;
  notify();
}

export function getPref(name, fallback = null) {
  return Object.prototype.hasOwnProperty.call(prefs, name) ? prefs[name] : fallback;
}

export function setPref(name, value) {
  prefs = { ...prefs, [name]: value };
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch (error) {
    console.warn("Could not save a preference", error);
  }
}
