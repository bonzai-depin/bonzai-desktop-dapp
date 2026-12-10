import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { runFixture } from "./helpers/company-fixture.mjs";
import { icsEvents } from "../src/shared/icsEvents.js";
import { findWork, roleFor, WORK_KINDS } from "../src/shared/workFound.js";
import { companyScreenMessages } from "../src/i18n/screen-company.js";

// Standard 7 of docs/TEAM_OUTCOMES.md, "Work found from day one": once the owner connects mail or a calendar (read
// on this device, the owner's own switch), the team proposes the work it found there, each item with its source.
// It acts on none of it.
test("the team proposes the work found in its own mail and calendar, each with its source, and does none of it", () =>
  runFixture("test/fixtures/company/work-found.js", /Work found passed/));

const NOW = Date.UTC(2026, 11, 10, 14);
const HOUR = 3_600_000;
const mail = (id, subject, sender, text = "", extra = {}) => ({ id, subject, sender, text, at: NOW - HOUR, attachments: [], ...extra });

test("a calendar file is read on this device: folded lines, escapes, all-day events and who attends", () => {
  const [visit, holiday, cancelled] = icsEvents([
    "BEGIN:VCALENDAR", "BEGIN:VEVENT", "UID:a1", "SUMMARY:Visite d’entretien\\, Hôtel du Parc", "DTSTART:20261214T130000Z", "DTEND:20261214T140000Z",
    "LOCATION:Hôtel du Parc\\, Fort-de-", " France", "ATTENDEE;CN=Mme Hoarau;ROLE=REQ-PARTICIPANT:mailto:hoarau@example.org", "END:VEVENT",
    "BEGIN:VEVENT", "SUMMARY:Jour férié", "DTSTART;VALUE=DATE:20261225", "END:VEVENT",
    "BEGIN:VEVENT", "SUMMARY:Visite", "STATUS:CANCELLED", "DTSTART;TZID=UTC:20261215T090000", "END:VEVENT", "END:VCALENDAR"].join("\r\n"));
  assert.deepEqual(visit, { attendees: ["Mme Hoarau"], uid: "a1", summary: "Visite d’entretien, Hôtel du Parc", start: Date.UTC(2026, 11, 14, 13), end: Date.UTC(2026, 11, 14, 14), location: "Hôtel du Parc, Fort-de-France" });
  assert.equal(holiday.start, Date.UTC(2026, 11, 25, 12), "a day without a time is that day");
  assert.deepEqual([cancelled.status, cancelled.start], ["CANCELLED", Date.UTC(2026, 11, 15, 9)]);
  assert.deepEqual(icsEvents("not a calendar"), []);
  assert.deepEqual(icsEvents("BEGIN:VEVENT\nSUMMARY:No start\nEND:VEVENT"), [], "an event with no time is not one");
});

test("the work a message asks for is read from its words, in the owner's languages, and mail with no work is left alone", () => {
  const found = findWork({ now: NOW, mails: [
    mail("fr", "Demande de devis", "Hôtel <accueil@hotel.example>"),
    mail("en", "Quick question", "Ann <ann@shop.example>", "Our unit is not working since Monday."),
    mail("es", "Reclamación", "Luis <luis@tienda.example>"),
    mail("remind", "Relance de paiement facture 118", "Compta <compta@client.example>"),
    mail("bill", "Invoice 42", "Supplier <billing@supplier.example>", "Please find it attached."),
    mail("bill-none", "Facture disponible en ligne", "Opérateur <service@operateur.example>", "Consultez votre espace client."),
    mail("rdv", "Rendez-vous la semaine prochaine ?", "Marc <marc@client.example>"),
    mail("robot", "Devis", "no-reply@platform.example"),
    mail("list", "Devis du mois", "Promo <promo@shop.example>", "Offres. Unsubscribe here."),
    mail("own", "Devis", "Moi <contact@team.example>"),
    mail("none", "Merci !", "Céline <celine@example.org>", "Tout fonctionne."),
  ], own: ["contact@team.example"] });
  assert.deepEqual(Object.fromEntries(found.map((p) => [p.source.id, p.kind])),
    { en: "breakdown", es: "complaint", remind: "reminder", fr: "quote", rdv: "meeting", bill: "invoice" },
    "an invoice only with the document; no robot, list, own address or thank-you");
  assert.equal(findWork({ now: NOW, mails: [mail("s", "Facture et devis", "a <a@b.example>", "", { attachments: ["f.pdf"] })] })[0].kind, "invoice", "the subject decides first");
  assert.equal(findWork({ now: NOW, mails: [mail("b", "Bonjour", "a <a@b.example>", "Pourriez-vous nous envoyer un devis ?")] })[0].kind, "quote", "the body, when the subject says nothing");
  assert.ok(found.every((p) => p.source.type === "mail" && p.source.id && p.source.from && p.source.at === NOW - HOUR), "every proposal names its message, its sender and when it came");
});

test("a proposal names the customer the register knows, and an appointment is proposed only when it is the team's work", () => {
  const people = [{ name: "Hôtel du Parc", emails: ["accueil@hotelduparc.example"], key: "hotel du parc" }];
  const [byMail] = findWork({ now: NOW, people, mails: [mail("m", "Devis", "Réception <ACCUEIL@hotelduparc.example>")] });
  assert.equal(byMail.who, "Hôtel du Parc", "known by its address, whatever the capitals");
  const ics = (lines) => ({ id: "cal", text: ["BEGIN:VCALENDAR", ...lines.flatMap((l) => ["BEGIN:VEVENT", ...l, "END:VEVENT"]), "END:VCALENDAR"].join("\n") });
  const events = findWork({ now: NOW, people, calendars: [ics([
    ["UID:1", "SUMMARY:Point annuel", "LOCATION:Hotel du Parc", "DTSTART:20261215T130000Z"],
    ["UID:2", "SUMMARY:Installation chez M. Payet", "DTSTART:20261212T130000Z"],
    ["UID:3", "SUMMARY:Dentiste", "DTSTART:20261211T130000Z"],
    ["UID:4", "SUMMARY:Visite", "DTSTART:20261209T130000Z"],
    ["UID:5", "SUMMARY:Visite", "DTSTART:20270115T130000Z"],
  ])] });
  assert.deepEqual(events.map((p) => [p.kind, p.who, p.title]), [["event", "", "Installation chez M. Payet"], ["visit", "Hôtel du Parc", "Point annuel"]],
    "soonest first; the owner's own diary, a past event and one beyond two weeks are not proposed");
  assert.deepEqual(events[1].source, { type: "event", id: "cal", title: "Point annuel", from: "", at: Date.UTC(2026, 11, 15, 13) });
});

test("reading proposes and changes nothing it was given", () => {
  const input = { now: NOW, mails: [mail("m", "Devis", "a <a@b.example>")], calendars: [], people: [] };
  const before = JSON.stringify(input);
  findWork(input);
  assert.equal(JSON.stringify(input), before);
});

test("found work goes to the role that does it, among the team's own roles", () => {
  assert.equal(roleFor("invoice", ["CEO", "CFO"]), "CFO");
  assert.equal(roleFor("breakdown", ["CEO", "MaintenancePlanner", "FieldTech"]), "MaintenancePlanner");
  assert.equal(roleFor("quote", ["Packer"]), "Packer", "a team without the role gives it to its first role");
  assert.equal(roleFor("visit", []), "CEO");
  assert.deepEqual(WORK_KINDS, ["quote", "breakdown", "complaint", "invoice", "reminder", "meeting", "visit", "event"]);
});

test("the team only reads: the view hands work over on the owner's click, and the migration only adds a table", () => {
  const view = fs.readFileSync("src/components/company/CompanyWorkFound.vue", "utf8");
  assert.equal(view.match(/props\.createTask\(/g)?.length, 1, "one place creates a task");
  assert.match(view, /const hand = \(p\) => run\(p, async \(\) => \{[\s\S]*props\.createTask\(/, "and it is the owner's hand-over");
  for (const brief of ["CompanyBrief.vue", "CompanyMaintenanceBrief.vue"])
    assert.match(fs.readFileSync(`src/components/company/${brief}`, "utf8"), /<CompanyWorkFound :company-id="companyId" :roles="roles" :create-task="createTask"/, `${brief} shows the work found`);
  assert.match(fs.readFileSync("src/components/company/CompanyDashboard.vue", "utf8"), /if \(target\?\.intake\) return openCompanyIntake\(target\.intake\);/, "a source opens in the team's intake");
  const ipc = fs.readFileSync("src/main/ipc/db.js", "utf8");
  assert.match(ipc, /workFound: \(id\) => workFound\.list\(id\)/);
  assert.match(ipc, /"registerGuarded", "workFound"\]\.includes\(method\)/, "reading announces no change");
  const mailIntake = fs.readFileSync("src/services/company/mailIntake.js", "utf8");
  assert.match(mailIntake, /receivedAt: Number\(m\.internalDate\) \|\| 0/);
  assert.match(mailIntake, /receivedAt: Date\.parse\(m\.receivedDateTime \|\| ""\) \|\| 0/);
  assert.match(fs.readFileSync("src/services/company/gmao.js", "utf8"), /\/\\\.\(csv\|txt\|md\|ics\)\$\/i/, "a calendar file is read as text");
  const migration = fs.readFileSync("src/main/db/migrations/0049_company_work_found.sql", "utf8").replace(/--[^\n]*/g, "");
  const statements = migration.split(";").map((x) => x.trim()).filter(Boolean);
  assert.deepEqual(statements.map((x) => x.split("(")[0].trim()), ["CREATE TABLE company_work_found"], "additive only: one new table, no change to a row an existing database holds");
});

test("the work found reads in every language", () => {
  const keys = Object.keys(companyScreenMessages.en.companyScreen).filter((k) => k.startsWith("found"));
  assert.equal(keys.length, 29);
  for (const locale of ["zh", "ko", "ja", "es", "fr", "ru"]) for (const key of keys) {
    const en = companyScreenMessages.en.companyScreen[key], said = companyScreenMessages[locale].companyScreen[key];
    assert.ok(said, `${locale}.${key}`);
    assert.deepEqual([...said.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort(), [...en.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort(), `${locale}.${key} keeps its values`);
    if (!(locale === "fr" && ["foundKindEvent"].includes(key))) assert.notEqual(said, en, `${locale}.${key}`);
  }
});
