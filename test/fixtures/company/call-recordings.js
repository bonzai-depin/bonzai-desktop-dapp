import assert from "node:assert/strict";
import { get } from "./connection.js";
import * as companies from "../../../src/main/db/repos/companies.js";
import * as intake from "../../../src/main/db/repos/companyIntake.js";
import * as blobs from "../../../src/main/db/blobs.js";
import { brief } from "../../../src/main/db/repos/gmaoBrief.js";
import { makeCharter } from "../../../src/services/company/charter.js";

// A client who phones about a breakdown and reaches the voicemail must not be lost in a list of
// "unreadable documents". The recording waits, visibly, for a person to listen to it; what that
// person writes down is then analysed like any message. Nothing here pretends to have heard it.
const { db } = get();
const id = "calls", now = Date.now();
companies.save({ ...makeCharter({ name: "Atelier Froid", mission: "Maintain client sites" }), id, name: "Atelier Froid", status: "active", roles: { CEO: { companion: "a" } } });
const sound = (seed) => blobs.write(Buffer.from(`ID3-fixture-${seed}`), "mp3", { mimeType: "audio/mpeg", source: "company_intake", sourceId: id });
const row = (s) => db.prepare("SELECT status, error, cursor, data FROM company_intake_sources WHERE id=?").get(s.id);
const line = (code) => Object.values(brief(id, { now: Date.now() }).sections).flat().find((l) => l.code === code);

// The email that carried it is read as usual; the recording itself waits to be heard.
const mail = intake.ingest(id, { name: "Nouveau message vocal", chunks: ["Subject: Nouveau message vocal\nFrom: standard@telephonie.example\n\nVous avez reçu un message vocal."], channel: "email", sender: "standard@telephonie.example", messageId: "m1", connectorId: null, attachmentNames: ["message.mp3"] });
const call = intake.ingest(id, { name: "message.mp3", blobId: sound(1).id, ext: "mp3", chunks: [""], recording: true, channel: "email", sender: "standard@telephonie.example", messageId: "m1", parentId: mail.id });
assert.deepEqual([call.status, call.error, call.metadata.recording, call.metadata.parentId], ["review", null, { state: "to_hear" }, mail.id]);
// It is not offered to the team's analysis: there is nothing to read in it.
assert.equal(intake.claim(id)?.id === call.id, false);
assert.equal(row(call).status, "review");
// The brief carries it with the decisions, and not as a document that failed.
assert.deepEqual([line("recordings_to_hear").count, line("recordings_to_hear").refs[0].label], [1, "message.mp3"]);
assert.equal(line("documents_unread"), undefined);

// Only a saved sound file is a recording: text cannot claim to be one, nor can another file type.
assert.throws(() => intake.ingest(id, { name: "x.mp3", chunks: ["hello"], recording: true }), /saved sound file/);
assert.throws(() => intake.ingest(id, { name: "x.pdf", blobId: sound(2).id, ext: "pdf", chunks: [""], recording: true }), /saved sound file/);

// Listening is a person's act: it needs their name and their words.
assert.throws(() => intake.hearRecording(id, { id: call.id, text: "Fuite sur le groupe froid du site nord." }), /who listened/);
assert.throws(() => intake.hearRecording(id, { id: call.id, heardBy: "L. Bernard", text: "ok" }), /what the recording says/);
assert.throws(() => intake.hearRecording(id, { id: mail.id, heardBy: "L. Bernard", text: "Fuite sur le groupe froid." }), /not a recording/);
assert.equal(row(call).status, "review");

// What they wrote is queued for the ordinary analysis, in their words, with the recording kept.
const heard = intake.hearRecording(id, { id: call.id, heardBy: " L.  Bernard ", text: "Mme Durand, site nord.\n\n\n\nFuite sur le groupe froid, eau au sol.   Rappeler au 01 00 00 00 00." });
assert.deepEqual([heard.status, heard.blobId, heard.ext, heard.metadata.recording.state, heard.metadata.recording.heardBy, heard.metadata.recording.method], ["queued", call.blobId, "mp3", "written", "L. Bernard", "person"]);
assert.equal(heard.text, "Voice message: message.mp3\nFrom: standard@telephonie.example\nWritten down by: L. Bernard\n\nMme Durand, site nord.\n\nFuite sur le groupe froid, eau au sol. Rappeler au 01 00 00 00 00.");
assert.equal(line("recordings_to_hear"), undefined);
// It is now an ordinary source: the team's analysis takes it, and nothing was created by listening.
assert.equal(db.prepare("SELECT count(*) n FROM company_intake_actions WHERE company_id=? AND source_id=?").get(id, call.id).n, 0);
assert.equal(db.prepare("SELECT count(*) n FROM gmao_work_orders WHERE company_id=?").get(id).n, 0);
assert.throws(() => intake.hearRecording(id, { id: call.id, heardBy: "L. Bernard", text: "Une seconde écoute du même message." }), /already listened/);
// Who listened is on the trail.
assert.deepEqual(db.prepare("SELECT status, note FROM audit_entries WHERE company_id=? AND action='intake.process' AND status IN ('to_hear','heard') ORDER BY ts, rowid").all(id).map((e) => [e.status, e.note]), [["to_hear", "message.mp3"], ["heard", "message.mp3"]]);

// A wrong number is closed with the name of whoever listened, and leaves the brief.
const wrong = intake.ingest(id, { name: "appel.wav", blobId: blobs.write(Buffer.from("RIFF-fixture"), "wav", {}).id, ext: "wav", chunks: [""], recording: true });
assert.equal(line("recordings_to_hear").count, 1);
assert.throws(() => intake.hearRecording(id, { id: wrong.id, nothing: true }), /who listened/);
const closed = intake.hearRecording(id, { id: wrong.id, nothing: true, heardBy: "L. Bernard" });
assert.deepEqual([closed.status, closed.metadata.recording.state, closed.metadata.recording.heardBy], ["completed", "nothing", "L. Bernard"]);
assert.equal(line("recordings_to_hear"), undefined);
// Another team cannot hear it.
companies.save({ ...makeCharter({ name: "Autre", mission: "x" }), id: "other-calls", name: "Autre", status: "active", roles: { CEO: { companion: "a" } } });
assert.throws(() => intake.hearRecording("other-calls", { id: call.id, heardBy: "X", text: "Tentative depuis une autre équipe." }), /not found in this team/);
console.log("Call recordings passed");
