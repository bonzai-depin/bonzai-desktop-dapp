// A module that gathers others, as src/main/db/schema/index.js does: test/module-stub.test.mjs reads its names.
export * from './parts.js';
export * from './more';
export * as ns from './parts.js';
export { default } from './parts.js';
export { shared as renamed } from './parts.js';
export const own = 1;
