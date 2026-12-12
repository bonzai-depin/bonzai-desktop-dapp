// sqlite-vec is a native extension: a browser has no vector tables, and semantic search stays on the desktop.
export function load() { throw new Error('vector search needs BonzAI Desktop'); }
export default { load };
