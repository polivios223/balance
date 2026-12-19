// The synced file: what it contains and how two copies are reconciled.

import { sanitizeState, ValidationError } from "../model.js";
import { decryptText, encryptText } from "./crypto.js";

const APP_ID = "balance";

/** Builds the file text. With a passphrase the state is encrypted; `savedAt` stays readable. */
export async function encodePayload(state, { savedAt, passphrase = "", salt = null }) {
  const head = { app: APP_ID, format: 1, savedAt };
  if (!passphrase) return JSON.stringify({ ...head, state });
  return JSON.stringify({ ...head, encrypted: await encryptText(JSON.stringify(state), passphrase, salt) });
}

/** Reads file text into { state, savedAt, salt }. Throws ValidationError with a readable message. */
export async function decodePayload(text, passphrase = "") {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new ValidationError("The synced file is not from this app.");
  }
  if (!data || typeof data !== "object" || data.app !== APP_ID) {
    throw new ValidationError("The synced file is not from this app.");
  }
  const savedAt = typeof data.savedAt === "string" && !Number.isNaN(Date.parse(data.savedAt)) ? data.savedAt : null;
  if (!data.encrypted) return { state: sanitizeState(data.state), savedAt, salt: null };
  if (!passphrase) throw new ValidationError("The synced data is protected with a passphrase. Enter it to connect.");
  let plain;
  try {
    plain = await decryptText(data.encrypted, passphrase);
  } catch {
    throw new ValidationError("The passphrase does not match the synced data.");
  }
  return { state: sanitizeState(JSON.parse(plain)), savedAt, salt: data.encrypted.salt };
}

/**
 * What one sync run should do.
 *   local:  { hasData, dirty, changedAt, lastSha }   remote: null | { sha, savedAt }
 * Returns "none" | "push" | "pull" | "choose" (first connection with data on both sides).
 * When both sides changed since the last sync, the newer one wins.
 */
export function decide(local, remote) {
  if (!remote) return local.hasData ? "push" : "none";
  if (!local.hasData) return "pull";
  if (local.lastSha === null) return "choose";
  if (remote.sha === local.lastSha) return local.dirty ? "push" : "none";
  if (!local.dirty) return "pull";
  const remoteTime = remote.savedAt ? Date.parse(remote.savedAt) : 0;
  const localTime = local.changedAt ? Date.parse(local.changedAt) : 0;
  return localTime > remoteTime ? "push" : "pull";
}
