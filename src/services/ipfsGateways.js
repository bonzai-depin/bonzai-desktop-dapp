// Public IPFS gateways, in the order they are tried. A file named by its content
// address is the same file from any of them, so nothing a token points at depends
// on one company's server staying up.
export const IPFS_GATEWAYS = ['https://ipfs.io/ipfs/', 'https://dweb.link/ipfs/', 'https://gateway.pinata.cloud/ipfs/'];

/** 'bafy…/film.mp4' from 'ipfs://bafy…/film.mp4'; null for anything that is not an IPFS address. */
export const ipfsPath = uri => /^ipfs:\/\/(?:ipfs\/)?([A-Za-z0-9][^\s"'<>\\]*)$/.exec(String(uri ?? ''))?.[1] ?? null;

/** Every address a permanent URI can be fetched from, best first. A plain https address is itself. */
export function gatewayUrls(uri) {
  const path = ipfsPath(uri);
  if (path) return IPFS_GATEWAYS.map(gateway => gateway + path);
  const text = String(uri ?? '');
  if (text.startsWith('ar://')) return [`https://arweave.net/${text.slice(5)}`];
  return /^https:\/\//i.test(text) ? [text] : [];
}

/** Fetches a permanent URI from the first gateway that answers. */
export async function fetchPermanent(uri, { fetcher = globalThis.fetch, timeout = 20000 } = {}) {
  const urls = gatewayUrls(uri);
  if (!urls.length) throw new Error('This token does not point at a permanent file.');
  for (const url of urls) {
    try {
      const response = await fetcher(url, { signal: AbortSignal.timeout(timeout) });
      if (response.ok) return response;
    } catch { /* the next gateway is tried */ }
  }
  throw new Error('This file could not be reached on IPFS. Try again in a moment.');
}
