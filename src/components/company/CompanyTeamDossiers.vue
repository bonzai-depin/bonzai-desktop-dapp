<template>
  <section v-if="visible" class="team-dossiers" data-i18n-skip>
    <p v-if="error" role="alert" class="team-dossiers-error">{{ error }}</p>

    <!-- Sending: one work order handed to the team that quotes or invoices. -->
    <div v-if="workOrder" class="team-dossiers-send">
      <template v-if="targets.length">
        <label>
          <span>{{ t("Hand over to", "Transmettre à") }}</span>
          <select v-model="targetId" :aria-label="t('Receiving team', 'Équipe destinataire')">
            <option value="">{{ t("Choose a team", "Choisir une équipe") }}</option>
            <option v-for="team in targets" :key="team.id" :value="team.id">{{ team.name }}</option>
          </select>
        </label>
        <button class="bz-btn bz-btn--ghost" :disabled="busy || !targetId || sent('quote')" @click="send('quote')">
          {{ sent("quote") ? t("Quote requested", "Devis demandé") : t("Request a quote", "Demander un devis") }}
        </button>
        <button class="bz-btn bz-btn--ghost" :disabled="busy || !targetId || sent('invoice')" @click="send('invoice')">
          {{ sent("invoice") ? t("Invoicing requested", "Facturation demandée") : t("Request invoicing", "Demander la facturation") }}
        </button>
      </template>
      <ul v-if="mine.length" class="team-dossiers-trail">
        <li v-for="d in mine" :key="d.conversationId">
          <strong>{{ purposeLabel(d.purpose) }} · {{ d.team }}</strong>
          <span>{{ d.outcome ? outcomeLabel(d.outcome) : t("Waiting for the team to take it", "En attente de prise en charge") }}</span>
        </li>
      </ul>
    </div>

    <!-- Receiving: dossiers other teams asked this team to quote or invoice. -->
    <template v-else>
      <article v-for="d in incoming" :key="d.conversationId" class="team-dossiers-card">
        <header>
          <h3>{{ d.subject }}</h3>
          <span class="team-dossiers-tag">{{ d.team }}</span>
        </header>
        <template v-if="details[d.conversationId]">
          <dl>
            <div v-for="row in summary(details[d.conversationId].dossier)" :key="row[0]">
              <dt>{{ row[0] }}</dt>
              <dd>{{ row[1] }}</dd>
            </div>
          </dl>
          <p class="team-dossiers-note">
            {{ t("Declared figures come from a register: check them against the documents before issuing anything.", "Les éléments déclarés viennent d’un registre : vérifiez-les sur les pièces avant toute émission.") }}
          </p>
        </template>
        <div class="team-dossiers-buttons">
          <button v-if="!details[d.conversationId]" class="bz-btn bz-btn--ghost" :disabled="busy" @click="open(d)">{{ t("Read the dossier", "Lire le dossier") }}</button>
          <button class="bz-btn bz-btn--primary" :disabled="busy" @click="accept(d)">
            {{ d.purpose === "invoice" ? t("Create the draft invoice", "Créer le brouillon de facture") : t("Open the customer case", "Ouvrir le dossier client") }}
          </button>
        </div>
      </article>
    </template>
  </section>
</template>

<script setup>
import "./company-design.css";
import { ref, computed, onMounted, onUnmounted, watch } from "vue";
import { i18n } from "../../i18n/index.js";
import { operationText, operationError } from "../../i18n/operations.js";
import {
  listTeamDossiers,
  readTeamDossier,
  requestTeamDossier,
  acceptTeamDossier,
  teamDirectory,
  onTeamMessages,
} from "../../services/company/teamCommunication.js";

const props = defineProps({
  companyId: { type: String, required: true },
  // When set, the component hands this work order over instead of listing received dossiers.
  workOrder: { type: Object, default: null },
});
const emit = defineEmits(["accepted"]);
const t = (en, fr) => (i18n.state.locale.startsWith("fr") ? fr : operationText(en, i18n.state.locale));
const dossiers = ref([]),
  teams = ref([]),
  details = ref({}),
  targetId = ref(""),
  busy = ref(false),
  error = ref("");
const incoming = computed(() => dossiers.value.filter((d) => d.direction === "incoming" && !d.accepted));
const mine = computed(() =>
  dossiers.value.filter((d) => d.direction === "outgoing" && d.workOrderId === props.workOrder?.id),
);
const targets = computed(() => teams.value.filter((team) => team.roles.length));
const visible = computed(() =>
  props.workOrder ? targets.value.length > 0 || mine.value.length > 0 : incoming.value.length > 0 || !!error.value,
);
const sent = (purpose) => mine.value.some((d) => d.purpose === purpose && d.team === targets.value.find((x) => x.id === targetId.value)?.name);
const purposeLabel = (purpose) => (purpose === "invoice" ? t("Invoicing", "Facturation") : t("Quote", "Devis"));
const OUTCOMES = {
  accepted_by_team: ["Taken by the team", "Pris en charge"],
  quote_prepared: ["Quote prepared", "Devis préparé"],
  quote_accepted: ["Quote accepted by the customer", "Devis accepté par le client"],
  quote_lost: ["Quote declined", "Devis refusé"],
  invoice_draft: ["Draft invoice", "Brouillon de facture"],
  invoice_validated: ["Invoice validated", "Facture validée"],
  invoice_submitted: ["Invoice sent", "Facture transmise"],
  invoice_accepted: ["Invoice accepted", "Facture acceptée"],
  invoice_rejected: ["Invoice rejected", "Facture rejetée"],
  invoice_paid: ["Invoice paid", "Facture réglée"],
};
const money = (centsValue) =>
  new Intl.NumberFormat(i18n.state.locale, { style: "currency", currency: "EUR" }).format(centsValue / 100);
const outcomeLabel = (o) =>
  [t(...(OUTCOMES[o.status] || [o.status, o.status])), o.amountCents != null ? money(o.amountCents) : "", new Date(o.at).toLocaleDateString(i18n.state.locale)]
    .filter(Boolean)
    .join(" · ");
function summary(d) {
  const declared = (value) => (value ? `${value} (${t("declared", "déclaré")})` : "");
  return [
    [t("Customer", "Client"), d.client?.name],
    [t("Site", "Site"), [d.site?.name, d.location].filter(Boolean).join(" — ")],
    [t("Customer order no.", "N° de commande client"), d.clientOrderNumber || d.workOrderNumber],
    [t("Work", "Travaux"), d.declared.work?.[0] || d.description],
    [t("Visits", "Passages"), d.declared.visitedOn?.join(", ")],
    [t("Quote", "Devis"), declared(d.declared.quoteNumber)],
    [t("Purchase order", "Bon de commande"), d.recorded.purchaseOrder || declared(d.declared.purchaseOrder)],
    [t("Service acceptance", "Service fait"), d.recorded.serviceAcceptance || declared(d.declared.serviceAcceptance)],
    [t("Amount excl. tax", "Montant HT"), d.declared.amountExclTaxCents != null ? declared(money(d.declared.amountExclTaxCents)) : ""],
  ].filter((row) => row[1]);
}
async function load() {
  try {
    [dossiers.value, teams.value] = await Promise.all([
      listTeamDossiers(props.companyId),
      props.workOrder ? teamDirectory(props.companyId) : Promise.resolve([]),
    ]);
  } catch (e) {
    error.value = operationError(e, i18n.state.locale);
  }
}
async function act(fn) {
  if (busy.value) return;
  busy.value = true;
  error.value = "";
  try {
    await fn();
    await load();
  } catch (e) {
    error.value = operationError(e, i18n.state.locale);
  } finally {
    busy.value = false;
  }
}
const open = (d) =>
  act(async () => {
    details.value = { ...details.value, [d.conversationId]: await readTeamDossier(props.companyId, d.conversationId) };
  });
const accept = (d) =>
  act(async () => {
    emit("accepted", await acceptTeamDossier(props.companyId, { conversationId: d.conversationId, confirmed: true }));
  });
const send = (purpose) =>
  act(() => requestTeamDossier(props.companyId, { workOrderId: props.workOrder.id, purpose, targetTeamId: targetId.value }));
let off;
onMounted(() => {
  load();
  off = onTeamMessages(load);
});
onUnmounted(() => off?.());
watch(() => [props.companyId, props.workOrder?.id], load);
</script>

<style scoped>
.team-dossiers {
  display: grid;
  gap: var(--bz-space-3, 12px);
  margin-block: var(--bz-space-3, 12px);
}
.team-dossiers-error {
  color: var(--bz-danger, var(--bz-fg));
  margin: 0;
}
.team-dossiers-send {
  display: flex;
  flex-wrap: wrap;
  align-items: end;
  gap: var(--bz-space-2, 8px);
}
.team-dossiers-send label {
  display: grid;
  gap: 4px;
  font-size: var(--bz-size-caption);
  color: var(--bz-fg-mid);
  min-width: min(100%, 220px);
}
.team-dossiers-trail {
  flex-basis: 100%;
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 4px;
}
.team-dossiers-trail li {
  display: flex;
  flex-wrap: wrap;
  gap: var(--bz-space-2, 8px);
  color: var(--bz-fg-mid);
}
.team-dossiers-trail strong {
  color: var(--bz-fg);
}
.team-dossiers-card {
  border: 1px solid var(--bz-border);
  border-radius: var(--bz-radius-md, 12px);
  padding: var(--bz-space-4, 16px);
  background: var(--bz-surface, transparent);
  display: grid;
  gap: var(--bz-space-3, 12px);
}
.team-dossiers-card header {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: var(--bz-space-2, 8px);
  align-items: baseline;
}
.team-dossiers-card h3 {
  margin: 0;
  overflow-wrap: anywhere;
}
.team-dossiers-tag,
.team-dossiers-note {
  color: var(--bz-fg-mid);
  margin: 0;
}
.team-dossiers-card dl {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
  gap: var(--bz-space-2, 8px) var(--bz-space-4, 16px);
  margin: 0;
}
.team-dossiers-card dt {
  color: var(--bz-fg-mid);
  font-size: var(--bz-size-caption);
}
.team-dossiers-card dd {
  margin: 0;
  overflow-wrap: anywhere;
}
.team-dossiers-buttons {
  display: flex;
  flex-wrap: wrap;
  gap: var(--bz-space-2, 8px);
}
</style>
