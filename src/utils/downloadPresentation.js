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

export function downloadItems(items = [], fallback = 'resources') {
  const entries = new Map();
  for (const item of items) {
    if (!item) continue;
    const value = typeof item === 'string' ? { name: item } : item;
    const category = downloadCategory(value, fallback);
    const name = downloadName(value.filename || value.repo || value.name);
    const key = name || category;
    if (!entries.has(key)) entries.set(key, { category, name, size: String(value.size || value.filesize || '') });
  }
  return [...entries.values()];
}

export function downloadTasks(tasks = [], items = [], fallback = 'resources') {
  return tasks.map(task => {
    const name = downloadName(task.filename || task.name);
    const item = items.find(item => item && name && downloadName(typeof item === 'string' ? item : item.filename || item.repo || item.name) === name);
    const category = downloadCategory(task, downloadCategory(typeof item === 'object' ? item : {}, fallback));
    return { category, name, progress: downloadPercent(task.progress), status: downloadName(task.status) || 'downloading' };
  });
}

/** A size in the reader's language: "68 GB", "540 MB". Empty when unknown. */
export function downloadSize(bytes, number = (value, options) => new Intl.NumberFormat(undefined, options).format(value)) {
  const value = Number(bytes);
  if (!Number.isFinite(value) || value < 0) return '';
  const [unit, scale] = value >= 1e9 ? ['gigabyte', 1e9] : ['megabyte', 1e6];
  const amount = value / scale;
  return number(amount, { style: 'unit', unit, unitDisplay: 'short', maximumFractionDigits: amount >= 10 ? 0 : 1 });
}

/**
 * What one or more /pipelines/plan answers still have to download, and the free space it must fit in.
 * A repository or file two plans share is counted once. `needKnown` is false when something missing
 * has no pinned size: the total is then a lower bound.
 */
export function downloadNeed(...plans) {
  const counted = new Map();
  let loose = 0;
  let needKnown = true;
  let freeBytes = null;
  for (const plan of plans) {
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
      if (Number.isFinite(repo.bytes)) counted.set(`repo:${repo.repo}`, repo.bytes);
      else needKnown = false;
    }
    for (const file of files || []) {
      if (!file || file.ok) continue;
      if (Number(file.expected_size) > 0) counted.set(`file:${file.name}`, Number(file.expected_size));
      else needKnown = false;
    }
  }
  const needBytes = loose + [...counted.values()].reduce((sum, bytes) => sum + bytes, 0);
  return { needBytes, needKnown, freeBytes };
}

/**
 * What language models still to download take, from each one's published size (`filesizeBytes`). `needKnown` is
 * false when one has none: the total is then a lower bound. Their free space is not known before they start.
 */
export function publishedNeed(models = []) {
  const sizes = models.filter(Boolean).map(model => Number(model.filesizeBytes) || 0);
  return { needBytes: sizes.reduce((sum, size) => sum + size, 0), needKnown: sizes.every(size => size > 0), freeBytes: null };
}
