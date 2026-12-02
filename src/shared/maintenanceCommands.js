/**
 * An instruction the owner types on the brief becomes a task for one role of the team, carried out
 * by the team's existing task loop: no second way of executing work exists. The role is chosen by
 * fixed word patterns, shown to the owner, and can be changed before the task is handed over.
 */
export const COMMAND_LABEL = "brief:command";
const fold = (v) => String(v ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
// First match wins: money and parts before planning, because "plan the quote" is about the quote.
const ROUTES = [
  ["BillingController", /(devis|chiffr|factur|quote|invoice|estimate|billing)/],
  ["PurchasingManager", /(commande|achat|piece|fournisseur|purchase|supplier|spare part|order part)/],
  ["QHSEManager", /(conformit|securit|habilitation|fluide|reglement|compliance|safety|certif|attestation)/],
  ["DispatchCoordinator", /(affect|technicien|depech|astreinte|dispatch|assign|on call|technician)/],
  ["MaintenancePlanner", /(planifi|programm|creneau|calendrier|preventi|visite|deplac|reschedul|schedule|slot|planning|plan |analys|diagnos|pannes? |failures?|breakdowns?)/],
  ["DocumentController", /(rapport|compte rendu|document|classer|archiv|report|filing|bon d)/],
  ["MaintenanceContractManager", /(contrat|penalit|delai contractuel|contract|renew|sla)/],
];
/**
 * The role an instruction goes to, among the roles this team has. Without a match it goes to the
 * planner, then to the coordinator: never to a role the team does not have.
 */
export function routeCommand(text, roles = []) {
  const t = fold(text), has = (role) => roles.includes(role);
  const match = ROUTES.find(([role, pattern]) => has(role) && pattern.test(t));
  if (match) return { role: match[0], matched: true };
  return { role: ["MaintenancePlanner", "MaintenanceContractManager", "CEO"].find(has) || roles[0] || null, matched: false };
}
/** The task handed to the team: the owner's own words, unchanged, and nothing else. */
export function commandTask(text, role) {
  const words = String(text ?? "").replace(/\s+/g, " ").trim();
  if (!words) throw new Error("Write what the team should do.");
  if (!role) throw new Error("This team has no role to hand the work to.");
  return { title: words.length > 120 ? `${words.slice(0, 117)}…` : words, description: words.slice(0, 4000), assigneeRole: role, priority: "normal", createdBy: "user", labels: [COMMAND_LABEL] };
}
/** The tasks handed over from the brief that still matter: unfinished ones, and those settled since `since`. */
export function commandTasks(issues = [], since = 0) {
  return issues
    .filter((i) => i.labels?.includes(COMMAND_LABEL) && (!["done", "cancelled"].includes(i.status) || (i.updatedAt || 0) >= since))
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
    .slice(0, 20);
}
