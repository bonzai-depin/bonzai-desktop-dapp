<template>
  <section class="agent-team-services" :aria-label="t('teamServices.label', { name: agent.name })">
    <header><div><p class="bz-eyebrow">{{ agent.name }}</p><h2 class="bz-h2">{{ t('teamServices.title') }}</h2></div><div class="agent-team-services__actions"><button class="bz-btn bz-btn--secondary" :aria-expanded="staffing" v-tip="t('teamServices.addToTeamTip', { name: agent.name })" @click="staffing = !staffing">{{ t('teamServices.addToTeam') }}</button><button class="bz-iconbtn" :disabled="loading" v-tip="{ name: t('teamServices.refresh'), text: t('teamServices.refreshTip') }" @click="refresh"><span class="material-symbols-outlined">refresh</span></button></div></header>
    <p v-if="error" class="bz-notice bz-notice--danger" role="alert" :tabindex="error.detail ? 0 : undefined" v-tip="error.detail ? { name: t('agentScreen.errorDetail'), text: error.detail } : ''">{{ said(error) }}</p>
    <p v-if="loading" role="status">{{ t('teamServices.loading') }}</p>
    <section v-if="staffing" class="agent-team-services__staff" :aria-label="t('teamServices.chooseTeam')">
      <h3>{{ t('teamServices.chooseTeam') }}</h3>
      <p>{{ t('teamServices.chooseRole') }}</p>
      <button v-for="charter in availableTeams" :key="charter.id" class="bz-btn bz-btn--secondary" v-tip="t('teamServices.staffTip', { team: charter.name, name: agent.name })" @click="staff(charter.id)"><span class="material-symbols-outlined">group_add</span>{{ charter.name }}</button>
      <p v-if="!availableTeams.length">{{ t('teamServices.noTeams') }}</p>
    </section>
    <div v-if="!loading" class="agent-team-services__list">
      <article v-for="item in teams" :key="item.charter.id">
        <div class="agent-team-services__identity"><span class="material-symbols-outlined">{{ workflowIcon(item.skill) }}</span><div><span class="bz-meta">{{ item.charter.name }} · {{ item.roleKey }}</span><h3>{{ item.skill?.name || t('teamServices.workspace') }}</h3></div></div>
        <p>{{ item.skill?.description || t('teamServices.workspaceNote') }}</p>
        <div class="agent-team-services__media"><span v-for="capability in item.skill?.requirements?.requiredApis || []" :key="capability">{{ capabilityLabel(capability) }}</span></div>
        <footer><button v-if="item.skill" class="bz-btn bz-btn--primary" v-tip="t('teamServices.newTaskTip', { workflow: item.skill.name, team: item.charter.name })" @click="selected = item">{{ t('teamServices.newTask') }}</button><button class="bz-btn bz-btn--ghost" v-tip="t('teamServices.openTeamTip', { team: item.charter.name })" @click="openTeam(item.charter.id)">{{ t('teamServices.openTeam') }}<span class="material-symbols-outlined">arrow_forward</span></button></footer>
      </article>
      <div v-if="!teams.length" class="agent-team-services__empty"><span class="material-symbols-outlined">account_tree</span><h3>{{ t('teamServices.emptyTitle') }}</h3><p>{{ t('teamServices.emptyNote') }}</p><button class="bz-btn bz-btn--primary" :aria-expanded="staffing" v-tip="t('teamServices.addToTeamTip', { name: agent.name })" @click="staffing = true">{{ t('teamServices.addToTeam') }}</button></div>
    </div>
    <CompanyWorkflowTask v-if="selected" :charter="selected.charter" :role-key="selected.roleKey" :skill="selected.skill" @close="selected = null" @queued="queued" />
  </section>
</template>
<script setup>
import { ref, computed, watch } from 'vue';
import { smartAgentCatalog, loadSmartAgents } from '../../services/smartAgentCatalog.js';
import * as company from '../../services/company.service.js';
import CompanyWorkflowTask from '../company/CompanyWorkflowTask.vue';
import { useI18n } from '../../i18n/index.js';
const props = defineProps({ agent: { type: Object, required: true }, catalog: { type: Array, default: () => [] } });
const { t } = useI18n();
const teams = ref([]), selected = ref(null), loading = ref(false), error = ref(null);
// What failed is the panel's sentence; what the store or catalog said is its detail, in the tip.
const said = notice => t(notice.key);
const failure = (cause, key) => ({ key, detail: String(cause?.message || cause || '').trim() || null });
const staffing = ref(false), allTeams = ref([]);
const availableTeams = computed(() => allTeams.value.filter(team => !teams.value.some(item => item.charter.id === team.id)));
const CAPABILITY_KEYS = { llm: 'teamServices.capWriting', image: 'teamServices.capIllustration', audio: 'teamServices.capNarration', music: 'teamServices.capMusic', video: 'teamServices.capAnimation', vision: 'teamServices.capVision' };
const capabilityLabel = capability => CAPABILITY_KEYS[capability] ? t(CAPABILITY_KEYS[capability]) : capability;
const workflowIcon = skill => skill?.id?.includes('podcast') ? 'podcasts' : skill?.requirements?.requiredApis?.includes('video') ? 'movie' : 'account_tree';
async function staff(companyId) {
  try {
    await loadSmartAgents();
    smartAgentCatalog.pendingHireId = props.agent.id;
    openTeam(companyId);
  } catch (cause) { error.value = failure(cause, 'teamServices.agentsFailed'); }
}
let revision = 0;
async function refresh() {
  const current = ++revision; loading.value = true; error.value = null;
  try {
    const records = await company.listCompanies();
    const charters = await Promise.all(records.map(item => company.getCompany(item.id)));
    if (current !== revision) return;
    allTeams.value = charters.filter(Boolean);
    teams.value = charters.flatMap(charter => {
      const roleKey = Object.keys(charter?.roles || {}).find(key => charter.roles[key].companion === props.agent.id);
      if (!roleKey) return [];
      return [{ charter, roleKey, skill: props.catalog.find(skill => skill.id === charter.workspace?.executionWorkflowId) }];
    });
  } catch (cause) { if (current === revision) error.value = failure(cause, 'teamServices.loadFailed'); }
  finally { if (current === revision) loading.value = false; }
}
function openTeam(id) { window.dispatchEvent(new CustomEvent('bonzai:open-company', { detail: { companyId: id } })); }
function queued() { const id = selected.value.charter.id; selected.value = null; openTeam(id); }
watch(() => props.agent.id, () => { selected.value = null; refresh(); }, { immediate: true });
</script>
<style scoped>
.agent-team-services{padding:24px 0;color:var(--bz-fg)}
.agent-team-services header,.agent-team-services__actions,.agent-team-services__identity,.agent-team-services footer{display:flex;align-items:center;gap:12px}.agent-team-services header{justify-content:space-between;margin-bottom:24px}.agent-team-services h2,.agent-team-services h3,.agent-team-services p{margin:0}.agent-team-services p{color:var(--bz-fg-mid);line-height:1.6}
.agent-team-services__list{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,320px),1fr));gap:20px}.agent-team-services__list article{display:flex;flex-direction:column;gap:18px;padding:24px;border:1px solid var(--bz-border);border-radius:var(--bz-r-md);background:var(--bz-panel)}.agent-team-services__identity>.material-symbols-outlined{font-size:32px;color:var(--bz-accent)}.agent-team-services h3{font:900 italic 24px/1.2 var(--bz-font-metric);margin-top:6px}.agent-team-services footer{margin-top:auto;flex-wrap:wrap;justify-content:space-between;padding-top:16px;border-top:1px solid var(--bz-border)}.agent-team-services__media{display:flex;gap:8px;flex-wrap:wrap}.agent-team-services__media span{font-size:12px;border:1px solid var(--bz-border);border-radius:var(--bz-r-pill);padding:4px 10px;color:var(--bz-fg-mid)}.agent-team-services__staff{display:flex;gap:16px;flex-wrap:wrap;padding:20px;margin-bottom:24px;background:var(--bz-panel);border:1px solid var(--bz-border);border-radius:var(--bz-r-md)}.agent-team-services__staff h3,.agent-team-services__staff p{width:100%}.agent-team-services__empty{display:grid;justify-items:start;gap:16px;padding:24px 0}.agent-team-services__empty>.material-symbols-outlined{font-size:36px;color:var(--bz-accent)}
.agent-team-services>:is(.bz-notice,[role=status]){margin-bottom:var(--bz-space-4)}
@media(max-width:600px){.agent-team-services header{align-items:flex-start;flex-direction:column}}
</style>
