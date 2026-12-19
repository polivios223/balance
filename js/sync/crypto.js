// Optional passphrase encryption for the synced file (AES-GCM, key from
// PBKDF2). Without the passphrase the file cannot be read by anyone.

const ITERATIONS = 310_000;
const keyCache = new Map();

const toB64 = (bytes) => btoa(String.fromCharCode(...bytes));
const fromB64 = (text) => Uint8Array.from(atob(text), (ch) => ch.charCodeAt(0));

async function deriveKey(passphrase, salt, iterations) {
  const id = `${iterations}:${toB64(salt)}:${passphrase}`;
  if (keyCache.has(id)) return keyCache.get(id);
  const material = await crypto.subtle.importKey("raw", new TextEncoder().encode(passphrase), "PBKDF2", false, ["deriveKey"]);
  const key = await crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
  keyCache.set(id, key);
  return key;
}

/** Encrypts text. Pass the previous `salt` (base64) to reuse the derived key between saves. */
export async function encryptText(text, passphrase, salt = null) {
  const saltBytes = salt ? fromB64(salt) : crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(passphrase, saltBytes, ITERATIONS);
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(text)));
  let binary = "";
  for (let i = 0; i < data.length; i += 0x8000) binary += String.fromCharCode(...data.subarray(i, i + 0x8000));
  return { alg: "AES-GCM", kdf: "PBKDF2-SHA256", iterations: ITERATIONS, salt: toB64(saltBytes), iv: toB64(iv), data: btoa(binary) };
}

/** Resolves the text, or throws when the passphrase is wrong or the data was altered. */
export async function decryptText(box, passphrase) {
  const valid = box && box.alg === "AES-GCM" && box.kdf === "PBKDF2-SHA256"
    && Number.isInteger(box.iterations) && box.iterations >= 100_000 && box.iterations <= 5_000_000
    && [box.salt, box.iv, box.data].every((v) => typeof v === "string");
  if (!valid) throw new Error("Unknown encryption format");
  const key = await deriveKey(passphrase, fromB64(box.salt), box.iterations);
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromB64(box.iv) }, key, fromB64(box.data));
  return new TextDecoder().decode(plain);
}
