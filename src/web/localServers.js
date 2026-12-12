// A browser has no local engines. A request for the desktop's media server (port 65000) or language
// server (port 3002) is answered here, at once, with the reason, instead of a refused connection.
import axios from 'axios';
import { desktopOnly } from './channels.js';

const LOCAL = /^https?:\/\/(127\.0\.0\.1|localhost):(65000|3002)(\/|$)/;

export function refuseLocalServers(target = globalThis) {
  const fetchPage = target.fetch.bind(target);
  target.fetch = (input, init) => (LOCAL.test(typeof input === 'string' ? input : input?.url || String(input)) ? Promise.reject(desktopOnly('servers')) : fetchPage(input, init));
  axios.interceptors.request.use(config => {
    if (LOCAL.test(axios.getUri(config))) throw desktopOnly('servers');
    return config;
  });
}
