import * as purchasing from "./purchasing.js";
import * as grants from "./companyGrants.js";
import * as tenders from "./companyTenders.js";
import { purchasingStanding, grantsStanding, tendersStanding } from "../../../shared/tradeOutcomes.js";

/**
 * The teams whose trade is kept in typed records but read by no sentence: purchasing, grants and
 * public tenders. Their brief leads with the outcome computed from those records
 * (`src/shared/tradeOutcomes.js`). A team is one of them by the card it was created from, never by
 * records that happen to exist: a maintenance team also keeps purchase requests and is not measured here.
 */
const TRADES = {
  purchasing: (companyId, at) => purchasingStanding(purchasing.snapshot(companyId), at.now, at.since),
  grants: (companyId, at) => grantsStanding(grants.snapshot(companyId), at.now, at.since),
  tenders: (companyId, at) => tendersStanding(tenders.snapshot(companyId), at.now, at.since),
};
export const tradeOf = (charter) => (TRADES[charter?.workspace?.profile] ? charter.workspace.profile : null);
/** `{ outcome, lines }` for a team of one of these trades, or null. Reads only. */
export function standing(companyId, charter, at) {
  const trade = tradeOf(charter);
  return trade ? TRADES[trade](companyId, at) : null;
}
