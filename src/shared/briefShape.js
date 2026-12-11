/**
 * A brief as the screens read it: sections of lines `{ code, count, params, refs }`, each reference a record.
 * A line the repositories never build (no code, a reference that is no record) cannot be worded: rendering it threw,
 * and the screen stayed on "Reading your records…" for good (review 34). Such a reading fails here instead, so the
 * screen says the brief could not be read and the owner reads it again.
 */
export function readableBrief(value) {
  const fail = () => {
    throw Object.assign(new Error("Le point du jour n’a pas pu être lu."), { unreadable: true });
  };
  const record = (x) => Boolean(x) && typeof x === "object" && !Array.isArray(x);
  if (!record(value) || !record(value.sections)) fail();
  const sections = {};
  for (const [id, lines] of Object.entries(value.sections)) {
    if (!Array.isArray(lines)) fail();
    sections[id] = lines.map((line) => {
      if (!record(line) || typeof line.code !== "string" || !line.code) fail();
      if (line.refs != null && (!Array.isArray(line.refs) || !line.refs.every(record))) fail();
      // What a line may leave out reads as nothing, so an older line still shows.
      return { ...line, count: Number.isFinite(line.count) ? line.count : 0, params: record(line.params) ? line.params : {}, refs: line.refs || [] };
    });
  }
  return { ...value, sections };
}
