// Web Push sender (v1.48, B006 + B20261227215406). Plain JavaScript with Web Crypto only, so it runs in the Supabase Edge
// Function (Deno) and in the QA suite (Node) with no outside package. Follows RFC 8291 (message encryption, aes128gcm)
// and RFC 8292 (VAPID). The browser's push service only ever sees the encrypted message (Compliance condition b).
// The VAPID key pair is made by the function itself (index.ts) and kept only in the private database schema lpf_private;
// it is never in this repository.
const enc = new TextEncoder();
const subtle = () => globalThis.crypto.subtle;

export function b64u(bytes) {
  let s = ""; for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
export function unb64u(str) {
  const s = String(str || "").replace(/-/g, "+").replace(/_/g, "/"); const bin = atob(s + "===".slice((s.length + 3) % 4));
  return Uint8Array.from(bin, c => c.charCodeAt(0));
}
const concat = (...parts) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; };
async function hmac(key, data) { const k = await subtle().importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]); return new Uint8Array(await subtle().sign("HMAC", k, data)); }

// Make a VAPID key pair (used once, when the alerts are set up after merge). Returns base64url strings.
export async function makeVapidKeys() {
  const kp = await subtle().generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const jwk = await subtle().exportKey("jwk", kp.privateKey), raw = new Uint8Array(await subtle().exportKey("raw", kp.publicKey));
  return { publicKey: b64u(raw), privateKey: jwk.d };
}

async function vapidHeader(endpoint, publicKey, privateKey, subject) {
  const pub = unb64u(publicKey); if (pub.length !== 65) throw new Error("bad VAPID public key");
  const key = await subtle().importKey("jwk", { kty: "EC", crv: "P-256", x: b64u(pub.slice(1, 33)), y: b64u(pub.slice(33, 65)), d: privateKey, ext: true },
    { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const head = b64u(enc.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const body = b64u(enc.encode(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: subject })));
  const sig = new Uint8Array(await subtle().sign({ name: "ECDSA", hash: "SHA-256" }, key, enc.encode(head + "." + body)));
  return `vapid t=${head}.${body}.${b64u(sig)}, k=${publicKey}`;
}

// RFC 8291 encryption of one message for one subscription {endpoint, p256dh, auth}.
export async function encrypt(sub, text, { salt = crypto.getRandomValues(new Uint8Array(16)), serverKeys } = {}) {
  const uaPublic = unb64u(sub.p256dh), authSecret = unb64u(sub.auth);
  if (uaPublic.length !== 65 || authSecret.length < 16) throw new Error("bad subscription keys");
  const as = serverKeys || await subtle().generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const asPublic = new Uint8Array(await subtle().exportKey("raw", as.publicKey));
  const uaKey = await subtle().importKey("raw", uaPublic, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const ecdh = new Uint8Array(await subtle().deriveBits({ name: "ECDH", public: uaKey }, as.privateKey, 256));
  const prkKey = await hmac(authSecret, ecdh);
  const ikm = await hmac(prkKey, concat(enc.encode("WebPush: info\0"), uaPublic, asPublic, new Uint8Array([1])));
  const prk = await hmac(salt, ikm);
  const cek = (await hmac(prk, concat(enc.encode("Content-Encoding: aes128gcm\0"), new Uint8Array([1])))).slice(0, 16);
  const nonce = (await hmac(prk, concat(enc.encode("Content-Encoding: nonce\0"), new Uint8Array([1])))).slice(0, 12);
  const key = await subtle().importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const cipher = new Uint8Array(await subtle().encrypt({ name: "AES-GCM", iv: nonce }, key, concat(enc.encode(text), new Uint8Array([2]))));
  const header = new Uint8Array(21); header.set(salt, 0); new DataView(header.buffer).setUint32(16, 4096); header[20] = 65;
  return concat(header, asPublic, cipher);
}

// Sends one alert. Returns {ok, status, gone}: gone = the push service says this address no longer works (404/410),
// and the caller deletes it (Compliance condition d). fetchFn is passed in so tests never reach the network.
export async function sendPush(sub, message, { publicKey, privateKey, subject, ttl = 86400, fetchFn = fetch } = {}) {
  const body = await encrypt(sub, JSON.stringify(message));
  const res = await fetchFn(sub.endpoint, { method: "POST", body, headers: {
    "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream", TTL: String(ttl), Urgency: "high",
    Authorization: await vapidHeader(sub.endpoint, publicKey, privateKey, subject) } });
  return { ok: res.status >= 200 && res.status < 300, status: res.status, gone: res.status === 404 || res.status === 410 };
}
