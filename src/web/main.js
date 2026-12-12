// The web entry: the same renderer as the desktop app, on a bridge made for the browser.
import shape from 'virtual:bonzai-bridge-shape';
import { guardBridge } from '../shared/bridgeGuard.js';
import { createWebBridge } from './bridge.js';
import { createWebStore, indexedDbAdapter } from './store.js';
import { refuseLocalServers } from './localServers.js';
import { createMediaStore, probeDuration } from './mediaStore.js';
import { createBrowserChat } from './browserChat.js';

const store = await createWebStore(indexedDbAdapter()).catch(error => {
  console.warn('[web] this browser keeps no settings between visits', error);
  return createWebStore();
});
// Generated sound and video are answered by the service worker from this browser's own storage.
if ('serviceWorker' in navigator) {
  await navigator.serviceWorker.register('/web-media-sw.js').then(() => navigator.serviceWorker.ready).catch(error => console.warn('[web] generated media will not survive a reload', error));
}
const bridge = createWebBridge({ shape, store, version: __BONZAI_VERSION__, saveMedia: createMediaStore({ probe: probeDuration }), browserModel: createBrowserChat(),
  // Team and workflow records: the desktop's database code, loaded when first needed.
  desktop: (() => { let started = null; return () => (started ||= import('./main/index.js').then(main => main.startMain())); })() });
// Views hand reactive state to the bridge; the guard copies it to plain data, as on the desktop.
Object.defineProperty(window, 'electronAPI', { value: guardBridge(bridge), enumerable: true, writable: false, configurable: false });
refuseLocalServers();
await bridge.openRouter.finishSignIn();
await import('../renderer.ts');
