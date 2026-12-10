<template>
  <div class="sourced" data-i18n-skip>
    <p v-if="text" :id="textId || undefined" class="sourced__text">
      <template v-for="(claim, i) in read.claims" :key="i">
        <span>{{ claim.text }}</span>
        <sup v-if="claim.sources.length" class="sourced__cite" :aria-label="claim.sources.map((n) => t('companyScreen.sourceCited', { n })).join(', ')">{{ JOIN + claim.sources.map((n) => `[${n}]`).join("") }}</sup>
        <span v-else v-tip="t('companyScreen.noSourceTip')" class="sourced__none">{{ t("companyScreen.noSource") }}</span>
        <!-- What the answer had after this claim, as written: spaces, a line break, or nothing after 。 (review 16, E3). -->
        <span v-if="claim.after">{{ claim.after }}</span>
      </template>
    </p>
    <p v-else-if="read.unsourced" class="sourced__note">{{ t("companyScreen.noSourceValues") }}</p>
    <section v-if="sources.length" class="sourced__sources">
      <h6>{{ t("companyScreen.sourcesLabel") }}</h6>
      <ol>
        <li v-for="s in sources" :key="s.shown">
          <b class="sourced__n bz-metric">{{ s.shown }}</b>
          <div class="sourced__body">
            <p class="sourced__title">
              <strong>{{ s.title }}</strong>
              <button v-if="s.open" type="button" class="sourced__open" @click="emit('open', s.open)">{{ t("companyScreen.openSource") }}<span class="material-symbols-outlined" aria-hidden="true">arrow_outward</span></button>
            </p>
            <small class="sourced__meta">{{ s.meta }}</small>
            <small v-if="s.detail" class="sourced__detail">{{ s.detail }}</small>
            <small v-if="s.exception" class="sourced__exception"><span class="material-symbols-outlined" aria-hidden="true">error</span>{{ s.exception }}</small>
          </div>
        </li>
      </ol>
    </section>
  </div>
</template>

<script setup>
/**
 * The sources of a team's answer, question or draft (TEAM_OUTCOMES standard 6): each claim followed by the
 * numbers of the records it comes from, or marked as having none; then those records, numbered, dated and
 * openable, with any exception they hold (records that disagree, another record that still says otherwise).
 * `sent` is the list the call kept (src/shared/contextSelection.js); `text` is an answer or a question the model
 * wrote with [n] marks; `numbers` are the sources a draft's step recorded. Read by src/shared/citations.js.
 */
import { computed } from "vue";
import { i18n } from "../../i18n/index.js";
import { vTip } from "../../services/company/guide/tooltip.js";
import { registerWords } from "../../services/company/registerPresentation.js";
import { citeAnswer, citeAction } from "../../shared/citations.js";

const props = defineProps({
  text: { type: String, default: "" },
  numbers: { type: Array, default: null },
  sent: { type: Object, default: null },
  // The id of the text, for a field it names (the owner's answer to a question).
  textId: { type: String, default: "" },
});
const emit = defineEmits(["open"]);
// A claim's numbers never start a line of their own: a word joiner holds them to the claim they cite.
const JOIN = "\u2060";
const t = (key, params) => i18n.t(key, params);
const KINDS = { rules: "companyScreen.sentKindRules", register: "companyScreen.label", maintenance: "companyScreen.sentKindMaintenance", team: "companyScreen.sentKindTeam", notes: "companyScreen.sentKindNotes" };
const read = computed(() => (props.text ? citeAnswer(props.text, props.sent) : citeAction(props.numbers, props.sent)));
const day = (label) => (/^\d{4}-\d{2}-\d{2}$/.test(label || "") ? Date.parse(`${label}T12:00:00Z`) : 0);
const sources = computed(() => {
  const w = registerWords(i18n.t, i18n.state.locale);
  return read.value.sources.map((s) => {
    const note = s.kind === "notes";
    const at = s.at || (note ? day(s.label) : 0);
    const value = (v) => (s.kind === "register" && s.fact ? w.value(s.fact, v) : v);
    const ex = s.exception;
    return {
      shown: s.shown,
      // A register fact is said in the owner's words; a note by what it says; every other record by its own label.
      title: s.kind === "register" && s.subject ? `${s.subject} · ${w.fact(s.fact)}` : note ? s.detail || s.label : s.label || t(s.kind === "team" ? "companyScreen.teamDirectory" : KINDS[s.kind]),
      meta: [t(KINDS[s.kind] || KINDS.register), at ? w.date(at) : ""].filter(Boolean).join(" · "),
      detail: note || ex?.kind === "disputed" ? "" : s.detail ? s.detail.split(" / ").map(value).join(" / ") : "",
      // A disputed fact the call said without its values (review 15, S7) says so: the model was given none of them.
      exception: ex?.kind === "disputed" ? ((ex.values || []).length ? t("companyScreen.exceptionDisputed", { values: ex.values.map(value).join(" / ") }) : t("companyScreen.exceptionDisputedUnsent"))
        : ex?.kind === "other_value" ? (ex.values || []).map((v) => t("companyScreen.otherValue", { value: value(v) })).join(" ") : "",
      open: s.open || null,
    };
  });
});
</script>

<style scoped>
.sourced { display: grid; gap: var(--bz-space-3); min-width: 0; }
.sourced__text { margin: 0; color: var(--bz-fg); font-size: var(--bz-type-body); line-height: var(--bz-leading-body); overflow-wrap: anywhere; white-space: pre-wrap; }
.sourced__cite { margin-left: var(--bz-space-1); color: var(--bz-accent); font-size: var(--bz-type-meta); font-variant-numeric: tabular-nums; white-space: nowrap; }
.sourced__none { margin-left: var(--bz-space-1); padding: 0 var(--bz-space-2); border: 1px dashed var(--bz-border-strong); border-radius: var(--bz-r-pill); color: var(--bz-fg-mid); font-size: var(--bz-type-meta); line-height: var(--bz-leading-meta); white-space: nowrap; }
.sourced__note { margin: 0; color: var(--bz-fg-mid); font-size: var(--bz-type-meta); line-height: var(--bz-leading-meta); }
.sourced__sources { display: grid; gap: var(--bz-space-2); }
.sourced__sources h6 { margin: 0; color: var(--bz-fg-mid); font-size: var(--bz-type-meta); line-height: var(--bz-leading-meta); font-weight: var(--bz-weight-strong); letter-spacing: var(--bz-track-eyebrow); text-transform: uppercase; }
.sourced__sources ol { display: grid; gap: var(--bz-space-3); margin: 0; padding: 0; list-style: none; }
.sourced__sources li { display: grid; grid-template-columns: var(--bz-space-6) minmax(0, 1fr); gap: var(--bz-space-2); align-items: first baseline; }
.sourced__n { color: var(--bz-accent); font-size: var(--bz-type-label); line-height: var(--bz-leading-body); font-variant-numeric: tabular-nums; }
.sourced__body { display: grid; gap: var(--bz-space-1); min-width: 0; overflow-wrap: anywhere; }
.sourced__title { display: flex; flex-wrap: wrap; align-items: center; gap: var(--bz-space-2) var(--bz-space-3); margin: 0; color: var(--bz-fg); font-size: var(--bz-type-body); line-height: var(--bz-leading-body); }
.sourced__title strong { font-weight: var(--bz-weight-regular); }
.sourced__open { display: inline-flex; align-items: center; gap: var(--bz-space-1); padding: 0; border: 0; background: none; color: var(--bz-accent); font: inherit; font-size: var(--bz-type-label); line-height: var(--bz-leading-label); cursor: pointer; }
.sourced__open .material-symbols-outlined { font-size: var(--bz-type-label); }
.sourced__open:hover { text-decoration: underline; text-underline-offset: var(--bz-space-1); }
.sourced__open:focus-visible { outline: 2px solid var(--bz-accent); outline-offset: 2px; border-radius: var(--bz-r-pill); }
.sourced__meta, .sourced__detail { color: var(--bz-fg-mid); font-size: var(--bz-type-meta); line-height: var(--bz-leading-meta); }
.sourced__exception { display: flex; gap: var(--bz-space-1); align-items: flex-start; color: var(--bz-warning); font-size: var(--bz-type-meta); line-height: var(--bz-leading-meta); }
.sourced__exception .material-symbols-outlined { font-size: var(--bz-type-label); line-height: var(--bz-leading-meta); }
</style>
