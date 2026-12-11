// Re-exports the module that re-exports it: a cycle the reader must not follow forever.
export const fromParts = 1;
export function shared() { return 'real'; }
export default 5;
export * from './gather.js';
