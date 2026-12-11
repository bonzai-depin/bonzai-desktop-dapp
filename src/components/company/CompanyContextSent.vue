<template>
  <div class="context-sent" data-i18n-skip>
    <!-- One line on the answer or the draft; the whole request opens in a dialog. -->
    <p class="context-sent__line">
      <span class="material-symbols-outlined" aria-hidden="true">dataset</span>
      <span class="context-sent__said">{{ line }} · <button type="button" class="context-sent__see" v-tip="t('companyScreen.sentTip')" @click="open = true">{{ t("companyScreen.sentSee") }}</button></span>
    </p>
    <!-- Review 34: what the task wrote that no record holds, said where the owner reads the answer, to be corrected. -->
    <p v-if="unmatched.length" class="context-sent__unmatched" role="status">
      <span class="material-symbols-outlined" aria-hidden="true">search_off</span>
      <span>{{ t("companyScreen.sentUnmatched", { names: listed(unmatched) }) }}</span>
    </p>
    <!-- Review 37: a reference the task wrote that is another customer's than the one it names, said where the owner reads the answer. -->
    <p v-for="f in foreign" :key="`${f.ref}|${f.owner}`" class="context-sent__unmatched" data-foreign role="status">
      <span class="material-symbols-outlined" aria-hidden="true">swap_horiz</span>
      <span>{{ foreignSentence(f) }}</span>
    </p>
    <GmaoDialog v-if="open" :title="t('companyScreen.sentOpen')" @close="open = false">
      <div class="context-sent__body">
        <dl class="context-sent__figures">
          <div><dt>{{ t("companyScreen.figSent") }}</dt><dd><b class="bz-metric">{{ number(total) }}</b></dd></div>
          <div><dt>{{ t("companyScreen.figLeftOut") }}</dt><dd><b class="bz-metric">{{ number(sent.dropped?.count || 0) }}</b></dd></div>
          <div><dt>{{ t("companyScreen.figChars") }}</dt><dd><b class="bz-metric">{{ number(sent.chars || 0) }}</b></dd></div>
        </dl>
        <p v-if="older" class="context-sent__note">{{ t("companyScreen.sentOlder") }}</p>
        <section v-for="g in groups" :key="g.key" class="context-sent__group" :data-part="g.key" :aria-labelledby="`${uid}-${g.key}`">
          <header class="context-sent__head">
            <h3 :id="`${uid}-${g.key}`">{{ g.label }}</h3>
            <span v-if="g.chars" class="bz-metric context-sent__chars">{{ t("companyScreen.partChars", { chars: number(g.chars) }) }}</span>
            <button v-if="g.open" type="button" class="context-sent__open" :aria-label="t('companyScreen.openNamed', { name: g.name || g.label })" @click="go(g.open)">
              {{ t("companyScreen.openSource") }}<span class="material-symbols-outlined" aria-hidden="true">arrow_outward</span>
            </button>
          </header>
          <p v-if="g.note" class="context-sent__note">{{ g.note }}</p>
          <ul v-if="g.items.length">
            <li v-for="(item, i) in g.items" :key="i">
              <p>
                <strong>{{ item.title }}</strong>
                <span v-if="item.why" class="context-sent__why">{{ item.why }}</span>
                <button v-if="item.open" type="button" class="context-sent__open" :aria-label="t('companyScreen.openNamed', { name: item.title })" @click="go(item.open)">
                  {{ t("companyScreen.openSource") }}<span class="material-symbols-outlined" aria-hidden="true">arrow_outward</span>
                </button>
              </p>
              <small v-if="item.detail">{{ item.detail }}</small>
            </li>
          </ul>
        </section>
        <p v-if="!chosen.length && !older" class="context-sent__note">{{ t("companyScreen.sentNone") }}</p>
        <p v-if="sent.more" class="context-sent__note">{{ t("companyScreen.sentMore", { count: number(sent.more) }) }}</p>
      </div>
    </GmaoDialog>
  </div>
</template>

<script setup>
/**
 * What a model call was given, opened from the answer or the draft it produced (TEAM_OUTCOMES standard 3). One line
 * says how many of the owner's records went and how long the request was; the dialog lists every part of it, grouped
 * by where it comes from (review 15, S10): the task, the team's settings, the earlier task's results, the records,
 * rules and notes code chose (with why), this task's earlier steps, the answers and replies, the app's own wording
 * (counted, not shown), and what was not sent. Each part opens where it lives. `sent` is the list the call kept
 * (src/shared/contextSelection.js `sentList`); a list kept before parts were listed says it shows the records only.
 */
import { computed, getCurrentInstance, nextTick, ref } from "vue";
import { i18n } from "../../i18n/index.js";
import { vTip } from "../../services/company/guide/tooltip.js";
import { registerWords } from "../../services/company/registerPresentation.js";
import { approvalSummary } from "../../services/company/approvalPresentation.js";
import GmaoDialog from "./GmaoDialog.vue";

const props = defineProps({ sent: { type: Object, required: true } });
const emit = defineEmits(["open"]);
const open = ref(false);
const uid = `context-sent-${getCurrentInstance().uid}`;
// The company screen catalog, read through the app's translate function: it follows the language the owner picks.
const t = (key, params) => i18n.t(key, params);
const number = (value) => new Intl.NumberFormat(i18n.state.locale).format(Number(value) || 0);
const tc = (key, count) => i18n.tc(key, count, { count: number(count) });
const KINDS = { rules: "companyScreen.sentKindRules", register: "companyScreen.label", maintenance: "companyScreen.sentKindMaintenance", team: "companyScreen.sentKindTeam", notes: "companyScreen.sentKindNotes" };
const WHY = { named: "companyScreen.whyNamed", applies: "companyScreen.whyApplies", shares: "companyScreen.whyShares", recent: "companyScreen.whyRecent", always: "companyScreen.whyAlways" };
const SETTING = { mission: "companyScreen.partMission", instructions: "companyScreen.partInstructions", agent: "companyScreen.partAgent", roster: "companyScreen.partRoster" };
const STEP = { completed: "companyScreen.partStepDone", failed: "companyScreen.partStepFailed", waiting_approval: "companyScreen.partStepWaiting", requires_input: "companyScreen.partStepWaiting", queued: "companyScreen.partStepWaiting" };

const chosen = computed(() => props.sent.items || []);
const parts = computed(() => (Array.isArray(props.sent.parts) ? props.sent.parts : null));
const older = computed(() => !parts.value);
const unmatched = computed(() => props.sent.unsent?.unmatched || []);
const total = computed(() => chosen.value.length + (props.sent.more || 0));
const part = (kind) => parts.value?.find((p) => p.kind === kind) || null;
const listed = (values) => new Intl.ListFormat(i18n.state.locale, { type: "conjunction" }).format(values);
// Review 37, item 11: the references the task wrote that are another customer's than the one it names, each with whose
// record it is and whom the task names ("Dupont or Garage May": it is neither's).
const foreign = computed(() => props.sent.foreign || []);
const foreignWords = (f) => ({ ref: f.ref, owner: f.owner, other: f.other, named: new Intl.ListFormat(i18n.state.locale, { type: "disjunction" }).format(f.named || []) });
// Review 49: references of two customers in a task that names none are said with both references and both names.
const foreignSentence = (f) => (f.other
  ? t(f.asked ? "companyScreen.sentTwoAsked" : "companyScreen.sentTwo", foreignWords(f))
  : t(f.asked ? "companyScreen.sentForeignAsked" : "companyScreen.sentForeign", foreignWords(f)));

// "Sent: 2 facts, 1 note and 1 instruction · 2,380 characters": the owner's records the call carried, by kind.
const line = computed(() => {
  const count = (kinds) => chosen.value.filter((item) => kinds.includes(item.kind)).length;
  const said = [["sentFacts", count(["register"])], ["sentRecords", count(["maintenance", "team"])], ["sentNotes", count(["notes"])], ["sentRules", count(["rules"])]]
    .filter(([, n]) => n > 0).map(([key, n]) => tc(`companyScreen.${key}`, n));
  return t("companyScreen.sentLine", { list: said.length ? listed(said) : t("companyScreen.sentNoRecords"), chars: number(props.sent.chars || 0) });
});

const groups = computed(() => {
  const w = registerWords(i18n.t, i18n.state.locale);
  const out = [];
  const task = part("task");
  if (task) out.push({ key: "task", label: t("companyScreen.partTask"), name: task.label, chars: task.chars, open: task.open, items: task.label ? [{ title: task.label }] : [] });
  const settings = part("settings");
  if (settings) out.push({ key: "settings", label: t("companyScreen.partSettings"), chars: settings.chars, open: settings.open,
    items: (settings.items || []).map((s) => ({ title: t(SETTING[s.what] || SETTING.instructions), detail: t("companyScreen.partChars", { chars: number(s.chars) }) })) });
  const earlier = part("earlier");
  if (earlier) out.push({ key: "earlier", label: t("companyScreen.partEarlier"), name: earlier.label, chars: earlier.chars, open: earlier.open, items: earlier.label ? [{ title: earlier.label }] : [] });
  for (const kind of Object.keys(KINDS)) {
    const items = chosen.value.filter((item) => item.kind === kind);
    if (!items.length) continue;
    out.push({
      key: kind, label: t(KINDS[kind]), chars: items.reduce((sum, item) => sum + (Number(item.chars) || 0), 0),
      items: items.map((item) => {
        // A register fact is said in the owner's words; every other item is named by the record's own label.
        const title = kind === "register" && item.subject ? `${item.subject} · ${w.fact(item.fact)}`
          : kind === "notes" && /^\d{4}-\d{2}-\d{2}$/.test(item.label || "") ? w.date(Date.parse(`${item.label}T12:00:00Z`)) : item.label || t(kind === "team" ? "companyScreen.teamDirectory" : KINDS[kind]);
        return { title, why: t(WHY[item.why] || WHY.named), open: item.open,
          detail: kind === "register" && item.fact ? item.detail?.split(" / ").map((v) => w.value(item.fact, v)).join(" / ") : item.detail };
      }),
    });
  }
  const steps = part("steps");
  if (steps) out.push({ key: "steps", label: t("companyScreen.partSteps"), chars: steps.chars, open: steps.open,
    items: (steps.items || []).map((s) => ({ title: approvalSummary({ type: s.action }, {}, i18n.state.locale).title, why: t(STEP[s.status] || "companyScreen.partStepPlanned") })) });
  const replies = part("replies");
  if (replies) out.push({ key: "replies", label: t("companyScreen.partReplies"), chars: replies.chars, open: replies.open,
    items: (replies.items || []).map((r) => ({
      title: r.who === "owner" ? t("companyScreen.partOwnerAnswer") : r.who === "team" ? (r.team ? t("companyScreen.partTeamReply", { team: r.team }) : t("companyScreen.partTeamReplyAnon")) : t("companyScreen.partRejection"),
      detail: r.who === "owner" && r.question ? `${r.question} — ${r.text || ""}` : r.text,
    })) });
  const app = part("app");
  if (app?.chars) out.push({ key: "app", label: t("companyScreen.partApp"), chars: app.chars, note: t("companyScreen.partAppNote"), items: [] });
  // What the call was told of a reference that is another customer's, and whether the owner has been asked about it.
  if (foreign.value.length) out.push({ key: "foreign", label: foreign.value.some((f) => f.other) ? t("companyScreen.twoGroup") : t("companyScreen.foreignGroup"),
    items: foreign.value.map((f) => ({ title: f.other ? t("companyScreen.twoItem", foreignWords(f)) : t("companyScreen.foreignItem", foreignWords(f)), why: t(f.asked ? "companyScreen.foreignAsked" : "companyScreen.foreignAsk") })) });
  // What the call could not send: references and names no record holds, names more than one record holds, and those
  // left out for lack of room.
  const unsent = props.sent.unsent;
  const notSent = [
    ...(unsent?.unmatched || []).map((name) => ({ title: t("companyScreen.notSentUnmatched", { name }) })),
    ...(unsent?.ambiguous || []).map((a) => ({ title: t("companyScreen.notSentAmbiguous", { name: a.name, count: number(a.count) }) })),
    ...(unsent?.more?.names?.length ? [{ title: t("companyScreen.notSentMore", { names: listed(unsent.more.names) }) }] : []),
  ];
  if (notSent.length) out.push({ key: "unsent", label: t("companyScreen.notSentGroup"), items: notSent });
  return out;
});

// A part opens where it lives: the dialog closes first, returning focus, and the owner is taken there.
async function go(target) {
  open.value = false;
  await nextTick();
  emit("open", target);
}
</script>

<style scoped>
.context-sent { min-width: 0; border-top: 1px solid var(--bz-border); padding-top: var(--bz-space-3); }
/* One sentence beside its icon, the link at its end: it wraps as text does at any width. */
.context-sent__line { display: grid; grid-template-columns: auto minmax(0, 1fr); column-gap: var(--bz-space-2); align-items: start; margin: 0; color: var(--bz-fg-mid); font-size: var(--bz-type-label); line-height: var(--bz-leading-label); }
.context-sent__line > .material-symbols-outlined { font-size: var(--bz-type-label); line-height: var(--bz-leading-label); }
.context-sent__unmatched { display: grid; grid-template-columns: auto minmax(0, 1fr); column-gap: var(--bz-space-2); align-items: start; margin: var(--bz-space-1) 0 0; color: var(--bz-warning); font-size: var(--bz-type-label); line-height: var(--bz-leading-label); overflow-wrap: anywhere; }
.context-sent__unmatched > .material-symbols-outlined { font-size: var(--bz-type-label); line-height: var(--bz-leading-label); }
.context-sent__said { min-width: 0; overflow-wrap: anywhere; font-variant-numeric: tabular-nums; }
.context-sent__see { display: inline; padding: 0; border: 0; background: none; color: var(--bz-accent); font: inherit; cursor: pointer; text-decoration: underline; text-decoration-color: transparent; text-underline-offset: var(--bz-space-1); }
.context-sent__see:hover { text-decoration-color: currentColor; }
.context-sent__see:focus-visible { outline: 2px solid var(--bz-accent); outline-offset: 2px; border-radius: var(--bz-r-sm); }
.context-sent__body { display: grid; gap: var(--bz-space-6); }
.context-sent__figures { display: flex; flex-wrap: wrap; gap: var(--bz-space-6); margin: 0; }
.context-sent__figures > div { display: grid; gap: var(--bz-space-1); }
.context-sent__figures dt { color: var(--bz-fg-mid); font-size: var(--bz-type-meta); line-height: var(--bz-leading-meta); }
.context-sent__figures dd { margin: 0; }
.context-sent__figures b { font-size: var(--bz-type-item-title); line-height: var(--bz-leading-item-title); color: var(--bz-fg); font-variant-numeric: tabular-nums; }
.context-sent__note { margin: 0; max-width: 62ch; color: var(--bz-fg-mid); font-size: var(--bz-type-meta); line-height: var(--bz-leading-meta); }
.context-sent__group { display: grid; gap: var(--bz-space-3); min-width: 0; }
.context-sent__head { display: flex; flex-wrap: wrap; align-items: baseline; gap: var(--bz-space-2) var(--bz-space-3); }
.context-sent__head h3 { margin: 0; color: var(--bz-fg-mid); font-size: var(--bz-type-meta); line-height: var(--bz-leading-meta); font-weight: var(--bz-weight-strong); letter-spacing: var(--bz-track-eyebrow); text-transform: uppercase; }
.context-sent__chars { color: var(--bz-fg-mid); font-size: var(--bz-type-meta); line-height: var(--bz-leading-meta); font-variant-numeric: tabular-nums; }
.context-sent__group ul { display: grid; gap: var(--bz-space-3); margin: 0; padding: 0; list-style: none; }
.context-sent__group li { display: grid; gap: var(--bz-space-1); min-width: 0; overflow-wrap: anywhere; }
.context-sent__group li p { display: flex; flex-wrap: wrap; align-items: baseline; gap: var(--bz-space-2); margin: 0; color: var(--bz-fg); font-size: var(--bz-type-body); line-height: var(--bz-leading-body); }
.context-sent__group li strong { font-weight: var(--bz-weight-regular); }
.context-sent__group li small { color: var(--bz-fg-mid); font-size: var(--bz-type-meta); line-height: var(--bz-leading-meta); }
.context-sent__why { padding: 0 var(--bz-space-2); border: 1px solid var(--bz-border); border-radius: var(--bz-r-pill); color: var(--bz-fg-mid); font-size: var(--bz-type-meta); line-height: var(--bz-leading-meta); }
.context-sent__open { display: inline-flex; align-items: center; gap: var(--bz-space-1); padding: 0; border: 0; background: none; color: var(--bz-accent); font: inherit; font-size: var(--bz-type-label); line-height: var(--bz-leading-label); cursor: pointer; }
.context-sent__open .material-symbols-outlined { font-size: var(--bz-type-label); }
.context-sent__open:hover { text-decoration: underline; text-underline-offset: var(--bz-space-1); }
.context-sent__open:focus-visible { outline: 2px solid var(--bz-accent); outline-offset: 2px; border-radius: var(--bz-r-pill); }
</style>
