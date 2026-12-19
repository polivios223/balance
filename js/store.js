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
    const next = change(state);
    persist(next);
    state = next;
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

/** Replaces everything (first start, import, erase). `next` must already be trusted. */
export function replaceState(next) {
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
