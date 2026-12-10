// Browser tests load the renderer from this machine and refuse every other host: BonzAI is local-first, and a test that
// reached the network would pass on a connection the owner may not have. This machine answers to three names, and
// BONZAI_UI_URL may use any of them (a dev server on macOS often listens on [::1] only), so every browser test asks
// here instead of listing hosts itself. test/browser-tests-local.test.mjs keeps it so.
export const LOCAL_HOSTS = Object.freeze(["localhost", "127.0.0.1", "[::1]"]);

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
