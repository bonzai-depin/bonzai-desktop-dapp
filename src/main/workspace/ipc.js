import { ensureDemoDeliverables } from './demo.js';
import { ipcMain } from 'electron';
// No workspace is sold (AGENTS.md): there is no licence to report, back up, restore or check.
export function registerWorkspaceIpc() {
  ipcMain.handle('workspace:demoOpen', (_event, id) => ensureDemoDeliverables(id));
}
