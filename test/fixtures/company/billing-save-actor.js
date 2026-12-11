import assert from "node:assert/strict";
import { get } from "./connection.js";
import * as companies from "../../../src/main/db/repos/companies.js";
import * as billing from "../../../src/main/db/repos/companyBilling.js";
import { makeCharter } from "../../../src/services/company/charter.js";

// Review 37, item 9. The trail of a team says who did what. A customer or the billing terms of a contract saved by a
// team's agent were written to it as the owner's own save: reading the trail, the owner had changed a record they
// never touched. Each save now names who saved: the owner's form, or the role of the agent the engine acted for.
const { db } = get();
companies.save({ ...makeCharter({ name: "Atelier", mission: "Keep the sites running." }), id: "team", name: "Atelier", status: "active", demoMode: false });
const last = (action) => {
  const row = db.prepare("SELECT role, extra FROM audit_entries WHERE company_id='team' AND action=? ORDER BY seq DESC LIMIT 1").get(action);
  return { role: row.role, recordId: JSON.parse(row.extra || "{}").recordId };
};

// The owner's form.
const customer = billing.saveCustomer("team", { name: "Mairie du Lamentin", email: "accueil@lamentin.example" });
assert.deepEqual(last("billing.customer_saved"), { role: "owner", recordId: customer.id });
// The same customer saved for the team's billing agent: the engine names the role, and marks the record.
billing.saveCustomer("team", { ...customer, phone: "+596596000001", writtenByAgent: true, actorRole: "Billing" });
assert.deepEqual(last("billing.customer_saved"), { role: "Billing", recordId: customer.id });
assert.equal(db.prepare("SELECT written_by FROM gmao_clients WHERE id=?").get(customer.id).written_by, "agent");
// An agent's save that names no role is still not the owner's.
billing.saveCustomer("team", { ...customer, writtenByAgent: true });
assert.equal(last("billing.customer_saved").role, "agent");
// The owner saves it again: the trail says so.
billing.saveCustomer("team", { ...customer });
assert.equal(last("billing.customer_saved").role, "owner");

// The billing terms of a contract.
const profile = billing.saveContractProfile("team", { name: "Conditions", issuer: { name: "Sud Services SAS", registration: "552100554" } });
assert.deepEqual(last("billing.profile_saved"), { role: "owner", recordId: profile.id });
const rewritten = billing.saveContractProfile("team", { ...profile, cadence: "monthly", actorRole: "Billing", writtenByAgent: true });
assert.deepEqual(last("billing.profile_saved"), { role: "Billing", recordId: profile.id });
// Who saved is in the trail, not kept as a term of the contract: the form that opens it next does not carry it back.
const kept = JSON.parse(db.prepare("SELECT data FROM company_billing_profiles WHERE id=?").get(profile.id).data);
for (const read of [rewritten, kept]) for (const key of ["actorRole", "writtenByAgent"]) assert.equal(Object.hasOwn(read, key), false, key);
assert.equal(rewritten.cadence, "monthly");
billing.saveContractProfile("team", { ...rewritten, cadence: "semiannual" });
assert.equal(last("billing.profile_saved").role, "owner", "the owner's next save is the owner's");
// A role is a name: blank is no role, and a paragraph is cut.
billing.saveContractProfile("team", { ...rewritten, actorRole: "   " });
assert.equal(last("billing.profile_saved").role, "owner");
billing.saveContractProfile("team", { ...rewritten, actorRole: `Billing ${"x".repeat(200)}` });
assert.equal(last("billing.profile_saved").role.length, 80);
for (const input of [undefined, null, {}, { actorRole: 7 }]) assert.equal(billing.savedBy(input), "owner");

console.log("Billing save actor passed");
