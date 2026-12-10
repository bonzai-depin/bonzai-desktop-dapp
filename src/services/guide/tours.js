/**
 * The guided tours of the app's views outside the teams, one per view of scripts/guide/views.mjs
 * once that view is swept (the team tours stay in src/services/company/guide/tours/).
 *
 * A tour is three to six steps: what the screen is for, as the outcome it serves; the first thing to
 * do; where the result appears; what waits for the owner. A step's `target` is a `data-tour`
 * attribute in the view's own files, and a step whose element is not on the page is skipped by
 * design. Every word comes from src/i18n/guide.js: the tour's title is `guideTours.<id>.title`, its
 * intro `guideTours.<id>.intro` (what the card says when none of its steps is on the page), a step's
 * are `guideTours.<id>.<key>Title` and `guideTours.<id>.<key>Text`. test/guide.test.mjs checks
 * the count of steps, that every anchor resolves inside its view, and the seven languages.
 */
export const APP_TOURS = Object.freeze({
  // App.vue, ApplicationActivityBar.vue and GuideControl.vue. Offered first; the tour of every view
  // that has none of its own yet.
  shell: {
    steps: [
      { target: "shell-nav", key: "purpose" },
      { target: "shell-model", key: "model" },
      { target: "shell-activity", key: "activity" },
      // Only while something failed or waits for a decision.
      { target: "shell-attention", key: "attention" },
      // Only before a wallet or an email is connected.
      { target: "shell-connect", key: "connect" },
      { target: "shell-guide", key: "replay" },
    ],
  },
  // GenerativeText.vue and src/components/chat/.
  chat: {
    steps: [
      { target: "chat-purpose", key: "purpose" },
      // The sidebar names the model in use; the chat itself does not.
      { target: "shell-model", key: "model" },
      { target: "chat-composer", key: "composer" },
      { target: "chat-params", key: "params" },
      // Only while the history rail is open, on a window wide enough to show it.
      { target: "chat-history", key: "history" },
      { target: "chat-files", key: "files" },
    ],
  },
  // GenerativeImage.vue and generative/GenerativeWorkspace.vue.
  image: {
    steps: [
      { target: "image-modes", key: "purpose" },
      { target: "image-resolution", key: "resolution" },
      { target: "image-prompt", key: "prompt" },
      { target: "image-history", key: "history" },
    ],
  },
  // GenerativeAudio.vue. The prompt step shows in Text to Speech and Voice Clone; Music shows its lyrics, its sound
  // and its generate bar as three steps, each short enough to be lit whole beside the card in a 900-pixel window.
  audio: {
    steps: [
      { target: "audio-modes", key: "purpose" },
      { target: "audio-prompt", key: "prompt" },
      { target: "audio-lyrics", key: "lyrics" },
      { target: "audio-sound", key: "sound" },
      { target: "audio-generate", key: "generate" },
      { target: "audio-history", key: "history" },
    ],
  },
  // GenerativeVideo.vue. The image step shows when the clip starts from an image.
  video: {
    steps: [
      { target: "video-settings", key: "settings" },
      { target: "video-image", key: "image" },
      { target: "video-prompt", key: "prompt" },
      { target: "video-history", key: "history" },
    ],
  },
  // SmartAgent.vue. Create Agent shows its models while any is missing, the creator and the launch step; My Agents
  // shows its refresh and its agents.
  agent: {
    steps: [
      { target: "agent-modes", key: "modes" },
      { target: "agent-create-models", key: "models" },
      { target: "agent-create", key: "create" },
      { target: "agent-create-launch", key: "launch" },
      { target: "agent-mine-refresh", key: "refresh" },
      { target: "agent-mine", key: "mine" },
    ],
  },
});

/** The tour of each view of the sidebar (App.vue's modes); a view with none shows the shell's. */
// Keyed by App.vue's modes: the Audio view is the "music" mode.
export const VIEW_TOURS = Object.freeze({ chat: "chat", image: "image", music: "audio", video: "video", agent: "agent" });

/** The tour the "Guided tour" control starts on a view. */
export function tourForView(mode) {
  const id = VIEW_TOURS[mode];
  return id && APP_TOURS[id] ? id : "shell";
}

/** The record of an app tour in the tour memory, apart from the team tours. */
export const memoryId = (id) => `app:${id}`;

/**
 * The tour an invitation offers where the view's tour is `id`: the app's own comes first, so a person
 * learns their way around before any one screen. Once it was seen, declined or put off, the view's.
 * `stateOf(memoryId)` is the tour memory's ("seen", "later", "dismissed" or "").
 */
export function invitationFor(id, stateOf) {
  if (!id || id === "shell") return id;
  return stateOf(memoryId("shell")) ? id : "shell";
}

const keyOf = (id, step, part) => `guideTours.${id}.${step.key}${part}`;

/** Every catalog key a tour reads. */
export function tourKeys(id, tour = APP_TOURS[id]) {
  if (!tour) return [];
  return [`guideTours.${id}.title`, `guideTours.${id}.intro`, ...tour.steps.flatMap((step) => [keyOf(id, step, "Title"), keyOf(id, step, "Text")])];
}

/** The tour as the engine draws it (src/services/guide/tour.js), read in the current language. */
export function appTour(id, t) {
  const tour = APP_TOURS[id];
  if (!tour) return null;
  return { id, title: t(`guideTours.${id}.title`), intro: t(`guideTours.${id}.intro`), steps: tour.steps.map((step) => ({ target: step.target, title: t(keyOf(id, step, "Title")), text: t(keyOf(id, step, "Text")), click: Boolean(step.click) })) };
}

/** The tour card's buttons and count. */
export function tourLabels(t) {
  return Object.fromEntries(["previous", "next", "done", "close", "step", "stepOnly", "click"].map((name) => [name, t(`guide.${name}`)]));
}
