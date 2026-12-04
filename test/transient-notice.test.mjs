import test from "node:test";
import assert from "node:assert/strict";
import { ref } from "vue";
import { useTransientNotice, NOTICE_SECONDS } from "../src/services/company/transientNotice.js";

test("a confirmation answers one action: it leaves with the view, and by itself after a few seconds", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const notice = ref(""), error = ref(false), view = ref("interventions");
  const stop = useTransientNotice(notice, error, view);

  // Saved a slot in a work order, then opened Settings: "Enregistré dans le dossier." must not be
  // read there as the result of something Settings never did.
  notice.value = "Enregistré dans le dossier.";
  view.value = "settings";
  assert.equal(notice.value, "");

  // Staying on the view, it goes by itself.
  notice.value = "Enregistré dans le dossier.";
  t.mock.timers.tick(NOTICE_SECONDS * 1000 - 1);
  assert.equal(notice.value, "Enregistré dans le dossier.");
  t.mock.timers.tick(1);
  assert.equal(notice.value, "");

  // A newer confirmation is not cut short by the older one's delay.
  notice.value = "Lien copié.";
  t.mock.timers.tick(4000);
  notice.value = "Fichier exporté.";
  t.mock.timers.tick(4000);
  assert.equal(notice.value, "Fichier exporté.");

  // An error still has to be read: it waits to be dismissed, but does not follow to another view.
  error.value = true;
  notice.value = "L’opération a échoué.";
  t.mock.timers.tick(60000);
  assert.equal(notice.value, "L’opération a échoué.");
  view.value = "today";
  assert.deepEqual([notice.value, error.value], ["", false]);
  stop();
});
