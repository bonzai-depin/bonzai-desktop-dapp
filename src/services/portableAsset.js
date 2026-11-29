// What a 3D token says about the files it carries, so that whoever owns it can
// use them without BonzAI: a glTF model for any engine or 3D tool, one page that
// plays in a browser from anywhere, and the source both were built from.
//
// Every file is named by its content address (ipfs://), which cannot be made to
// point at anything else, and by its SHA-256, which any copy can be checked against.

export const PORTABLE_VERSION = 1;

const KINDS = { object: 'object', item: 'object', prop: 'object', level: 'level', scene: 'level', world: 'level', game: 'game' };
/** 'object', 'level' or 'game', from whatever a history record calls itself. */
export const portableKind = value => KINDS[String(value ?? '').replace(/^bonzai-/, '').toLowerCase()] ?? 'object';

/** The SHA-256 of some bytes, as hex. */
export async function sha256Hex(bytes) {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

const permanent = uri => /^(ipfs|ar):\/\/\S+$/.test(uri ?? '');

/** The words a creator agrees to when they let the owner use the files anywhere. */
export const HOLDER_USE_TERMS = 'Whoever owns this token may use, show, play, change and build on the files it names, in any application and for any purpose, for as long as they own it. The licences of the models that made them still apply.';

/**
 * The manifest written into token metadata as `properties.portable`.
 *   kind, title, engine ('three.js r182')
 *   model, play, source: { uri, name, type, size, sha256 }, with `model.facts` from `glbFacts`
 *   holderUse: whether the creator granted the owner use of the files
 */
export function portableManifest({ kind, title = '', engine = 'three.js', model, play, source, holderUse = false }) {
  for (const [name, file] of Object.entries({ model, play, source })) {
    if (!permanent(file?.uri)) throw new Error(`The ${name} file has no permanent address.`);
    if (!/^[0-9a-f]{64}$/.test(file.sha256 ?? '')) throw new Error(`The ${name} file has no checksum.`);
  }
  const what = portableKind(kind);
  const file = (item, role, extra = {}) => ({ role, uri: item.uri, name: item.name, type: item.type, size: item.size, sha256: item.sha256, ...extra });
  return {
    version: PORTABLE_VERSION,
    kind: what,
    title: String(title).slice(0, 120),
    model: file(model, 'model', { format: 'glTF 2.0 binary', ...(model.facts ?? {}) }),
    play: file(play, 'play', { selfContained: true }),
    source: file(source, 'source', { engine, entry: 'export default async function generate' }),
    use: [
      `${model.name} is glTF 2.0 with its textures inside: it opens in Blender, Unity, Unreal Engine, Godot, three.js, Babylon.js and any glTF viewer.`,
      `${play.name} is the whole ${what} in one file: it ${what === 'object' ? 'shows' : 'plays'} in a current browser from a disk, any web host or any IPFS gateway, with no server and no account.`,
      `${source.name} is the ${what} as a three.js module, to change it or build it again.`,
    ],
    limits: 'The model holds shapes, materials, textures and authored animation clips. Rules, physics, water, weather and every effect that runs as code are in the page and in the source.',
    holderUse: holderUse ? { granted: true, terms: HOLDER_USE_TERMS } : { granted: false },
  };
}

/** The page a wallet, a marketplace or a site should open for this token: the playable one, when it has one. */
export function portablePlayUri(metadata = {}) {
  const properties = metadata.properties ?? {};
  const listed = (properties.files ?? []).find(file => file?.role === 'play' || (file?.type === 'text/html' && /play|viewer/i.test(file?.name ?? '')));
  return properties.portable?.play?.uri || properties.interactive_viewer || listed?.uri || (/\.html?$/i.test(metadata.animation_url ?? '') ? metadata.animation_url : null);
}

// ─── Where a token plays on the web ─────────────────────────────────────────
// bonzai.sh/play shows any minted object, level or game in a visitor's browser:
// it reads the token from its chain, fetches the page from IPFS, checks it against
// the checksum above and runs it in a frame that reaches nothing.
export const WEB_PLAY_ORIGIN = 'https://bonzai.sh';

/** The address of a minted token's page on the website; null until the token exists. */
export function webPlayUrl({ chainId, contractAddress, tokenId } = {}) {
  return Number.isInteger(Number(chainId)) && /^0x[0-9a-fA-F]{40}$/.test(contractAddress ?? '') && /^[0-9]+$/.test(String(tokenId ?? ''))
    ? `${WEB_PLAY_ORIGIN}/play/${Number(chainId)}/${contractAddress}/${tokenId}` : null;
}

/** The same page by its content address, known before the token is minted: what metadata names as its website. */
export function webPlayPageUrl(uri) {
  const cid = /^ipfs:\/\/([A-Za-z0-9]{20,120})$/.exec(uri ?? '')?.[1];
  return cid ? `${WEB_PLAY_ORIGIN}/play?page=${cid}` : null;
}
