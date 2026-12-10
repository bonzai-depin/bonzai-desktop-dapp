/**
 * Every task-grantable action whose engine queues a client message, with the work order it moves and the status it
 * queues, read where its engine reads them. test/grant-reach.test.mjs follows each grantable action's engine through
 * main and fails when one that can queue a client message has no row here.
 */
export const CLIENT_MESSAGES = Object.freeze({
  // gmao.js executeLocalAction passes the action's own fields; notifyCustomer:false holds the message back, and
  // "held" leaves it in the outbox for a person, which no standing approval sends (review 32).
  "gmao.transitionWorkOrder": (action) => (action.notifyCustomer === false || action.notifyCustomer === "held" ? null : { workOrderId: action.workOrderId, status: action.status }),
  // The same engine plans the order with transitionWorkOrder(id, "assigned") and never holds the message back.
  "field.prepareWorkOrder": (action) => ({ workOrderId: action.workOrderId || action.jobId, status: "assigned" }),
});
