/**
 * BonzAI — the journal of running tasks.
 *
 * A generation used to reach its history only when it ended. One that was cut
 * short by a refresh of the window, a crash, or the view that ran it being
 * closed left nothing behind: no entry, no prompt, none of the minutes the
 * model had already spent on it. A task is written here the moment it starts,
 * again at every stage it reaches, and with what the model has written so far,
 * so that whatever happens to the page there is an entry in its history that
 * says what was asked, how far it got, and can be taken up again from there.
 *
 * The journal holds unfinished tasks only (running, interrupted or failed). A
 * task that ends is removed: its result is then in the history proper.
 *
 * It is kept in localStorage, not the application store, because the write has
 * to have happened by the time a refresh takes the page away: localStorage is
 * written at once, and an IPC call to the main process may never arrive.
 */
import { shallowRef } from 'vue';

export const TASKS_KEY = 'bonzai.runningTasks.v1';
const PARTIAL_KEY = 'bonzai.runningTasks.partial:';
/** Unfinished tasks kept for one kind of work before the oldest that is no longer running is let go. */
export const KEPT_PER_KIND = 12;

const copy = value => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));
// Ends what the model is still answering for this window: each call ends the oldest request, until none is left.
const stopLeftRequests = async () => { for (let i = 0; i < 8 && await globalThis.window?.electronAPI?.abortChatStream?.(); i++); };
const said = error => String(error?.message || error || '').slice(0, 600);

/**
 * A journal over `storage` (localStorage by default). `lifetime` names this
 * load of the page; `locks` (navigator.locks by default) is how one page tells
 * that another still holds a task. Both are given in tests.
 */
export function createTaskJournal({ storage = globalThis.localStorage, locks = globalThis.navigator?.locks, lifetime = globalThis.crypto?.randomUUID?.() ?? String(Math.random()), now = () => Date.now() } = {}) {
  const stored = () => {
    try { const rows = JSON.parse(storage?.getItem(TASKS_KEY) || '[]'); return Array.isArray(rows) ? rows.filter(row => row && typeof row.id === 'string' && typeof row.kind === 'string') : []; }
    catch { return []; }
  };
  // The journal starts from what is written, so a task begun before `load()` has settled the rest adds to what the
  // last page left and does not write over it.
  const tasks = shallowRef(stored());
  const held = new Map();
  let justCut = [], recovered = null;
  const lockName = id => `bonzai-task:${id}`;
  // What is written is this page's view of the journal. A full store or a storage that is not there loses the
  // durability of this write, not the task: it stays in memory and in its history for as long as the page lives.
  const write = () => {
    try { storage?.setItem(TASKS_KEY, JSON.stringify(tasks.value)); return true; }
    catch (error) { console.warn('[tasks] The running tasks could not be written:', said(error)); return false; }
  };
  const set = (rows, { save = true } = {}) => { tasks.value = rows; if (save) write(); };
  const find = id => tasks.value.find(task => task.id === id) ?? null;
  const change = (id, patch, options) => {
    const before = find(id);
    if (!before) return null;
    const after = { ...before, ...copy(patch), id: before.id, kind: before.kind, updatedAt: now() };
    set(tasks.value.map(task => (task.id === id ? after : task)), options);
    return after;
  };

  // While this page works on a task it holds a lock of the task's name. The browser lets the lock go when the page
  // does, however that happens, so another page can tell a task that is still being worked on from one that was left.
  const hold = id => {
    if (held.has(id)) return;
    let release;
    const until = new Promise(resolve => { release = resolve; });
    held.set(id, release);
    if (typeof locks?.request === 'function') Promise.resolve(locks.request(lockName(id), () => until)).catch(() => {});
  };
  const letGo = id => { held.get(id)?.(); held.delete(id); };
  const dropPartial = id => { try { storage?.removeItem(PARTIAL_KEY + id); } catch { /* nothing kept */ } };
  // What the model has written so far, under the time it was last added to: the last sign of life of a task that
  // spends minutes in one stage.
  const kept = id => {
    try { const raw = storage?.getItem(PARTIAL_KEY + id) || '', cut = raw.indexOf('\n'); return cut < 0 ? { at: 0, text: '' } : { at: Number(raw.slice(0, cut)) || 0, text: raw.slice(cut + 1) }; }
    catch { return { at: 0, text: '' }; }
  };

  // No more than a handful of unfinished tasks of one kind are kept: the oldest that is not running gives way.
  const trimmed = rows => {
    const out = [...rows];
    for (const kind of new Set(out.map(task => task.kind))) {
      let over = out.filter(task => task.kind === kind).length - KEPT_PER_KIND;
      for (const task of [...out].sort((a, b) => a.updatedAt - b.updatedAt)) {
        if (over <= 0) break;
        if (task.kind !== kind || task.status === 'running') continue;
        out.splice(out.indexOf(task), 1); dropPartial(task.id); over--;
      }
    }
    return out;
  };

  /**
   * Reads the journal. A task still marked running that no live page holds was cut short (the page that ran it was
   * refreshed, closed or crashed): it becomes interrupted, with everything it had reached still on it.
   */
  const load = async () => {
    const rows = stored(), mine = new Map(tasks.value.map(task => [task.id, task])), cut = [];
    let alive = new Set();
    try { alive = new Set(((await locks?.query?.())?.held ?? []).map(lock => lock.name)); } catch { /* no way to ask: go by the lifetime */ }
    const settled = rows.map(row => {
      // What this page is working on is known best here, whatever the stored copy says.
      if (held.has(row.id) && mine.has(row.id)) return mine.get(row.id);
      if (row.status !== 'running' || alive.has(lockName(row.id))) return row;
      // Without locks to ask, a task of this very load of the page is taken to be running still.
      if (row.lifetime === lifetime && typeof locks?.query !== 'function') return row;
      // `lastSeenAt` is when it last did anything: a task cut short a moment ago is not one found again days later.
      cut.push(row.id);
      return { ...row, status: 'interrupted', interruptedAt: now(), reason: 'refresh', lastSeenAt: Math.max(Number(row.updatedAt) || 0, kept(row.id).at) };
    });
    // Tasks begun here since the journal was last read are kept even if the stored copy has not caught up.
    for (const task of tasks.value) if (held.has(task.id) && !settled.some(row => row.id === task.id)) settled.push(task);
    set(settled.sort((a, b) => a.startedAt - b.startedAt));
    justCut = cut;
    return tasks.value;
  };

  return {
    /** Every unfinished task, oldest first. Reactive: a view shows its own kind from it. */
    tasks,
    lifetime,
    of: kind => tasks.value.filter(task => task.kind === kind),
    find,
    /** True while this page is the one working on the task. */
    owns: id => held.has(id),

    load,

    /**
     * What a page does once, when it starts and before any view asks the model for anything: it reads the journal,
     * and when it finds a task that was running as the page before it went away, it has `stop` end the request that
     * page left the model answering. Nobody is waiting for that answer, and the task could not go on behind it.
     */
    recover(stop = stopLeftRequests) {
      recovered ??= load().then(async () => {
        if (justCut.length) try { await stop(); } catch (error) { console.warn('[tasks] A request left by the last page could not be stopped:', said(error)); }
        return tasks.value;
      });
      return recovered;
    },

    /** Starts a task of `kind` ('object', 'image', 'audio', 'video', 'text'): it is in the journal before any work is done. */
    begin(kind, details = {}) {
      const at = now();
      const task = { stage: '', ...copy(details), id: details.id || globalThis.crypto?.randomUUID?.() || `${at}-${Math.random()}`, kind, status: 'running', lifetime, startedAt: at, updatedAt: at };
      // Asked for again, a task takes the place of the one of the same prompt that did not end: it is not listed twice.
      const again = row => row.kind === kind && row.status !== 'running' && !!task.prompt && row.prompt === task.prompt;
      for (const row of tasks.value) if (again(row)) dropPartial(row.id);
      set(trimmed([...tasks.value.filter(row => row.id !== task.id && !again(row)), task]));
      hold(task.id);
      return task;
    },

    /**
     * Records how far a task has got: a stage, or the work of a finished stage to go on from. `save: false` keeps a
     * change in memory only, for what moves many times a second (a token count).
     */
    note(id, patch, { save = true } = {}) { return change(id, patch, { save }); },

    /** A page takes up a task that was left: it is running again, here. */
    claim(id, patch = {}) {
      const task = find(id);
      // A task that is running belongs to whoever runs it: here already, or on another page that is still alive.
      if (!task || task.status === 'running') return null;
      hold(id);
      return change(id, { ...patch, status: 'running', lifetime, reason: undefined, error: undefined, resumedAt: now(), resumes: (task.resumes || 0) + 1 });
    },

    /** The task ended and its result is in its history: nothing is left to keep here. */
    end(id) {
      letGo(id); dropPartial(id);
      if (find(id)) set(tasks.value.filter(task => task.id !== id));
    },

    /** The task ended without a result. It stays in its history with the reason, to be tried again or dismissed. */
    fail(id, error) { letGo(id); dropPartial(id); return change(id, { status: 'failed', error: said(error), failedAt: now() }); },

    /** The task can no longer go on where it is (its view was closed): what it reached is kept for the next view. */
    interrupt(id, reason = 'closed', patch = {}) { letGo(id); return change(id, { ...patch, status: 'interrupted', interruptedAt: now(), lastSeenAt: now(), reason }); },

    /** Removes an interrupted or failed task the person no longer wants. A running task is not removed this way. */
    dismiss(id) {
      const task = find(id);
      if (!task || task.status === 'running') return false;
      dropPartial(id); set(tasks.value.filter(row => row.id !== id));
      return true;
    },

    /** What the model has written so far for a task, kept apart from the journal so it can be written often. */
    keepPartial(id, text) { try { storage?.setItem(PARTIAL_KEY + id, `${now()}\n${String(text ?? '')}`); return true; } catch { return false; } },
    partial: id => kept(id).text,
    dropPartial,
  };
}

/** The application's journal. Views share it, so a task outlives the view that began it. */
export const taskJournal = createTaskJournal();

/**
 * One request whose result arrives whole or not at all (an image, a sound, a video). It is in its history from the
 * moment it is asked for. `delivered()` says its result has reached the history; `settle(error)` that the request has
 * ended. A request that ended with neither a result nor an error was held back (a model still to download, a sign-in
 * to give): it waits in the history with its prompt, to be tried again. So does one a refresh cut short.
 */
export function requestTask(kind, prompt, journal = taskJournal) {
  const text = String(prompt ?? '').trim();
  if (!text) return { id: '', delivered() {}, settle: error => (error ? 'failed' : 'held') };
  const task = journal.begin(kind, { title: text.replace(/\s+/g, ' ').slice(0, 160), prompt: text, restart: true, stage: 'Generating' });
  let delivered = false;
  return {
    id: task.id,
    delivered() { delivered = true; },
    /** Says how the request ended: 'delivered', 'failed' or 'held'. */
    settle(error) {
      const outcome = delivered ? 'delivered' : error ? 'failed' : 'held';
      if (journal.find(task.id)?.status !== 'running') return outcome;
      if (delivered) journal.end(task.id);
      else if (error) journal.fail(task.id, error);
      else journal.interrupt(task.id, 'held', { stage: 'Waiting for its model' });
      return outcome;
    },
  };
}
export default taskJournal;
