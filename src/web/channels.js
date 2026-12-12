/**
 * What each member of the desktop bridge is on the web.
 *
 * - `web`: implemented in the browser (src/web/bridge.js).
 * - `inert`: answers a fixed value, because the thing it reports does not exist in a browser
 *   (no download is ever running, no local model is ever loaded).
 * - `desktop`: refused with the reason it needs BonzAI Desktop.
 * - `main`: answered by the desktop's own main-process code running in this tab (src/web/main).
 * - `absent`: not there at all. The services that use it were written before the desktop database
 *   and still keep their records in the settings store when it is missing; on the web that store
 *   is the browser's own database, so chats, companions and generations are kept between visits.
 *
 * Nothing falls through: a namespace or a top-level member this file does not name is
 * unclassified, and `npm run test:web` fails until someone decides what it is on the web.
 */
export const REASONS = Object.freeze({
  models: 'Local models are downloaded and run by BonzAI Desktop.',
  servers: 'The local engines run in BonzAI Desktop.',
  files: 'This reads or writes files on your computer.',
  network: 'Peers and linked devices connect through BonzAI Desktop.',
  agents: 'Agent workers and gateways run in BonzAI Desktop.',
  training: 'Training runs on your own hardware.',
  wallet: 'Wallet credentials are kept in your system keychain.',
  company: 'Team records are kept in the database on your computer.',
  connectors: 'Connector credentials are kept in your system keychain.',
  benchmark: 'The benchmark measures this computer\'s local engines.',
});

const WEB_NAMESPACES = ['store', 'openRouter'];
const DESKTOP_NAMESPACES = {
  db: 'company', companyRuntime: 'company', workspace: 'company', mediaProduction: 'company', usage: 'company',
  companyConnector: 'connectors', social: 'connectors', robinhood: 'connectors',
  privy: 'wallet', wallet: 'wallet', walletCredentials: 'wallet', ows: 'wallet',
  mesh: 'network', serviceTime: 'network',
  performanceBenchmark: 'benchmark',
};
/**
 * Namespaces the browser's own copy of the desktop's main process serves (src/web/main): team and
 * workflow records, on SQLite in this browser. A member there whose channel that copy does not
 * register is refused with the namespace's reason, like any desktop-only member.
 */
export const MAIN_NAMESPACES = ['db', 'workspace'];
/**
 * Members left out of the bridge, so the renderer takes the path it has without them: database
 * namespaces whose services fall back to the settings store, the hidden window that runs teams on
 * the desktop (without it the team engine runs in this page), and the keychain-backed storage
 * account (without it the visitor's own Pinata key is held in this tab's memory, for minting).
 */
const ABSENT = /^(db\.(companions|roleplay|generations|memory|blobs)|companyRuntime|publicStorage)\./;
const WEB_MEMBERS = ['getAppVersion', 'platform=', 'arch=', 'copyText', 'openExternal', 'systemInformation', 'getServerStatus',
  'chat', 'cancelChat', 'resetChat', 'setSystemPrompt', 'chatStream', 'abortChatStream', 'zhcChatStream', 'onZhcChatToken', 'onChatToken', 'chatVision', 'inferenceRequest'];
/** A function stands for "a fresh value each call". */
const INERT_MEMBERS = {
  checkModel: false, checkMmproj: false, getLoadedModel: null, getAlwaysLoaded: false, getModelDir: null,
  getActiveDownloads: () => [], listCustomModels: () => [],
  // No peer node runs in a browser. The shell reads the saved mode after this answer.
  p2pStatus: () => ({ ok: true, started: false, connectedPeers: 0 }),
};
const DESKTOP_MEMBERS = {
  models: ['downloadModel', 'cancelModelDownload', 'importLocalModel', 'deleteModel', 'loadModel', 'unloadModel', 'completionBudget', 'llamaRuntimeStatus',
    'inferenceQueueSnapshot', 'localExecutionStatus', 'broadcastModelState', 'setAlwaysLoaded', 'poolConfigure', 'poolRegisterModel', 'poolEnsure', 'poolChat',
    'poolInventory', 'poolShutdown', 'ensureModel', 'downloadMmproj', 'selectModelDir', 'analyzeLocalImage'],
  servers: ['startServer', 'stopServer', 'restartServer'],
  files: ['saveImage', 'saveAudio', 'saveVideo', 'exportMeditationVideo', 'fileExists', 'getHomeDir', 'saveBase64ToFile', 'fixHistoryPaths', 'forceMigrateHistory',
    'selectVideoFile', 'downloadVideoToTemp', 'readFileAsBase64'],
  network: ['llamaGetRpcPeers', 'llamaSetRpcPeers', 'p2pStart', 'p2pStop', 'p2pDial', 'p2pInference', 'p2pHealth', 'p2pLocalPeerId', 'p2pLANPeers',
    'p2pPipelineInfer', 'p2pPipelineStatus', 'p2pPipelineCancel', 'p2pShardStart', 'p2pShardStop', 'p2pShardMetadata'],
  agents: ['agentWorkerPublish', 'agentWorkerUnpublish', 'agentWorkerGrant', 'agentServiceAssets', 'agentServiceAssetInspect', 'agentServiceAssetUse', 'agentWorkerRuns',
    'agentWorkerPeers', 'agentWorkerStoreMedia', 'agentWorkerTransferStart', 'agentWorkerTransferChunk', 'agentWorkerTransferFinish', 'agentWorkerTransferAbort',
    'agentWorkerExportMedia', 'agentJobsInbox', 'agentJobsList', 'agentJobsSave', 'agentJobsDismiss', 'agentJobsSend', 'sendOpenClawResponse', 'openclawGetEnabled',
    'openclawSetEnabled', 'openclawIsInstalled', 'hermesGetEnabled', 'hermesSetEnabled', 'hermesIsInstalled', 'harnessGetStatus', 'harnessSetEnabled', 'harnessSync'],
  training: ['synthExamplesList', 'synthExampleSave', 'synthExampleDelete', 'synthDescribe', 'synthExport'],
  wallet: ['confirmTransaction'],
};
const DESKTOP_BY_MEMBER = Object.fromEntries(Object.entries(DESKTOP_MEMBERS).flatMap(([reason, members]) => members.map(member => [member, reason])));

/** `{ kind, reason?, value?, listener? }` for one bridge path, or `{ kind: 'unclassified' }`. */
export function classify(path) {
  const dot = path.indexOf('.');
  const namespace = dot === -1 ? null : path.slice(0, dot);
  const leaf = path.slice(path.lastIndexOf('.') + 1);
  if (namespace ? WEB_NAMESPACES.includes(namespace) : WEB_MEMBERS.includes(path)) return { kind: 'web' };
  if (ABSENT.test(path)) return { kind: 'absent' };
  if (MAIN_NAMESPACES.includes(namespace)) return { kind: 'main', reason: DESKTOP_NAMESPACES[namespace], listener: /^on[A-Z]/.test(leaf) };
  // Nothing on the web ever fires a desktop event: subscribing succeeds and stays silent.
  if (/^on[A-Z]/.test(leaf) && (!namespace || namespace in DESKTOP_NAMESPACES)) return { kind: 'inert', listener: true };
  if (namespace) return namespace in DESKTOP_NAMESPACES ? { kind: 'desktop', reason: DESKTOP_NAMESPACES[namespace] } : { kind: 'unclassified' };
  if (path in INERT_MEMBERS) return { kind: 'inert', value: INERT_MEMBERS[path] };
  if (path in DESKTOP_BY_MEMBER) return { kind: 'desktop', reason: DESKTOP_BY_MEMBER[path] };
  return { kind: 'unclassified' };
}

/**
 * Members that only read or report state, or keep the engine up. Views call them on their own when they open, so a
 * refusal of one is never taken as the visitor asking for BonzAI Desktop.
 */
const QUERY = /^(get|list|read|load|check|is|has|fetch|status|describe|query|count|find|search|peek|probe|detect|current|available|scan|state|inventory|snapshot)|(Get|Is)[A-Z]|(Status|State|Info|Config|Settings|List|Stats|Health|Ready|Running|Available|Exists|Snapshot|Inventory|Peers|PeerId|Runs|Assets|Inbox|Requests|Poll|Budget|Metadata|Describe)$/;
// The engine's own upkeep, which views start and stop by themselves as they open and close.
const UPKEEP = new Set(['unloadModel', 'ensureModel', 'startServer', 'stopServer', 'restartServer', 'poolEnsure', 'poolShutdown', 'p2pStart', 'p2pStop', 'broadcastModelState']);
export const isQuery = path => { const leaf = path.replace(/=$/, '').split('.').at(-1); return UPKEEP.has(leaf) || QUERY.test(leaf); };

/** The error every desktop-only member rejects with: views tell it apart by `code`. */
export function desktopOnly(reason, path = '') {
  return Object.assign(new Error(`${REASONS[reason] || REASONS.models} Open BonzAI Desktop to use it.`), { code: 'desktop_only', reason, path });
}
