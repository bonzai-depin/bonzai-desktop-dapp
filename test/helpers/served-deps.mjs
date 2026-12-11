// The version of the optimized dependencies that the test's own Vite server serves.
//
// Components import Vue as /node_modules/.vite/deps/vue.js?v=<version>, and a browser keeps one module
// per URL: a test that imports Vue under another version mounts with a second copy of Vue, whose
// reactivity the component never sees. node_modules/.vite/deps/_metadata.json is no source for that
// version: every Vite server started from this folder rewrites it, so while two are up it can name the
// other server's version. The served module is the source.
// A test that loads this helper reads BONZAI_UI_URL without a trailing slash (local-host.mjs).
import "./local-host.mjs";
export async function servedDepsVersion(url, from = '/src/i18n/index.js') {
  const text = await (await fetch(new URL(from, url))).text();
  const hit = text.match(/\/node_modules\/\.vite\/deps\/[^"'?]+\?v=([0-9a-f]+)/);
  if (!hit) throw new Error(`${from} as served by ${url} imports no optimized dependency`);
  return hit[1];
}
