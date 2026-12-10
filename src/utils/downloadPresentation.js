import { downloadPart } from './downloadParts.js';
import { listAllLLMs } from '../skills/flagship.js';

/** Lowercase display labels; never mutate case-sensitive download URLs. */
export const downloadName = value => String(value ?? '').trim().toLowerCase();
export const downloadPercent = value => {
  const number = Number(value);
  return Number.isFinite(number) ? Math.round(Math.min(100, Math.max(0, number))) : 0;
};

export function downloadCategory(value = {}, fallback = 'resources') {
  const key = String(value.category || value.type || value.pipeline || fallback).toLowerCase();
  if (/^(llm|text|language)(_|$)/.test(key)) return 'language';
  if (/^(image|diffusion)(_|$)/.test(key)) return 'image';
  if (/^(music)(_|$)/.test(key)) return 'music';
  if (/^(audio|speech)(_|$)/.test(key)) return 'audio';
  if (/^video(_|$)/.test(key)) return 'video';
  if (/^(3d|model3d)(_|$)/.test(key)) return '3d';
  if (/^(vision|qwen3_vision)(_|$)/.test(key)) return 'vision';
  if (/^forecast(_|$)/.test(key)) return 'forecast';
  return fallback !== 'resources' && key !== fallback ? downloadCategory({ category: fallback }) : 'resources';
}

// The published size of each language model, by its file name: a team card names the models it lacks without sizes.
let publishedSizes = null;
function publishedSize(name) {
  publishedSizes ??= new Map(listAllLLMs().filter(model => Number(model.filesizeBytes) > 0)
    .map(model => [downloadName(model.filename), Number(model.filesizeBytes)]));
  return publishedSizes.get(name) ?? null;
}

/**
 * The rows of a Download Required card. Each row is a part (downloadParts.js) with the bytes the plan pinned for it;
 * rows that are the same part of the same kind become one row with their bytes added. A language model is a model of
 * its own: it keeps its own row, at its published size when its caller gave none. Any other row without a pinned
 * size keeps `bytes` null: the card says the size is not known rather than guessing it. A row is `damaged` when one of
 * its files is the owner's and unusable for its bytes: the card says it is downloaded again.
 */
export function downloadItems(items = [], fallback = 'resources') {
  const files = new Set();
  const rows = new Map();
  for (const item of items) {
    if (!item) continue;
    const value = typeof item === 'string' ? { name: item } : item;
    const name = downloadName(value.filename || value.repo || value.name);
    const key = name || downloadName(value.part) || downloadCategory(value, fallback);
    if (files.has(key)) continue;
    files.add(key);
    const known = value.part ? { part: value.part } : downloadPart(name);
    const category = known.category || downloadCategory(value, fallback);
    const part = known.part;
    const language = part === 'model' && category === 'language' && name;
    const bytes = pinnedBytes(value) ?? (language ? publishedSize(name) : null);
    const id = value.label ? `label:${value.label}` : language ? `model:language:${name}` : `${part}:${part === 'model' ? category : ''}`;
    const row = rows.get(id);
    const damaged = value.damaged === true;
    if (!row) rows.set(id, { category, part, label: value.label || '', names: name ? [name] : [], count: 1, bytes, damaged });
    else {
      row.count += 1;
      row.damaged ||= damaged;
      if (name) row.names.push(name);
      row.bytes = row.bytes === null || bytes === null ? null : row.bytes + bytes;
    }
  }
  return [...rows.values()];
}

/**
 * The card's rows with the one row its caller left unsized given what the total says is left: a card that lists the
 * kind of download only ("Language model") and passes the published total. Never more than one, never a guess.
 */
export function sizedRows(rows = [], needBytes = 0, needKnown = true) {
  const unsized = rows.filter(row => row.bytes == null);
  const known = rows.reduce((sum, row) => sum + (row.bytes || 0), 0);
  if (unsized.length !== 1 || !needKnown || !(needBytes > known)) return rows;
  return rows.map(row => row === unsized[0] ? { ...row, bytes: needBytes - known } : row);
}

// What a missing repository still takes. A repository the plan lists as missing always lacks something, so 0 bytes is
// never its figure: the server sends none when it cannot size what is missing, and an older answer's 0 reads as unknown.
const missingRepoBytes = repo => Number.isFinite(repo?.bytes) && repo.bytes > 0 ? repo.bytes : null;

/** The rows a /pipelines/plan answer still lists: each missing repository and file, with the bytes it pinned. */
export function planRows(plan, category) {
  if (!plan) return [];
  const missing = value => Array.isArray(value) ? value.length : Number(value) || 0;
  const repos = (Array.isArray(plan.repos) ? plan.repos : []).filter(repo => repo && (repo.ok === false || missing(repo.missing) > 0))
    .map(repo => ({ repo: String(repo.repo ?? repo.repo_id ?? ''), category, bytes: missingRepoBytes(repo), damaged: repo.damaged === true }));
  const files = (Array.isArray(plan.required_files) ? plan.required_files : []).filter(file => file && file.ok !== true)
    .map(file => ({ name: String(file.path || file.name || '').split('/').pop(), category, bytes: fileBytes(file), damaged: file.damaged === true }));
  return [...repos, ...files].filter(row => row.repo || row.name);
}

/**
 * A plan after the server refused its download for lack of space: the refusal carries only totals, so the rows of
 * the plan it answers are kept and only the free space and totals are taken from it.
 */
export function refusedPlan(plan, refusal) {
  return { ...(plan || {}), ...(refusal || {}), repos: plan?.repos, required_files: plan?.required_files };
}

/**
 * What a plan's file still takes: its pinned size less what a resumed download already holds (`remaining_bytes`),
 * or null when the plan pinned no size.
 */
export function fileBytes(file = {}) {
  const expected = Number(file.expected_size);
  if (!(expected > 0)) return null;
  const remaining = file.remaining_bytes == null ? NaN : Number(file.remaining_bytes);
  return Number.isFinite(remaining) && remaining >= 0 ? Math.min(remaining, expected) : expected;
}

/** The bytes a plan pinned for an item, or null. A size written as text is the static catalog's: never shown. */
export function pinnedBytes(value = {}) {
  if (value.bytes === undefined && Number(value.expected_size) > 0) return fileBytes(value);
  for (const field of ['bytes', 'expected_size', 'filesizeBytes']) {
    const bytes = Number(value[field]);
    if (Number.isFinite(bytes) && bytes > 0) return bytes;
  }
  return null;
}

export function downloadTasks(tasks = [], items = [], fallback = 'resources') {
  return tasks.map(task => {
    const name = downloadName(task.filename || task.name);
    const item = items.find(item => item && name && downloadName(typeof item === 'string' ? item : item.filename || item.repo || item.name) === name);
    const source = typeof item === 'object' && item ? item : {};
    const known = task.part ? { part: task.part } : source.part ? { part: source.part } : downloadPart(name);
    const category = known.category || downloadCategory(task, downloadCategory(source, fallback));
    return { category, part: known.part, label: task.label || source.label || '', name, progress: downloadPercent(task.progress), status: downloadName(task.status) || 'downloading' };
  });
}

/** A size in the reader's language: "68 GB", "540 MB". Empty when unknown. */
const formatNumber = (value, options) => new Intl.NumberFormat(undefined, options).format(value);
const units = [['gigabyte', 1e9], ['megabyte', 1e6], ['kilobyte', 1e3]];
const unitOf = value => units.find(([, scale]) => value >= scale) || units[units.length - 1];
// One rule for every figure on a card: one decimal under 100 GB, shown even when it is 0 (1.0 GB, 23.7 GB), none
// above; megabytes and kilobytes keep one only under 10. `extra` decimals tell two figures apart, and a size above
// nothing never reads as 0.
const placesOf = (unit, amount) => (unit === 'gigabyte' ? amount < 100 : amount < 10) ? 1 : 0;
const unitText = (amount, unit, places, number) =>
  number(amount, { style: 'unit', unit, unitDisplay: 'short', minimumFractionDigits: places, maximumFractionDigits: places });
// An amount rounded as Intl rounds it when it is shown, half away from zero on the decimal the reader sees: 9.95
// rounds to 10.0 there, where toFixed, working on the binary value, gives 9.9. The decisions below take this rounding,
// so a figure never reads "10.0 MB" because a decimal was chosen for 9.9.
const roundingFormats = new Map();
function rounded(amount, places) {
  if (!roundingFormats.has(places)) {
    roundingFormats.set(places, new Intl.NumberFormat('en', { useGrouping: false, minimumFractionDigits: places, maximumFractionDigits: places }));
  }
  return Number(roundingFormats.get(places).format(amount));
}
// How a figure is read: its unit, its decimals (at least `least`, and at least the card's own in the card's unit),
// and its last decimal in bytes, 0.1 GB for 23.7 GB and 1 GB for 250 GB. Its rounding is carried before the decimals
// are chosen: 99.96 GB reads "100 GB", never "100.0 GB", 9.95 MB reads "10 MB", and 999.96 MB reads "1.0 GB", never
// "1,000 MB".
function readingOf(value, least = 0, precision = null) {
  let index = units.findIndex(([, scale]) => value >= scale);
  if (index < 0) index = units.length - 1;
  for (;;) {
    const [unit, scale] = units[index];
    const fewest = precision?.unit === unit ? Math.max(least, precision.places) : least;
    const shown = rounded(value / scale, Math.max(placesOf(unit, value / scale), fewest));
    if (shown >= 1000 && index > 0) { index -= 1; continue; }
    const places = Math.max(placesOf(unit, shown), fewest);
    return { unit, scale, places, step: scale / 10 ** places };
  }
}
// A figure as the reader sees it, in bytes, with `extra` decimals: what the reader compares.
function shownBytes(value, extra, precision = null) {
  const { scale, places } = readingOf(value, 0, precision);
  return rounded(value / scale, places + extra) * scale;
}
// Whether a need reads above the free space at `extra` more decimals.
const readApart = (need, free, extra, precision) => shownBytes(need, extra, precision) > shownBytes(free, extra, precision);
// The fewest extra decimals at which a need that does not fit reads above the free space, never the same or below it:
// "Needs 99.96 GB; 99.95 GB is free", never "Needs 100 GB; 100 GB is free". Three at most; a need a few bytes over the
// free space can still read the same at three, which tiedSpace tells.
function apartPlaces(need, free, precision = null) {
  let extra = 0;
  while (extra < 3 && need > free && !readApart(need, free, extra, precision)) extra += 1;
  return extra;
}
// A need that does not fit, which no decimals read above the free space: it is said in words, never as two equal figures.
const tiedSpace = (need, free, extra, precision) => need > free && !readApart(need, free, extra, precision);
function byteText(value, extra, number, precision = null) {
  const { unit, scale, places: read } = readingOf(value, 0, precision);
  const amount = value / scale;
  let places = read + extra;
  while (places < 3 && value > 0 && rounded(amount, places) === 0) places += 1;
  return unitText(amount, unit, places, number);
}

const byteCounts = sizes => sizes.map(value => Number.isFinite(Number(value)) && Number(value) > 0 ? Number(value) : 0);
// How a card's total is read, which its rows and every other figure on it follow. The total's own rounding can carry
// it into the next unit or decimal (99.97 GB reads 100 GB): readingOf reads it there. While a row in the total's unit
// shows under 10 of it, the total keeps one decimal (see rowSizes).
function totalReading(bytes) {
  const sum = bytes.reduce((total, value) => total + value, 0);
  const read = readingOf(sum);
  return read.places === 0 && bytes.some(value => value >= read.scale && rounded(value / read.scale, 1) < 10) ? readingOf(sum, 1) : read;
}

/**
 * A download's size. Empty when there is nothing to say: no size is ever shown as "0 MB". `precision` is the card's
 * own (downloadCard's `precision`): a figure on a card in the card's unit keeps at least the card's decimals.
 */
export function downloadSize(bytes, number = formatNumber, precision = null) {
  const value = Number(bytes);
  if (!Number.isFinite(value) || value <= 0) return '';
  return byteText(value, 0, number, precision);
}

/**
 * A card's row figures and their total, read so they add up as they are shown. A row under one of the total's units
 * (under 1 GB on a card counted in GB) reads in its own unit, rounded as it is: an 80 MB file is "80 MB", never
 * "0.1 GB". The rows shown in the total's unit are rounded to its last decimal by largest remainder, aiming at the
 * rounded total less the small rows' share, so "1.04 GB" twice reads "1.1 GB + 1.0 GB = 2.1 GB", never
 * "1 GB + 1 GB = 2.1 GB", and 12.0 GB beside 80 MB reads a total of 12.1 GB. While a row in the total's unit holds
 * under 10 of it, the total and its rows keep one decimal, past 100 GB too: "120.4 GB + 3.4 GB = 123.8 GB", never
 * "120 GB + 3 GB = 124 GB", which hides too much of the small row.
 * `sizes` are byte counts, a row without one null; its text is then empty. The total is empty when nothing is sized.
 * `extra` decimals are the ones a card takes to tell its total from the free space (downloadCard).
 */
export function rowSizes(sizes = [], number = formatNumber, extra = 0) {
  const bytes = byteCounts(sizes);
  const sum = bytes.reduce((total, value) => total + value, 0);
  if (!(sum > 0)) return { total: '', rows: bytes.map(() => '') };
  const base = totalReading(bytes);
  const read = extra > 0 ? { ...base, places: base.places + extra, step: base.scale / 10 ** (base.places + extra) } : base;
  const units = rounded(sum / read.step, 0);
  const inUnit = value => value >= read.scale;
  const small = bytes.reduce((total, value) => total + (inUnit(value) ? 0 : value), 0);
  const shares = bytes.flatMap((value, index) => inUnit(value)
    ? [{ index, units: Math.floor(value / read.step), rest: value / read.step - Math.floor(value / read.step) }] : []);
  let left = units - Math.round(small / read.step) - shares.reduce((total, share) => total + share.units, 0);
  const order = [...shares].sort((a, b) => b.rest - a.rest || a.index - b.index);
  for (const share of order) {
    if (left <= 0) break;
    share.units += 1; left -= 1;
  }
  // The small rows' rounded share can exceed what they hold by half a step: the row closest to rounding down gives it.
  const whole = Math.round(read.scale / read.step);
  for (const share of order.reverse()) {
    if (left >= 0) break;
    if (share.units > whole) { share.units -= 1; left += 1; }
  }
  const text = count => unitText(count * read.step / read.scale, read.unit, read.places, number);
  const shown = new Map(shares.map(share => [share.index, share.units]));
  return {
    total: text(units),
    rows: bytes.map((value, index) => shown.has(index) ? text(shown.get(index)) : value > 0 ? byteText(value, 0, number) : ''),
  };
}

/**
 * A download card's rows and figures, as DownloadRequirement shows them, for the card and for anything that quotes
 * it (a button that says what the download takes): one reading, so the card never says 123.8 GB where its button or
 * its space line says 124 GB. `items` are the plan's rows; a row without a pinned size makes the total a lower bound,
 * and a card without rows (a refusal carries only totals) shows the plan's need.
 *
 * With `freeBytes`, a need that does not fit is told apart from the free space by the fewest decimals that read it
 * above it, and every figure on the card takes them: its rows, its total, and `space`, the two figures of "Needs N;
 * M is free". The space line then quotes the total's own figure: "99.96 GB" in both, never "100 GB" over "Needs
 * 99.96 GB". `space` is null when the need fits, and when nothing is free (under 1 kB), which is said in words; it is
 * `{ justUnder: true }` when no decimals read the need above the free space, also said in words.
 */
export function downloadCard(items = [], { category = 'resources', needBytes = 0, needKnown = true, number = formatNumber, freeBytes = null } = {}) {
  const need = Number(needBytes) > 0 ? Number(needBytes) : 0;
  const entries = sizedRows(downloadItems(items, category), need, needKnown);
  const sizes = entries.map(row => row.bytes);
  const rowBytes = entries.reduce((sum, row) => sum + (row.bytes || 0), 0);
  const read = rowBytes > 0 ? totalReading(byteCounts(sizes)) : null;
  // The card's unit and decimals: every figure on it in that unit keeps at least those decimals.
  const precision = read && { unit: read.unit, places: read.places };
  const rowsKnown = entries.every(row => row.bytes);
  const totalBytes = entries.length ? (rowsKnown ? rowBytes : Math.max(rowBytes, need)) : need;
  // What the free space is held against: the total, or what the plan says is needed when that is more.
  const spaceBytes = Math.max(totalBytes, need);
  const free = freeBytes == null ? NaN : Number(freeBytes);
  const short = spaceBytes > 0 && Number.isFinite(free) && free >= 1e3 && spaceBytes > free;
  let extra = short ? apartPlaces(spaceBytes, free, precision) : 0;
  // Still the same figure at three more decimals: the space line says the free space is just under what is needed,
  // and the card keeps its own reading, as decimals that tell nothing apart would only crowd it.
  const justUnder = short && tiedSpace(spaceBytes, free, extra, precision);
  if (justUnder) extra = 0;
  const figures = rowSizes(sizes, number, extra);
  const total = totalBytes <= 0 ? '' : totalBytes === rowBytes && entries.length ? figures.total : byteText(totalBytes, extra, number, precision);
  const space = justUnder ? { justUnder: true }
    : short ? { size: spaceBytes === totalBytes ? total : byteText(spaceBytes, extra, number, precision), free: byteText(free, extra, number, precision) } : null;
  return { entries, rows: figures.rows, precision: precision && { ...precision, places: precision.places + extra }, rowBytes, totalBytes,
    totalKnown: entries.length ? rowsKnown : needKnown, total, spaceBytes, space };
}

/**
 * The two figures of "Needs N; M is free", each in its own unit and by the card's rule (at the card's `precision`
 * when it has one), with more decimals while they would read the same, so the screen never says "Needs 68 GB; 68 GB
 * is free". Null when either is unknown, and when nothing is free, under 1 kB counting as nothing: that is said in
 * words, never as "0 kB" or "0.001 kB".
 */
export function spaceSizes(needBytes, freeBytes, number = formatNumber, precision = null) {
  const need = needBytes == null ? NaN : Number(needBytes);
  const free = freeBytes == null ? NaN : Number(freeBytes);
  if (!Number.isFinite(need) || !Number.isFinite(free) || need <= 0 || free < 1e3) return null;
  const extra = apartPlaces(need, free, precision);
  // No decimals tell them apart: null, and the sentence says it does not fit without figures.
  if (tiedSpace(need, free, extra, precision)) return null;
  return { size: byteText(need, extra, number, precision), free: byteText(free, extra, number, precision) };
}

/**
 * What one or more /pipelines/plan answers still have to download, and the free space it must fit in.
 * A repository or file two plans share is counted once. `needKnown` is false when something missing
 * has no pinned size: the total is then a lower bound.
 *
 * `updateCount` and `updateBytes` are the optional updates the plans offer: files the owner holds from another
 * revision, usable as they are. Ready plans offer them too. They are never part of what is needed.
 */
export function downloadNeed(...plans) {
  const counted = new Map();
  const updates = new Map();
  let loose = 0;
  let needKnown = true;
  let freeBytes = null;
  for (const plan of plans) {
    for (const update of Array.isArray(plan?.updates) ? plan.updates : []) {
      if (!update?.name) continue;
      const bytes = Number(update.bytes);
      updates.set(`${update.repo || ''}/${update.name}`, Number.isFinite(bytes) && bytes > 0 ? bytes : 0);
    }
    // A ready plan's free space matters only to the update it offers, which is held against it alone.
    if (freeBytes === null && plan?.ok === true && plan.updates?.length && Number.isFinite(plan.free_bytes)) freeBytes = plan.free_bytes;
    if (!plan || plan.ok === true) continue;
    if (freeBytes === null && Number.isFinite(plan.free_bytes)) freeBytes = plan.free_bytes;
    const repos = Array.isArray(plan.repos) ? plan.repos : null;
    const files = Array.isArray(plan.required_files) ? plan.required_files : null;
    if (!repos && !files) {
      // A refusal carries only the totals.
      loose += Number(plan.download_bytes) || 0;
      if (plan.download_bytes_known === false) needKnown = false;
      continue;
    }
    for (const repo of repos || []) {
      if (!repo || repo.ok) continue;
      const bytes = missingRepoBytes(repo);
      if (bytes !== null) counted.set(`repo:${repo.repo}`, bytes);
      else needKnown = false;
    }
    for (const file of files || []) {
      if (!file || file.ok) continue;
      if (Number(file.expected_size) > 0) counted.set(`file:${file.name}`, fileBytes(file));
      else needKnown = false;
    }
  }
  const needBytes = loose + [...counted.values()].reduce((sum, bytes) => sum + bytes, 0);
  const updateBytes = [...updates.values()].reduce((sum, bytes) => sum + bytes, 0);
  return { needBytes, needKnown, freeBytes, updateCount: updates.size, updateBytes };
}

/**
 * What a Check files run found, in one line's terms: damaged files first (they are downloaded again), then files
 * that could not be read, then files from another revision (an optional update), else every file verified. `none`
 * when the model holds no file to check: Download Required lists what it lacks.
 */
export function checkSummary(files = []) {
  const count = status => files.filter(file => file?.status === status).length;
  for (const [status, kind] of [['damaged', 'damaged'], ['unreadable', 'unreadable'], ['other_revision', 'otherRevision']]) {
    if (count(status)) return { kind, count: count(status) };
  }
  return files.length ? { kind: 'verified', count: files.length } : { kind: 'none', count: 0 };
}

/**
 * What a failed download task says, for a tip: its own words, or the app's sentence when it gave none (the server's
 * code "no_reason"). `t` is the catalog's translate function.
 */
export function taskFailureText(task = {}, t) {
  if (task?.error_code === 'no_reason') return t('rcDownloads.failedNoReason');
  return String(task?.error_message || '').trim();
}

/**
 * What language models still to download take, from each one's published size (`filesizeBytes`). `needKnown` is
 * false when one has none: the total is then a lower bound. Their free space is not known before they start.
 */
export function publishedNeed(models = []) {
  const sizes = models.filter(Boolean).map(model => Number(model.filesizeBytes) || 0);
  return { needBytes: sizes.reduce((sum, size) => sum + size, 0), needKnown: sizes.every(size => size > 0), freeBytes: null };
}

// A language model is one file: its published size is that file's. A pipeline is sized only by what its plan pinned:
// a flagship's whole-model figure is never a row's.
const publishedBytes = (model = {}) => model.type === 'llm' && Number(model.filesizeBytes) > 0 ? Number(model.filesizeBytes) : null;

/**
 * A missing model's Download Required rows: its plan's rows, each with the size it pinned. Without a plan, a language
 * model is one row at its published size; anything else is named with no size, and the card says "Size not known".
 */
export function requirementRows(model = {}, detail = {}) {
  const entries = [...(detail?.repos || []), ...(detail?.files || [])];
  if (entries.length) return entries.map(entry => ({ ...entry, category: model.type }));
  const names = [model.filename || model.repo || model.name].flat().filter(Boolean);
  const bytes = names.length === 1 ? publishedBytes(model) : null;
  return names.map(name => ({ name, category: model.type, bytes }));
}

/** What the missing models still have to download: their plans, and the published size of a language model without one. */
export function requirementNeed(models = [], details = {}) {
  const need = downloadNeed(...models.map(model => details[model.key]?.plan));
  for (const model of models) {
    if (details[model.key]?.plan) continue;
    const bytes = publishedBytes(model);
    if (bytes) need.needBytes += bytes;
    else need.needKnown = false;
  }
  return need;
}
