import test from "node:test";
import assert from "node:assert/strict";
import { routeGoalToRole } from "../src/services/company/charter.js";
import { requiresOwnerApproval } from "../src/services/company/governance.solo.js";
import { approvalSummary } from "../src/services/company/approvalPresentation.js";
import {
  monthDays,
  scopedOperations,
  dayKey,
  nextStep,
  PROCESS_ACTION_LABELS,
} from "../src/services/company/gmaoPresentation.js";
import { interventionProgress, PROCESS_ACTIONS } from "../src/services/company/gmaoProcess.js";
import { readFileSync } from "node:fs";
test("human evidence and purchasing cannot be silently approved by an agent", () => {
  for (const action of [
    { type: "gmao.updateQuote", status: "purchase_order_received" },
    { type: "gmao.updateQuote", status: "rejected" },
    { type: "gmao.updateProcurement", status: "received" },
    { type: "gmao.registerCompliance", status: "valid" },
    { type: "gmao.transitionWorkOrder", status: "acknowledged" },
  ])
    assert.equal(requiresOwnerApproval(action), true, action.type);
  assert.equal(
    requiresOwnerApproval({ type: "gmao.notifyClient" }),
    false,
    "Preparing a draft has no external effect",
  );
  const summary = approvalSummary(
    {
      type: "gmao.updateProcurement",
      workOrderId: "w",
      amountCents: 12000,
      supplierName: "Supplier",
      receiptReference: "BL-42",
      items: [{ label: "Courroie", quantity: 3, received: 1 }],
    },
    {
      workOrders: [
        { id: "w", workOrderNumber: "OT-42", title: "Repair ventilation" },
      ],
    },
    "fr",
  );
  assert.equal(
    summary.fields.find((f) => f.label === "Intervention").value,
    "OT-42 · Repair ventilation",
  );
  assert.match(summary.fields.find((f) => f.label === "Montant").value, /120/);
  assert.equal(summary.fields.find((f) => f.label === "Bon de réception").value, "BL-42");
  assert.equal(summary.fields.find((f) => f.label === "Articles").value, "Courroie · 3 demandés · 1 reçu");
});
test("client scope and calendar preserve real dossiers at month boundaries", () => {
  const data = {
    sites: [
      { id: "s1", clientId: "c1" },
      { id: "s2", clientId: "c2" },
    ],
    workOrders: [
      { id: "w1", siteId: "s1" },
      { id: "w2", siteId: "s2" },
    ],
    procurements: [
      { id: "p1", workOrderId: "w1" },
      { id: "p2", workOrderId: "w2" },
    ],
    outbox: [{ id: "m1", workOrderId: "w2" }],
  };
  const scope = scopedOperations(data, "c1");
  assert.deepEqual(
    scope.workOrders.map((w) => w.id),
    ["w1"],
  );
  assert.equal(scope.outbox.length, 0);
  assert.equal(scope.procurements.length, 1);
  const days = monthDays(new Date(2026, 11, 15));
  assert.equal(days.length, 42);
  assert.equal(days[0].getDay(), 1);
  assert.equal(new Set(days.map(dayKey)).size, 42);
  assert.ok(days.some((d) => d.getFullYear() === 2027));
});

test("maintenance purchase briefs go to the buyer", () => {
  assert.equal(
    routeGoalToRole(
      { directive: "Préparer une demande fournisseur pour OI-42" },
      { roles: { PurchasingManager: {companion:"priya"} } },
    ),
    "PurchasingManager",
  );
});

test("a job is titled by its client's reference wherever it is shown", async () => {
  const { orderReference } = await import("../src/services/company/gmaoPresentation.js");
  // The list shows OI_000100001; a slot dialog titled OT-2026-00001 reads as a different job.
  assert.equal(orderReference({ clientOiNumber: "OI_000100001 ", workOrderNumber: "OT-2026-00001" }), "OI_000100001");
  assert.equal(orderReference({ clientOiNumber: "", workOrderNumber: "OT-2026-00002" }), "OT-2026-00002");
  assert.equal(orderReference(null), "");
  // The screens that title a job use that one rule, not the internal number.
  const view = (await import("node:fs")).readFileSync(new URL("../src/components/company/CompanyGmao.vue", import.meta.url), "utf8");
  assert.doesNotMatch(view, /woFor\((editor|m)\)\?\.workOrderNumber/);
});

// ── The dossier's next-step banner names its step (review 67) ──
// On sold work that was carried out, the banner read "PROCHAINE ÉTAPE / Continuer" beside a "Continuer" button: the
// process asked for no step of its own there, and the banner fell back on the button's word instead of the step the
// dossier's state calls for, "Préparer la facture".
test("every step the process can ask for has its own words, and the banner never reads the button's word", () => {
  // Every action the process assigns is in its list, and every one in the list has words: a step cannot be added
  // without them.
  const source = readFileSync(new URL("../src/services/company/gmaoProcess.js", import.meta.url), "utf8");
  const assigned = new Set([...source.slice(source.indexOf("export function interventionProgress")).matchAll(/\baction = ([^;]+);/g)].flatMap((m) => [...m[1].matchAll(/"(\w+)"/g)].map((q) => q[1])));
  assert.ok(assigned.delete("advance"), "the process still leaves the plain next state to the dossier");
  assert.deepEqual([...assigned].sort(), [...PROCESS_ACTIONS].sort());
  assert.deepEqual(Object.keys(PROCESS_ACTION_LABELS).sort(), [...PROCESS_ACTIONS].sort());
  // A dossier at each point of the process: the step it asks for, and what the banner names.
  const quote = (status) => ({ quotes: [{ workOrderId: "w", status }] });
  const fact = (type, purchaseOrder) => ({ workOrderId: "w", eventType: `process_${type}`, ...(purchaseOrder ? { evidence: { purchaseOrder } } : {}) });
  const ordered = { status: "assigned", quoteStatus: "purchase_order_received", purchaseOrder: "PO1" };
  const walk = [
    [{ status: "cancelled" }, {}, null, "Voir le dossier"],
    [{ status: "completed", closureStatus: "closed" }, {}, null, "Voir le dossier"],
    // Sold work carried out: the dossier is closed and its invoice is still to prepare.
    [{ status: "completed", closureStatus: "closed", billingStatus: "ready_to_invoice" }, {}, null, "Préparer la facture"],
    [{ status: "completed", billingStatus: "invoice_draft" }, {}, "close", "Clôturer après accord client"],
    [{ status: "restored", serviceAcceptanceReceivedAt: 1 }, {}, "billing_requested", "Transmettre à la facturation"],
    [{ status: "restored", repairMode: "with_quote" }, { events: [fact("service_acceptance_requested")] }, "acceptance", "Enregistrer le service fait"],
    [{ status: "restored", repairMode: "with_quote" }, {}, "service_acceptance_requested", "Demander le service fait"],
    [{ status: "restored" }, {}, "close", "Clôturer après accord client"],
    [{ status: "on_site" }, {}, "advance", "Saisir le compte-rendu"],
    [ordered, {}, "purchase_order_signed", "Valider le BC signé"],
    [ordered, { events: [fact("purchase_order_signed", "PO1")] }, "purchase_order_returned", "Valider le retour du BC"],
    [{ status: "triaged" }, quote("sent"), "quoteReview", "Ouvrir le devis"],
    [{ status: "triaged" }, quote("draft"), "quoteReview", "Ouvrir le devis"],
    [{ status: "triaged", repairMode: "with_quote" }, {}, "procurement", "Suivre la proforma"],
    [{ status: "reported" }, {}, "advance", "Confirmer la réception"],
  ];
  const met = new Set();
  for (const [order, data, action, banner] of walk) {
    const wo = { id: "w", ...order }, process = interventionProgress(wo, data);
    assert.equal(process.action, action, JSON.stringify(order));
    assert.equal(nextStep(wo, process, []), banner, JSON.stringify(order));
    if (action && action !== "advance") met.add(action);
  }
  assert.deepEqual([...met].sort(), [...PROCESS_ACTIONS].sort(), "the walk meets every step of the process");
  // Whatever the process and the state hold, the banner has a step to name and it is not the button's word.
  for (const status of ["reported", "triaged", "assigned", "acknowledged", "en_route", "on_site", "waiting_parts", "restored", "completed", "cancelled", "unheard_of"])
    for (const action of [null, "advance", "unheard_of", ...PROCESS_ACTIONS]) {
      const said = nextStep({ id: "w", status }, { action }, []);
      assert.ok(said && said !== "Continuer", `${status} / ${action}: "${said}"`);
    }
});

// Review 75-A. A client message a provider did not take read in French on every screen, because main's sentence
// was shown as it was. Main now keeps the cause; the screen words it. That only holds if the screen knows every
// cause main can write, in each of the seven languages, with the provider's status and the owner's name still in
// the sentence.
test("every reason main keeps on a message that stayed has its sentence in the seven languages", async () => {
  const { SEND_FAILURE_CAUSES, sendFailureText, statedSent } = await import("../src/services/company/sendFailure.js");
  const { companyScreenRows, companyScreenMessages } = await import("../src/i18n/screen-company.js");
  const main = ["../src/main/gmao/delivery.js", "../src/main/db/repos/gmaoOperations.js"].map((f) => readFileSync(new URL(f, import.meta.url), "utf8")).join("\n");
  // The causes main writes: on the message (`cause: "…"`, or inside the SQL's JSON) and from the provider's answer.
  const written = new Set([...main.matchAll(/cause\\?"?:\s*\\?"(\w+)\\?"/g)].map((m) => m[1]));
  for (const [, body] of main.matchAll(/const causeOf = ([^;]+);/g)) for (const [, cause] of body.matchAll(/"(\w+)"/g)) written.add(cause);
  assert.deepEqual([...written].sort(), [...SEND_FAILURE_CAUSES].sort());
  const locales = Object.keys(companyScreenMessages);
  assert.equal(locales.length, 7);
  for (const cause of SEND_FAILURE_CAUSES) {
    const said = locales.map((locale) => sendFailureText({ cause, httpStatus: 503, by: "Camille" }, (key, p) => companyScreenMessages[locale].companyScreen[key.split(".")[1]].replace(/\{(\w+)\}/g, (_, k) => p[k])));
    assert.equal(new Set(said).size, 7, `${cause}: one sentence per language`);
    for (const s of said) {
      assert.doesNotMatch(s, /[{}]|undefined/, cause);
      if (["refused", "limited", "unconfirmed"].includes(cause)) assert.match(s, /HTTP 503/, `${cause}: the provider's status stays in the sentence`);
      if (cause === "stated_unsent") assert.match(s, /Camille/, "the owner's name stays in the sentence");
    }
  }
  // The one cause no test can provoke (the provider answered and the result could not be kept): its French
  // sentence on the screen is, word for word, the one main writes.
  assert.ok(main.includes(`error='${companyScreenRows.sendUnverified[5]}'`));
  // A cause this screen does not know, or none (a message kept before causes were): the sentence as it was written.
  assert.deepEqual([sendFailureText({ cause: "later" }, () => "x", "Compte invalide."), sendFailureText(null, () => "x", "Compte invalide."), sendFailureText(undefined, () => "x")], ["Compte invalide.", "Compte invalide.", ""]);
  // Only the owner's statement reads as theirs: a provider's acceptance, or a reconciliation with no name, does not.
  assert.deepEqual([{ status: "submitted", receipt: { manuallyReconciled: true, statedBy: "Camille" } }, { status: "submitted", receipt: {} }, { status: "submitted", receipt: { manuallyReconciled: true } }, { status: "failed", receipt: { manuallyReconciled: true, statedBy: "Camille" } }].map(statedSent), [true, false, false, false]);
});

// Review 75-B. A client read "OT-2026-00004 : état validé" and "L’état de votre intervention a été validé :
// annulée." That is the team's vocabulary for its own step. The notice now says what happened to the client's
// intervention, per state, and only from what the record holds: its reference, its object and its site.
test("a client's notice says what happened to their intervention, from the record's own values", async () => {
  const { stateNotice } = await import("../src/services/company/notificationPresentation.js");
  const order = { workOrderNumber: "OT-2026-00004", title: "Fuite groupe froid" }, it = "OT-2026-00004 (Fuite groupe froid, ENTREPÔT NORD)";
  const said = (state) => stateNotice(order, state, "ENTREPÔT NORD");
  assert.deepEqual(Object.fromEntries(["triaged", "assigned", "acknowledged", "en_route", "on_site", "waiting_parts", "restored", "completed", "cancelled"].map((s) => [s, said(s)])), {
    triaged: { subject: "OT-2026-00004 : demande prise en compte", message: `Votre demande d’intervention ${it} a été prise en compte.` },
    assigned: { subject: "OT-2026-00004 : intervention planifiée", message: `Votre intervention ${it} a été planifiée.` },
    acknowledged: { subject: "OT-2026-00004 : intervention confirmée", message: `Votre intervention ${it} a été confirmée.` },
    en_route: { subject: "OT-2026-00004 : technicien en route", message: `Le technicien est en route pour votre intervention ${it}.` },
    on_site: { subject: "OT-2026-00004 : technicien sur site", message: `Le technicien est sur site pour votre intervention ${it}.` },
    waiting_parts: { subject: "OT-2026-00004 : travaux en attente", message: `Les travaux de votre intervention ${it} sont en attente.` },
    restored: { subject: "OT-2026-00004 : travaux terminés", message: `Le technicien a terminé les travaux de votre intervention ${it}.` },
    completed: { subject: "OT-2026-00004 : intervention clôturée", message: `Votre intervention ${it} a été clôturée après votre accord.` },
    cancelled: { subject: "OT-2026-00004 : intervention annulée", message: `Votre intervention ${it} a été annulée.` },
  });
  // Nothing of the team's vocabulary, no state code, and nothing the record does not hold: every word of a notice
  // is either its sentence or one of the record's three values. No date, no apology, no promise.
  for (const state of ["triaged", "assigned", "acknowledged", "en_route", "on_site", "waiting_parts", "restored", "completed", "cancelled", "reopened"]) {
    const n = said(state), text = `${n.subject} ${n.message}`;
    assert.doesNotMatch(text, /validé|waiting_parts|en_route|on_site|reopened|undefined|null/, state);
    assert.doesNotMatch(text.replaceAll("OT-2026-00004", ""), /\d|désol|excus|regrett|prochainement|sous \d|dès que|bientôt|nous vous/i, state);
    assert.ok(n.message.includes(it) && n.subject.startsWith("OT-2026-00004 : "), state);
  }
  // A state this list does not know is told as a change, never as its code.
  assert.deepEqual(said("reopened"), { subject: "OT-2026-00004 : état mis à jour", message: `L’état de votre intervention ${it} a été mis à jour.` });
  // The client's own reference names the intervention when they gave one; a record with no object or no site says
  // what it has, and one with neither opens no bracket.
  assert.equal(stateNotice({ clientOiNumber: "4512", workOrderNumber: "OT-2026-00009", title: "Porte sectionnelle" }, "cancelled").message, "Votre intervention OI 4512 (Porte sectionnelle) a été annulée.");
  assert.equal(stateNotice({ workOrderNumber: "OT-2026-00009" }, "assigned", "QUAI 3").message, "Votre intervention OT-2026-00009 (QUAI 3) a été planifiée.");
  assert.equal(stateNotice({ workOrderNumber: "OT-2026-00009" }, "assigned").message, "Votre intervention OT-2026-00009 a été planifiée.");
  // It also leaves as a text message: a long object is one line, cut at a word.
  const long = stateNotice({ workOrderNumber: "OT-2026-00009", title: "Remplacement du compresseur de la chambre froide négative numéro deux,\ncôté quai de chargement, avec reprise du calorifuge" }, "cancelled").message;
  assert.equal(long, "Votre intervention OT-2026-00009 (Remplacement du compresseur de la chambre froide négative numéro deux, côté…) a été annulée.");
});
