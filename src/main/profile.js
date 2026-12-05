// Where a person's teams, history, settings and stored credentials live.
//
// The folder carries no version, so an update opens the work the previous version left. Releases
// before 4.2.0 named the folder after themselves ("BonzAI v4.1.0"), which made every update start
// empty: the newest of those is moved here once, on the first start of a version that knows better.
import fs from 'node:fs';
import path from 'node:path';

export const APP_NAME = 'BonzAI';
/** Not "BonzAI": versions 1 to 3 used that folder, and their data is not a v4 profile. */
export const PROFILE_FOLDER = 'BonzAI Desktop';
export const PROFILE_MARKER = 'bonzai-profile.json';

const VERSIONED_FOLDER = /^BonzAI v(\d+)\.(\d+)\.(\d+)( RC)?$/;
// No release from this one on makes a versioned folder; one found with a later number came from a
// development run and holds nobody's work.
const FIRST_UNVERSIONED = [4, 2, 0];
const SECURE_NAME = /^BonzAI(?: v\d+\.\d+\.\d+(?: RC)?)?$/;

const exists = file => { try { fs.accessSync(file); return true; } catch { return false; } };
/** A folder the app has worked in: its database, or the settings file of the versions before it. */
const holdsProfile = dir => exists(path.join(dir, 'bonzai.db')) || exists(path.join(dir, 'config.json'));
const order = (a, b) => a.version[0] - b.version[0] || a.version[1] - b.version[1] || a.version[2] - b.version[2]
  || Number(a.candidate === false) - Number(b.candidate === false);

function readMarker(dir) {
  try {
    const marker = JSON.parse(fs.readFileSync(path.join(dir, PROFILE_MARKER), 'utf8'));
    return SECURE_NAME.test(marker?.secureStorageName || '') ? marker : null;
  } catch { return null; }
}

/** Profiles left by the releases that named their folder after themselves, newest first. */
export function previousProfiles(appData) {
  let names = [];
  try { names = fs.readdirSync(appData); } catch { return []; }
  return names.map(name => {
    const match = VERSIONED_FOLDER.exec(name);
    return match && { name, dir: path.join(appData, name), version: match.slice(1, 4).map(Number), candidate: Boolean(match[4]) };
  }).filter(profile => profile && order(profile, { version: FIRST_UNVERSIONED, candidate: true }) < 0 && holdsProfile(profile.dir))
    .sort((a, b) => order(b, a));
}

function pidAlive(pid) {
  try { process.kill(pid, 0); return true; } catch (error) { return error.code === 'EPERM'; }
}
/** Whether another running copy of the app holds this folder: its lock names the process ("host-pid"). */
function heldByAnother(dir, alive) {
  try {
    const owner = fs.readlinkSync(path.join(dir, 'SingletonLock'));
    const pid = Number(owner.slice(owner.lastIndexOf('-') + 1));
    return Number.isInteger(pid) && pid > 0 && pid !== process.pid && alive(pid);
  } catch { return false; }
}

/**
 * Decide which folder this start works in, moving the previous version's profile into the stable
 * folder when there is one and the stable folder holds nothing yet.
 *
 * `secureName` is the app name the profile's credentials were encrypted under. macOS and Linux key
 * the encryption on that name, so a profile that came from "BonzAI v4.1.0" keeps it for good:
 * under any other name every stored credential would read as corrupt.
 *
 * The move is one rename. When it cannot be made (another copy of the app is running there, the
 * system refuses), the previous folder is used where it is, so the owner still finds their teams,
 * and the move is tried again at the next start.
 */
export function settleProfile({ appData, alive = pidAlive, now = () => new Date() }) {
  const dir = path.join(appData, PROFILE_FOLDER);
  const marker = readMarker(dir);
  if (marker || holdsProfile(dir)) return { dir, secureName: marker?.secureStorageName || APP_NAME, adoptedFrom: null, pending: null };
  const [previous] = previousProfiles(appData);
  if (!previous) return { dir, secureName: APP_NAME, adoptedFrom: null, pending: null };
  const inPlace = { dir: previous.dir, secureName: previous.name, adoptedFrom: null, pending: previous.name };
  if (heldByAnother(previous.dir, alive)) return inPlace;
  try {
    // Written before the move, so a folder that has moved always says which name seals its secrets.
    fs.writeFileSync(path.join(previous.dir, PROFILE_MARKER),
      `${JSON.stringify({ secureStorageName: previous.name, adoptedFrom: previous.name, adoptedAt: now().toISOString() }, null, 2)}\n`);
    if (exists(dir)) fs.rmdirSync(dir); // only an empty folder gives way
    fs.renameSync(previous.dir, dir);
    return { dir, secureName: previous.name, adoptedFrom: previous.name, pending: null };
  } catch { return inPlace; }
}

/**
 * Point Electron at the profile. Call it before anything reads the profile folder: the
 * single-instance lock, the settings store and the database all live in it.
 */
export function applyProfile(app, { platform = process.platform, settle = settleProfile } = {}) {
  // A folder named on the command line (captures, support) is used as given.
  if (app.commandLine.hasSwitch('user-data-dir')) return null;
  const profile = settle({ appData: app.getPath('appData') });
  if (platform !== 'win32') {
    // Electron reads the app name once, as soon as this script has run, to choose the keychain
    // entry that encrypts stored credentials. It gets the name the profile was sealed under; every
    // later use of the name (menus, dialogs) gets the product's. Windows keeps its key in the
    // profile itself and needs neither.
    app.setName(profile.secureName);
    app.prependOnceListener('will-finish-launching', () => app.setName(APP_NAME));
  }
  fs.mkdirSync(profile.dir, { recursive: true });
  app.setPath('userData', profile.dir);
  return profile;
}
