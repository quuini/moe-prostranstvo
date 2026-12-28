const CACHE = 'moe-prostranstvo-cloud-v21';
const FILES = ['./', './index.html', './styles.css?v=21', './app.js?v=21', './storage.js?v=21', './manifest.json', './assets/botanical.jpeg', './assets/inspiration.jpeg', './assets/scrapbook-hero.webp', './assets/panda-moods.webp', './assets/bamboo-wallpaper.webp', './assets/sticker-magnolia.webp', './assets/sticker-knot.webp', './assets/sticker-lotus.webp', './assets/sticker-doll.webp', './assets/phone-tiger.webp', './assets/phone-panda.webp', './assets/phone-inkflower.webp', './assets/phone-bamboo-accent.webp'];
FILES.push('./install.js?v=21', './note-blocks.js?v=21', './appearance.js?v=21', './startup.js?v=21', './assets/icon-192.png', './assets/icon-512.png');
FILES.push('./vendor/supabase.js?v=21', './cloud-config.js?v=21', './cloud.js?v=21');
self.addEventListener('install', event => event.waitUntil((async () => {
  const cache=await caches.open(CACHE);
  const essentials=FILES.filter(path=>!path.includes('/assets/'));
  await cache.addAll(essentials);
  await Promise.all(FILES.filter(path=>path.includes('/assets/')).map(path=>cache.add(path).catch(()=>{})));
  await self.skipWaiting();
})()));
self.addEventListener('activate', event => event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('moe-prostranstvo-') && key !== CACHE).map(key => caches.delete(key)))).then(() => self.clients.claim())));
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET' || new URL(event.request.url).pathname.startsWith('/api/')) return;
  event.respondWith(fetch(event.request).then(response => {
    if (response.ok && new URL(event.request.url).origin === self.location.origin) {
      const clone = response.clone();
      caches.open(CACHE).then(cache => cache.put(event.request, clone));
    }
    return response;
  }).catch(async () => (await caches.match(event.request)) || (event.request.mode === 'navigate' ? caches.match('./index.html') : Response.error())));
});
