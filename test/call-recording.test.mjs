import test from "node:test";
import assert from "node:assert/strict";
import { isRecording, recordingType, heardText, HEARD_LIMITS } from "../src/shared/callRecording.js";
import { importIntakeFile } from "../src/services/company/intakeFiles.js";

test("a sound file is a recording by its extension; containers that may hold video are not guessed", () => {
  for (const name of ["message.mp3", "Appel du 12.WAV", "vm_0102.m4a", "a.opus", "a.amr"]) assert.equal(isRecording(name), true, name);
  for (const name of ["rapport.pdf", "clip.mp4", "clip.webm", "mp3", "notes.mp3.txt", "", null]) assert.equal(isRecording(name), false, String(name));
  assert.deepEqual([recordingType("MP3"), recordingType("wav"), recordingType("pdf")], ["audio/mpeg", "audio/wav", ""]);
});

test("what is analysed from a recording is the listener's own words, with their name", () => {
  const text = heardText({ text: "  Fuite au sous-sol,\r\nrappeler Mme Durand.  ", heardBy: "L. Bernard", sender: "standard@telephonie.example", name: "message.mp3" });
  assert.equal(text, "Voice message: message.mp3\nFrom: standard@telephonie.example\nWritten down by: L. Bernard\n\nFuite au sous-sol,\nrappeler Mme Durand.");
  assert.equal(heardText({ text: "Fuite au sous-sol.", heardBy: "L. Bernard", name: "a.wav" }), "Voice message: a.wav\nWritten down by: L. Bernard\n\nFuite au sous-sol.");
  assert.throws(() => heardText({ text: "Fuite au sous-sol.", heardBy: " " }), /who listened/);
  assert.throws(() => heardText({ text: "ok", heardBy: "L. Bernard" }), /what the recording says/);
  assert.ok(heardText({ text: "x".repeat(HEARD_LIMITS.max + 500), heardBy: "L" }).length < HEARD_LIMITS.max + 200);
});

test("a voicemail attached to an email is kept to be heard instead of failing as an unreadable document", async () => {
  // Business reason: an audio attachment used to be sent to the document reader, fail three times
  // and end as "No readable text. Enable local OCR": the call behind it was never seen.
  const written = [], ingested = [];
  globalThis.window = { electronAPI: { db: {
    blobs: { write: async (_b64, ext, meta) => { written.push({ ext, name: meta.originalName }); return { id: "b".repeat(64) }; } },
    companyIntake: { ingest: async (_company, input) => { ingested.push(input); return { id: "s1" }; } },
  } } };
  try {
    await importIntakeFile("team", new File([new Uint8Array([73, 68, 51])], "Message vocal.MP3", { type: "audio/mpeg" }), { channel: "email", parentId: "mail-1" });
    await importIntakeFile("team", new File(["bon de commande"], "commande.pdf", { type: "application/pdf" }), { channel: "email", parentId: "mail-1" });
  } finally { delete globalThis.window; }
  assert.deepEqual(written, [{ ext: "mp3", name: "Message vocal.MP3" }, { ext: "pdf", name: "commande.pdf" }]);
  assert.deepEqual([ingested[0].recording, ingested[0].needsExtraction, ingested[0].ext, ingested[0].parentId], [true, undefined, "mp3", "mail-1"]);
  assert.deepEqual([ingested[1].recording, ingested[1].needsExtraction], [undefined, true]);
});
