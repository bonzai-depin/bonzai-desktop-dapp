import { summaryPrompt as prompt } from "./briefSummary.js";

/**
 * The few sentences at the top of the maintenance brief: the shared summary of every team's brief
 * (`briefSummary.js`), introduced to the model as a maintenance manager's.
 */
export { checkSummary, summaryText, plainSummary, summaryKey, canCompose } from "./briefSummary.js";
export const summaryPrompt = (lines, locale = "en") => prompt(lines, locale, "a maintenance manager's daily brief");
