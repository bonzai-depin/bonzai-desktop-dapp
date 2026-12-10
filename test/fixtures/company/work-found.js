// Standard 7 of docs/TEAM_OUTCOMES.md, "Work found from day one": once the owner connects mail or a calendar
// (read on this device, the owner's own switch), the team proposes the work it found there, each item with its
// source. It acts on none of it.
import assert from 'node:assert/strict';
import { get } from './connection.js';
import * as companies from '../../../src/main/db/repos/companies.js';
import * as issues from '../../../src/main/db/repos/issues.js';
import * as intake from '../../../src/main/db/repos/companyIntake.js';
import * as gmaoOps from '../../../src/main/db/repos/gmaoOperations.js';
import * as audit from '../../../src/main/db/repos/audit.js';
import * as workFound from '../../../src/main/db/repos/workFound.js';
import { makeCharter } from '../../../src/services/company/charter.js';
export {};

const { db } = get();
const team = (id, extra = {}) => { companies.save({ ...makeCharter({ name: id, mission: 'Maintain the clients’ air conditioning.', roles: { CEO: { companion: 'lead' }, CFO: { companion: 'finance' } } }), id, status: 'active', demoMode: false, ...extra }); return id; };
const id = team('found');
const other = team('elsewhere');
const now = Date.UTC(2026, 11, 10, 14);
const HOUR = 3_600_000;
const mail = (company, messageId, subject, sender, body, extra = {}) =>
  intake.ingest(company, { name: subject, chunks: [`Subject: ${subject}\nFrom: ${sender}\n\n${body}`], channel: 'email', sender, messageId, connectorId: 'gmail-1', receivedAt: now - HOUR, ...extra });
const counts = () => ({
  tasks: db.prepare('SELECT count(*) n FROM issues WHERE company_id=?').get(id).n,
  actions: db.prepare('SELECT count(*) n FROM company_intake_actions WHERE company_id=?').get(id).n,
  sources: db.prepare("SELECT group_concat(status) s FROM company_intake_sources WHERE company_id=?").get(id).s,
});

// A team with no mail or calendar connected finds nothing and says so.
assert.deepEqual(workFound.list(id, { now }), { items: [], read: { mails: 0, calendars: 0 } });

// The register knows the customer's address: the proposal names the customer, not the sender's mailbox.
gmaoOps.saveClient('found', { name: 'Hôtel du Parc', address: '12 rue des Palmiers, Fort-de-France', email: 'accueil@hotelduparc.example' });
const quote = mail(id, 'm-quote', 'Demande de devis climatisation', 'Accueil <accueil@hotelduparc.example>', 'Bonjour, pourriez-vous nous faire un devis pour deux splits ?');
const leak = mail(id, 'm-leak', 'Urgent', 'M. Hoarau <hoarau@example.org>', 'La clim du bureau 3 est en panne depuis ce matin, il y a une fuite.');
const invoice = mail(id, 'm-invoice', 'Votre facture F-2026-118', 'Clim Pro <factures@climpro.example>', 'Veuillez trouver ci-joint votre facture.', { attachmentNames: ['F-2026-118.pdf'] });
mail(id, 'm-news', 'Les offres de décembre', 'Froid Plus <newsletter@froidplus.example>', 'Promotions sur les devis. Se désinscrire.');
mail(id, 'm-robot', 'Facture disponible', 'no-reply@banque.example', 'Votre facture est disponible dans votre espace.');
mail(id, 'm-thanks', 'Merci', 'Mme Céleste <celeste@example.org>', 'Merci pour votre passage hier, tout fonctionne.');
mail(id, 'm-old', 'Demande de devis', 'Ancien <ancien@example.org>', 'Un devis ?', { receivedAt: now - (workFound.MAIL_DAYS + 1) * 24 * HOUR });
mail(id, 'm-archive', 'Demande de devis 2019', 'Archive <archive@example.org>', 'Un devis ?', { mode: 'historical' });
intake.ingest(id, { name: 'agenda.ics', ext: 'ics', chunks: [[
  'BEGIN:VCALENDAR', 'BEGIN:VEVENT', 'UID:visit-1', 'SUMMARY:Visite d’entretien', 'LOCATION:Hôtel du Parc\\, Fort-de-France', 'DTSTART:20261214T130000Z', 'DTEND:20261214T150000Z', 'ORGANIZER;CN=Mme Hoarau:mailto:hoarau@example.org', 'END:VEVENT',
  'BEGIN:VEVENT', 'UID:bank', 'SUMMARY:Rendez-vous banque', 'DTSTART:20261211T090000Z', 'END:VEVENT',
  'BEGIN:VEVENT', 'UID:install', 'SUMMARY:Installation chez M. Payet', 'DTSTART:20261212T120000Z', 'END:VEVENT',
  'BEGIN:VEVENT', 'UID:gone', 'SUMMARY:Visite annulée', 'STATUS:CANCELLED', 'DTSTART:20261215T090000Z', 'END:VEVENT',
  'BEGIN:VEVENT', 'UID:past', 'SUMMARY:Visite passée', 'DTSTART:20261201T090000Z', 'END:VEVENT',
  'BEGIN:VEVENT', 'UID:far', 'SUMMARY:Visite lointaine', 'DTSTART:20270301T090000Z', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n')] });
// Another team's mail is that team's: it is never proposed here.
mail(other, 'm-other', 'Demande de devis', 'Accueil <accueil@hotelduparc.example>', 'Un devis pour le siège ?');

const before = counts();
const auditBefore = audit.all(id).length;
let found = workFound.list(id, { now });
assert.deepEqual(found.read, { mails: 6, calendars: 1 }, 'the mail of the last 30 days that is not an archive, and the calendar file');
assert.deepEqual(found.items.map((p) => `${p.kind}:${p.who}`), [
  'event:', 'visit:Hôtel du Parc',
  'breakdown:M. Hoarau', 'quote:Hôtel du Parc', 'invoice:Clim Pro',
], 'coming appointments first, in time order, then mail, what stops a customer first; a newsletter, a robot, a thank-you, old mail and an archive carry no work');
// Each item with its source: the message or the event, who sent it and when.
const byKind = Object.fromEntries(found.items.map((p) => [p.kind, p]));
assert.deepEqual(byKind.quote.source, { type: 'mail', id: quote.id, title: 'Demande de devis climatisation', from: 'Accueil', at: now - HOUR });
assert.equal(byKind.breakdown.source.id, leak.id, 'the body tells the work when the subject does not');
assert.equal(byKind.invoice.source.id, invoice.id);
assert.deepEqual(byKind.visit.source, { type: 'event', id: byKind.visit.source.id, title: 'Visite d’entretien', from: 'Mme Hoarau', at: Date.UTC(2026, 11, 14, 13), file: 'agenda.ics' });
assert.equal(byKind.visit.at, Date.UTC(2026, 11, 14, 13));
assert.ok(found.items.every((p) => p.source && p.source.id && p.source.type), 'every proposal has its source');
assert.ok(!found.items.some((p) => /Visite (annulée|passée|lointaine)/.test(p.title || '')), 'a cancelled, a past and a far event are not proposed');
assert.equal(byKind.event.title, 'Installation chez M. Payet', 'an appointment that names field work is proposed');
assert.ok(!found.items.some((p) => /banque/.test(p.title || '')), 'the owner’s own diary is not the team’s work');

// It acts on none of it: reading the mail and the calendar created no task, no proposal and left every source as it was.
assert.deepEqual(counts(), before, 'reading creates nothing and changes nothing');
assert.equal(audit.all(id).length, auditBefore, 'nothing was recorded as done');
assert.equal(workFound.list(other, { now }).items.length, 1, 'the other team reads only its own mail');

// The owner decides. Set aside: not proposed again.
assert.throws(() => workFound.decide(id, { id: byKind.invoice.id, status: 'done' }), /hand this work to the team or to set it aside/);
assert.throws(() => workFound.decide(id, { id: 'mail:nothing:quote', status: 'dismissed' }), /no longer in the team's mail/);
workFound.decide(id, { id: byKind.invoice.id, status: 'dismissed', now });
found = workFound.list(id, { now });
assert.ok(!found.items.some((p) => p.id === byKind.invoice.id), 'a proposal set aside is not proposed again');
// Handed to the team: only with the task the owner's click created, and then it is not proposed again.
assert.throws(() => workFound.decide(id, { id: byKind.quote.id, status: 'handed', taskId: 'no-such-task' }), /Hand the work to the team first/);
const task = issues.create(id, { title: 'Répondre à la demande de devis de Hôtel du Parc', assigneeRole: 'CEO', createdBy: 'user' });
workFound.decide(id, { id: byKind.quote.id, status: 'handed', taskId: task.id, now });
found = workFound.list(id, { now });
assert.deepEqual(found.items.map((p) => p.kind), ['event', 'visit', 'breakdown']);
assert.deepEqual({ ...db.prepare('SELECT status, task_id FROM company_work_found WHERE company_id=? AND id=?').get(id, byKind.quote.id) }, { status: 'handed', task_id: task.id });
assert.deepEqual(audit.all(id).filter((e) => e.action.startsWith('work_found.')).map((e) => e.action), ['work_found.handed', 'work_found.dismissed'], 'each decision is the owner’s, recorded (newest first)');
assert.throws(() => workFound.decide(other, { id: byKind.breakdown.id, status: 'dismissed' }), /no longer in the team's mail/, 'one team cannot decide another team’s proposal');
// A source the owner deleted takes its proposal with it.
db.prepare('DELETE FROM company_intake_sources WHERE id=?').run(leak.id);
assert.ok(!workFound.list(id, { now }).items.some((p) => p.kind === 'breakdown'));
console.log('Work found passed');
