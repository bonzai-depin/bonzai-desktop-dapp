/**
 * How long a screen may say that a text is being written.
 *
 * The brief's opening sentences are composed by the local model, which also serves the team's own
 * work. While a team runs, the request waits behind it, sometimes for many minutes. "Rédaction en
 * cours…" shown all that time is not true to the reader: nothing is being written for them. After
 * a bound the screen says what it knows (the written summary is not ready, the fixed wording
 * stands) and names no cause: a busy model and one still loading look the same from here. The
 * composed text still replaces the fixed wording if it arrives.
 */
export const DRAFT_WAIT_SECONDS = 20;

/**
 * Runs `work` and tells `onLate` once if it has not settled after the bound.
 * The work is not cancelled: its result is returned whenever it comes.
 */
export async function withDraftWait(work, onLate, { seconds = DRAFT_WAIT_SECONDS } = {}) {
  let timer = setTimeout(() => { timer = null; onLate(); }, seconds * 1000);
  try {
    return await work();
  } finally {
    if (timer) clearTimeout(timer);
  }
}
