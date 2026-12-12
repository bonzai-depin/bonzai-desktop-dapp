/**
 * The desktop bridge (`window.electronAPI`), for a browser. It has exactly the desktop's members:
 * each is implemented here, answers a fixed value, or is refused with the reason it needs BonzAI
 * Desktop (src/web/channels.js decides which). Chat runs on this device (a model in the browser, on
 * WebGPU) or on OpenRouter with the user's own key, through the same transport the desktop uses; the
 * user chooses. Images, sound and video go to OpenRouter. Nothing here talks to a BonzAI server.
 */
import { createOpenRouter } from '../main/openrouter.js';
import { mediaCategory } from '../main/openrouterMedia.js';
import { createChatRoute } from '../main/chatRoute.js';
import { classify, desktopOnly, isQuery } from './channels.js';
import { createOpenRouterAuth } from './openrouterAuth.js';
import { REMEMBER_KEY, SECRET_KEY } from './store.js';

/** Members the web adds to the desktop's: sign-in happens on openrouter.ai, not with a pasted key. */
export const WEB_EXTRAS = ['openRouter.signIn', 'openRouter.finishSignIn', 'openRouter.web=', 'browserModel.describe', 'browserModel.prepare', 'browserModel.use', 'browserModel.forget'];
/** Where chat runs on the web: `browser` (this device) or `openrouter`. */
export const SOURCE_KEY = 'web.source', BROWSER_MODEL_KEY = 'web.browserModel';
// The page's own store calls never reach the credential or the inference configuration.
const PRIVATE = /^openrouter[-.]/;
const SIGN_IN = 'Sign in with OpenRouter and choose a model in Network settings.';
const TEAM_HERE = 'Team work stays on this device. Choose "Chat on this device" in Network settings to run it in this browser.';
const CHOOSE = 'Choose how to chat: on this device, or with your OpenRouter account.';
const estimate = text => Math.ceil(String(typeof text === 'string' ? text : JSON.stringify(text) || '').length / 4);

function emitter() {
  const listeners = new Set();
  return { emit: value => { for (const listener of [...listeners]) listener(value); }, on: callback => { listeners.add(callback); return () => listeners.delete(callback); } };
}

/** The tab's memory stands in for the keychain: the store decides whether the browser keeps the key. */
const tabVault = {
  isEncryptionAvailable: () => true,
  getSelectedStorageBackend: () => 'tab',
  encryptString: text => Buffer.from(text, 'utf8'),
  decryptString: bytes => Buffer.from(bytes).toString('utf8'),
};

export function createWebBridge({ shape, store, version = '', fetchImpl = (...args) => globalThis.fetch(...args), session = globalThis.sessionStorage, location = globalThis.location, history = globalThis.history, navigate = url => { globalThis.location.href = url; }, open = url => globalThis.open(url, '_blank', 'noopener,noreferrer'), clipboard = globalThis.navigator?.clipboard, saveMedia, browserModel = null, desktop = null }) {
  // The web has no local engine and no peers yet: the user's OpenRouter account is the only source.
  if (!store.has('p2p.networkMode')) store.set('p2p.networkMode', 'consumer');
  const openRouter = createOpenRouter({ store, safeStorage: tabVault, fetchImpl, saveMedia });
  const auth = createOpenRouterAuth({ session, fetchImpl });
  const changed = emitter(), chatTokens = emitter(), zhcTokens = emitter();
  let signInError = '';
  // Chat on this device: the model this browser holds, and whether chat is set to use it.
  const local = { supported: null, reason: '', models: [], suggested: null, loading: false, percent: 0, message: '', error: '' };
  // The name is kept with the choice: after a reload the engine's list is not loaded until it is needed.
  const localModel = () => (store.get(BROWSER_MODEL_KEY, null) ? { name: store.get(`${BROWSER_MODEL_KEY}Name`, '') } : null);
  const onDevice = () => Boolean(browserModel) && store.get(SOURCE_KEY, null) === 'browser' && Boolean(store.get(BROWSER_MODEL_KEY, null));
  const status = () => {
    const account = openRouter.status(), device = onDevice();
    return { ...account, web: true, remember: store.get(REMEMBER_KEY, false) === true, ...(signInError ? { signInError } : {}),
      // What the account itself is, whatever chat uses: images, sound and video always need it.
      signedIn: account.connected === true, accountModel: account.model || '',
      browser: { available: Boolean(browserModel), ...local, selected: store.get(BROWSER_MODEL_KEY, null), active: device },
      // The renderer asks one question, "does the bridge answer chat?": on this device it does too.
      ...(device ? { active: true, connected: true, model: localModel()?.name || '', inputModalities: ['text'], provider: 'browser' } : { provider: 'openrouter' }) };
  };
  const announce = result => { changed.emit(status()); return result; };

  // On the web a team's request never goes to a provider, whatever its own rule says: it is answered
  // by the model in this browser, or not at all.
  const route = createChatRoute({ active: openRouter.active, teamOf: () => null });
  let systemPrompt = '', conversation = [];
  const aborts = new Map();
  async function remoteChat(input, streaming) {
    const opts = typeof input === 'string' ? { message: input } : input;
    const decided = route(opts);
    if (decided.held) { if (!onDevice()) throw Object.assign(new Error(TEAM_HERE), { code: 'device_only' }); return deviceChat(opts, streaming); }
    if (onDevice()) return deviceChat(opts, streaming);
    if (!decided.remote) throw new Error(browserModel ? CHOOSE : SIGN_IN);
    const settings = openRouter.status();
    const model = (await openRouter.models()).find(m => m.id === settings.model);
    const maxTokens = Math.min(opts.maxTokens || 2048, settings.maxTokens);
    const messages = [];
    if (opts.isolated) messages.push({ role: 'user', content: opts.message });
    else {
      // The newest turns that fit the model's context, as the desktop does for its own history.
      let budget = Math.max(0, (model?.context || 4096) - estimate(systemPrompt) - estimate(opts.message) - maxTokens - 256);
      const kept = [];
      for (let i = conversation.length - 1; i >= 0 && estimate(conversation[i].content) <= budget; i--) { budget -= estimate(conversation[i].content); kept.unshift(conversation[i]); }
      if (systemPrompt) messages.push({ role: 'system', content: systemPrompt });
      messages.push(...kept, { role: 'user', content: opts.message });
    }
    const ctrl = new AbortController();
    const keys = [opts.streamId || 'page', ...(opts.cancelId ? [`cancel:${opts.cancelId}`] : [])];
    for (const key of keys) aborts.set(key, ctrl);
    try {
      const result = await openRouter.complete({ messages, maxTokens, temperature: opts.temperature, signal: ctrl.signal,
        onToken: streaming ? chunk => (opts.streamId ? zhcTokens.emit({ streamId: opts.streamId, chunk }) : chatTokens.emit(chunk)) : undefined });
      if (!opts.isolated) conversation.push({ role: 'user', content: opts.message }, { role: 'assistant', content: result.text });
      return decided.answer(opts.returnMetadata ? result : result.text);
    } catch (error) {
      // A stopped answer is not a failure: callers read empty text as cancelled, as on the desktop.
      if (ctrl.signal.aborted) return '';
      throw error;
    } finally { for (const key of keys) if (aborts.get(key) === ctrl) aborts.delete(key); }
  }
  /** The same conversation, answered by the model in this browser: nothing is sent anywhere. */
  async function deviceChat(opts, streaming) {
    const text = typeof opts.message === 'string' ? opts.message : (opts.message || []).filter(part => part.type === 'text').map(part => part.text).join('\n');
    const maxTokens = Math.min(opts.maxTokens || 1536, 1536);
    const messages = [];
    if (!opts.isolated && systemPrompt) messages.push({ role: 'system', content: systemPrompt });
    if (!opts.isolated) {
      // A small model has a small context: the newest turns that fit in about 2,000 tokens.
      let budget = Math.max(0, 2000 - estimate(systemPrompt) - estimate(text));
      const kept = [];
      for (let i = conversation.length - 1; i >= 0 && estimate(conversation[i].content) <= budget; i--) { budget -= estimate(conversation[i].content); kept.unshift(conversation[i]); }
      messages.push(...kept);
    }
    messages.push({ role: 'user', content: text });
    const ctrl = new AbortController();
    const keys = [opts.streamId || 'page', ...(opts.cancelId ? [`cancel:${opts.cancelId}`] : [])];
    for (const key of keys) aborts.set(key, ctrl);
    const started = Date.now();
    try {
      const answer = await browserModel.generate({ id: store.get(BROWSER_MODEL_KEY), messages, maxTokens, temperature: opts.temperature, signal: ctrl.signal,
        onProgress: (message, percent) => { Object.assign(local, { loading: percent !== 100, percent: percent ?? local.percent, message }); changed.emit(status()); },
        onToken: streaming ? chunk => (opts.streamId ? zhcTokens.emit({ streamId: opts.streamId, chunk }) : chatTokens.emit(chunk)) : undefined });
      if (!opts.isolated) conversation.push({ role: 'user', content: text }, { role: 'assistant', content: answer });
      return opts.returnMetadata ? { text: answer, model: localModel()?.name || '', provider: 'browser', cost: 0, elapsedMs: Date.now() - started } : answer;
    } catch (error) {
      if (ctrl.signal.aborted) return '';
      throw error;
    } finally {
      Object.assign(local, { loading: false, message: '' }); changed.emit(status());
      for (const key of keys) if (aborts.get(key) === ctrl) aborts.delete(key);
    }
  }
  const abort = key => { const ctrl = aborts.get(key); if (!ctrl) return false; ctrl.abort(); return true; };

  const implemented = {
    'platform=': 'web',
    'arch=': '',
    getAppVersion: async () => version,
    copyText: async text => { await clipboard.writeText(String(text ?? '')); return true; },
    openExternal: async url => { if (!/^https:\/\//i.test(String(url))) throw new Error('Only https links open from BonzAI.'); open(String(url)); return true; },
    systemInformation: async () => ({ platform: 'web' }),
    // There is no local server to wait for.
    getServerStatus: async () => null,
    chat: (message, options = {}) => remoteChat({ message, ...options }, false),
    chatStream: (message, options = {}) => remoteChat({ message, ...options }, true),
    zhcChatStream: ({ streamId, prompt, temperature, maxTokens, model, team, sends, origin, taskId, cancelId } = {}) => {
      if (!streamId) throw new Error('zhcChatStream: streamId required');
      return remoteChat({ streamId, message: prompt, temperature, maxTokens, model, isolated: true, ...(team ? { team: String(team) } : {}), ...(sends ? { sends } : {}), ...(origin === 'company' ? { origin } : {}), ...(taskId ? { taskId: String(taskId) } : {}), ...(cancelId ? { cancelId } : {}) }, true);
    },
    chatVision: (message, imageBase64) => remoteChat({ isolated: true, message: [{ type: 'text', text: String(message ?? '') }, { type: 'image_url', image_url: { url: /^data:/.test(imageBase64) ? imageBase64 : `data:image/png;base64,${imageBase64}` } }] }, false),
    cancelChat: async id => abort(`cancel:${id}`),
    abortChatStream: async () => abort('page'),
    resetChat: async () => { conversation = []; return true; },
    setSystemPrompt: async prompt => { systemPrompt = String(prompt ?? ''); return true; },
    onChatToken: chatTokens.on,
    onZhcChatToken: zhcTokens.on,
    async inferenceRequest(pipeline, params, options = {}) {
      const category = mediaCategory(pipeline);
      // A team's request is answered in this browser or not at all: its pictures, sound and video are the desktop's.
      if (options?.team || options?.origin === 'company' || options?.taskId) return !category && onDevice() ? { useLocal: true, transport: 'browser' } : { ok: false, code: 'device_only', error: category ? desktopOnly('company').message : TEAM_HERE };
      // Text is answered by the chat members, on this device or remotely; only media needs the account here.
      if (!category && onDevice()) return { useLocal: true, transport: 'browser' };
      if (!openRouter.active()) return { ok: false, code: 'openrouter_error', error: SIGN_IN };
      if (!category) return { useLocal: true, transport: 'openrouter' };
      // Nothing can run "locally" in a browser: a category without a model is a choice still to make.
      if (!openRouter.status().mediaModels?.[category]) return { ok: false, code: 'openrouter_error', error: `Choose an OpenRouter model for ${category} in Network settings.` };
      try { return { ok: true, remote: true, result: await openRouter.media.generate(pipeline, params), where: { provider: 'OpenRouter' } }; }
      catch (error) { return { ok: false, code: 'openrouter_error', error: error.message }; }
    },
    'store.get': async (key, fallback = null) => { if (PRIVATE.test(key)) throw new Error('This setting is not available to the page.'); return store.get(key, fallback); },
    'store.has': async key => !PRIVATE.test(key) && store.has(key),
    'store.set': async (key, value) => { if (PRIVATE.test(key)) throw new Error('This setting is not available to the page.'); store.set(key, value); return true; },
    'store.delete': async key => { if (PRIVATE.test(key)) throw new Error('This setting is not available to the page.'); store.delete(key); return true; },
    'openRouter.web=': true,
    'openRouter.status': async () => status(),
    'openRouter.models': () => openRouter.models(),
    'openRouter.mediaModels': category => openRouter.media.catalogue(category),
    'openRouter.videoJobs': async () => openRouter.media.jobs(),
    'openRouter.resumeVideo': id => openRouter.media.resume(id),
    'openRouter.account': () => openRouter.account(),
    'openRouter.connect': async (key, { remember = false } = {}) => { store.set(REMEMBER_KEY, remember === true); signInError = ''; return announce(await openRouter.connect(key)); },
    'openRouter.configure': async input => { await openRouter.configure(input); if (input?.source === 'openrouter') store.set(SOURCE_KEY, 'openrouter'); return announce(status()); },
    /** What this browser can run. Loads the engine's code, not a model. */
    'browserModel.describe': async () => {
      if (!browserModel) return announce(status()).browser;
      try { Object.assign(local, await browserModel.describe(), { error: '' }); } catch (error) { Object.assign(local, { supported: false, reason: error.message }); }
      announce(); return status().browser;
    },
    /** Downloads (once) and loads a model. Chat does not switch to it until `use`. */
    'browserModel.prepare': async id => {
      if (!browserModel) throw desktopOnly('models');
      Object.assign(local, { loading: true, percent: 0, message: '', error: '' }); announce();
      try {
        await browserModel.prepare(id, (message, percent) => { Object.assign(local, { message, percent: percent ?? local.percent }); changed.emit(status()); });
        Object.assign(local, await browserModel.describe());
        return true;
      } catch (error) { local.error = error.message; throw error; }
      finally { Object.assign(local, { loading: false, message: '' }); announce(); }
    },
    /** Chat answers on this device from now on, with this model; `null` goes back to the account. */
    'browserModel.use': async id => {
      if (id === null) { store.set(SOURCE_KEY, 'openrouter'); return announce(status()); }
      const chosen = local.models.find(model => model.id === id);
      if (!chosen?.cached) throw new Error('Download this model before chatting with it.');
      store.set(BROWSER_MODEL_KEY, id); store.set(`${BROWSER_MODEL_KEY}Name`, chosen.name); store.set(SOURCE_KEY, 'browser'); conversation = [];
      return announce(status());
    },
    'browserModel.forget': async () => { if (!browserModel) return false; await browserModel.forget(); store.delete(BROWSER_MODEL_KEY); store.set(SOURCE_KEY, 'openrouter'); Object.assign(local, await browserModel.describe()); announce(); return true; },
    'openRouter.disconnect': async () => { openRouter.disconnect(); store.set(REMEMBER_KEY, false); return announce(status()); },
    'openRouter.onChanged': changed.on,
    /** Leaves for openrouter.ai; the user returns to this page with a one-time code. */
    'openRouter.signIn': async ({ remember = false, limit } = {}) => {
      store.set(REMEMBER_KEY, remember === true);
      navigate(await auth.begin({ callbackUrl: `${location.origin}${location.pathname}`, ...(limit ? { limit } : {}) }));
    },
    /** Called once at start: completes a sign-in this tab began, and cleans the address. */
    'openRouter.finishSignIn': async () => {
      const query = new URLSearchParams(location.search);
      if (!auth.pending() || !query.has('code')) return false;
      history.replaceState({}, '', location.pathname);
      try { await openRouter.connect(await auth.finish({ code: query.get('code'), state: query.get('state') })); }
      catch (error) { signInError = error.message; store.delete(SECRET_KEY); announce(); return false; }
      announce();
      return true;
    },
  };

  const bridge = {};
  // A refused action the visitor caused with a click is announced, so the app can offer BonzAI Desktop; a refused
  // query or background check stays quiet. Activation is read when the member is called, before anything awaits.
  const clicked = () => Boolean(globalThis.navigator?.userActivation?.isActive);
  const offerDesktop = (error, byClick) => {
    if (byClick && error?.code === 'desktop_only' && !isQuery(error.path || '')) globalThis.dispatchEvent?.(new CustomEvent('bonzai:desktop-only', { detail: { reason: error.reason, path: error.path } }));
    return error;
  };
  const refuse = (reason, path) => async () => { throw offerDesktop(desktopOnly(reason, path), clicked()); };
  const place = (path, value) => {
    const parts = path.replace(/=$/, '').split('.');
    let node = bridge;
    for (const part of parts.slice(0, -1)) node = node[part] ||= {};
    node[parts.at(-1)] = value;
  };
  const unclassified = [], missing = [];
  for (const path of shape) {
    const decided = classify(path);
    if (decided.kind === 'web') { if (path in implemented) place(path, implemented[path]); else missing.push(path); }
    // A subscription answers at once, as on the desktop: the caller keeps the unsubscribe function, not a promise.
    else if (decided.kind === 'inert') place(path, decided.listener ? () => () => {} : async () => (typeof decided.value === 'function' ? decided.value() : decided.value));
    else if (decided.kind === 'main') place(path, !desktop
      ? (decided.listener ? () => () => {} : refuse(decided.reason, path))
      // The desktop's main process, in this tab, is started by the first call that needs it.
      : decided.listener
        ? callback => { let off = null, stopped = false; desktop().then(main => { if (!stopped) off = main.listen(path, callback); }).catch(() => {}); return () => { stopped = true; off?.(); }; }
        : async (...args) => { const byClick = clicked(); try { return await (await desktop()).call(path, args, decided.reason); } catch (error) { throw offerDesktop(error, byClick); } });
    else if (decided.kind === 'desktop') place(path, path.endsWith('=') ? null : refuse(decided.reason, path));
    else if (decided.kind !== 'absent') unclassified.push(path);
  }
  if (unclassified.length || missing.length) throw new Error(`The web bridge is incomplete. Unclassified: ${unclassified.join(', ') || 'none'}. Not implemented: ${missing.join(', ') || 'none'}. See src/web/channels.js.`);
  for (const path of WEB_EXTRAS) place(path, implemented[path]);
  return bridge;
}
