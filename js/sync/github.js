// Reads and writes one file in a private GitHub repository through the REST
// API. The only place in the app that talks to another server.

const API = "https://api.github.com";
const REPO_PATTERN = /^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/;
const TOKEN_PATTERN = /^[A-Za-z0-9_]{20,255}$/;

/** A failure the user can act on. `kind`: offline | auth | access | missing | conflict | limit | other. */
export class SyncError extends Error {
  constructor(kind, message) {
    super(message);
    this.name = "SyncError";
    this.kind = kind;
  }
}

export const isValidRepo = (repo) => REPO_PATTERN.test(repo);
export const isValidToken = (token) => TOKEN_PATTERN.test(token);

export function toBase64(text) {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

export function fromBase64(base64) {
  const binary = atob(base64.replace(/\s/g, ""));
  return new TextDecoder().decode(Uint8Array.from(binary, (ch) => ch.charCodeAt(0)));
}

const fileUrl = (repo, path) => `${API}/repos/${repo}/contents/${encodeURIComponent(path)}`;

async function request(fetchFn, url, token, { method = "GET", body = null, accept = "application/vnd.github+json" } = {}) {
  let response;
  try {
    response = await fetchFn(url, {
      method,
      cache: "no-store",
      headers: {
        Accept: accept,
        Authorization: `Bearer ${token}`,
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new SyncError("offline", "No connection. Changes are kept on this device and sync later.");
  }
  if (response.ok || response.status === 404) return response;
  if (response.status === 401) throw new SyncError("auth", "GitHub rejected the access key. It may have expired; create a new one and connect again.");
  if (response.status === 409 || response.status === 422) throw new SyncError("conflict", "The synced data changed while saving.");
  if (response.status === 403 || response.status === 429) {
    const limited = response.status === 429 || response.headers.get("x-ratelimit-remaining") === "0" || response.headers.has("retry-after");
    throw limited
      ? new SyncError("limit", "GitHub asked the app to slow down. Sync will try again later.")
      : new SyncError("access", "The access key is not allowed to do this. It needs Contents: Read and write for this repository.");
  }
  throw new SyncError("other", `GitHub answered with an error (${response.status}).`);
}

/** Confirms the key can see the repository. Throws SyncError("missing") when it cannot. */
export async function checkRepo({ repo, token }, fetchFn = fetch) {
  const response = await request(fetchFn, `${API}/repos/${repo}`, token);
  if (response.status === 404) {
    throw new SyncError("missing", "Repository not found. Check the name, and that the access key includes this repository.");
  }
  const info = await response.json();
  return { private: info.private === true };
}

/** Resolves { sha, text }, or null when the file does not exist yet. */
export async function readFile({ repo, token, path }, fetchFn = fetch) {
  const response = await request(fetchFn, fileUrl(repo, path), token);
  if (response.status === 404) return null;
  const item = await response.json();
  if (!item || typeof item.sha !== "string") throw new SyncError("other", "GitHub returned something unexpected.");
  if (typeof item.content === "string" && item.content !== "") return { sha: item.sha, text: fromBase64(item.content) };
  if (!item.size) return { sha: item.sha, text: "" };
  // Files over 1 MB come back without content; ask for the raw bytes instead.
  const raw = await request(fetchFn, fileUrl(repo, path), token, { accept: "application/vnd.github.raw+json" });
  if (raw.status === 404) return null;
  return { sha: item.sha, text: await raw.text() };
}

/** Creates the file, or replaces the version identified by `sha`. Resolves the new sha. */
export async function writeFile({ repo, token, path, text, sha = null }, fetchFn = fetch) {
  const body = { message: "Sync", content: toBase64(text), ...(sha ? { sha } : {}) };
  const response = await request(fetchFn, fileUrl(repo, path), token, { method: "PUT", body });
  if (response.status === 404) {
    throw new SyncError("access", "Could not save to the repository. The access key needs Contents: Read and write.");
  }
  const result = await response.json();
  const next = result?.content?.sha;
  if (typeof next !== "string") throw new SyncError("other", "GitHub returned something unexpected.");
  return next;
}
