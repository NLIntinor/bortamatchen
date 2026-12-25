// Gör att sidan går att öppna och ladda om helt utan täckning. Den sparade
// sidan visas direkt och en nyare version hämtas i bakgrunden till nästa gång.
const CACHE = 'bortamatchen-__VERSION__'
const PAGE = './'

self.addEventListener('install', (ev) => {
  ev.waitUntil(caches.open(CACHE).then((c) => c.add(new Request(PAGE, { cache: 'reload' }))).then(() => self.skipWaiting()))
})

self.addEventListener('activate', (ev) => {
  ev.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('bortamatchen-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  )
})

self.addEventListener('fetch', (ev) => {
  if (ev.request.mode !== 'navigate') return
  const fresh = fetch(PAGE, { cache: 'no-cache' }).then(async (res) => {
    if (res.ok) await (await caches.open(CACHE)).put(PAGE, res.clone())
    return res
  })
  ev.waitUntil(fresh.catch(() => {}))
  ev.respondWith(caches.open(CACHE).then((c) => c.match(PAGE)).then((hit) => hit ?? fresh))
})
