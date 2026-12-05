// An update must open the teams the previous version left: the profile folder carries no version,
// and the profile of a release that still named its folder after itself is brought over once,
// with its stored credentials still readable.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { APP_NAME, PROFILE_FOLDER, PROFILE_MARKER, applyProfile, previousProfiles, settleProfile } from '../src/main/profile.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const machine = t => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bonzai-profile-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true })); return dir; };
/** A folder as a release left it: a database, a settings file, files of its own in subfolders. */
function leave(appData, name, teams = name) {
  const dir = path.join(appData, name);
  fs.mkdirSync(path.join(dir, 'blobs'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'bonzai.db'), `teams of ${teams}`);
  fs.writeFileSync(path.join(dir, 'config.json'), '{}');
  fs.writeFileSync(path.join(dir, 'blobs', 'report.pdf'), 'a report');
  return dir;
}
const teamsIn = dir => fs.readFileSync(path.join(dir, 'bonzai.db'), 'utf8');
const stable = appData => path.join(appData, PROFILE_FOLDER);
const at = () => new Date('2026-12-05T10:00:00Z');

test('the product name and the profile folder carry no version', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  // Electron names the profile folder and the keychain entry after productName until the main
  // process says otherwise: a version in it is what made every release start empty.
  assert.equal(pkg.productName, APP_NAME);
  assert.doesNotMatch(`${APP_NAME} ${PROFILE_FOLDER}`, /\d/);
  assert.notEqual(PROFILE_FOLDER, 'BonzAI', 'versions 1 to 3 left their own data in a folder named BonzAI');
});

test('a first installation starts in the stable folder under the product name', t => {
  const appData = machine(t);
  assert.deepEqual(settleProfile({ appData }), { dir: stable(appData), secureName: 'BonzAI', adoptedFrom: null, pending: null });
  assert.deepEqual(fs.readdirSync(appData), [], 'deciding creates nothing');
});

test('updating from 4.1.0 opens the teams of 4.1.0, and keeps doing so', t => {
  const appData = machine(t);
  leave(appData, 'BonzAI v4.0.0 RC'); leave(appData, 'BonzAI v4.1.0');
  const first = settleProfile({ appData, now: at });
  assert.deepEqual(first, { dir: stable(appData), secureName: 'BonzAI v4.1.0', adoptedFrom: 'BonzAI v4.1.0', pending: null });
  assert.equal(teamsIn(stable(appData)), 'teams of BonzAI v4.1.0');
  assert.equal(fs.readFileSync(path.join(stable(appData), 'blobs', 'report.pdf'), 'utf8'), 'a report', 'everything in the folder comes along');
  assert.equal(fs.existsSync(path.join(appData, 'BonzAI v4.1.0')), false, 'moved, not copied: a profile can hold gigabytes of results');
  assert.equal(teamsIn(path.join(appData, 'BonzAI v4.0.0 RC')), 'teams of BonzAI v4.0.0 RC', 'an older profile is left as it was');
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(stable(appData), PROFILE_MARKER), 'utf8')),
    { secureStorageName: 'BonzAI v4.1.0', adoptedFrom: 'BonzAI v4.1.0', adoptedAt: '2026-12-05T10:00:00.000Z' });

  // Every later start, and every later version: same folder, same name for the credentials, nothing moved again.
  const later = settleProfile({ appData });
  assert.deepEqual(later, { dir: stable(appData), secureName: 'BonzAI v4.1.0', adoptedFrom: null, pending: null });
  assert.equal(teamsIn(path.join(appData, 'BonzAI v4.0.0 RC')), 'teams of BonzAI v4.0.0 RC');
});

test('the newest earlier release wins, and a release outranks its own candidate', t => {
  const appData = machine(t);
  for (const name of ['BonzAI v4.0.0 RC', 'BonzAI v4.0.0', 'BonzAI v3.12.4']) leave(appData, name);
  assert.deepEqual(previousProfiles(appData).map(profile => profile.name), ['BonzAI v4.0.0', 'BonzAI v4.0.0 RC', 'BonzAI v3.12.4']);
});

test('only folders a release made and worked in are brought over', t => {
  const appData = machine(t);
  leave(appData, 'BonzAI', 'version 3');               // versions 1 to 3: not a v4 profile
  leave(appData, 'BonzAI v4.2.0', 'a development run'); // no release named a folder 4.2.0 or later
  leave(appData, 'BonzAI v5.0.0', 'a development run');
  leave(appData, 'BonzAI v4.1.0 beta'); leave(appData, 'Other v4.1.0');
  fs.mkdirSync(path.join(appData, 'BonzAI v4.1.0'));    // a folder the app never worked in
  assert.deepEqual(previousProfiles(appData), []);
  assert.equal(settleProfile({ appData }).dir, stable(appData));
  assert.equal(teamsIn(path.join(appData, 'BonzAI')), 'teams of version 3');
  assert.equal(teamsIn(path.join(appData, 'BonzAI v4.2.0')), 'teams of a development run');
});

test('work already in the stable folder is never replaced by an older profile', t => {
  const appData = machine(t);
  leave(appData, PROFILE_FOLDER, 'this version'); leave(appData, 'BonzAI v4.1.0');
  assert.deepEqual(settleProfile({ appData }), { dir: stable(appData), secureName: 'BonzAI', adoptedFrom: null, pending: null });
  assert.equal(teamsIn(stable(appData)), 'teams of this version');
  assert.equal(teamsIn(path.join(appData, 'BonzAI v4.1.0')), 'teams of BonzAI v4.1.0');
});

test('an empty stable folder gives way to the previous profile; one with files in it does not', t => {
  const appData = machine(t);
  leave(appData, 'BonzAI v4.1.0'); fs.mkdirSync(stable(appData));
  assert.equal(settleProfile({ appData }).adoptedFrom, 'BonzAI v4.1.0');
  assert.equal(teamsIn(stable(appData)), 'teams of BonzAI v4.1.0');

  const other = machine(t);
  leave(other, 'BonzAI v4.1.0'); fs.mkdirSync(stable(other)); fs.writeFileSync(path.join(stable(other), 'notes.txt'), 'kept');
  // Nothing is deleted to make room: the owner still gets their teams, from where they are.
  assert.deepEqual(settleProfile({ appData: other }), { dir: path.join(other, 'BonzAI v4.1.0'), secureName: 'BonzAI v4.1.0', adoptedFrom: null, pending: 'BonzAI v4.1.0' });
  assert.equal(fs.readFileSync(path.join(stable(other), 'notes.txt'), 'utf8'), 'kept');
});

test('a profile another running copy holds is used where it is, then moved once that copy has quit', { skip: process.platform === 'win32' }, t => {
  const appData = machine(t);
  const previous = leave(appData, 'BonzAI v4.1.0');
  fs.symlinkSync('studio-4242', path.join(previous, 'SingletonLock'));
  const running = settleProfile({ appData, alive: pid => pid === 4242 });
  // Same folder as the running copy, so the single-instance lock sees it and this start gives way.
  assert.deepEqual(running, { dir: previous, secureName: 'BonzAI v4.1.0', adoptedFrom: null, pending: 'BonzAI v4.1.0' });
  assert.equal(fs.existsSync(stable(appData)), false);
  // The lock of a copy that crashed is still there; it does not hold the profile back.
  assert.equal(settleProfile({ appData, alive: () => false }).adoptedFrom, 'BonzAI v4.1.0');
  assert.equal(teamsIn(stable(appData)), 'teams of BonzAI v4.1.0');
});

test('a marker that names anything but a BonzAI release is not trusted with the app name', t => {
  const appData = machine(t);
  leave(appData, PROFILE_FOLDER);
  fs.writeFileSync(path.join(stable(appData), PROFILE_MARKER), JSON.stringify({ secureStorageName: 'Chrome' }));
  assert.equal(settleProfile({ appData }).secureName, 'BonzAI');
  fs.writeFileSync(path.join(stable(appData), PROFILE_MARKER), 'not json');
  assert.equal(settleProfile({ appData }).secureName, 'BonzAI');
});

function fakeApp(appData, switches = []) {
  const calls = [], listeners = [];
  return { calls, listeners, name: 'BonzAI',
    commandLine: { hasSwitch: name => switches.includes(name) },
    getPath: name => { assert.equal(name, 'appData'); return appData; },
    setName(name) { this.name = name; calls.push(['setName', name]); },
    setPath: (name, dir) => calls.push(['setPath', name, dir]),
    prependOnceListener: (event, run) => { listeners.push([event, run]); calls.push(['prependOnceListener', event]); } };
}

test('credentials of a profile that came from 4.1.0 stay readable: Electron starts under that name, then shows the product name', t => {
  const appData = machine(t);
  leave(appData, 'BonzAI v4.1.0');
  const app = fakeApp(appData);
  const profile = applyProfile(app, { platform: 'darwin' });
  assert.equal(profile.adoptedFrom, 'BonzAI v4.1.0');
  // The name is the one the keychain entry was made under while Electron reads it for encryption...
  assert.deepEqual(app.calls, [['setName', 'BonzAI v4.1.0'], ['prependOnceListener', 'will-finish-launching'], ['setPath', 'userData', stable(appData)]]);
  // ...and the product's before the default menu is built, so no menu reads "Quit BonzAI v4.1.0".
  app.listeners[0][1]();
  assert.equal(app.name, 'BonzAI');
});

test('a first installation gets the stable folder created and the product name throughout', t => {
  const appData = machine(t);
  const app = fakeApp(appData);
  applyProfile(app, { platform: 'linux' });
  assert.deepEqual(app.calls, [['setName', 'BonzAI'], ['prependOnceListener', 'will-finish-launching'], ['setPath', 'userData', stable(appData)]]);
  assert.equal(fs.statSync(stable(appData)).isDirectory(), true, 'Electron refuses a profile path that does not exist');
});

test('Windows keeps its key inside the profile: the folder moves and the app name is left alone', t => {
  const appData = machine(t);
  leave(appData, 'BonzAI v4.1.0');
  const app = fakeApp(appData);
  applyProfile(app, { platform: 'win32' });
  assert.deepEqual(app.calls, [['setPath', 'userData', stable(appData)]]);
});

test('a profile folder named on the command line is used as given', t => {
  const appData = machine(t);
  leave(appData, 'BonzAI v4.1.0');
  const app = fakeApp(appData, ['user-data-dir']);
  assert.equal(applyProfile(app, { platform: 'darwin' }), null);
  assert.deepEqual(app.calls, []);
  assert.equal(teamsIn(path.join(appData, 'BonzAI v4.1.0')), 'teams of BonzAI v4.1.0');
});

test('the main process settles the profile before anything reads it', () => {
  const main = fs.readFileSync(path.join(root, 'src/main.js'), 'utf8');
  const settled = main.indexOf('applyProfile(app)');
  assert.ok(settled > 0);
  // The lock file, the settings store and every path under userData are created where Electron
  // points at that moment: one of them before the profile is settled would land in another folder.
  for (const reader of ['app.requestSingleInstanceLock()', 'new Store(', 'app.getPath("userData")', "app.getPath('userData')"]) {
    const first = main.indexOf(reader);
    assert.ok(first === -1 || first > settled, `${reader} runs before the profile is settled`);
  }
  // Modules the main process imports run before its own first line: none may read the profile while loading.
  const top = /^(?:const|let|var)\s[^\n]*(?:getPath\(["']userData["']\)|new Store\()/m;
  for (const file of fs.readdirSync(path.join(root, 'src/main'), { recursive: true }).filter(name => name.endsWith('.js'))) {
    assert.doesNotMatch(fs.readFileSync(path.join(root, 'src/main', file), 'utf8'), top, `src/main/${file} reads the profile while loading`);
  }
});
