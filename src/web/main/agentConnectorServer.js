// The agent connector serves other programs on this computer over a local port: a browser tab cannot
// listen on one. On the web it never listens, and its status says why.
import * as connector from '../../main/db/repos/agentConnector.js';
export const HOST = '127.0.0.1';
export const TOOL_LIST = Object.freeze([]);
export function createAgentConnectorServer() {
  const status = () => { const s = connector.settings(); return { enabled: s.enabled, hasToken: s.hasToken, listening: false, port: s.port, address: null, error: s.enabled ? 'The agent connector runs in BonzAI Desktop.' : null, tools: [] }; };
  return { sync: async () => status(), stop: async () => {}, status, boundAddress: () => null };
}
