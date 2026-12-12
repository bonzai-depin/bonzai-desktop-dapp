// Service worker of BonzAI on the web. It does one thing: it answers /web-media/<id> with the
// generated image, sound or video the page saved in this browser, so a result still plays after a
// reload. Nothing is fetched from anywhere and no other request is touched.
const CACHE = 'bonzai-media';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', event => {
  const at = new URL(event.request.url);
  if (at.origin !== self.location.origin || !at.pathname.startsWith('/web-media/')) return;
  event.respondWith((async () => {
    const kept = await (await caches.open(CACHE)).match(at.origin + at.pathname);
    if (!kept) return new Response('', { status: 404 });
    const range = /^bytes=(\d*)-(\d*)$/.exec(event.request.headers.get('range') || '');
    if (!range) return kept;
    // Players seek with byte ranges; some refuse a video that cannot answer one.
    const blob = await kept.blob();
    const start = range[1] ? Number(range[1]) : Math.max(0, blob.size - Number(range[2]));
    const end = range[1] && range[2] ? Math.min(Number(range[2]), blob.size - 1) : blob.size - 1;
    if (start > end || start >= blob.size) return new Response('', { status: 416, headers: { 'Content-Range': `bytes */${blob.size}` } });
    return new Response(blob.slice(start, end + 1), { status: 206, headers: { 'Content-Type': kept.headers.get('Content-Type') || 'application/octet-stream', 'Content-Range': `bytes ${start}-${end}/${blob.size}`, 'Content-Length': String(end - start + 1), 'Accept-Ranges': 'bytes' } });
  })());
});
