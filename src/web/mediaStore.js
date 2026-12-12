/**
 * Where generated sound and video are kept on the web: in this browser's cache storage, under an
 * address of this site (/web-media/<id>.<ext>) that the service worker answers. A result is on this
 * device only, as on the desktop, and still plays after a reload. Where the browser offers no
 * service worker the result lives for the tab.
 */
export const MEDIA_CACHE = 'bonzai-media';

export function createMediaStore({ caches = globalThis.caches, origin = globalThis.location?.origin, controlled = () => Boolean(globalThis.navigator?.serviceWorker?.controller), uuid = () => globalThis.crypto.randomUUID(), probe = async () => undefined, objectUrl = blob => URL.createObjectURL(blob) } = {}) {
  return async function saveMedia(bytes, ext, mimeType) {
    const blob = new Blob([bytes], { type: mimeType });
    const duration = await probe(blob, mimeType).catch(() => undefined);
    if (!caches || !controlled()) { const url = objectUrl(blob); return { path: url, url, duration }; }
    const path = `/web-media/${uuid()}.${String(ext).replace(/[^a-z0-9]/gi, '')}`;
    await (await caches.open(MEDIA_CACHE)).put(origin + path, new Response(blob, { headers: { 'Content-Type': mimeType, 'Content-Length': String(blob.size) } }));
    return { path, url: path, duration };
  };
}

/** The length of a sound or a video, read by the browser's own player. */
export function probeDuration(blob, mimeType) {
  if (!/^(audio|video)\//.test(mimeType)) return Promise.resolve(undefined);
  return new Promise(resolve => {
    const player = document.createElement(mimeType.startsWith('video/') ? 'video' : 'audio');
    const url = URL.createObjectURL(blob);
    const done = value => { URL.revokeObjectURL(url); resolve(Number.isFinite(value) ? value : undefined); };
    player.preload = 'metadata';
    player.onloadedmetadata = () => done(player.duration);
    player.onerror = () => done(undefined);
    setTimeout(() => done(undefined), 5000);
    player.src = url;
  });
}
