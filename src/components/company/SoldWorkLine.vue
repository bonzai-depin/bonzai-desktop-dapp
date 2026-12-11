<script setup>
import { computed } from "vue";
import { i18n } from "../../i18n/index.js";

/**
 * What the owner's sales team holds on a work order, said on the work order itself.
 *
 * A finding proposed to the sales team is priced there, and the accepted work comes back on the work order it was
 * found on. Whoever opens that work order reads here who sets its price while the case is followed, then what the
 * customer agreed to, what that amount is and the proof the salesperson recorded. On the invoice, the same lines say
 * where the amount the form starts from comes from. Every figure is the sales case's, read by main (soldWork.js):
 * nothing is typed twice, and nothing is computed here.
 */
const props = defineProps({
  // The case that prices this dossier now and whose work has not come back: { team, amountCents, amountBasis }.
  pricing: { type: Object, default: null },
  // The accepted work taken on as this work order: [{ caseId, team, amountCents, amountBasis, evidenceReference }].
  agreed: { type: Array, default: () => [] },
  // On the invoice's form, which is given the agreed work only: says where the amount comes from.
  invoice: { type: Boolean, default: false },
});
const t = (key, params) => i18n.t(`companyScreen.${key}`, params);
const money = (cents) => new Intl.NumberFormat(i18n.state.locale, { style: "currency", currency: "EUR" }).format(Number(cents || 0) / 100);
// An amount is said with what it is: before tax, with tax, or as the case left it.
const amount = (sale) => t({ ttc: "soldAmountTtc", unsaid: "soldAmountUnsaid" }[sale.amountBasis] || "soldAmountHt", { amount: money(sale.amountCents) });
// One price not given before tax and the form's before-tax amount is the owner's to enter.
const toEnter = computed(() => props.agreed.some((sale) => sale.amountBasis !== "ht"));
</script>

<template>
  <div v-if="pricing || agreed.length" class="sold-work" :class="{ 'sold-work--invoice': invoice }" data-sold-work>
    <p v-for="sale in agreed" :key="sale.caseId" class="sold-work__line" data-sold="agreed">
      <span class="sold-work__words">
        <strong>{{ t("soldBy", { team: sale.team }) }}</strong>
        <small v-if="sale.evidenceReference">{{ t("soldProof", { proof: sale.evidenceReference }) }}</small>
      </span>
      <span class="sold-work__amount bz-metric">{{ amount(sale) }}</span>
    </p>
    <p v-if="pricing" class="sold-work__line" data-sold="pricing">
      <span class="sold-work__words">
        <strong>{{ t("soldPricingBy", { team: pricing.team }) }}</strong>
        <small>{{ t("soldNoQuoteHere") }}</small>
      </span>
      <span class="sold-work__amount" :class="{ 'bz-metric': pricing.amountCents != null }">{{ pricing.amountCents == null ? t("soldNoPriceYet") : amount(pricing) }}</span>
    </p>
    <p v-if="invoice && agreed.length" class="sold-work__note" data-sold="invoice">{{ toEnter ? t("soldInvoiceEnter") : t("soldInvoiceFrom") }}</p>
  </div>
</template>

<style scoped>
.sold-work { display: grid; min-width: 0; }
.sold-work__line { display: flex; align-items: baseline; justify-content: space-between; gap: var(--bz-space-2) var(--bz-space-4); flex-wrap: wrap; margin: 0; padding: var(--bz-space-3) 0; border-bottom: 1px solid var(--bz-border); min-width: 0; }
.sold-work__words { display: grid; gap: var(--bz-space-1); min-width: 0; flex: 1 1 220px; overflow-wrap: anywhere; }
.sold-work__words strong { font-weight: var(--bz-weight-strong); color: var(--bz-fg); font-size: var(--bz-type-body); }
.sold-work__words small { color: var(--bz-fg-mid); font-size: var(--bz-type-body); }
.sold-work__amount { color: var(--bz-fg); font-size: var(--bz-type-body); text-align: right; overflow-wrap: anywhere; }
.sold-work__amount.bz-metric { font-size: var(--bz-type-metric-dense); }
.sold-work__note { margin: 0; padding-top: var(--bz-space-2); color: var(--bz-fg-mid); font-size: var(--bz-type-body); }
/* On the invoice's form the lines span the form's columns, above the amount they explain. */
.sold-work--invoice { grid-column: 1 / -1; padding-bottom: var(--bz-space-2); }
</style>
