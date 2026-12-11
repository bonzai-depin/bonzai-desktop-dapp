import { afterEach } from 'node:test';
import { LOCAL_HOSTS } from './local-host.mjs';

// The app's own servers on this machine: the media server (65000) and the local model server (3002). A browser test
// that reaches a module that calls the media or model server makes the calls the app makes, and the owner may be
// running BonzAI while tests run:
// a call that went through would read or change the owner's models, history and running work, and the test would
// pass or fail by what is installed here. So every call to them is answered by the test itself (page.route or
// context.route); one no handler answers is refused, as it would be with the servers stopped, and fails the test when
// it ends with its address, even where the page caught the error, so a new call cannot pass unseen.
export const LOCAL_SERVER_PORTS = Object.freeze([65000, 3002]);

/** Whether an address (a string or a URL) is one of the app's own servers on this machine. */
export function isLocalServer(address) {
  try {
    const url = new URL(address);
    if (!['http:', 'https:', 'ws:', 'wss:'].includes(url.protocol)) return false;
    return LOCAL_HOSTS.includes(url.hostname) && LOCAL_SERVER_PORTS.includes(Number(url.port));
  } catch {
    return false;
  }
}

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// One pattern the browser matches itself, so no other request waits on the test; it names their sockets too, which
// socket.io opens to the media server and page.route never sees.
const SERVERS = new RegExp(`^(?:https?|wss?)://(?:${LOCAL_HOSTS.map(escape).join('|')}):(?:${LOCAL_SERVER_PORTS.join('|')})(?:[/?#]|$)`);

// The calls refused since the last test ended, each as "METHOD address" without its query: socket.io asks again and
// again, each time with a new one.
const refused = [];
function record(method, address) {
  const url = new URL(address);
  const call = `${method} ${url.origin}${url.pathname}`;
  if (!refused.includes(call)) console.error(`local-servers: refused ${call}: nothing in this test answers it`);
  refused.push(call);
}
function refuse(route, address = route.request().url()) {
  record(route.request().method(), address);
  return route.abort('connectionrefused').catch(() => {});
}
// A socket is closed as it opens, as one to a stopped server is.
function refuseSocket(socket) {
  record('WS', socket.url());
  return socket.close({ code: 1011, reason: 'refused by test/helpers/local-servers.mjs' }).catch(() => {});
}

// A path the test names as stopped: the whole path, or every path under one that ends in "*".
const namedIn = (paths) => (address) => {
  const url = new URL(address);
  return isLocalServer(url) && paths.some((path) => (path.endsWith('*') ? url.pathname.startsWith(path.slice(0, -1)) : url.pathname === path));
};
// A call to a stopped server is refused; one the test did not name as stopped is also counted against it.
const stop = (route) => route.abort('connectionrefused').catch(() => {});
const answer = (route, address, stopped) => (namedIn(stopped)(address) ? stop(route) : refuse(route, address));

// A handler the test gives may let a request go on to the network (route.continue, route.fetch), as a catch-all does
// for every request it does not fulfil: a call to the app's servers is refused there too.
function guardedRoute(route, stopped) {
  return new Proxy(route, {
    get(target, key) {
      if (key === 'continue') {
        return (options = {}) => {
          const address = options.url || target.request().url();
          return isLocalServer(address) ? answer(target, address, stopped) : target.continue(options);
        };
      }
      if (key === 'fetch') {
        return async (options = {}) => {
          const address = options.url || target.request().url();
          if (!isLocalServer(address)) return target.fetch(options);
          await answer(target, address, stopped);
          throw new Error(`local-servers: refused ${address}: the servers are stopped in this test`);
        };
      }
      const value = Reflect.get(target, key, target);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}
// A socket handler the test gives may connect it to the server: one to the app's servers is refused there.
const closeStopped = (socket) => socket.close({ code: 1011, reason: 'stopped' }).catch(() => {});
function guardedSocket(socket, stopped) {
  return new Proxy(socket, {
    get(target, key) {
      if (key === 'connectToServer' && isLocalServer(target.url())) {
        return () => {
          if (namedIn(stopped)(target.url())) closeStopped(target); else refuseSocket(target);
          throw new Error(`local-servers: refused ${target.url()}: the servers are stopped in this test`);
        };
      }
      const value = Reflect.get(target, key, target);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}

const wrapped = new WeakSet();
function wrapRoutes(target, stopped) {
  if (wrapped.has(target)) return;
  wrapped.add(target);
  const handlers = new WeakMap();
  const route = target.route.bind(target);
  const unroute = target.unroute.bind(target);
  target.route = (pattern, handler, options) => {
    const own = (request, ...rest) => handler(guardedRoute(request, stopped), ...rest);
    handlers.set(handler, own);
    return route(pattern, own, options);
  };
  target.unroute = (pattern, handler) => unroute(pattern, handler ? handlers.get(handler) || handler : handler);
  const routeWebSocket = target.routeWebSocket.bind(target);
  target.routeWebSocket = (pattern, handler) => routeWebSocket(pattern, (socket) => handler(guardedSocket(socket, stopped)));
}

const guarded = new WeakSet();
const stoppedIn = new WeakMap();
async function guardContext(context, { stopped = [] } = {}) {
  if (guarded.has(context)) return;
  guarded.add(context);
  // Routes run newest first, and a page's before its context's: registered on the context before the test adds any,
  // these answer only what every handler of the test left alone.
  await context.route(SERVERS, (route) => refuse(route));
  await context.routeWebSocket(SERVERS, refuseSocket);
  // The calls the test expects to find the servers stopped for are answered so, and counted against nothing.
  if (stopped.length) {
    await context.route(namedIn(stopped), (route) => stop(route));
    await context.routeWebSocket(namedIn(stopped), closeStopped);
  }
  stoppedIn.set(context, stopped);
  wrapRoutes(context, stopped);
  const newPage = context.newPage.bind(context);
  context.newPage = async (...args) => { const page = await newPage(...args); wrapRoutes(page, stopped); return page; };
  context.on('page', (page) => wrapRoutes(page, stopped));
}

/**
 * Refuses, for a browser, a context or a page, every call to the app's own servers that the test does not answer
 * itself, and fails the test that made one. Give it the browser as it is launched, before anything is routed:
 * `const browser = await guardLocalServers(await chromium.launch(…))`. Each context and page the browser opens is
 * guarded before the test sees it, and the test's own handlers, wherever they are registered, answer first.
 *
 * `stopped` names the paths of the calls the test expects to find the servers stopped for, as they are with BonzAI
 * closed (`['/socket.io/', '/downloads/list']`, or `'/training/*'` for all under one): those are refused without
 * failing it. A call it does not name still does.
 */
export async function guardLocalServers(target, options = {}) {
  if (typeof target.newContext === 'function') {
    const newContext = target.newContext.bind(target);
    target.newContext = async (...args) => { const context = await newContext(...args); await guardContext(context, options); return context; };
    // browser.newPage opens its own context through newContext above; the page's handlers are wrapped here.
    const newPage = target.newPage.bind(target);
    target.newPage = async (...args) => { const page = await newPage(...args); await guardContext(page.context(), options); wrapRoutes(page, stoppedIn.get(page.context())); return page; };
    for (const context of target.contexts()) await guardContext(context, options);
    return target;
  }
  if (typeof target.context === 'function') {
    await guardContext(target.context(), options);
    wrapRoutes(target, stoppedIn.get(target.context()));
    return target;
  }
  await guardContext(target, options);
  return target;
}

/** The calls refused since the last test ended, which then count against no test: for the guard's own test. */
export const takeRefused = () => refused.splice(0);

afterEach(() => {
  if (!refused.length) return;
  const calls = [...new Set(refused.splice(0))];
  throw new Error(`this test called the app's own servers on this machine, and nothing in it answered: ${calls.join('; ')}. Answer each call with page.route in the test.`);
});
