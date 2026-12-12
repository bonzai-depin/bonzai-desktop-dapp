// Node's file system, processes and sockets, for main-process code that runs in a browser tab. There
// is no disk here: a path does not exist, a folder is "made" without effect, and reading or writing a
// file is refused with the reason, as the bridge refuses desktop-only members.
import { desktopOnly } from '../channels.js';

const refuse = reason => () => { throw desktopOnly(reason); };
const refuseLater = reason => async () => { throw desktopOnly(reason); };
const absent = () => { const error = new Error('ENOENT: no such file or directory'); error.code = 'ENOENT'; return error; };

export const existsSync = () => false;
export const mkdirSync = () => undefined;
export const readdirSync = () => [];
export const readFileSync = () => { throw absent(); };
export const statSync = () => { throw absent(); };
export const lstatSync = statSync;
export const accessSync = () => { throw absent(); };
export const writeFileSync = refuse('files');
export const appendFileSync = refuse('files');
export const copyFileSync = refuse('files');
export const renameSync = refuse('files');
export const unlinkSync = () => undefined;
export const rmSync = () => undefined;
export const rmdirSync = () => undefined;
export const createReadStream = refuse('files');
export const createWriteStream = refuse('files');
export const watch = () => ({ close() {} });
export const constants = { F_OK: 0, R_OK: 4, W_OK: 2, X_OK: 1 };
export const promises = {
  readFile: async () => { throw absent(); }, stat: async () => { throw absent(); }, access: async () => { throw absent(); }, readdir: async () => [],
  mkdir: async () => undefined, rm: async () => undefined, unlink: async () => undefined, writeFile: refuseLater('files'), copyFile: refuseLater('files'), rename: refuseLater('files'), mkdtemp: refuseLater('files'),
};
export const { readFile, stat, access, readdir, mkdir, rm, unlink, writeFile, copyFile, rename, mkdtemp } = promises;

// child_process, net, http, tls, dgram, worker_threads
export const spawn = refuse('servers'), spawnSync = refuse('servers'), exec = refuse('servers'), execFile = refuse('servers'), execSync = refuse('servers'), execFileSync = refuse('servers'), fork = refuse('servers');
export const createServer = refuse('servers'), createConnection = refuse('servers'), connect = refuse('servers'), request = refuse('network'), get = refuse('network');
export class Socket { constructor() { throw desktopOnly('servers'); } }
export class Server { constructor() { throw desktopOnly('servers'); } }
export class Agent {}
export const isIP = () => 0, isIPv4 = () => false, isIPv6 = () => false;

// os
export const homedir = () => '/bonzai', tmpdir = () => '/bonzai/tmp', platform = () => 'web', arch = () => '', hostname = () => 'browser', type = () => 'Web', release = () => '';
export const cpus = () => Array.from({ length: globalThis.navigator?.hardwareConcurrency || 1 }, () => ({ model: 'browser', speed: 0 }));
export const totalmem = () => (globalThis.navigator?.deviceMemory || 4) * 1024 ** 3, freemem = totalmem, networkInterfaces = () => ({}), userInfo = () => ({ username: 'browser' });
export const EOL = '\n';

// zlib
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
/** As node:zlib's: the CRC-32 of bytes or of a string's UTF-8, continuing from `value`. */
export function crc32(data, value = 0) {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : new Uint8Array(data.buffer || data, data.byteOffset || 0, data.byteLength);
  let c = ~value >>> 0;
  for (let i = 0; i < bytes.length; i++) c = CRC[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return ~c >>> 0;
}
export const gzipSync = refuse('files'), gunzipSync = refuse('files'), inflateSync = refuse('files'), deflateSync = refuse('files'), inflateRawSync = refuse('files'), deflateRawSync = refuse('files');

export default { existsSync, mkdirSync, readdirSync, readFileSync, statSync, lstatSync, accessSync, writeFileSync, appendFileSync, copyFileSync, renameSync, unlinkSync, rmSync, rmdirSync, createReadStream, createWriteStream, watch, constants, promises,
  readFile, stat, access, readdir, mkdir, rm, unlink, writeFile, copyFile, rename, mkdtemp,
  spawn, spawnSync, exec, execFile, execSync, execFileSync, fork, createServer, createConnection, connect, request, get, Socket, Server, Agent, isIP, isIPv4, isIPv6,
  homedir, tmpdir, platform, arch, hostname, type, release, cpus, totalmem, freemem, networkInterfaces, userInfo, EOL,
  crc32, gzipSync, gunzipSync, inflateSync, deflateSync, inflateRawSync, deflateRawSync };
