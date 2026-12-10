<template>
  <CompanyWorkspaceAccess ref="workflowHome" @choose-template="openWizard">
  <div class="bz-tab-shell company-tab company-screen">
    <div class="models__deployment-install company-shell bz-page-content">
      <p v-if="rosterLoadError" class="bz-notice bz-notice--danger" role="alert">{{ rosterLoadError }}</p>
      <div v-if="store.state.runtimeError" class="bz-notice bz-notice--danger" role="alert">
        <strong>{{ $ui('Execution unavailable') }}</strong> · {{ store.state.runtimeError }}
        <button class="bz-btn bz-btn--ghost bz-btn--sm" @click="store.retryRuntime()">{{ $ui('Retry') }}</button>
      </div>
      <!-- ════════════ Form mode ════════════ -->
      <CompanyForm
        v-if="showForm"
        @cancel="showForm = false"
        @formed="onFormed"
      />

      <!-- ════════════ Welcome (zero companies) ════════════ -->
      <template v-else-if="!store.state.companies.length && !active?.demoRun">
        <CompanyConversationOnboarding
          @done="onConversationDone"
          @advanced="showForm = true"
          @templates="openWizard"
          @import="triggerImport"
        />
        <input
          ref="importInput"
          type="file"
          accept=".json"
          style="display: none"
          @change="onImportFile"
        />
      </template>

      <!-- ════════════ Active company view ════════════ -->
      <template v-else>
        <div v-if="active?.demoRun && teamView === 'team'" class="bz-notice" data-i18n-skip>
          <strong>{{ $ui('Demo workspace') }}</strong> · {{ $ui('Sample records only. This team stays outside your operating teams.') }}
          <button class="bz-btn bz-btn--sm" @click="openTeam(active.id, 'getting-started')">{{ $ui('Guided walkthrough') }}</button>
          <button class="bz-btn bz-btn--sm" @click="showAllTeams">{{ $ui('Back to my teams') }}</button>
        </div>
        <div class="company-toolbar" :aria-label="$ui('Smart Workflows')" data-tour="toolbar" data-menu-bounds>
          <div class="company-toolbar__left">
            <div ref="teamNav" class="company-team-nav" role="group" :aria-label="$ui('Navigation entre les équipes')">
              <button v-tip="tipFor('home', $ui('Workflows home'), $ui('L’accueil des workflows : les modèles prêts à l’emploi et ce que vous avez lancé récemment.'))" class="bz-btn bz-btn--ghost company-toolbar__fold" :class="{ 'is-icon': gaveWay.includes('home') }" :aria-label="$ui('Workflows home')" @click="workflowHome?.showHome()"><span class="material-symbols-outlined" aria-hidden="true">home</span><span class="company-toolbar__fold-label">{{ $ui("Workflows home") }}</span></button>
              <button
                v-tip="tipFor('all', $ui('My workflows'), $ui('Toutes vos équipes sur un seul écran, avec ce qui attend dans chacune.'))"
                class="company-switcher__chip company-switcher__chip--all"
                :class="{ 'is-active': teamView === 'all', 'is-icon': gaveWay.includes('all') }"
                :aria-label="$ui('My workflows')"
                @click="showAllTeams"
              >
                <span class="material-symbols-outlined" aria-hidden="true">dashboard</span>
                <span class="company-switcher__name">{{ $ui("My workflows") }}</span>
              </button>
              <div v-if="shownTeams.length" class="company-team-nav__teams" :style="{ '--teams': shownTeams.length }" data-tour="toolbar-teams">
                <button
                  v-for="c in shownTeams"
                  :key="c.id"
                  v-tip="teamTip(c)"
                  class="company-switcher__chip"
                  :class="{ 'is-active': teamView === 'team' && c.id === store.state.activeId }"
                  :aria-current="teamView === 'team' && c.id === store.state.activeId ? 'true' : undefined"
                  @click="selectTeam(c.id)"
                >
                  <span class="status-dot" :class="`status-${c.status}`"></span>
                  <span class="company-switcher__name fira-sans-condensed-black-italic">{{ companyName(c) }}</span>
                </button>
              </div>
              <OverflowMenu
                v-if="otherTeams.length"
                class="company-team-nav__others"
                align="start"
                icon="groups"
                :label="$ui('Autres équipes')"
                :count="otherTeams.length"
                :tip="$ui('Les équipes qui ne tiennent pas dans la largeur de la fenêtre.')"
                :items="otherTeams"
                @select="selectTeam($event.key)"
              />
              <span
                v-tip="gaveWay.includes('state') ? { name: stateText, text: stateHelp } : stateHelp"
                class="company-team-nav__state"
                :class="{ 'is-dot': gaveWay.includes('state') }"
                role="status"
                tabindex="0"
                :aria-label="stateText"
                data-tour="toolbar-state"
              >
                <span class="status-dot" :class="activeTeamCount ? 'status-active' : 'status-paused'"></span>
                <span class="company-team-nav__state-text">{{ stateText }}</span>
              </span>
            </div>
          </div>
          <div class="company-toolbar__actions" data-tour="toolbar-actions">
            <button
              v-tip="tipFor('import', $ui('Importer un workflow'), importHelp)"
              class="bz-btn bz-btn--ghost fira-sans-condensed-black-italic company-toolbar__fold"
              :class="{ 'is-icon': gaveWay.includes('import') }"
              :aria-label="$ui('Importer un workflow')"
              @click="triggerImport"
            >
              <span class="material-symbols-outlined" aria-hidden="true">upload</span>
              <span class="company-toolbar__fold-label">{{ $ui('Importer un workflow') }}</span>
            </button>
            <button
              v-tip="tipFor('new', $ui('New workflow'), $ui('Crée une équipe : choisissez un modèle ou décrivez le travail à faire.'))"
              class="bz-btn bz-btn--primary fira-sans-condensed-black-italic company-toolbar__fold"
              :class="{ 'is-icon': gaveWay.includes('new') }"
              :aria-label="$ui('New workflow')"
              @click="openNewTeam"
            >
              <span class="material-symbols-outlined" aria-hidden="true">add</span><span class="company-toolbar__fold-label">{{ $ui("New workflow") }}</span></button>
            <input
              ref="importInput"
              type="file"
              accept=".json"
              style="display: none"
              @change="onImportFile"
            />
          </div>
        </div>

        <p v-if="importError" class="bz-notice bz-notice--danger company-import-error" role="alert">
          <span>{{ importError }}</span>
          <button type="button" class="bz-btn bz-btn--ghost bz-btn--sm" @click="importError = ''">{{ $ui('Fermer') }}</button>
        </p>

        <!-- Main dashboard for the active company -->
        <p v-if="teamView === 'all' && allTeamsError" class="bz-notice bz-notice--danger" role="alert">{{ allTeamsError }}</p>
        <CompanyAllTeamsRoom
          v-if="teamView === 'all'"
          :bundles="allTeamBundles"
          :loading="allTeamsLoading"
          @refresh="loadAllTeams"
          @browse="openWizard"
          @open-team="openTeam"
        />
        <CompanyDashboard
          v-if="active && teamView === 'team'"
          :key="active.id"
          :charter="active"
          :state="store.state"
          :initial-view="teamTargetView"
          :initial-result-id="teamTargetResultId"
          :initial-cited="teamTargetCited"
          @open-team="(id, cited) => openTeam(id, '', '', cited)"
          @edit="onEdit"
          @new-company="openNewTeam"
          @delete-company="requestDeleteCompany(active)"
          @reload="store.refreshActive()"
        />
      </template>
    </div>
  </div>

  <!-- Template intake wizard (overlay) -->
  <CompanyIntakeWizard
    v-if="showWizard"
    :initial-workflow-id="wizardWorkflowId"
    :initial-template-id="wizardTemplateId"
    @done="onWizardDone"
    @cancel="onWizardCancel"
  />

  <Transition name="bz-image-toast">
    <div
      v-if="pendingDeleteCompany"
      class="bz-image-delete-toast company-delete-toast"
      role="status"
      aria-live="polite"
    >
      <span class="material-symbols-outlined" aria-hidden="true">delete</span>
      <span class="bz-image-delete-toast__body">
        Delete {{ companyName(pendingDeleteCompany) }}?
      </span>
      <button type="button" class="bz-image-delete-toast__ghost" @click="dismissDeleteCompany">
        Cancel
      </button>
      <button type="button" class="bz-image-delete-toast__danger" @click="confirmDeleteCompany">
        Delete
      </button>
    </div>
  </Transition>
  </CompanyWorkspaceAccess>
</template>

<script>
import { pendingCompanyWorkflow, workflowInputDraft } from "../services/company/workflowHandoff.js";
import { ensureWorkflowTeam } from "../services/company/ensureWorkflowTeam.js";
import { opensInStudio } from "../services/company/workflowTeams.js";
import { getAvailableAgentWorkflows } from "../services/agentWorkflows.js";
import "./company/company-design.css";
import "./company/company-guide.css";
import { i18n } from "../i18n/index.js";
import { operationText } from "../i18n/operations.js";
import { vTip } from "../services/company/guide/tooltip.js";
import { createFit } from "../services/company/guide/fitRow.js";
import { toolbarGivingWay } from "../services/company/workspaceNavigation.js";
import OverflowMenu from "./company/OverflowMenu.vue";
import { ref, computed, onMounted, onUnmounted, watch, nextTick } from "vue";
import { loadSmartAgents } from "../services/smartAgentCatalog.js";
import companyStore from "../stores/companyStore.js";
import CompanyWorkspaceAccess from "./company/CompanyWorkspaceAccess.vue";
import CompanyForm from "./company/CompanyForm.vue";
import CompanyDashboard from "./company/CompanyDashboard.vue";
import CompanyIntakeWizard from "./company/CompanyIntakeWizard.vue";
import CompanyAllTeamsRoom from "./company/CompanyAllTeamsRoom.vue";
import CompanyConversationOnboarding from "./company/CompanyConversationOnboarding.vue";

export default {
  name: "Company",
  directives: { tip: vTip },
  components: { OverflowMenu, CompanyWorkspaceAccess, CompanyForm, CompanyDashboard, CompanyIntakeWizard, CompanyAllTeamsRoom, CompanyConversationOnboarding },
  props: { activityTarget: { type: Object, default: null } },
  setup(props) {
    const workflowHome = ref(null);
    const store = companyStore;
    const rosterLoadError = ref('');
    const showForm = ref(false);
    const showWizard = ref(false);
    const wizardWorkflowId = ref("");
    const wizardTemplateId = ref("");
    const initialized = ref(false);
    async function consumeWorkflowTarget() {
      const target = pendingCompanyWorkflow.value;
      if (!initialized.value || !target) return;
      pendingCompanyWorkflow.value = null;
      try {
        const team = await ensureWorkflowTeam(target, {
          companies: () => store.state.companies,
          catalog: getAvailableAgentWorkflows,
          form: (...args) => store.formFromTemplate(...args),
        });
        showWizard.value = false;
        await openTeam(team.id, target.view || "studio");
      } catch (error) { rosterLoadError.value = error.message; }
    }
    watch(pendingCompanyWorkflow, () => { void consumeWorkflowTarget(); });
    const importInput = ref(null);
    const importError = ref("");
    // A chip cuts a long name: the tooltip gives it whole, with the team's state.
    const teamTip = (c) => ({ name: companyName(c), text: operationText(c.status === "active" ? "Équipe active : elle travaille selon son rythme." : "Équipe en pause : rien ne s’exécute tant que vous n’appuyez pas sur Lecture.", i18n.state.locale) });
    const pendingDeleteCompany = ref(null);
    const teamView = ref("team");
    const allTeamBundles = ref([]);
    const allTeamsLoading = ref(false);
    const allTeamsError = ref("");
    const teamTargetView = ref("");
    const teamTargetResultId = ref("");
    // A record cited in another team's register, opened there once that team shows (review 14).
    const teamTargetCited = ref(null);
    const allTeamStatus = ref("open");

    const active = computed(() => store.activeCompany.value);
    const activeTeamCount = computed(() =>
      store.state.companies.filter((company) => company.status === "active").length,
    );
    const tr = (text, params) => operationText(text, i18n.state.locale, params);
    const stateText = computed(() => activeTeamCount.value ? tr("{count} équipe(s) active(s)", { count: activeTeamCount.value }) : tr("Toutes les équipes sont en pause"));
    const stateHelp = computed(() => tr("Chaque équipe active suit son propre rythme tant que BonzAI est ouvert. Quand l’appareil est à pleine charge, le travail attend son tour."));
    const importHelp = computed(() => tr("Ajoute une équipe à partir d’un fichier de workflow exporté depuis BonzAI (.json)."));
    // The toolbar never wraps, overlaps or scrolls: when it is too narrow, the least important
    // things give way first (toolbarGivingWay), and the teams that leave go into a labelled menu.
    const teamNav = ref(null);
    // A control folded to its icon gets its name back in the tooltip.
    const tipFor = (key, name, text) => (gaveWay.value.includes(key) ? { name, text } : text);
    const gaveWay = ref([]);
    const givingOrder = computed(() => toolbarGivingWay(store.state.companies.map((c) => c.id), teamView.value === "team" ? store.state.activeId : null));
    const fitToolbar = createFit({
      el: () => teamNav.value, tick: nextTick,
      reset: () => { if (gaveWay.value.length) gaveWay.value = []; },
      shrink: () => {
        const next = givingOrder.value.find((key) => !gaveWay.value.includes(key));
        if (next) gaveWay.value = [...gaveWay.value, next];
        return Boolean(next);
      },
    });
    const shownTeams = computed(() => store.state.companies.filter((c) => !gaveWay.value.includes(`team:${c.id}`)));
    const otherTeams = computed(() => store.state.companies.filter((c) => gaveWay.value.includes(`team:${c.id}`)).map((c) => ({
      key: c.id, label: companyName(c), dot: `status-${c.status}`, text: teamTip(c).text, current: teamView.value === "team" && c.id === store.state.activeId,
    })));
    let navWidth = 0;
    const navObserver = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => {
      const width = teamNav.value?.clientWidth || 0;
      if (width !== navWidth) { navWidth = width; void fitToolbar(); }
    });
    watch(teamNav, (el) => { navObserver?.disconnect(); navWidth = 0; if (el) navObserver?.observe(el); }, { flush: "post" });
    watch(() => [i18n.state.locale, teamView.value, store.state.activeId, store.state.companies.map((c) => `${c.id}:${c.name}:${c.status}`).join("|")], () => { void fitToolbar(); }, { flush: "post" });
    const allTeamFilters = [
      { id: "open", label: "Open" },
      { id: "in_progress", label: "In Progress" },
      { id: "blocked", label: "Blocked" },
      { id: "done", label: "Done" },
      { id: "cancelled", label: "Cancelled" },
      { id: "all", label: "All" },
    ];
    const allTeamRows = computed(() => {
      const rows = allTeamBundles.value.flatMap((bundle) =>
        (bundle.issues || []).map((issue) => ({ team: bundle.company, issue })),
      );
      if (allTeamStatus.value === "all") return rows;
      return rows.filter((row) => row.issue.status === allTeamStatus.value);
    });
    const allTeamStats = computed(() => {
      const rows = allTeamBundles.value.flatMap((bundle) => bundle.issues || []);
      return {
        teams: allTeamBundles.value.length,
        open: rows.filter((issue) => issue.status === "open").length,
        blocked: rows.filter((issue) => issue.status === "blocked").length,
        approvals: allTeamBundles.value.reduce((sum, bundle) => sum + (bundle.approvals?.length || 0), 0),
      };
    });

    const openDemo = async event => {
      try {
        await window.electronAPI.workspace.demoOpen(event.detail.id);
        await openTeam(event.detail.id, event.detail.view);
      } catch (error) { rosterLoadError.value = error.message; }
    };
    onMounted(async () => {
      window.addEventListener("bonzai:open-demo-team", openDemo);
      void loadSmartAgents().catch((error) => {
        rosterLoadError.value = error.message || 'Unable to load saved smart agents.';
      });
      await store.init();
      initialized.value = true;
      await consumeWorkflowTarget();
      if (!store.state.activeId && store.state.companies.length) {
        await store.setActive(store.state.companies[0].id);
      }
    });
    let teamRefresh;
    watch(()=>store.state.audit,()=>{if(teamView.value==='all'){clearTimeout(teamRefresh);teamRefresh=setTimeout(loadAllTeams,150)}});
    onUnmounted(() => {navObserver?.disconnect();clearTimeout(teamRefresh);window.removeEventListener("bonzai:open-demo-team",openDemo);});

    function openForm() { showForm.value = true; }
    function openWizard(templateId = '') { wizardWorkflowId.value = ""; wizardTemplateId.value = typeof templateId === 'string' ? templateId : ''; showWizard.value = true; }
    async function openNewTeam() {
      openWizard();
    }
    function onFormed() { showForm.value = false; }
    function onEdit() { showForm.value = true; }
    async function onWizardDone(/* charterId */) {
      showWizard.value = false;
      teamView.value = "team";
      teamTargetView.value = opensInStudio(store.activeCompany.value, workflowInputDraft.value) ? "studio" : "";
      teamTargetResultId.value = "";
      teamTargetCited.value = null;
      // setActive already happened inside formFromTemplate.
    }
    async function onConversationDone(charterId) {
      teamView.value = "team";
      teamTargetView.value = "";
      teamTargetResultId.value = "";
      teamTargetCited.value = null;
      if (charterId && store.state.activeId !== charterId) await store.setActive(charterId);
    }
    function onWizardCancel() { showWizard.value = false; }
    function companyName(company) {
      return (company?.name || "Untitled workflow").replace(/\s+\(Draft\)$/i, "");
    }
    async function selectTeam(id) {
      teamTargetView.value = "";
      teamTargetResultId.value = "";
      teamTargetCited.value = null;
      teamView.value = "team";
      await store.setActive(id);
    }
    watch(() => props.activityTarget, target => {
      if (target?.id) {
        showForm.value = false;
        showWizard.value = false;
        void openTeam(target.id, "activity");
      }
    }, { immediate: true });
    async function openTeam(id, view = "", resultId = "", cited = null) {
      workflowHome.value?.showWorkspace();
      teamTargetView.value = view;
      teamTargetResultId.value = resultId;
      teamTargetCited.value = cited;
      teamView.value = "team";
      await store.setActive(id);
    }
    async function loadAllTeams() {
      allTeamsLoading.value = true;
      allTeamsError.value = "";
      try {
        allTeamBundles.value = await store.loadAllTeamWork();
      } catch (error) {
        allTeamsError.value = error.message;
      } finally {
        allTeamsLoading.value = false;
      }
    }
    async function showAllTeams() {
      teamView.value = "all";
      await loadAllTeams();
    }
    function statusChip(status) {
      return ({
        open: "company-pill--info",
        in_progress: "company-pill--warning",
        blocked: "company-pill--danger",
        done: "company-pill--success",
        cancelled: "company-pill--neutral",
      })[status] || "company-pill--neutral";
    }
    function requestDeleteCompany(company) {
      if (!company) return;
      pendingDeleteCompany.value = company;
    }
    function dismissDeleteCompany() {
      pendingDeleteCompany.value = null;
    }
    async function confirmDeleteCompany() {
      const company = pendingDeleteCompany.value;
      if (!company?.id) return;
      pendingDeleteCompany.value = null;
      await store.dissolve(company.id);
      if (!store.state.activeId && store.state.companies.length) {
        await store.setActive(store.state.companies[0].id);
      }
    }

    function triggerImport() { importInput.value?.click(); }
    async function onImportFile(ev) {
      const file = ev.target.files?.[0];
      if (!file) return;
      const text = await file.text();
      importError.value = "";
      // Said in the page, in the owner's language: a wrong file is an ordinary mistake.
      let bundle;
      try { bundle = JSON.parse(text); }
      catch { bundle = null; }
      if (!bundle || typeof bundle !== "object") importError.value = operationText("Ce fichier n’est pas un workflow exporté depuis BonzAI. Rien n’a été importé.", i18n.state.locale);
      else {
        try { await store.importBundle(bundle); }
        catch { importError.value = operationText("Ce workflow n’a pas pu être importé : le fichier est incomplet ou vient d’une version que cette application ne lit pas. Rien n’a été ajouté.", i18n.state.locale); }
      }
      ev.target.value = "";
    }

    return {
      workflowHome, store, rosterLoadError, active, showForm, showWizard,
      wizardWorkflowId, wizardTemplateId, openForm, openWizard, openNewTeam, onFormed, onEdit, onWizardDone, onConversationDone, onWizardCancel,
      triggerImport, onImportFile, importInput, importError, teamTip, companyName, teamNav, gaveWay, tipFor, shownTeams, otherTeams, stateText, stateHelp, importHelp,
      pendingDeleteCompany, requestDeleteCompany, dismissDeleteCompany, confirmDeleteCompany,
      teamView, selectTeam, openTeam, showAllTeams, loadAllTeams, allTeamBundles, allTeamsLoading, allTeamsError, activeTeamCount,
      teamTargetView, teamTargetResultId, teamTargetCited,
      allTeamFilters, allTeamStatus, allTeamRows, allTeamStats, statusChip,
    };
  },
};
</script>

<style scoped>
hr {
  margin: 24px 0 !important;
  width: 100%;
  border: none;
  height: 1px;
  background: var(--bz-border);
}
.material-symbols-outlined {
  font-variation-settings: "FILL" 0, "wght" 250, "GRAD" 0, "opsz" 24;
  border-radius: 100%;
}

/* ───────── Layout — single-column, no sidebar ───────── */
.company-tab {
  position: relative;
  background: var(--bz-canvas);
  padding: 0 !important;
  margin: 0 !important;
  height: 100%;
  min-height: 0;
  overflow: auto;
}
.company-shell {
  display: flex;
  flex-direction: column;
  flex: 1 0 auto;
  gap: var(--bz-space-4);
  padding: var(--bz-page-gutter);
  min-height: 100%;
  overflow: visible;
}

.company-toolbar {
  min-height: 54px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--bz-space-3);
  flex-shrink: 0;
  padding: 0 0 var(--bz-space-4);
  border: 0;
  border-bottom: 1px solid var(--bz-border);
  background: transparent;
}
.company-toolbar__left {
  display: flex;
  align-items: center;
  gap: var(--bz-space-3);
  min-width: 0;
  flex: 1;
}
.company-toolbar__meta {
  min-width: 184px;
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.company-toolbar__eyebrow {
  color: var(--bz-fg);
  font-family: var(--bz-font-ui);
  font-size: 11px;
  font-weight: 800;
  letter-spacing: 0.08em;
  line-height: 1;
  text-transform: uppercase;
}
.company-toolbar__hint {
  color: var(--bz-fg-low);
  font-size: 12px;
  line-height: 1.2;
}
.company-toolbar__current {
  display: inline-flex;
  align-items: center;
  gap: var(--bz-space-2);
  color: var(--bz-fg-mid);
}
.company-toolbar__name {
  color: var(--bz-fg);
  font-size: 16px;
  line-height: 1;
}
.company-toolbar__actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: var(--bz-space-2);
  flex-shrink: 0;
}
.company-team-nav {
  min-width: 0;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--bz-space-2);
}
.company-team-nav__state {
  display: inline-flex;
  align-items: center;
  gap: var(--bz-space-2);
  min-height: 32px;
  padding: 0 var(--bz-space-2);
  color: var(--bz-fg-mid);
  font-size: 12px;
  line-height: 1.2;
  cursor: help;
}
.company-toolbar__actions .bz-btn { min-height: 40px; font: 500 13px/1.3 var(--bz-font-body); border-radius: var(--bz-r); }
.company-toolbar :is(button):focus-visible { outline: 2px solid var(--bz-accent); outline-offset: 3px; }
.company-switcher__chip--all .material-symbols-outlined {
  font-size: 17px !important;
  color: var(--bz-purple-300);
  -webkit-text-fill-color: currentColor;
  background: none;
}
.all-teams-view {
  flex: 1;
  min-height: 0;
  padding: var(--bz-space-4);
  border: 1px solid var(--bz-border);
  border-radius: var(--bz-r);
  background: var(--bz-card);
  overflow: auto;
}
.all-teams-view__head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--bz-space-3);
}
.all-teams-view__head h2 {
  margin: 0 !important;
  color: var(--bz-fg) !important;
  font-size: 30px !important;
  line-height: 1;
  text-align: left !important;
}
.all-teams-view__head p {
  margin: var(--bz-space-1) 0 0 !important;
  color: var(--bz-fg-mid) !important;
  font-size: 13px !important;
  line-height: 1.45;
  text-align: left !important;
}
.all-teams-kpis {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: var(--bz-space-3);
  margin: var(--bz-space-3) 0;
}
.all-teams-kpis article {
  padding: var(--bz-space-3);
  border: 1px solid var(--bz-border);
  border-radius: var(--bz-r-sm);
  background: var(--bz-canvas);
}
.all-teams-kpis strong,
.all-teams-kpis span {
  display: block;
}
.all-teams-kpis strong {
  color: var(--bz-fg);
  font-size: 24px;
  line-height: 1;
}
.all-teams-kpis span {
  margin-top: 4px;
  color: var(--bz-fg-low);
  font-size: 11px;
  font-weight: 800;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}
.all-teams-filters,
.work-status-tabs {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--bz-space-2);
  margin-bottom: var(--bz-space-3);
}
.issue-filter__chip {
  min-height: 32px;
  padding: 0 var(--bz-space-3);
  border: 1px solid var(--bz-border);
  border-radius: var(--bz-r-sm);
  background: var(--bz-canvas);
  color: var(--bz-fg-mid);
  font-size: 12px;
  font-weight: 800;
  cursor: pointer;
}
.issue-filter__chip:hover,
.issue-filter__chip.is-active {
  border-color: var(--bz-border-brand);
  background: var(--bz-purple-soft);
  color: var(--bz-fg);
}
.all-team-todos {
  display: flex;
  flex-direction: column;
  gap: var(--bz-space-2);
}
.all-team-todo {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  gap: var(--bz-space-3);
  align-items: center;
  padding: var(--bz-space-3);
  border: 1px solid var(--bz-border);
  border-radius: var(--bz-r-sm);
  background: var(--bz-canvas);
}
.all-team-todo strong,
.all-team-todo small {
  display: block;
}
.all-team-todo strong {
  color: var(--bz-fg);
  font-size: 17px;
  line-height: 1;
}
.all-team-todo small {
  margin-top: 4px;
  color: var(--bz-fg-low);
  font-size: 12px;
}
.company-shell :deep(.dash) {
  flex: 1 0 auto;
  min-height: 0;
}

/* Let the conversation use the remaining workspace height so its composer
   stays visible beneath the real team switcher and command bar. */
@media (min-width: 1000px) and (min-height: 800px) {
  .company-shell:has(.company-command) { height: 100%; box-sizing: border-box; }
  .company-shell :deep(.company-dashboard-shell:has(.company-command)) { display: flex; min-height: 400px; }
  .company-shell :deep(.dash-body:has(> .company-command)) { display: flex; flex: 1; min-height: 0; }
  .company-shell :deep(.company-command) { flex: 1; min-height: 0; min-width: 0; }
  .company-shell :deep(.company-command .goal-room) { flex: 1; height: auto; min-height: 0; }
}

.bz-image-delete-toast {
  position: fixed;
  right: max(var(--bz-space-5), env(safe-area-inset-right));
  bottom: max(var(--bz-space-5), env(safe-area-inset-bottom));
  z-index: 80;
  display: inline-flex;
  align-items: center;
  gap: var(--bz-space-2);
  max-width: min(460px, calc(100vw - 32px));
  padding: var(--bz-space-3);
  background: var(--bz-panel);
  border: 1px solid var(--bz-border-strong);
  border-radius: var(--bz-r);
  box-shadow: var(--bz-shadow-lg);
  color: var(--bz-fg);
}
.bz-image-delete-toast .material-symbols-outlined {
  font-size: 18px !important;
  color: var(--bz-danger);
}
.bz-image-delete-toast__body {
  min-width: 0;
  color: var(--bz-fg-mid);
  font-size: var(--bz-size-meta);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.bz-image-delete-toast__ghost,
.bz-image-delete-toast__danger {
  height: 30px;
  border-radius: var(--bz-r-sm);
  padding: 0 var(--bz-space-3);
  font-family: var(--bz-font-body);
  font-size: var(--bz-size-meta);
  cursor: pointer;
}
.bz-image-delete-toast__ghost {
  background: transparent;
  border: 1px solid var(--bz-border);
  color: var(--bz-fg-mid);
}
.bz-image-delete-toast__ghost:hover {
  background: var(--bz-raised);
  color: var(--bz-fg);
}
.bz-image-delete-toast__danger {
  background: var(--bz-danger-soft);
  border: 1px solid var(--bz-danger-soft);
  color: var(--bz-danger);
  font-weight: 700;
}
.bz-image-delete-toast__danger:hover {
  filter: brightness(1.08);
}
.bz-image-toast-enter-active,
.bz-image-toast-leave-active {
  transition:
    opacity var(--bz-dur-base) var(--bz-ease-out),
    transform var(--bz-dur-base) var(--bz-ease-out);
}
.bz-image-toast-enter-from,
.bz-image-toast-leave-to {
  opacity: 0;
  transform: translateY(8px);
}

/* ───────── Top bar (title + mission stack on left, actions on right) ───────── */
.company-topbar {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 1em;
  margin-bottom: 0.5em;
}
.company-topbar__title {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-width: 0;
}
.company-topbar__identity {
  display: flex;
  align-items: center;
  gap: 0.9em;
  min-width: 0;
}
.company-topbar__mark {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 48px;
  height: 48px;
  border-radius: 4px;
  border: 1px solid var(--bz-border);
  background: var(--bz-card);
  color: var(--bz-fg);
  flex-shrink: 0;
}
.company-topbar__mark .material-symbols-outlined {
  font-size: 28px !important;
}
.company-topbar__copy {
  min-width: 0;
}
.company-topbar__eyebrow {
  margin: 0 0 0.2em !important;
  color: var(--bz-fg-low) !important;
  font-size: 11px !important;
  line-height: 1 !important;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  text-align: left !important;
  font-family: "Fira Sans", sans-serif;
  font-weight: 700;
}
.company-topbar h1 {
  font-size: 36px !important;
  margin: 0 !important;
  color: var(--bz-fg) !important;
  text-align: left !important;
  line-height: 0.95;
  overflow-wrap: anywhere;
}
.company-topbar__actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  flex-shrink: 0;
  gap: var(--bz-space-3);
}

/* Icon-only buttons: square footprint, centered glyph */
.icon-only-btn {
  width: 48px;
  padding-left: 0 !important;
  padding-right: 0 !important;
  justify-content: center;
}
.icon-only-btn .material-symbols-outlined {
  margin: 0 !important;
}

/* ───────── Welcome header (zero-companies state) ───────── */
.welcome-header {
  margin-bottom: 1.5em;
}
.welcome-header h1 {
  font-size: 36px !important;
  margin: 0 !important;
  color: var(--bz-fg) !important;
  text-align: left !important;
  display: flex;
  align-items: center;
  gap: var(--bz-space-3);
}
.welcome-header h1 .material-symbols-outlined {
  font-size: 44px !important;
}

/* ───────── Company switcher — matches the agentic marketplace
   `.category-selector` pattern: white border on dark, transparent →
   purple BonzAI tint when active, blur-heavy. ───────── */
.company-switcher {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5em;
  margin: 0;
  overflow-x: auto;
  padding: 2px 0;
}
.company-switcher__chip {
  display: inline-flex;
  align-items: center;
  gap: 0.5em;
  min-height: 42px;
  padding: 10px 14px;
  border-radius: var(--bz-r);
  border: 1px solid transparent;
  background: transparent;
  color: var(--bz-fg-mid);
  cursor: pointer;
  transition: background var(--bz-dur-fast) var(--bz-ease), border-color var(--bz-dur-fast) var(--bz-ease), color var(--bz-dur-fast) var(--bz-ease);
  font-family: var(--bz-font-body);
  font-weight: 500;
  font-size: 14px;
  white-space: nowrap;
}
.company-switcher__chip:hover {
  background: var(--bz-raised);
  border-color: var(--bz-border);
  color: var(--bz-fg);
}
.company-switcher__chip.is-active {
  color: var(--bz-fg);
  border-color: var(--bz-border-brand);
  background: var(--bz-accent-soft);
}
.company-switcher__name {
  font: 500 14px/1.35 var(--bz-font-body);
  max-width: 260px;
  overflow: hidden;
  text-overflow: ellipsis;
}
.company-switcher__mode {
  min-height: 20px;
  display: inline-flex;
  align-items: center;
  padding: 0 var(--bz-space-2);
  border: 1px solid var(--bz-border);
  border-radius: var(--bz-r-sm);
  background: var(--bz-canvas);
  color: var(--bz-fg-mid);
  font-size: var(--bz-size-meta);
  font-family: var(--bz-font-ui);
  font-weight: 800;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}
.company-switcher__mode.is-dao {
  border-color: var(--bz-purple-300);
  background: var(--bz-purple-soft);
  color: var(--bz-purple-300);
}
.company-switcher__mode.is-solo {
  border-color: var(--bz-emerald-500);
  background: var(--bz-success-soft);
  color: var(--bz-emerald-500);
}

.status-dot {
  width: 8px; height: 8px; border-radius: 50%;
  display: inline-block;
}
.status-active { background: var(--bz-emerald-500); }
.status-paused { background: var(--bz-warning); }
.status-dissolved { background: var(--bz-danger); }

.company-mission {
  color: var(--bz-fg-mid) !important;
  margin: 0.7em 0 0 !important;
  max-width: 70ch;
  font-size: 15px !important;
  text-align: left !important;
  line-height: 1.4;
}
.company-opsbar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.5em;
  margin-top: 0.8em;
}
.company-opsbar__item {
  display: inline-flex;
  align-items: center;
  gap: 0.45em;
  height: 28px;
  padding: 0 0.8em;
  color: var(--bz-fg-mid);
  background: var(--bz-card);
  border: 1px solid var(--bz-border);
  border-radius: 4px;
  font-size: 11px;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  white-space: nowrap;
}

/* ───────── Demo / Local-LLM pill in topbar ───────── */
.company-demo-pill {
  display: inline-flex;
  align-items: center;
  gap: 0.4em;
  height: 28px;
  padding: 0 0.8em;
  border-radius: 4px;
  border: 1px solid var(--bz-fg-faint);
  background: var(--bz-card);
  cursor: pointer;
  transition: all 0.18s ease;
  font-family: "Fira Sans", sans-serif !important;
  font-weight: 600 !important;
  font-size: 11px !important;
  letter-spacing: 0.07em;
  text-transform: uppercase;
  color: var(--bz-fg-mid) !important;
  -webkit-text-fill-color: currentColor !important;
  background-clip: border-box !important;
  vertical-align: middle;
}
.company-demo-pill:hover {
  background: var(--bz-purple-soft);
  border-color: var(--bz-fg-low);
  -webkit-text-fill-color: var(--bz-fg) !important;
}
.company-demo-pill .material-symbols-outlined {
  font-size: 14px !important;
  color: currentColor !important;
  -webkit-text-fill-color: currentColor !important;
  background: none !important;
}
.company-demo-pill:hover .material-symbols-outlined { -webkit-text-fill-color: var(--bz-fg) !important; }
.company-demo-pill.is-on {
  background: var(--bz-purple-soft) !important;
  border-color: var(--bz-border-brand) !important;
  -webkit-text-fill-color: var(--bz-fg) !important;
  background-clip: border-box !important;
}
.company-demo-pill.is-on .material-symbols-outlined {
  -webkit-text-fill-color: var(--bz-purple-300) !important;
}
.company-demo-pill.is-on:hover {
  -webkit-text-fill-color: var(--bz-fg) !important;
  filter: brightness(1.05);
}
.company-demo-pill__label { letter-spacing: 0.05em; }

/* ───────── Welcome panel ───────── */
.company-welcome {
  width: min(1180px, 100%);
  margin: var(--bz-space-6) auto 0;
  color: var(--bz-fg);
}
.welcome-hero {
  max-width: 760px;
  padding: var(--bz-space-4) 0 var(--bz-space-5);
}
.welcome-eyebrow {
  margin: 0 0 var(--bz-space-2) !important;
  color: var(--bz-purple-100) !important;
  font-family: var(--bz-font-ui);
  font-size: 11px !important;
  font-weight: 800;
  letter-spacing: 0.12em;
  line-height: 1;
  text-align: left !important;
  text-transform: uppercase;
}
.welcome-hero h1 {
  max-width: 100%;
  margin: 0 !important;
  color: var(--bz-fg) !important;
  font-size: var(--bz-size-h1) !important;
  line-height: var(--bz-line-tight);
  text-align: left !important;
}
.welcome-lede {
  max-width: 720px;
  margin: var(--bz-space-2) 0 0 !important;
  color: var(--bz-fg-mid) !important;
  font-size: var(--bz-size-body) !important;
  line-height: 1.45;
  text-align: left !important;
}
.welcome-workflows {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 0;
  margin-top: var(--bz-space-4);
  border-block: 1px solid var(--bz-border);
}
.welcome-workflow {
  min-width: 0;
  min-height: 88px;
  display: flex;
  flex-direction: column;
  gap: var(--bz-space-2);
  justify-content: center;
  padding: var(--bz-space-3);
  border-right: 1px solid var(--bz-border);
  background: transparent;
}
.welcome-workflow:last-child { border-right: 0; }
.welcome-workflow__label {
  width: fit-content;
  min-height: 22px;
  display: inline-flex;
  align-items: center;
  padding: 0 var(--bz-space-2);
  border: 0;
  border-radius: 0;
  background: transparent;
  color: var(--bz-fg-low);
  font-size: 10px;
  font-weight: 800;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}
.welcome-workflow strong {
  color: var(--bz-fg);
  font-size: 14px;
  line-height: 1.2;
}
.welcome-workflow p {
  margin: 0 !important;
  color: var(--bz-fg-mid) !important;
  font-size: 13px !important;
  line-height: 1.42;
  text-align: left !important;
}
.welcome-trust {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--bz-space-3);
  margin-top: var(--bz-space-3);
}
.welcome-trust__item {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  align-items: center;
  gap: var(--bz-space-3);
  padding: var(--bz-space-3) var(--bz-space-4);
  border: 1px solid var(--bz-border);
  border-radius: var(--bz-r);
  background: color-mix(in srgb, var(--bz-card) 72%, transparent);
  color: var(--bz-fg-mid);
  font-size: 14px;
  line-height: 1.35;
}
.welcome-trust__item .material-symbols-outlined {
  color: var(--bz-emerald-500);
  font-size: 20px;
}
.welcome-actions {
  display: flex;
  justify-content: flex-start;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--bz-space-3);
  margin-top: var(--bz-space-5);
}

@media (max-width: 1180px) {
  .welcome-workflows {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 720px) {
  /* The team toolbar stays on one line at every width: what gives way is folded (company-guide.css, toolbarGivingWay). */
  .company-shell {
    padding: var(--bz-space-3) !important;
  }
  .welcome-hero h1 {
    max-width: 100%;
    font-size: 42px !important;
  }
  .welcome-workflows,
  .welcome-trust {
    grid-template-columns: 1fr;
  }
  .welcome-actions {
    align-items: stretch;
    flex-direction: column;
  }
}

@media (prefers-reduced-motion: reduce) {
  .company-tab *, .company-tab *::before, .company-tab *::after { transition-duration: 0.01ms !important; animation-duration: 0.01ms !important; }
}

.bz-iconbtn--warning {
  color: var(--bz-warning);
  border-color: var(--bz-warning-soft);
}
.bz-iconbtn--warning:hover {
  background: var(--bz-warning-soft);
  color: var(--bz-warning);
}
.bz-iconbtn--success {
  color: var(--bz-emerald-500);
  border-color: var(--bz-emerald-soft);
}
.bz-iconbtn--success:hover {
  background: var(--bz-emerald-soft);
  color: var(--bz-emerald-500);
}
.bz-iconbtn--danger {
  color: var(--bz-danger);
  border-color: var(--bz-danger-soft);
}
.bz-iconbtn--danger:hover {
  background: var(--bz-danger-soft);
  color: var(--bz-danger);
}

/* ───────── Glass card (shared) ───────── */
:deep(.models__activity--payouts) {
  padding: 4em;
  border: 1px solid var(--bz-border);
  border-radius: 4px !important;
  background: var(--bz-card);
}
</style>
