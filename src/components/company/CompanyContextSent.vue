<template>
  <details class="context-sent" data-i18n-skip @toggle="open = $event.target.open">
    <summary v-tip="t('companyScreen.sentTip')">
      <span class="material-symbols-outlined" aria-hidden="true">{{ open ? "expand_less" : "expand_more" }}</span>
      <span>{{ t("companyScreen.sentOpen") }}</span>
      <b class="bz-metric">{{ total }}</b>
    </summary>
    <div class="context-sent__body">
      <dl class="context-sent__figures">
        <div><dt>{{ t("companyScreen.figSent") }}</dt><dd><b class="bz-metric">{{ total }}</b></dd></div>
        <div><dt>{{ t("companyScreen.figLeftOut") }}</dt><dd><b class="bz-metric">{{ sent.dropped?.count || 0 }}</b></dd></div>
        <div><dt>{{ t("companyScreen.figChars") }}</dt><dd><b class="bz-metric">{{ chars }}</b></dd></div>
      </dl>
      <p class="context-sent__note">{{ t("companyScreen.sentTip") }}</p>
      <p v-if="!groups.length" class="context-sent__note">{{ t("companyScreen.sentNone") }}</p>
      <section v-for="g in groups" :key="g.kind" class="context-sent__group">
        <h6>{{ g.label }}</h6>
        <ul>
          <li v-for="(item, i) in g.items" :key="i">
            <p><strong>{{ item.title }}</strong><span class="context-sent__why">{{ item.why }}</span></p>
            <small v-if="item.detail">{{ item.detail }}</small>
          </li>
        </ul>
      </section>
      <p v-if="sent.more" class="context-sent__note">{{ t("companyScreen.sentMore", { count: sent.more }) }}</p>
    </div>
  </details>
</template>

<script setup>
/**
 * What a model call was given, opened from the answer or the draft it produced (TEAM_OUTCOMES standard 3):
 * each record, note and instruction code chose, grouped by where it comes from, with why it was chosen, and
 * how much was left out. `sent` is the list the call kept (src/shared/contextSelection.js `sentList`).
 */
import { computed, ref } from "vue";
import { i18n } from "../../i18n/index.js";
import { vTip } from "../../services/company/guide/tooltip.js";
import { registerWords } from "../../services/company/registerPresentation.js";

const props = defineProps({ sent: { type: Object, required: true } });
const open = ref(false);
// The company screen catalog, read through the app's translate function: it follows the language the owner picks.
const t = (key, params) => i18n.t(key, params);
const KINDS = { rules: "companyScreen.sentKindRules", register: "companyScreen.label", maintenance: "companyScreen.sentKindMaintenance", team: "companyScreen.sentKindTeam", notes: "companyScreen.sentKindNotes" };
const WHY = { named: "companyScreen.whyNamed", applies: "companyScreen.whyApplies", shares: "companyScreen.whyShares", recent: "companyScreen.whyRecent", always: "companyScreen.whyAlways" };
const total = computed(() => (props.sent.items?.length || 0) + (props.sent.more || 0));
const chars = computed(() => new Intl.NumberFormat(i18n.state.locale).format(props.sent.chars || 0));
const groups = computed(() => {
  const w = registerWords(i18n.t, i18n.state.locale);
  const out = [];
  for (const kind of Object.keys(KINDS)) {
    const items = (props.sent.items || []).filter((item) => item.kind === kind);
    if (!items.length) continue;
    out.push({
      kind, label: t(KINDS[kind]),
      items: items.map((item) => ({
        // A register fact is said in the owner's words; every other item is named by the record's own label.
        title: kind === "register" && item.subject ? `${item.subject} · ${w.fact(item.fact)}`
          : kind === "notes" && /^\d{4}-\d{2}-\d{2}$/.test(item.label || "") ? w.date(Date.parse(`${item.label}T12:00:00Z`)) : item.label || t(kind === "team" ? "companyScreen.teamDirectory" : KINDS[kind]),
        detail: kind === "register" && item.fact ? item.detail?.split(" / ").map((v) => w.value(item.fact, v)).join(" / ") : item.detail,
        why: t(WHY[item.why] || WHY.named),
      })),
    });
  }
  return out;
});
</script>

<style scoped>
.context-sent { min-width: 0; border-top: 1px solid var(--bz-border); padding-top: var(--bz-space-3); }
.context-sent summary { display: inline-flex; align-items: center; gap: var(--bz-space-2); cursor: pointer; list-style: none; color: var(--bz-fg-mid); font-size: var(--bz-type-label); line-height: var(--bz-leading-label); }
.context-sent summary::-webkit-details-marker { display: none; }
.context-sent summary:hover, .context-sent summary:focus-visible { color: var(--bz-fg); }
.context-sent summary .material-symbols-outlined { font-size: var(--bz-type-item-title); }
.context-sent summary b { font-size: var(--bz-type-label); line-height: var(--bz-leading-label); color: var(--bz-fg); font-variant-numeric: tabular-nums; }
.context-sent__body { display: grid; gap: var(--bz-space-4); padding-top: var(--bz-space-4); }
.context-sent__figures { display: flex; flex-wrap: wrap; gap: var(--bz-space-6); margin: 0; }
.context-sent__figures > div { display: grid; gap: var(--bz-space-1); }
.context-sent__figures dt { color: var(--bz-fg-mid); font-size: var(--bz-type-meta); line-height: var(--bz-leading-meta); }
.context-sent__figures dd { margin: 0; }
.context-sent__figures b { font-size: var(--bz-type-item-title); line-height: var(--bz-leading-item-title); color: var(--bz-fg); font-variant-numeric: tabular-nums; }
.context-sent__note { margin: 0; max-width: 62ch; color: var(--bz-fg-mid); font-size: var(--bz-type-meta); line-height: var(--bz-leading-meta); }
.context-sent__group { display: grid; gap: var(--bz-space-2); }
.context-sent__group h6 { margin: 0; color: var(--bz-fg-mid); font-size: var(--bz-type-meta); line-height: var(--bz-leading-meta); font-weight: var(--bz-weight-strong); letter-spacing: var(--bz-track-eyebrow); text-transform: uppercase; }
.context-sent__group ul { display: grid; gap: var(--bz-space-3); margin: 0; padding: 0; list-style: none; }
.context-sent__group li { display: grid; gap: var(--bz-space-1); min-width: 0; overflow-wrap: anywhere; }
.context-sent__group li p { display: flex; flex-wrap: wrap; align-items: baseline; gap: var(--bz-space-2); margin: 0; color: var(--bz-fg); font-size: var(--bz-type-body); line-height: var(--bz-leading-body); }
.context-sent__group li strong { font-weight: var(--bz-weight-regular); }
.context-sent__group li small { color: var(--bz-fg-mid); font-size: var(--bz-type-meta); line-height: var(--bz-leading-meta); }
.context-sent__why { padding: 0 var(--bz-space-2); border: 1px solid var(--bz-border); border-radius: var(--bz-r-pill); color: var(--bz-fg-mid); font-size: var(--bz-type-meta); line-height: var(--bz-leading-meta); }
</style>
