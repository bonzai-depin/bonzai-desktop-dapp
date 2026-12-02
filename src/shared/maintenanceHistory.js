/**
 * What the records show over time, read by fixed rules: a machine or a site that keeps failing,
 * open work drifting toward its contractual deadline with no visit before it, and a client whose
 * requests are regularly acknowledged later than the owner's own instruction says. Each finding
 * names the records it was read from. Nothing here is a prediction and no model takes part.
 */
export const HISTORY_RULES = Object.freeze({
  // Three corrective requests on one machine in six months, or five on one site with no machine named.
  repeatCount: 3, repeatSiteCount: 5, repeatDays: 180,
  // A deadline within two days with no visit planned before it.
  driftHours: 48,
  // At least three late acknowledgements, and half of the client's requests, over ninety days.
  lateMin: 3, lateShare: 0.5, lateDays: 90,
});
const HOUR = 3600000, DAY = 24 * HOUR;
const corrective = (o) => o.type !== "preventive" && o.status !== "cancelled";
const received = (o) => o.receivedAt || o.reportedAt || 0;

/**
 * Machines and sites that keep failing.
 * @param orders `[{ id, type, status, siteId, assetId, receivedAt, reportedAt }]`
 * @returns `[{ assetId, siteId, orderIds, count }]`, most failures first
 */
export function repeatFailures(orders, now = Date.now()) {
  const R = HISTORY_RULES, recent = orders.filter((o) => corrective(o) && received(o) >= now - R.repeatDays * DAY && received(o) <= now);
  const groups = new Map();
  for (const o of recent) {
    const key = o.assetId ? `a:${o.assetId}` : `s:${o.siteId}`;
    if (!groups.has(key)) groups.set(key, { assetId: o.assetId || null, siteId: o.siteId, orders: [] });
    groups.get(key).orders.push(o);
  }
  return [...groups.values()]
    .filter((g) => g.orders.length >= (g.assetId ? R.repeatCount : R.repeatSiteCount))
    .map((g) => ({ assetId: g.assetId, siteId: g.siteId, count: g.orders.length, orderIds: g.orders.sort((a, b) => received(b) - received(a)).map((o) => o.id) }))
    .sort((a, b) => b.count - a.count || String(a.assetId || a.siteId).localeCompare(String(b.assetId || b.siteId)));
}

/**
 * Open corrective work whose contractual deadline falls within `driftHours` with no visit planned
 * before it. A deadline already passed is not drifting any more: it is reported as overdue elsewhere.
 * @param orders `[{ id, type, status, deadline, scheduledAt }]`
 */
export function deadlineDrift(orders, now = Date.now()) {
  return orders
    .filter((o) => corrective(o) && o.status !== "completed" && o.deadline && o.deadline > now && o.deadline - now <= HISTORY_RULES.driftHours * HOUR && (!o.scheduledAt || o.scheduledAt > o.deadline))
    .sort((a, b) => a.deadline - b.deadline)
    .map((o) => ({ orderId: o.id, deadline: o.deadline, hoursLeft: Math.floor((o.deadline - now) / HOUR), planned: o.scheduledAt || null }));
}

/**
 * Clients whose requests are regularly acknowledged late, measured against the owner's own
 * instruction for that client. With no such instruction there is nothing to be late against.
 * @param hoursFor  a client's acknowledgement delay in hours, or null when no instruction covers it
 * @param orders    `[{ id, type, status, clientId, receivedAt, reportedAt, acknowledgedAt }]`
 * @returns `[{ clientId, hours, late, total, orderIds }]` — `orderIds` are the late ones
 */
export function lateAcknowledgements(orders, hoursFor, now = Date.now()) {
  const R = HISTORY_RULES, byClient = new Map();
  for (const o of orders) {
    if (!corrective(o) || !o.clientId || received(o) < now - R.lateDays * DAY || received(o) > now) continue;
    const hours = hoursFor(o.clientId);
    if (!hours) continue;
    const limit = received(o) + hours * HOUR;
    // Not yet acknowledged and still within its delay: neither late nor on time yet.
    if (!o.acknowledgedAt && now <= limit) continue;
    const g = byClient.get(o.clientId) || { clientId: o.clientId, hours, total: 0, lateOrders: [] };
    g.total++;
    if (!o.acknowledgedAt || o.acknowledgedAt > limit) g.lateOrders.push(o);
    byClient.set(o.clientId, g);
  }
  return [...byClient.values()]
    .filter((g) => g.lateOrders.length >= R.lateMin && g.lateOrders.length / g.total >= R.lateShare)
    .map((g) => ({ clientId: g.clientId, hours: g.hours, late: g.lateOrders.length, total: g.total, orderIds: g.lateOrders.sort((a, b) => received(b) - received(a)).map((o) => o.id) }))
    .sort((a, b) => b.late - a.late || String(a.clientId).localeCompare(String(b.clientId)));
}
