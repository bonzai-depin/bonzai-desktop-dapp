/**
 * A brief as the screens read it: sections of lines `{ code, count, params, refs }`, each reference a record.
 *
 * Review 34: a brief the repositories never build (no sections, a section that is no list) cannot be worded. Rendering
 * it threw, and the screen stayed on "Reading your records…" for good. Such a reading fails here instead, so the
 * screen says the brief could not be read and the owner reads it again.
 *
 * Review 37: one line that cannot be worded no longer costs the owner the whole brief. Each line is checked against
 * what its code needs (a proposed week its days, a disputed fact its values); a line that fails is kept as a line that
 * says it could not be read, counted once, and every other line shows.
 */
const record = (x) => Boolean(x) && typeof x === "object" && !Array.isArray(x);
const list = (x, each = () => true) => Array.isArray(x) && x.every(each);
const id = (x) => (typeof x === "string" && x !== "") || Number.isFinite(x);
const calendarDay = (x) => typeof x === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x) && Number.isFinite(Date.parse(`${x}T00:00:00Z`));
// The week a proposal covers: its days, the first of which names it.
const week = (w) => record(w) && list(w.days, calendarDay) && w.days.length > 0;
// The source documents a group of proposals comes from.
const group = (g) => record(g) && list(g.sources, record);

/** What a line of each code must hold for its screen to word it, beyond what every line holds. */
export const LINE_SHAPES = Object.freeze({
  // The planning proposal the owner accepts or changes: its week, what it places, what is already planned, what it leaves.
  week_proposed: (l) => record(l.week) && week(l.week.week) && list(l.week.placed, (p) => record(p) && id(p.orderId)) && list(l.week.planned, record) && list(l.week.left, record)
    && list(l.week.technicians) && (l.week.away == null || list(l.week.away, record)) && (l.week.travel == null || record(l.week.travel)),
  week_accepted: (l) => record(l.week) && week(l.week.week),
  // One question per fact: the values the records disagree on, each a choice.
  facts_disputed: (l) => l.refs.every((r) => id(r.id) && list(r.values, (v) => record(v) && v.value != null && (v.sources == null || list(v.sources, record))) && r.values.length > 0),
  // Decided as a whole: the group's items are listed on its card.
  proposals_ready: (l) => group(l.group) && list(l.group.items, record),
});

/**
 * The line shown in place of one that cannot be worded, at its place in its section. It counts once, whatever its line
 * counted: a decision the owner cannot read is still one that waits, so the heading never says nothing does, and a
 * figure nobody can check is not repeated.
 */
export const unreadLine = (at) => ({ code: "unreadable", count: 1, params: {}, refs: [], unreadable: true, at });

export function readableBrief(value) {
  const fail = () => {
    throw Object.assign(new Error("Le point du jour n’a pas pu être lu."), { unreadable: true });
  };
  if (!record(value) || !record(value.sections)) fail();
  const sections = {};
  for (const [section, lines] of Object.entries(value.sections)) {
    if (!Array.isArray(lines)) fail();
    sections[section] = lines.map((line, at) => {
      if (!record(line) || typeof line.code !== "string" || !line.code) return unreadLine(at);
      if (line.refs != null && (!Array.isArray(line.refs) || !line.refs.every(record))) return unreadLine(at);
      if (line.group != null && !group(line.group)) return unreadLine(at);
      // What a line may leave out reads as nothing, so an older line still shows.
      const read = { ...line, count: Number.isFinite(line.count) ? line.count : 0, params: record(line.params) ? line.params : {}, refs: line.refs || [] };
      const shaped = LINE_SHAPES[read.code];
      return !shaped || shaped(read) ? read : unreadLine(at);
    });
  }
  return { ...value, sections };
}
