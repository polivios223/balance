// Backup to a file and restore from one. The file never leaves the device
// unless the user chooses where to save or share it.

import { todayISO } from "./format.js";
import { sanitizeState, ValidationError } from "./model.js";

const APP_ID = "balance";
const MAX_FILE_BYTES = 25 * 1024 * 1024;

export function buildBackup(state) {
  return JSON.stringify({ app: APP_ID, exportedAt: new Date().toISOString(), state }, null, 1);
}

/** Reads backup text and returns a validated state. Throws ValidationError with a readable message. */
export function parseBackup(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new ValidationError("This file is not a backup from this app.");
  }
  if (!data || typeof data !== "object" || data.app !== APP_ID) {
    throw new ValidationError("This file is not a backup from this app.");
  }
  return sanitizeState(data.state);
}

/**
 * Hands a file to the system share sheet (so it can go to Files, iCloud or
 * OneDrive), or downloads it where sharing files is not available.
 * Resolves "shared", "downloaded" or "cancelled".
 */
export async function shareFile(file, title) {
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title });
      return "shared";
    } catch (error) {
      if (error?.name === "AbortError") return "cancelled";
      console.warn("Sharing failed, falling back to a download", error);
    }
  }
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = file.name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return "downloaded";
}

export function exportBackup(state) {
  const file = new File([buildBackup(state)], `balance-backup-${todayISO()}.json`, { type: "application/json" });
  return shareFile(file, "Balance backup");
}

/** Opens the system file picker and resolves the validated state, or null when cancelled. */
export function pickBackupFile() {
  return new Promise((resolve, reject) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "application/json,.json";
    input.addEventListener("cancel", () => resolve(null));
    input.addEventListener("change", async () => {
      const file = input.files?.[0];
      if (!file) {
        resolve(null);
        return;
      }
      try {
        if (file.size > MAX_FILE_BYTES) throw new ValidationError("This file is too large to be a backup.");
        resolve(parseBackup(await file.text()));
      } catch (error) {
        reject(error instanceof ValidationError ? error : new ValidationError("The file could not be read."));
      }
    });
    input.click();
  });
}
