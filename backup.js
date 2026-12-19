// Automatic backup: your log is encrypted on this phone (AES-GCM, key from your app secret via PBKDF2) and only the
// ciphertext is sent to your own Oura worker. Restoring needs the worker address and the same app secret.
// Nothing is ever written to GitHub.

const KEY_ROUNDS = 210000;
const toBase64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const fromBase64 = (text) => Uint8Array.from(atob(text), (char) => char.charCodeAt(0));

async function keyFrom(secret, salt) {
  const material = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", salt, iterations: KEY_ROUNDS, hash: "SHA-256" }, material, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

// Large logs are encoded in chunks, since spreading a huge array into String.fromCharCode overflows the stack.
function bytesToBase64(bytes) {
  let text = "";
  for (let index = 0; index < bytes.length; index += 32768) text += String.fromCharCode(...bytes.subarray(index, index + 32768));
  return btoa(text);
}

export async function encryptBackup(data, secret) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await keyFrom(secret, salt), new TextEncoder().encode(JSON.stringify(data)));
  return { v: 1, salt: toBase64(salt), iv: toBase64(iv), cipher: bytesToBase64(new Uint8Array(cipher)) };
}

export async function decryptBackup(backup, secret) {
  try {
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromBase64(backup.iv) }, await keyFrom(secret, fromBase64(backup.salt)), fromBase64(backup.cipher));
    return JSON.parse(new TextDecoder().decode(plain));
  } catch {
    throw new Error("Could not unlock this backup. Check the app secret.");
  }
}

async function call(workerUrl, secret, path, options = {}) {
  const response = await fetch(`${workerUrl}${path}`, { ...options, headers: { Authorization: `Bearer ${secret}`, ...(options.headers || {}) } });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || `Backup request failed (${response.status})`);
  return body;
}

export async function uploadBackup(workerUrl, secret, data) {
  const encrypted = await encryptBackup(data, secret);
  return call(workerUrl, secret, "/backup", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(encrypted) });
}

// date: "latest" or "2026-12-18".
export async function downloadBackup(workerUrl, secret, date = "latest") {
  const stored = await call(workerUrl, secret, date === "latest" ? "/backup" : `/backup?date=${encodeURIComponent(date)}`);
  return { savedAt: stored.savedAt, data: await decryptBackup(stored, secret) };
}

export const listBackups = (workerUrl, secret) => call(workerUrl, secret, "/backups");
