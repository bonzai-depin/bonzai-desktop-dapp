import { ensureDemoDeliverables } from './demo.js';
import { ipcMain } from 'electron';
let service;
export function workspaceLicense() {
  // Retired license files, expired receipts and checkout environment variables
  // must never lock local workflows or prevent the application from starting.
  return service ||= { status: () => ({ unlocked: true, licensed: false, free: true, bypassed: false }), assert() {} };
}
export function registerWorkspaceIpc() {
  ipcMain.handle('workspace:demoOpen', (_event, id) => ensureDemoDeliverables(id));
  ipcMain.handle('workspace:status', () => ({...workspaceLicense().status(), configured: true}));
  // Retain IPC compatibility without opening an obsolete paid checkout.
  for (const channel of ['checkout', 'verify', 'backup', 'restore']) {
    ipcMain.handle(`workspace:${channel}`, () => workspaceLicense().status());
  }
}
