// Rummets länk och kryptering. Meddelandeservrarna är öppna för alla, så allt
// innehåll krypteras (AES-GCM) med en nyckel som bara finns i länkens #-del.
// Den delen skickar webbläsaren aldrig till någon server.

const enc = new TextEncoder()
const dec = new TextDecoder()

function toB64 (bytes) {
  let s = ''
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function fromB64 (str) {
  const s = atob(str.replace(/-/g, '+').replace(/_/g, '/'))
  const out = new Uint8Array(s.length)
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i)
  return out
}

export function randomId (bytes = 6) {
  return toB64(crypto.getRandomValues(new Uint8Array(bytes)))
}

export function newRoom () {
  return { room: randomId(6), key: randomId(16) }
}

export function makeLink (href, { room, key }) {
  const u = new URL(href)
  u.search = ''
  u.hash = `r=${room}.${key}`
  return u.toString()
}

export function parseLink (text) {
  const m = /#r=([\w-]{8})\.([\w-]{22})\s*$/.exec(String(text ?? ''))
  return m ? { room: m[1], key: m[2] } : null
}

export function openKey (key) {
  return crypto.subtle.importKey('raw', fromB64(key), 'AES-GCM', false, ['encrypt', 'decrypt'])
}

export async function seal (k, obj) {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, enc.encode(JSON.stringify(obj))))
  const all = new Uint8Array(12 + body.length)
  all.set(iv)
  all.set(body, 12)
  return toB64(all)
}

/** Null om det inte är vårt: fel nyckel, skräp eller ändrat på vägen. */
export async function unseal (k, text) {
  try {
    const all = fromB64(text)
    const body = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: all.slice(0, 12) }, k, all.slice(12))
    return JSON.parse(dec.decode(body))
  } catch {
    return null
  }
}
