import { hubFileUrl } from "./hubRevisions.js";

/**
 * The local model that turns text into vectors, for searches that compare meaning and not words.
 * It runs on this device through the app's own embedding worker; nothing is sent anywhere.
 * The file is kept under a lowercase name; one dropped by hand under the publisher's name still works.
 */
export const EMBEDDING_MODEL = Object.freeze({
  filename: "nomic-embed-text-v1.5.q4_k_m.gguf",
  publishedFilename: "nomic-embed-text-v1.5.Q4_K_M.gguf",
  url: hubFileUrl("nomic-ai/nomic-embed-text-v1.5-GGUF", "nomic-embed-text-v1.5.Q4_K_M.gguf"),
  sizeBytes: 84106624,
});
// This model is trained with a task prefix on each text: one for what is stored, one for what is asked.
export const asStoredText = (text) => `search_document: ${text}`;
export const asQuestion = (text) => `search_query: ${text}`;
