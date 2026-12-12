/**
 * Why a client message stayed in the outbox, in the owner's language (review 75-A).
 *
 * Main keeps the cause and the provider's status on the message (`receipt.failure`) and on the attempt in the work
 * order's journal (`evidence`), beside a French sentence for a reader with no screen (an export, a log). The screen
 * words the cause here, from its catalogue: on the outbox row, in the message's review, in the day's brief and in
 * the journal. A message from before causes were kept has only its sentence, which is shown as it was written.
 */
const KEYS = {
  refused: "sendRefused", // 4xx: the provider said no; nothing left
  limited: "sendLimited", // 429: the provider is limiting sendings; nothing left
  unconfirmed: "sendUnconfirmed", // 5xx, 408: the provider may have taken it
  interrupted: "sendInterrupted", // no answer at all
  stopped: "sendStopped", // the app stopped while the message was leaving
  unverified: "sendUnverified", // the provider answered, and the result could not be kept
  stated_unsent: "sendStatedUnsent", // the owner checked: it did not leave
};

export const SEND_FAILURE_CAUSES = Object.keys(KEYS);

/** The sentence for a cause, or `fallback` (the stored sentence) when the message carries none this screen knows. */
export function sendFailureText(failure, t, fallback = "") {
  const key = KEYS[failure?.cause];
  return key ? t(`companyScreen.${key}`, { status: failure.httpStatus ?? "", name: failure.by ?? "" }) : fallback || "";
}

/** True when the owner said the message left: its status is their statement, not the provider's. */
export const statedSent = (message) => message?.status === "submitted" && message.receipt?.manuallyReconciled === true && !!message.receipt?.statedBy;
