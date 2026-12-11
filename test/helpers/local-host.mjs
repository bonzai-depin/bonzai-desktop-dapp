// Browser tests load the renderer from this machine and refuse every other host: BonzAI is local-first, and a test that
// reached the network would pass on a connection the owner may not have. This machine answers to three names, and
// BONZAI_UI_URL may use any of them (a dev server on macOS often listens on [::1] only), so every browser test asks
// here instead of listing hosts itself. test/browser-tests-local.test.mjs keeps it so.
export const LOCAL_HOSTS = Object.freeze(["localhost", "127.0.0.1", "[::1]"]);

// A browser test glues a path to BONZAI_UI_URL (url + "/src/…"). Given with a trailing slash, the address became
// "//src/…", which the dev server answers with the whole app: the test then ran inside the app, without its own
// component's styles (review 37). The address is read without that slash from the moment a test loads this helper,
// which is before the test's own first line when it imports the helper at its top.
export const cleanAddress = (address) => String(address ?? "").replace(/\/+$/, "");
if (process.env.BONZAI_UI_URL) process.env.BONZAI_UI_URL = cleanAddress(process.env.BONZAI_UI_URL);

// Before a browser test's own first line, once in its process: the server is asked for what the test names, until the
// first page finds it ready, and a server that reloaded a script the test imports is refused with that reason, here
// and around each test (warm-server.mjs). Any other program that loads this helper asks nothing of a server.
if (process.env.BONZAI_UI_URL && /\.browser\.test\.mjs$/.test(process.argv[1] || "")) {
  const { prepare } = await import("./warm-server.mjs");
  const check = await prepare(process.env.BONZAI_UI_URL, process.argv[1]);
  if (check) {
    const { beforeEach, afterEach } = await import("node:test");
    beforeEach(check);
    afterEach(check);
  }
}

/** Whether an address (a string or a URL) names this machine. */
export function isLocalHost(address) {
  try {
    return LOCAL_HOSTS.includes(new URL(address).hostname);
  } catch {
    return false;
  }
}

/** Lets a page or a browser context reach this machine only; every other request is refused, as it would be offline. */
export const keepLocal = (target) => target.route("**/*", (route) => (isLocalHost(route.request().url()) ? route.continue() : route.abort()));
