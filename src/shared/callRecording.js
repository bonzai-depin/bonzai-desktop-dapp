/**
 * A voicemail or a call recording that arrives as a file: in the mailbox, or dropped into the
 * intake. It cannot be read like a document, and this application carries no speech recognition:
 * nothing here turns sound into text. So a recording waits for a person to listen to it. What that
 * person writes down then goes through the ordinary intake, as an email would, and ends as
 * proposals the owner reads. The recording stays with it as the original.
 *
 * A file is a recording by its extension only. Containers that also carry video (mp4, webm, 3gp)
 * are left out: they are not guessed.
 */
export const RECORDING_TYPES = Object.freeze({ mp3: "audio/mpeg", wav: "audio/wav", m4a: "audio/mp4", aac: "audio/aac", ogg: "audio/ogg", oga: "audio/ogg", opus: "audio/ogg", flac: "audio/flac", amr: "audio/amr", wma: "audio/x-ms-wma" });
export const HEARD_LIMITS = Object.freeze({ min: 10, max: 20000, name: 120 });

export const recordingExt = (name) => { const m = /\.([a-z0-9]{2,5})$/i.exec(String(name ?? "").trim()); return m ? m[1].toLowerCase() : ""; };
export const isRecording = (name) => Object.hasOwn(RECORDING_TYPES, recordingExt(name));
export const recordingType = (ext) => RECORDING_TYPES[String(ext ?? "").toLowerCase()] || "";

/**
 * The text a heard recording is analysed from: who it came from as the mailbox knows it, who
 * listened, and that person's own words. Nothing is added to what they wrote.
 * @returns the text, or throws when there is nothing usable to analyse
 */
export function heardText({ text, heardBy, sender, name } = {}) {
  const said = String(text ?? "").normalize("NFKC").replace(/\r\n?/g, "\n").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim().slice(0, HEARD_LIMITS.max);
  const who = String(heardBy ?? "").normalize("NFKC").replace(/\s+/g, " ").trim().slice(0, HEARD_LIMITS.name);
  if (!who) throw new Error("Say who listened to the recording.");
  if (said.length < HEARD_LIMITS.min) throw new Error("Write what the recording says.");
  return [`Voice message: ${String(name ?? "").slice(0, 250)}`, sender ? `From: ${String(sender).slice(0, 300)}` : "", `Written down by: ${who}`, "", said].filter((l, i) => l || i === 3).join("\n");
}
