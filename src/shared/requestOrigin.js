/**
 * Where a team's task came from, when that changes what its model calls may be given. A request from the public (a
 * post on X routed to a team) is untrusted text that ends in something the public receives: its calls carry none of
 * the company's own records (review 14), whatever the text asks for.
 */
export const PUBLIC_REQUEST_LABEL = "public-customer-request";
export const isPublicRequest = (issue) => Array.isArray(issue?.labels) && issue.labels.includes(PUBLIC_REQUEST_LABEL);
