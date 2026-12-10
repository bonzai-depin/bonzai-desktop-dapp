import { get } from "../connection.js";
import { marketConfigured } from "../../../shared/marketConfig.js";
import { BUY_RENDERING, checkNeed, needKey, needStands, rendersShots, limitMinutes, sameFigures } from "../../../shared/renderingProposal.js";

/**
 * The job market behind the shared brief of a production team: what it proposes to buy. A proposal
 * comes from a need the owner's screen measured (the shots left, timed on this device, against the
 * owner's limit), not from a rule over records: nothing is derived here, `need` only holds what is
 * filed to its shape, and `stands` withdraws it as soon as its reason is gone. Approving records
 * the owner's decision; paying is the owner's wallet step and is never done here.
 */
export const domain = "market";
const db = () => get().db;

/** A team the market may propose rendering to: configured on the network, and a production that renders shots. */
export const applies = (_companyId, charter) => marketConfigured() && rendersShots(charter);
export const context = (companyId) => ({ companyId, byId: new Map() });
export const lines = () => ({});
export const findings = () => [];
export const candidates = () => [];
export const sameState = () => false;
export const periodAfter = (_rule, from) => from;
export const refreshed = () => null;
export const facts = () => [];

/** The need behind a filed proposal, held to its shape: one proposal per production. */
export function need(_companyId, input = {}) {
  const value = checkNeed(input.need);
  const shots = value.batch.shots.length;
  return { kind: BUY_RENDERING, key: needKey(value.productionKey), recordId: value.issueId, payload: { label: value.title || `${shots} shot(s)`, need: value } };
}

/**
 * Where a production's journal is read from (the app's store, set by the main process at start): a
 * proposal is held to the shots as they are rendered here, not only to the figures it was filed with.
 */
let production = null;
export const readProductions = (read) => { production = typeof read === "function" ? read : null; };
const renderedHere = (state) => new Set(Object.entries(state?.stages || {}).filter(([id, stage]) => /^video-\d+$/.test(id) && stage?.status === "completed").map(([id]) => Number(id.slice(6))));

/**
 * Whether the proposal still has its reason: the production's task is open, its shots left are over the
 * owner's limit, and none of the shots it would buy was rendered here since it was filed.
 */
export function stands(ctx, action, rules) {
  const value = action.payload?.need;
  if (!value) return false;
  const task = db().prepare("SELECT status FROM issues WHERE company_id=? AND id=?").get(ctx.companyId, value.issueId);
  if (!task || ["done", "cancelled"].includes(task.status)) return false;
  if (production) {
    const state = production(value.productionKey);
    if (!state || state.status === "completed") return false;
    const done = renderedHere(state);
    if (value.batch.shots.some((shot) => done.has(shot))) return false;
  }
  return needStands(value, limitMinutes(rules));
}
/** The owner's limit, for the screens that show a proposal. */
export const limit = (rules) => limitMinutes(rules);
/** Approval holds only for the figures the owner was shown: the provider, its offer, the price, the shots, the time and the limit. */
export const confirms = (action, shown, rules) => sameFigures(shown, action.payload?.need, limitMinutes(rules));
/**
 * Whether a decided proposal still holds its production: one set aside does; one approved does while a
 * new need would buy any of the same shots. Once that batch is rendered, the shots left may be proposed.
 */
export const holds = (decided, filed) => decided.status !== "done" || filed.payload.need.batch.shots.some((shot) => decided.payload?.need?.batch?.shots?.includes(shot));

/** Approving records the decision and hands the same figures to the funding step. Nothing is paid here. */
export function perform(_companyId, action) {
  const value = action.payload.need;
  return { funding: { provider: value.provider, price: value.price, shots: value.batch.shots, productionKey: value.productionKey }, paid: false };
}
export function undo() {
  throw new Error("A purchase is taken back where it is funded.");
}
