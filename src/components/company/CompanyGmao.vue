<template>
  <section data-i18n-skip class="operations company-screen" :class="{ 'operations--review': reviewQueue }" :aria-label='ui("Opérations maintenance")'>
    <header v-if="!reviewQueue && !integrated" class="ops-heading" :class="{ 'ops-heading--embedded': embedded }">
      <div>
        <p v-if="!embedded" class="ops-overline">{{ ui("ÉQUIPE MAINTENANCE") }}</p>
        <h2 v-if="!embedded" class="fira-sans-condensed-black-italic">{{ ui("Maintenance") }}</h2>
        <p class="ops-subtitle">
          {{ todayLabel }} <span>·</span> {{ clientName || ui("Tous vos clients") }}
        </p>
      </div>
      <button
        class="bz-btn"
        :class="firstSteps ? 'bz-btn--ghost' : 'bz-btn--primary'"
        :disabled="busy"
        @click="edit('workOrder')"
      >
        <span class="material-symbols-outlined" aria-hidden="true">add</span>{{ ui("Nouvelle intervention") }}</button>
    </header>
    <div v-if="integrated && !reviewQueue && !['clients', 'settings'].includes(view)" class="ops-page-toolbar">
      <label data-tour="today-client-filter"><span class="material-symbols-outlined" aria-hidden="true">domain</span>
        <select v-model="clientId" :aria-label="ui('Filtrer par client')">
          <option value="">{{ ui('Tous les clients') }}</option>
          <option v-for="client in data.clients" :key="client.id" :value="client.id">{{ client.name }}</option>
        </select>
      </label>
      <span v-if="view === 'today'" class="ops-subtitle">{{ todayLabel }}</span>
      <div class="ops-page-toolbar__actions">
        <button v-if="['today', 'planning', 'interventions'].includes(view)" data-tour="work-orders-new" type="button" class="bz-btn bz-btn--sm" :class="firstSteps ? 'bz-btn--ghost' : 'bz-btn--primary'" :disabled="busy" @click="edit('workOrder')"><span class="material-symbols-outlined" aria-hidden="true">add</span>{{ ui('Nouvelle intervention') }}</button>
      </div>
    </div>
    <div v-if="!reviewQueue && !integrated" class="ops-context">
      <label
        ><span class="material-symbols-outlined" aria-hidden="true">domain</span
        ><select v-model="clientId" :aria-label='ui("Filtrer par client")'>
          <option value="">{{ ui("Tous les clients") }}</option>
          <option v-for="c in data.clients" :key="c.id" :value="c.id">
            {{ c.name }}
          </option>
        </select></label
      ><span class="ops-local"
        ><span class="material-symbols-outlined" aria-hidden="true">lock</span>{{ ui("Espace local") }}<span class="ops-runtime"
          >{{ ui("· automatisations quand BonzAI est ouvert") }}</span
        ></span
      ><button class="bz-btn bz-btn--ghost" @click="view = 'settings'">
        <span class="material-symbols-outlined" aria-hidden="true">tune</span
        ><span>{{ ui("Réglages") }}</span>
      </button>
    </div>
    <nav v-if="!reviewQueue && !integrated" class="ops-nav" :aria-label='ui("Navigation maintenance")'>
      <button
        v-for="n in navigation"
        :key="n.id"
        :aria-current="view === n.id ? 'page' : undefined"
        @click="
          view = n.id;
          selectedId = null;
        "
      >
        <span class="material-symbols-outlined" aria-hidden="true">{{
          n.icon
        }}</span
        >{{ n.label
        }}<span v-if="n.count" class="ops-count bz-metric">{{ n.count }}</span>
      </button>
    </nav>
    <div v-if="notice" class="ops-notice" :class="{ error }" role="status">
      {{ notice
      }}<button :aria-label='ui("Fermer le message")' @click="notice = ''">×</button>
    </div>
    <div v-if="!gmao" class="ops-empty" role="status">
      <span class="material-symbols-outlined" aria-hidden="true"
        >hourglass_empty</span
      >
      <h3>{{ ui("Chargement des opérations…") }}</h3>
    </div>
    <template v-else-if="!reviewDialogsOnly">
      <template v-if="view === 'today'">
        <CompanyMaintenanceFirstRun
          v-if="!clientId"
          :company-id="store.state.activeId"
          :busy="busy"
          @import="importIntake"
          @open-intake="$emit('open-intake')"
          @open-clients="openFirstClientLink"
          @add-client="edit('client')"
          @visible="guided = $event"
        />
        <CompanyMaintenanceBrief
          data-tour="today-brief"
          :guided="guided && !clientId"
          @prepare-quote="(id, finding) => edit('quote', { workOrderId: id, finding: finding || null })"
          :company-id="store.state.activeId"
          :client-id="clientId"
          :client-name="clientName"
          :has-clients="!!data.clients?.length"
          :sites="(data.sites || []).map((site) => ({ id: site.id, name: site.name, clientId: site.clientId }))"
          :tasks="store.state.issues || []"
          :roles="Object.keys(team?.roles || {})"
          :models="Object.values(team?.roles || {}).map((role) => role?.llm).filter(Boolean)"
          :team-paused="!!team && team.status !== 'active'"
          :create-task="store.createIssue"
          @open-review="$emit('open-review')"
          @open-task="$emit('open-task', $event)"
          @open-cited="$emit('open-cited', $event)"
          @open-order="(id) => open(orders.find((w) => w.id === id) || (data.workOrders || []).find((w) => w.id === id))"
          @open-source="view = 'documents'"
          @open-report="(sourceId) => $emit('open-intake', sourceId)"
          @go="(target, wanted) => { if (target === 'duty') return dutyPanel?.show(); if (target === 'attestations') return attestPanel?.show(wanted); if (target === 'fluids') return fluidYearPanel?.show(wanted); view = target; filter = wanted || 'all'; }"
          @add-client="edit('client')"
          @add-site="(forClient) => edit('site', { clientId: forClient })"
          @changed="store.refreshActive()"
        />
        <CompanyFieldCapture
          v-if="!clientId"
          :company-id="store.state.activeId"
          :sites="(data.sites || []).map((site) => ({ id: site.id, name: site.name }))"
          :orders="(data.workOrders || []).map((w) => ({ id: w.id, title: w.title, siteId: w.siteId, status: w.status, technician: w.technician, updatedAt: w.updatedAt }))"
          :assets="data.assets || []"
          :team-paused="!!team && team.status !== 'active'"
          @open-review="$emit('open-review')"
          @changed="store.refreshActive()"
        />
        <CompanyTechnicianLinks v-if="!clientId" :company-id="store.state.activeId" @open-review="$emit('open-review')" />
        <CompanyTechnicianAvailability v-if="!clientId" :company-id="store.state.activeId" />
        <CompanyDutyHours v-if="!clientId" ref="dutyPanel" :company-id="store.state.activeId" :duty="data.duty" :on-call="data.onCall || []" :sites="(data.sites || []).map((site) => ({ id: site.id, name: site.name }))" :now="now" @changed="store.refreshActive()" />
        <CompanyEquipmentManuals v-if="!clientId" :company-id="store.state.activeId" />
        <CompanyFluidForms v-if="!clientId" :company-id="store.state.activeId" />
        <CompanyRefrigerantYear v-if="!clientId" ref="fluidYearPanel" :company-id="store.state.activeId" @changed="store.refreshActive()" />
        <CompanyMaintenanceAttestations v-if="!clientId" ref="attestPanel" :company-id="store.state.activeId" @changed="store.refreshActive()" />
        <div class="ops-section-head ops-divider"><div><p class="ops-overline">{{ ui("EN DÉTAIL") }}</p><h3>{{ ui("Les dossiers derrière le point du jour") }}</h3></div></div>
        <div class="ops-metrics" data-tour="today-metrics">
          <button
            v-for="m in metrics"
            :key="m.label"
            @click="
              view = m.view;
              filter = m.filter || 'all';
            "
          >
            <span>{{ m.label }}</span
            ><strong class="bz-metric" :class="['tone-' + m.tone, { 'is-none': !Number(m.value) }]">{{
              m.value
            }}</strong
            ><small>{{ m.detail }}</small>
          </button>
        </div>
        <div class="ops-cockpit">
          <section data-tour="today-actions">
            <div class="ops-section-head">
              <div>
                <p class="ops-overline">{{ ui("PROCHAINES ACTIONS") }}</p>
                <h3>{{ ui("Actions à traiter") }}</h3>
              </div>
              <button
                class="bz-btn bz-btn--ghost"
                :disabled="busy"
                @click="
                  act(
                    () => store.runGmaoAutomation(),
                    ui('Contrôles terminés ; propositions à vérifier.'),
                  )
                "
              >
                <span class="material-symbols-outlined" aria-hidden="true"
                  >refresh</span
                >{{ ui("Analyser") }}</button>
            </div>
            <div v-if="!attention.length" class="ops-empty">
              <span class="material-symbols-outlined" aria-hidden="true"
                >task_alt</span
              >
              <h3>
                {{
                  orders.length
                    ? ui("Aucun dossier en attente")
                    : ui("Votre première intervention commence ici")
                }}
              </h3>
              <p>
                {{
                  orders.length
                    ? ui("Les interventions clôturées restent disponibles dans l’historique.")
                    : ui("Ajoutez un client et son site, puis planifiez une intervention.")
                }}
              </p>
              <button
                v-if="!data.clients?.length"
                class="bz-btn"
                :class="firstSteps ? 'bz-btn--ghost' : 'bz-btn--primary'"
                @click="edit('client')"
              >{{ ui("Ajouter un client") }}</button>
            </div>
            <button
              v-for="w in attention.slice(0, 10)"
              :key="w.id"
              class="ops-task"
              @click="open(w)"
            >
              <span
                class="ops-priority"
                :class="'tone-' + (w.priority === 'P0' ? 'danger' : 'muted')"
                >{{ w.priority }}</span
              ><span class="ops-task-main"
                ><small
                  >{{ w.clientOiNumber || w.workOrderNumber }} ·
                  {{ clientFor(w)?.name || siteName(w.siteId) }}</small
                ><strong>{{ w.title }}</strong
                ><span
                  >{{ siteName(w.siteId) }} ·
                  {{ w.assigneeHuman || ui("Intervenant à affecter") }}</span
                ></span
              ><span class="ops-kind" :class="'kind-' + w.type">{{ kindLabel(w) }}</span><span class="ops-process-state" :class="stateFor(w).cls">{{ stateFor(w).label }}</span><span class="ops-next"
                >{{ nextAction(w, scoped.procurements)
                }}<span class="material-symbols-outlined" aria-hidden="true"
                  >arrow_forward</span
                ></span
              >
            </button>
          </section>
          <aside class="ops-day" data-tour="today-agenda">
            <div class="ops-section-head">
              <h3>{{ ui("À l’agenda") }}</h3>
              <button
                class="bz-btn bz-btn--ghost"
                @click="view = 'planning'"
                :aria-label='ui("Ouvrir le planning")'
              >
                <span class="material-symbols-outlined" aria-hidden="true"
                  >arrow_forward</span
                >
              </button>
            </div>
            <p class="ops-subtitle">{{ todayLabel }}</p>
            <p v-if="hoursOn(agendaZone)" class="ops-subtitle ops-hours-zone" data-hours-zone="agenda">{{ hoursOn(agendaZone) }}</p>
            <button
              v-for="w in todayOrders"
              :key="w.id"
              class="ops-agenda-item"
              @click="open(w)"
            >
              <time class="bz-metric">{{ hour(w.scheduledAt, w) }}<small v-if="awayZone(w, agendaZone)">{{ awayZone(w, agendaZone) }}</small></time
              ><span
                ><strong>{{ w.title }}</strong
                ><small
                  >{{ w.assigneeHuman || ui("Non affectée") }} ·
                  {{ siteName(w.siteId) }}</small
                ></span
              >
            </button>
            <p v-if="!todayOrders.length" class="ops-empty-text">{{ ui("Aucune intervention planifiée aujourd’hui.") }}</p>
            <div class="ops-section-head ops-divider"><h3>{{ ui(integrated ? "Inbox" : "À valider") }}</h3></div>
            <button v-if="integrated" class="ops-summary" @click="$emit('open-review')"><span>{{ ui('Pending approvals') }}</span><b class="bz-metric">{{ pendingApprovals }}</b></button>
            <button class="ops-summary" @click="view = 'outbox'">
              <span>{{ ui("Messages préparés") }}</span
              ><b class="bz-metric">{{
                scoped.outbox.filter((m) => m.status === "draft").length
              }}</b></button
            ><button class="ops-summary" @click="view = 'documents'">
              <span>{{ ui("Documents entrants") }}</span
              ><b class="bz-metric">{{ intake.length }}</b>
            </button>
            <p class="ops-runtime-note" v-if="data.automationRuns?.length">{{ ui("Dernier contrôle :") }} {{
                date(
                  data.automationRuns[0].completedAt ||
                    data.automationRuns[0].startedAt,
                )
              }}
              ·
              {{
                data.automationRuns[0].status === "completed"
                  ? ui("terminé")
                  : data.automationRuns[0].status === "failed"
                    ? ui("échec à vérifier")
                    : "en cours"
              }}.
              {{
                data.automationRuns[0].status === "failed"
                  ? data.automationRuns[0].error
                  : ""
              }}
            </p>
            <p class="ops-runtime-note">{{ ui("Les équipes préparent. Vous validez les achats, les messages et les preuves de réalisation.") }}</p>
          </aside>
        </div>
      </template>
      <template v-else-if="view === 'interventions'">
        <div class="ops-toolbar" data-tour="work-orders-filters">
          <label class="ops-search"
            ><span class="material-symbols-outlined" aria-hidden="true"
              >search</span
            ><input
              v-model="search"
              :placeholder='ui("N° OI, client, site, équipement…")'
              :aria-label='ui("Rechercher une intervention")' /></label
          ><select v-model="filter" :aria-label='ui("État des interventions")'>
            <option value="all">{{ ui("Toutes les interventions") }}</option>
            <option value="open">{{ ui("En cours") }}</option>
            <option value="unplanned">{{ ui("À planifier") }}</option>
            <option value="waiting_parts">{{ ui("Pièces attendues") }}</option>
            <option value="restored">{{ ui("Service fait attendu") }}</option>
            <option value="completed">{{ ui("Terminées") }}</option></select
          ><select v-model="kindFilter" :aria-label='ui("Nature des interventions")'>
            <option value="all">{{ ui("Préventif et correctif") }}</option>
            <option value="preventive">{{ ui("Préventif") }}</option>
            <option value="corrective">{{ ui("Correctif") }}</option></select
          ><button
            class="bz-btn bz-btn--ghost"
            data-tour="work-orders-register"
            :disabled="busy"
            @click="
              act(() => store.exportGmaoWeeklyRegister(), ui('Registre exporté.'))
            "
          >
            <span class="material-symbols-outlined" aria-hidden="true"
              >download</span
            >{{ ui("Registre") }}</button>
        </div>
        <p v-if="hoursOn(ordersZone)" class="ops-subtitle ops-hours-zone" data-hours-zone="interventions">{{ hoursOn(ordersZone) }}</p>
        <div class="ops-table-wrap" data-tour="work-orders-table">
          <table class="ops-table">
            <thead>
              <tr>
                <th>{{ ui("Intervention") }}</th>
                <th>{{ ui("Nature") }}</th>
                <th>{{ ui("Client / site") }}</th>
                <th>{{ ui("Date / intervenant") }}</th>
                <th>{{ ui("Avancement") }}</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="w in filteredOrders.slice(0, limit)" :key="w.id" :class="'process-row ' + stateFor(w).cls">
                <td>
                  <button class="ops-title-link" @click="open(w)">
                    <small
                      >{{ w.clientOiNumber || w.workOrderNumber }} ·
                      {{ w.priority }}</small
                    ><strong>{{ w.title }}</strong>
                  </button>
                </td>
                <td><span class="ops-kind" :class="'kind-' + w.type">{{ kindLabel(w) }}</span></td>
                <td>
                  {{ clientFor(w)?.name || ui("Client à renseigner")
                  }}<small>{{ siteName(w.siteId) }}</small>
                </td>
                <td>
                  {{ planningDate(w) ? date(planningDate(w), !!w.scheduledAt, w, !ordersZone) : ui("Sans date")
                  }}<small>{{ w.assigneeHuman || ui("Non affectée") }}</small>
                </td>
                <td>
                  <span class="ops-process-state" :class="stateFor(w).cls">{{ stateFor(w).label }}</span>
                </td>
                <td>
                  <button
                    class="bz-btn bz-btn--ghost"
                    :aria-label='ui("Ouvrir le dossier")'
                    @click="open(w)"
                  >
                    <span class="material-symbols-outlined" aria-hidden="true"
                      >arrow_forward</span
                    >
                  </button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <div v-if="!filteredOrders.length" class="ops-empty">
          <span class="material-symbols-outlined" aria-hidden="true"
            >assignment</span
          >
          <h3>{{ ui("Aucune intervention dans cette vue") }}</h3>
          <p>{{ ui("Modifiez le filtre ou créez votre premier dossier.") }}</p>
        </div>
        <button
          v-if="filteredOrders.length > limit"
          class="bz-btn bz-btn--ghost"
          @click="limit += 30"
        >{{ ui("Afficher la suite (") }}{{ filteredOrders.length - limit }})
        </button>
      </template>
      <template v-else-if="view === 'planning'">
        <CompanyRoutePlanner data-tour="schedule-route-planner" :company-id="store.state.activeId || gmao.companyId" :orders="orders" :time-zone="data.timeZone" />
        <div class="ops-toolbar" data-tour="schedule-toolbar">
          <div class="ops-month">
            <button
              class="bz-btn bz-btn--ghost"
              :aria-label='ui("Période précédente")'
              @click="moveMonth(-1)"
            >
              <span class="material-symbols-outlined" aria-hidden="true"
                >chevron_left</span
              >
            </button>
            <h3>{{ monthLabel }}</h3>
            <button
              class="bz-btn bz-btn--ghost"
              :aria-label='ui("Période suivante")'
              @click="moveMonth(1)"
            >
              <span class="material-symbols-outlined" aria-hidden="true"
                >chevron_right</span
              >
            </button>
          </div>
          <select
            v-model="planningSite"
            :aria-label='ui("Filtrer le site du planning")'
          >
            <option value="">{{ ui("Tous les sites") }}</option>
            <option v-for="s in scoped.sites" :key="s.id" :value="s.id">
              {{ s.name }}
            </option></select
          ><select v-model="technician" :aria-label='ui("Filtrer le technicien")'>
            <option value="">{{ ui("Tous les intervenants") }}</option>
            <option v-for="t in technicians" :key="t">{{ t }}</option></select
          ><select v-model="planMode" :aria-label='ui("Présentation planning")'>
            <option value="month">{{ ui("Mois") }}</option>
            <option value="week">{{ ui("Semaine") }}</option>
            <option value="list">{{ ui("Liste") }}</option></select
          ><button
            class="bz-btn bz-btn--ghost"
            :disabled="busy"
            @click="act(() => store.generateGmaoPreventive(), preventiveNotice)"
          >
            <span class="material-symbols-outlined" aria-hidden="true"
              >event_repeat</span
            >{{ ui("Préparer les 90 prochains jours") }}</button>
        </div>
        <p v-if="hoursOn(planningZone)" class="ops-subtitle ops-hours-zone" data-hours-zone="planning">{{ hoursOn(planningZone) }}</p>
        <div class="ops-legend" data-tour="schedule-legend">
          <span v-for="s in legend" :key="s.code" :class="'process-' + s.code"
            ><i></i>{{ s.label }}</span
          >
        </div>
        <div
          v-if="planMode !== 'list'"
          class="ops-calendar"
          data-tour="schedule-calendar"
          role="grid"
          :aria-label="monthLabel"
        >
          <div
            v-for="day in [ui(&quot;Lun&quot;), ui(&quot;Mar&quot;), ui(&quot;Mer&quot;), ui(&quot;Jeu&quot;), ui(&quot;Ven&quot;), ui(&quot;Sam&quot;), ui(&quot;Dim&quot;)]"
            :key="day"
            class="ops-weekday"
            role="columnheader"
          >
            {{ day }}
          </div>
          <div
            v-for="day in calendarDays"
            :key="dayKey(day)"
            class="ops-calendar-day"
            :class="{
              outside: day.getMonth() !== month.getMonth(),
              today: dayKey(day) === today,
            }"
            role="gridcell"
            :data-day="dayKey(day)"
            :aria-label="gridDay(day)"
          >
            <span class="ops-day-number bz-metric">{{ day.getDate() }}</span
            ><button
              v-for="w in onDay(day)"
              :key="w.id"
              class="ops-calendar-event"
              :class="stateFor(w).cls"
              @click="open(w)"
            >
              <small
                ><span class="ops-kind" :class="'kind-' + w.type">{{ kindLabel(w) }}</span>{{ w.scheduledAt ? hour(w.scheduledAt, w) : ui("Échéance") }}<span v-if="w.scheduledAt && awayZone(w, planningZone)" class="ops-event-zone">{{ awayZone(w, planningZone) }}</span></small
              ><strong>{{ w.title }}</strong
              ><span>{{ w.assigneeHuman || ui("À affecter") }}</span>
              <span class="ops-calendar-event__state">{{ stateFor(w).label }}</span>
            </button>
          </div>
        </div>
        <div
          class="ops-calendar-list"
          :class="{ 'ops-calendar-list--mobile': planMode !== 'list' }"
        >
          <button
            v-for="w in planned"
            :key="w.id"
            class="ops-task"
            @click="open(w)"
          >
            <time
              >{{ date(planningDate(w), !!w.scheduledAt, w, !planningZone)
              }}{{ w.scheduledAt ? "" : ui("· à programmer") }}</time
            ><span class="ops-task-main"
              ><strong>{{ w.title }}</strong
              ><small
                >{{ siteName(w.siteId) }} ·
                {{ w.assigneeHuman || ui("À affecter") }}</small
              ></span
            ><span class="ops-kind" :class="'kind-' + w.type">{{ kindLabel(w) }}</span><span class="ops-process-state" :class="stateFor(w).cls">{{ stateFor(w).label }}</span>
          </button>
          <p v-if="!planned.length" class="ops-empty-text">{{ ui("Aucun créneau sur cette période.") }}</p>
        </div>
        <div class="ops-section-head ops-divider">
          <h3>{{ ui("À planifier") }}<span class="bz-metric">{{ unplanned.length }}</span>
          </h3>
        </div>
        <div class="ops-unscheduled" data-tour="schedule-unplanned">
          <button
            v-for="w in unplanned"
            :key="w.id"
            class="ops-plan-chip"
            @click="edit('schedule', w)"
          >
            <span class="material-symbols-outlined" aria-hidden="true"
              >add_task</span
            ><span
              >{{ w.title }}<small>{{ kindLabel(w) }} · {{ siteName(w.siteId) }}</small></span
            >
          </button>
          <p v-if="!unplanned.length" class="ops-empty-text">{{ ui("Tous les dossiers ouverts disposent d’un créneau.") }}</p>
        </div>
      </template>
      <template v-else-if="view === 'clients'">
        <div class="ops-section-head" data-tour="clients-add">
          <span class="ops-directory-count"><b class="bz-metric">{{ visibleClients.length }}</b> {{ ui('Clients') }}</span>
          <button class="bz-btn bz-btn--primary" @click="edit('client')">{{ ui("Ajouter un client") }}</button>
        </div>
        <div class="ops-client-grid" data-tour="clients-list">
          <article v-for="c in visibleClients" :key="c.id" class="ops-client">
            <div class="ops-client-head">
              <span class="ops-monogram">{{
                c.name.slice(0, 2).toUpperCase()
              }}</span>
              <div>
                <h3>{{ c.name }}</h3>
                <small>{{ c.contactName || ui("Contact à renseigner") }}</small>
              </div>
              <button
                class="bz-btn bz-btn--ghost"
                :aria-label="ui(&quot;Modifier&quot;) + c.name"
                @click="edit('client', c)"
              >
                <span class="material-symbols-outlined" aria-hidden="true"
                  >edit</span
                >
              </button>
            </div>
            <div class="ops-client-contact">
              <span><span class="material-symbols-outlined" aria-hidden="true">mail</span>{{ c.email || ui("Email à renseigner") }}</span>
              <span><span class="material-symbols-outlined" aria-hidden="true">call</span>{{ c.phone || ui("Téléphone à renseigner") }}</span>
            </div>
            <div class="ops-client-stats">
              <span
                ><b class="bz-metric">{{
                  data.sites.filter((s) => s.clientId === c.id).length
                }}</b>{{ ui("sites") }}</span
              ><span
                ><b class="bz-metric">{{
                  clientOrders(c.id).filter((w) => !closed(w)).length
                }}</b>{{ ui("interventions ouvertes") }}</span
              >
            </div>
            <div class="ops-client-actions">
              <button
                class="bz-btn bz-btn--ghost"
                @click="
                  clientId = c.id;
                  view = 'today';
                "
              >{{ ui("Ouvrir le cockpit") }}<span
                  class="material-symbols-outlined"
                  aria-hidden="true"
                  >arrow_forward</span
                ></button
              ><button
                class="bz-btn bz-btn--ghost"
                @click="openClientView(c)"
              >{{ ui("Vue client") }}</button
              ><button
                class="bz-btn bz-btn--ghost"
                @click="edit('site', { clientId: c.id })"
              >{{ ui("Ajouter un site") }}</button
              ><button
                class="bz-btn bz-btn--ghost"
                @click="edit('contract', { clientId: c.id })"
              >{{ ui("Ajouter un contrat") }}</button>
            </div>
            <div class="ops-client-sites">
            <div
              v-for="s in data.sites.filter((s) => s.clientId === c.id)"
              :key="s.id"
              class="ops-site"
            >
              <span class="material-symbols-outlined" aria-hidden="true"
                >location_on</span
              >
              <div>
                <strong>{{ s.name }}</strong
                ><small>{{
                  s.address || s.commune || ui("Adresse à renseigner")
                }}</small>
              </div>
              <button
                class="bz-btn bz-btn--ghost"
                :aria-label="ui(&quot;Modifier le site&quot;) + s.name"
                @click="edit('site', s)"
              >
                <span class="material-symbols-outlined" aria-hidden="true"
                  >edit</span
                >
              </button>
            </div>
            </div>
            <button
              v-for="c2 in data.serviceContracts?.filter(
                (x) => x.clientId === c.id,
              )"
              :key="c2.id"
              class="ops-summary"
              @click="edit('contract', c2)"
            >
              <span
                ><span class="material-symbols-outlined" aria-hidden="true"
                  >description</span
                >
                {{ c2.name }}</span
              ><small>{{ c2.reference || ui("Sans référence") }}</small>
            </button>
          </article>
        </div>
        <div v-if="!visibleClients.length" class="ops-empty" data-tour="clients-empty">
          <span class="material-symbols-outlined" aria-hidden="true"
            >domain_add</span
          >
          <h3>{{ ui("Aucun client") }}</h3>
          <p>{{ ui("Ses contacts, contrats et sites resteront accessibles depuis chaque intervention.") }}</p>
        </div>
        <div v-if="data.sites.some((s) => !s.clientId)" class="ops-divider">
          <h3>{{ ui("Sites à rattacher") }}</h3>
          <button
            v-for="s in data.sites.filter((s) => !s.clientId)"
            :key="s.id"
            class="ops-summary"
            @click="edit('site', s)"
          >
            {{ s.name }}<span>{{ ui("Choisir un client →") }}</span>
          </button>
        </div>
      </template>
      <template v-else-if="view === 'purchasing'">
        <div class="ops-section-head" data-tour="parts-heading">
          <div>
            <p class="ops-overline">{{ ui("APPROVISIONNEMENT") }}</p>
            <h3>{{ ui("Demandes de pièces") }}</h3>
          </div>
          <button class="bz-btn bz-btn--ghost" data-tour="parts-supplier" @click="edit('supplier')">
            <span class="material-symbols-outlined" aria-hidden="true"
              >add</span
            >{{ ui("Fournisseur") }}</button>
        </div>
        <div class="ops-buy-board" data-tour="parts-board">
          <section v-for="lane in purchaseLanes" :key="lane.id">
            <h4>
              {{ lane.label
              }}<span class="bz-metric">{{ purchases(lane).length }}</span>
            </h4>
            <article
              v-for="p in purchases(lane)"
              :key="p.id"
              class="ops-buy-card"
            >
              <small>{{
                woFor(p)?.clientOiNumber || woFor(p)?.workOrderNumber
              }}</small>
              <h3>{{ p.description }}</h3>
              <p>
                {{
                  p.supplierName ||
                  supplierName(p.supplierId) ||
                  ui("Fournisseur à choisir")
                }}
              </p>
              <p v-if="p.amountCents != null" class="bz-metric">
                {{ money(p.amountCents) }}
              </p>
              <span
                class="ops-status"
                :class="
                  'tone-' + (p.status === 'received' ? 'success' : 'warning')
                "
                >{{ statusLabel(p.status) }}</span
              ><small>{{ p.responsible || ui("Responsable à affecter") }}</small>
              <CompanyRecordFlow :company-id="store.state.activeId" kind="partsRequest" :record-id="p.id" :revision="p.updatedAt" @prepare-invoice="$emit('prepare-invoice',$event)" @open-invoice="$emit('open-invoice',$event)" />
              <div class="ops-buy-actions">
                <button class="bz-btn bz-btn--ghost" @click="sharedPurchase=p">{{ $t("teamExchanges.sharePurchase") }}</button>
                <button
                  class="bz-btn bz-btn--primary"
                  v-if="p.status !== 'received'"
                  @click="edit('procurement', p)"
                >{{ ui("Traiter la demande") }}</button
                ><button class="bz-btn bz-btn--ghost" @click="open(woFor(p))">{{ ui("Dossier OI") }}<span
                    class="material-symbols-outlined"
                    aria-hidden="true"
                    >arrow_forward</span
                  >
                </button>
              </div>
            </article>
            <p v-if="!purchases(lane).length" class="ops-empty-text">{{ ui("Aucune demande") }}</p>
          </section>
        </div>

      </template>
      <template v-else-if="view === 'outbox' || reviewQueue">
        <div class="ops-section-head">
          <div>
            <h3>{{ ui(reviewQueue ? "Messages à traiter" : "Messages & reçus") }}</h3>
            <p class="ops-subtitle">{{ ui("Relisez le destinataire, le texte et la pièce jointe avant chaque envoi.") }}</p>
          </div>
          <button
            class="bz-btn bz-btn--ghost"
            @click="$emit('open-connectors')"
          >{{ ui("Configurer les expéditeurs") }}</button>
        </div>
        <label v-if="reviewQueue" class="ops-history-toggle"><input type="checkbox" v-model="showMessageHistory" />{{ ui('Afficher les messages envoyés') }}</label>
        <div v-if="!reviewMessages.length" class="ops-empty-text">
          <span class="material-symbols-outlined" aria-hidden="true"
            >outbox</span
          >
          <h3>{{ ui(reviewQueue ? "Aucun message à traiter" : "Aucun message") }}</h3>
          <p>{{ ui("Ouvrez une intervention pour préparer un email ou un SMS.") }}</p>
          <button
            class="bz-btn bz-btn--primary"
            @click="reviewQueue ? $emit('open-work') : view = 'interventions'"
          >{{ ui("Voir les interventions") }}</button>
        </div>
        <article v-for="m in reviewMessages" :key="m.id" class="ops-message">
          <span class="material-symbols-outlined" aria-hidden="true">{{
            m.channel === "sms" ? "sms" : "mail"
          }}</span>
          <div>
            <small
              >{{ orderReference(woFor(m)) }} · {{ date(m.createdAt, true, woFor(m)) }}</small
            >
            <h3>{{ m.subject }}</h3>
            <p>{{ m.recipient }}</p>
            <span
              class="ops-status"
              :class="
                'tone-' +
                ({ delivered: 'success', failed: 'danger', unknown: 'warning' }[
                  m.status
                ] || 'muted')
              "
              >{{ messageStatus(m) }}</span
            ><small v-if="m.providerId">{{ ui("Reçu :") }}{{ m.providerId }}</small>
            <p v-if="m.receipt?.standIn" class="tone-warning" data-part="stand-in">{{ i18n.t("companyScreen.standInRun") }}</p>
            <!-- Why it stayed, in the owner's language (review 75-A); the review it opens is the way forward. -->
            <p v-if="whyStayed(m)" :class="m.status === 'unknown' ? 'tone-warning' : 'tone-danger'" data-part="why">{{ whyStayed(m) }}</p>
          </div>
          <button
            class="bz-btn bz-btn--ghost"
            @click="edit('messageReview', m)"
          >{{ ui("Ouvrir") }}<span class="material-symbols-outlined" aria-hidden="true"
              >arrow_forward</span
            >
          </button>
        </article>
        <div
          v-if="notificationsToPrepare.length"
          class="ops-divider"
        >
          <h3>{{ ui("Notifications à préparer") }}</h3>
          <button
            v-for="n in notificationsToPrepare"
            :key="n.id"
            class="ops-summary"
            @click="edit('message', { ...n, notificationId:n.id, channel: 'email' })"
          >
            <span>{{ n.subject }}</span
            ><span>{{ ui("Préparer →") }}</span>
          </button>
        </div>
      </template>
      <CompanySiteAliases v-if="view === 'clients'" data-tour="clients-site-names" :company-id="store.state.activeId" :sites="data.sites" />
      <CompanyPricingVersions v-if="view === 'clients'" data-tour="clients-pricing" :company-id="store.state.activeId" :contracts="data.serviceContracts" @changed="store.refreshActive()" />
      <CompanyCasework v-if="view === 'documents' && !reviewQueue" :company-id="store.state.activeId" :time-zone="data.timeZone" />
      <template v-if="view === 'documents' || reviewQueue">
        <div class="ops-section-head">
          <div>
            <h3>{{ ui("Documents à relire") }}</h3>
            <p class="ops-subtitle">{{ ui("Import files to prepare linked records automatically.") }}</p>
          </div>
          <label class="bz-btn bz-btn--primary"
            ><span class="material-symbols-outlined" aria-hidden="true"
              >upload_file</span
            >{{ ui("Importer") }}<input
              class="ops-file"
              type="file"
              multiple
              accept=".docx,.pdf,.png,.jpg,.jpeg,.txt,.md,.csv,.tsv,.xls,.xlsx,.xlsm"
              :disabled="busy"
              @change="importIntake"
          /></label>
        </div>
        <button
          v-for="d in intake"
          :key="d.id"
          class="ops-task"
          @click="edit('intake', d)"
        >
          <span class="material-symbols-outlined" aria-hidden="true"
            >description</span
          ><span class="ops-task-main"
            ><strong>{{ d.originalName }}</strong
            ><small
              >{{ documentTypes[d.documentType] || ui("À identifier") }} ·
              {{ d.error || ui("Suggestion par règles, à vérifier") }}</small
            ></span
          ><span>{{ ui("Relire →") }}</span>
        </button>
        <p v-if="!intake.length" class="ops-empty-text">{{ ui("Aucun document en attente.") }}</p>
      </template>
      <template v-else-if="view === 'settings'">
      <CompanyMaintenanceAutomation data-tour="operations-settings-automation" :company-id="store.state.activeId" :time-zone="data.timeZone" :clients="(data.clients || []).map((c) => ({ id: c.id, name: c.name }))" @changed="store.refreshActive()" />
      <CompanyTeamRouting data-tour="operations-settings-routing" :store="store" />
      <CompanyMaintenanceControls data-tour="operations-settings-controls" :company-id="store.state.activeId" :time-zone="data.timeZone" @changed="store.refreshActive()" @open-work-order="id => open(data.workOrders.find(work => work.id === id))" @open-task="$emit('open-task', $event)" />
      <CompanyGmaoSettings
        data-tour="operations-settings-reference"
        :gmao="data"
        :store="store"
        initial-view="assets"
      />
      </template>
    </template>

    <GmaoDialog
      v-if="selected"
      :title="selected.title"
      :eyebrow="`${selected.clientOiNumber || selected.workOrderNumber} · ${siteName(selected.siteId)}`"
      :busy="busy"
      @close="selectedId = null"
    >
      <div class="ops-dossier">
        <div class="ops-dossier-summary">
          <span class="ops-status" :class="'tone-' + statusTone(selected)">{{
            statusLabel(selected.status)
          }}</span
          ><span>{{ clientFor(selected)?.name || ui("Client à renseigner") }}</span
          ><span
            >{{ selected.priority }} ·
            {{
              selected.type === "preventive" ? ui("Préventif") : ui("Correctif")
            }}</span
          >
        </div>
        <!-- Each contract deadline, read against who was on duty (shared/dutyHours.js), on the team's clock. -->
        <div v-if="deadlinesOf(selected).length" class="ops-dossier-deadlines" role="group" :aria-label="i18n.t('companyScreen.dutyDeadlines')">
          <DeadlineReading v-for="d in deadlinesOf(selected)" :key="d.kind" :deadline="d" :zone="data.duty?.zone || clockOf(selected)" />
        </div>
        <p class="gmao-description">{{ selected.description || ui("Aucune description complémentaire.") }}</p>
        <CompanyWorkflowProgress :stages="processFor(selected).stages" />
        <span class="ops-process-state" :class="stateFor(selected).cls">{{ stateFor(selected).label }}</span>
        <div v-if="processFor(selected).declared && !closed(selected)" class="ops-declared">
          <p><strong>{{ ui("État repris du registre : {state}", {state: processFor(selected).declared.state || ui(processFor(selected).declared.label)}) }}</strong>{{ ui(processFor(selected).declared.confirmable ? "Cet état est déclaré, pas prouvé. Reprenez-le avec sa pièce pour poursuivre le dossier à cette étape." : "Cet état est déclaré, pas prouvé. Le compte-rendu du technicien le confirmera.") }}</p>
          <button v-if="processFor(selected).declared.confirmable" class="bz-btn bz-btn--ghost" :disabled="busy" @click="edit('registerStage', {workOrderId:selected.id})">{{ ui("Reprendre cet état") }}</button>
        </div>
        <CompanyCasework :company-id="store.state.activeId" :work-order-id="selected.id" :time-zone="clockOf(selected)" :documents="documentsFor(selected.id)" :assets="data.assets" :readonly="['completed','cancelled'].includes(selected.status)" />
        <CompanyMaintenanceControls :company-id="store.state.activeId" :work-order-id="selected.id" :time-zone="clockOf(selected)" embedded @changed="store.refreshActive()" @open-task="$emit('open-task', $event)" />
        <CompanyRecordFlow :company-id="store.state.activeId" kind="workOrder" :record-id="selected.id" :revision="selected.updatedAt" @prepare-invoice="$emit('prepare-invoice',$event)" @open-invoice="$emit('open-invoice',$event)" @open-task="$emit('open-task',$event)" />
        <div class="ops-dossier-next">
          <div>
            <small>{{ ui("PROCHAINE ÉTAPE") }}</small>
            <h3>{{ nextAction(selected, scoped.procurements) }}</h3>
          </div>
          <button
            v-if="
              !closed(selected) || selected.billingStatus === 'ready_to_invoice'
            "
            class="bz-btn bz-btn--primary"
            :disabled="busy"
            @click="advance(selected)"
          >{{ ui("Continuer") }}<span class="material-symbols-outlined" aria-hidden="true"
              >arrow_forward</span
            >
          </button>
        </div>
        <CompanyTeamDossiers :company-id="store.state.activeId" :work-order="selected" />
        <section v-if="reportDraft?.workOrderId === selected.id || reportDraftsFor(selected.id).length" class="ops-report-draft">
          <small>{{ ui("BROUILLON DE COMPTE-RENDU") }}</small>
          <template v-if="reportDraft?.workOrderId === selected.id">
          <p v-if="reportDraft.empty">{{ ui("Rien n’est encore consigné sur ce dossier : passages, équipements, pièces et signatures alimentent le compte-rendu.") }}</p>
          <template v-else>
            <p>{{ ui("Assemblé mot pour mot à partir des {count} enregistrement(s) du dossier. Rien n’est envoyé : enregistré, il reste un brouillon parmi les documents du dossier, jamais une preuve ni une pièce jointe.", { count: reportDraft.recordIds.length }) }}</p>
            <textarea readonly rows="12" :value="reportDraft.text" :aria-label="ui('Brouillon de compte-rendu')"></textarea>
            <p v-if="reportDraft.saved" role="status">{{ reportDraft.saved.unchanged ? ui("Aucun changement depuis la révision {revision} : rien de nouveau n’a été enregistré.", reportDraft.saved) : ui("Révision {revision} enregistrée : {filename}", reportDraft.saved) }}</p>
            <div class="ops-dossier-actions"><button class="bz-btn bz-btn--primary" :disabled="busy" @click="saveReportDraft(selected)">{{ ui("Enregistrer dans le dossier") }}</button><button class="bz-btn" :disabled="busy" @click="copyReportDraft">{{ ui("Copier le brouillon") }}</button><button class="bz-btn bz-btn--ghost" @click="reportDraft = null">{{ ui("Fermer") }}</button></div>
          </template>
          </template>
          <ul v-if="reportDraftsFor(selected.id).length" class="ops-report-drafts">
            <li v-for="(d, index) in reportDraftsFor(selected.id)" :key="d.id">
              <span><strong>{{ ui("Révision {revision}", { revision: d.metadata?.revision || 1 }) }}</strong><small>{{ date(d.createdAt, true, selected) }} · {{ ui("{count} enregistrement(s) source", { count: d.metadata?.sourceRecordIds?.length || 0 }) }}</small></span>
              <span class="ops-report-draft-actions"><button class="bz-btn bz-btn--ghost" :disabled="busy" @click="preview(d)">{{ ui("Ouvrir") }}</button><button v-if="index === 0" class="bz-btn" :disabled="busy" @click="produceReport(selected)">{{ ui("Produire le compte-rendu (PDF)") }}</button></span>
            </li>
          </ul>
          <p v-if="reportDocument?.workOrderId === selected.id" role="status">{{ reportDocument.unchanged ? ui("Ce compte-rendu existe déjà dans les documents du dossier : {filename}", reportDocument) : ui("Compte-rendu rangé dans les documents du dossier : {filename}. Rien n’est envoyé : l’envoi au client passe par un message à valider.", reportDocument) }}</p>
        </section>
        <div class="ops-dossier-actions"><button class="bz-btn bz-btn--ghost" :disabled="busy" @click="draftReport(selected)"><span class="material-symbols-outlined" aria-hidden="true">description</span>{{ ui("Rédiger le compte-rendu") }}</button><button v-if="['assigned','acknowledged','en_route','waiting_parts'].includes(selected.status)" class="bz-btn bz-btn--ghost" :disabled="busy" @click="edit('field', {...selected, returned:true})">{{ ui('Enregistrer le compte-rendu reçu du technicien') }}</button><button v-if="selected.billingStatus === 'ready_to_invoice'" class="bz-btn bz-btn--ghost" @click="edit('invoice', {workOrderId:selected.id})">{{ ui('Préparer la facture') }}</button>
          <button
            class="bz-btn bz-btn--ghost"
            :disabled="closed(selected)"
            @click="edit('schedule', selected)"
          >
            <span class="material-symbols-outlined" aria-hidden="true"
              >event</span
            >{{ date(selected.scheduledAt, true, selected) }}</button
          ><button
            class="bz-btn bz-btn--ghost"
            @click="edit('message', { workOrderId: selected.id })"
          >
            <span class="material-symbols-outlined" aria-hidden="true"
              >mail</span
            >{{ ui("Email / SMS") }}</button
          ><button
            class="bz-btn bz-btn--ghost"
            :disabled="busy"
            @click="generate('intervention', selected.id)"
          >
            <span class="material-symbols-outlined" aria-hidden="true"
              >picture_as_pdf</span
            >{{ ui("Bon d’intervention") }}</button
          ><button
            class="bz-btn bz-btn--ghost"
            :disabled="closed(selected)"
            @click="edit('procurement', { workOrderId: selected.id })"
          >
            <span class="material-symbols-outlined" aria-hidden="true"
              >shopping_bag</span
            >{{ ui("Demande achats") }}</button
          ><button
            class="bz-btn bz-btn--ghost"
            v-tip="quoteHeldTip(selected.id)"
            :disabled="!!pricedAtSales(selected.id)"
            @click="edit('quote', { workOrderId: selected.id })"
          >{{ ui("Préparer un devis") }}</button>
        </div>
        <div class="ops-dossier-cols">
          <section>
            <div class="ops-section-head">
              <h3>{{ ui("Documents & finance") }}</h3>
              <label class="bz-btn bz-btn--ghost" :title='ui("Joindre un fichier")'
                ><span class="material-symbols-outlined" aria-hidden="true"
                  >attach_file</span
                ><input
                  class="ops-file"
                  type="file"
                  @change="attachDocument($event, selected.id)"
              /></label>
            </div>
            <SoldWorkLine :pricing="pricedAtSales(selected.id)" :agreed="soldOn(selected.id)" />
            <button
              v-for="q in related('quotes')"
              :key="q.id"
              class="ops-summary"
              @click="edit('quoteReview', q)"
            >
              <span
                ><strong>{{ q.quoteNumber }}</strong
                ><small>{{ statusLabel(q.status) }}</small></span
              ><span class="bz-metric">{{ money(q.totalCents) }}</span></button
            ><button
              v-for="i in related('invoices')"
              :key="i.id"
              class="ops-summary"
              @click="generate('invoice', selected.id, i.id)"
            >
              <span
                >{{ i.invoiceNumber
                }}<small>{{ statusLabel(i.status) }}</small></span
              ><span class="bz-metric">{{ money(i.totalCents) }}</span></button
            ><button
              v-for="d in related('documents')"
              :key="d.id"
              class="ops-document"
              @click="preview(d)"
            >
              <span class="material-symbols-outlined" aria-hidden="true"
                >description</span
              ><span
                >{{ d.filename }}<small>{{ date(d.createdAt, true, selected) }}</small></span
              ><span class="material-symbols-outlined" aria-hidden="true"
                >open_in_new</span
              >
            </button>
            <p v-if="!related('documents').length" class="ops-empty-text">{{ ui("Les preuves et les versions PDF apparaîtront ici.") }}</p>
            <h3 class="ops-divider">{{ ui("Achats & transmissions") }}</h3>
            <button
              v-for="p in related('procurements')"
              :key="p.id"
              class="ops-summary"
              :disabled="['received','cancelled'].includes(p.status)"
              @click="edit('procurement', p)"
            >
              <span
                >{{ p.description
                }}<small>{{
                  p.responsible || ui("Équipe Achats · à prendre en charge")
                }}</small></span
              ><span>{{ statusLabel(p.status) }}<small v-if="p.receiptReference">{{p.receiptReference}}</small></span>
            </button>
            <h3 class="ops-divider">{{ ui("Communications") }}</h3>
            <button
              v-for="m in related('outbox')"
              :key="m.id"
              class="ops-summary"
              @click="edit('messageReview', m)"
            >
              <span
                >{{ m.recipient }}<small>{{ m.subject }}</small></span
              ><span>{{ messageStatus(m) }}</span>
            </button>
          </section>
          <section>
            <h3>{{ ui("Chronologie factuelle") }}</h3>
            <ol class="ops-timeline">
              <li v-for="e in related('events').slice(0, 40)" :key="e.id">
                <small
                  >{{ date(e.happenedAt, true, selected) }} ·
                  {{ e.actorName || e.actorRole || "BonzAI" }}</small
                ><strong>{{
                  e.toStatus ? statusLabel(e.toStatus) : eventLabel(e.eventType)
                }}</strong>
                <p>{{ eventNote(e) }}</p>
                <p v-if="e.evidence?.standIn" class="tone-warning" data-part="stand-in">{{ i18n.t("companyScreen.standInRun") }}</p>
              </li>
            </ol>
          </section>
        </div>
        <button
          v-if="!closed(selected)"
          class="bz-btn bz-btn--ghost tone-danger"
          @click="edit('cancel', selected)"
        >{{ ui("Annuler l’intervention") }}</button>
      </div>
    </GmaoDialog>

    <GmaoDialog
      v-if="editor"
      :title="editorTitle"
      :eyebrow="
        editor.workOrderId ? orderReference(woFor(editor)) : 'ESPACE LOCAL'
      "
      :busy="busy"
      @close="closeEditor"
    >
      <form class="ops-form" @submit.prevent="submitEditor">
        <p v-if="formError" class="ops-notice error" role="alert">
          {{ formError }}
        </p>
        <template v-if="editor.type === 'client'"
          ><label
            >{{ ui("Nom du client") }}<input
              v-model.trim="form.name"
              required
              autofocus /></label
          ><label
            >{{ ui("Contact principal") }}<input v-model.trim="form.contactName" /></label
          ><label>{{ ui("Email") }}<input v-model.trim="form.email" type="email" /></label
          ><label
            >{{ ui("Téléphone") }}<input
              v-model.trim="form.phone"
              placeholder="+33…" /></label
          ><label class="full"
            >{{ ui("Adresse") }}<textarea v-model="form.address" rows="2"></textarea></label
        ></template>
        <template v-if="editor.type === 'supplier'"
          ><label
            >{{ ui("Fournisseur") }}<input
              v-model.trim="form.name"
              required
              autofocus /></label
          ><label>{{ ui("Référence compte") }}<input v-model.trim="form.reference" /></label
          ><label>{{ ui("Email") }}<input v-model.trim="form.email" type="email" /></label
          ><label>{{ ui("Téléphone") }}<input v-model.trim="form.phone" /></label
        ></template>
        <template v-if="editor.type === 'contract'"
          ><label
            >{{ ui("Client") }}<select v-model="form.clientId" required>
              <option v-for="c in data.clients" :key="c.id" :value="c.id">
                {{ c.name }}
              </option>
            </select></label
          ><label
            >{{ ui("Nom du contrat") }}<input v-model.trim="form.name" required /></label
          ><label>{{ ui("Référence") }}<input v-model.trim="form.reference" /></label
          ><label
            >{{ ui("TVA (%)") }}<input
              v-model.number="form.vatRate"
              type="number"
              min="0"
              max="100"
              step="0.1"
              required /></label
          ><label>{{ ui("Début") }}<input v-model="form.startsAt" type="date" /></label
          ><label>{{ ui("Fin") }}<input v-model="form.endsAt" type="date" /></label>
          <CompanyContractPricing class="full" v-model="form.settings.pricingProfile" v-model:confirmed="form.pricingValidated" />
          <fieldset class="full ops-contract-sla"><legend>{{ ui('Messages d’état au client') }}</legend>
            <p class="ops-subtitle">{{ ui('À chaque validation, le client reçoit un message sur l’état de son intervention. Sans cette autorisation, chaque message attend votre envoi dans la boîte d’envoi.') }}</p>
            <p v-if="!statusChannels.length" class="ops-subtitle">{{ ui('Aucun compte d’envoi n’est configuré. Ajoutez un compte email (SendGrid) ou SMS (Twilio) dans Outils pour proposer l’envoi automatique.') }}</p>
            <label v-else class="ops-check"><input v-model="form.statusMailAuto" type="checkbox" />{{ ui('Envoyer automatiquement les messages choisis au client') }}</label>
            <template v-if="form.statusMailAuto && statusChannels.length">
              <div class="full ops-choice-row"><span>{{ ui('Canaux') }}</span><label v-for="c in statusChannels" :key="c" class="ops-check"><input v-model="form.statusMailChannels" type="checkbox" :value="c" />{{ c === 'sms' ? ui('SMS') : ui('Email') }}</label></div>
              <div class="full ops-choice-row"><span>{{ ui('Moments annoncés') }}</span><label v-for="(e, key) in STATUS_UPDATE_EVENTS" :key="key" class="ops-check"><input v-model="form.statusMailEvents" type="checkbox" :value="key" />{{ e.label[i18n.state.locale.startsWith('fr') ? 1 : 0] }}</label></div>
              <label v-if="form.statusMailChannels.includes('email')">{{ ui('Adresse d’expédition') }}<input v-model.trim="form.statusMailSender" type="email" required /></label>
              <label v-if="form.statusMailChannels.includes('sms')">{{ ui('Numéro d’expédition des SMS') }}<input v-model.trim="form.statusMailSmsSender" type="tel" required placeholder="+33…" /></label>
              <label>{{ ui('Responsable qui autorise') }}<input v-model.trim="form.statusMailApprover" required /></label>
              <label class="ops-check full"><input v-model="form.statusMailValidated" type="checkbox" :required="statusMailChanged" />{{ ui('J’autorise l’envoi sans relecture des messages d’état choisis, sans pièce jointe, aux seules coordonnées enregistrées du client. Devis, bons de commande et factures restent validés un à un.') }}</label>
            </template>
          </fieldset>
          <fieldset class="full ops-contract-sla"><legend>{{ ui('Franchise gaz du CCTP 25-004') }}</legend>
            <label class="ops-check"><input v-model="form.useGasProfile" type="checkbox" />{{ ui('Utiliser le profil du document joint') }}</label>
            <template v-if="form.useGasProfile"><p>{{ ui('Seuil pièces : 300 € HT par appareil. Au-delà : déduction de 350 € HT, main-d’œuvre dans la limite de 8 h et déplacement. Le document porte ST 04 ; le fichier porte ST3.') }}</p>
            <label>{{ ui('Section technique applicable') }}<select v-model="form.gasSection" required><option value="">{{ ui('À valider') }}</option><option value="ST3">ST3</option><option value="ST4">ST4</option></select></label>
            <label>{{ ui('Responsable de la validation du contrat') }}<input v-model.trim="form.gasValidator" required /></label><label class="ops-check"><input v-model="form.gasValidated" type="checkbox" required />{{ ui('Je valide ces conditions et le rattachement à la section choisie.') }}</label></template>
          </fieldset>
          <fieldset class="full ops-contract-sla">
            <legend>{{ ui("Délais contractuels, depuis la réception de l’OI") }}</legend>
            <p class="ops-subtitle">{{ ui("Laissez vide en l’absence d’engagement. Ces délais s’appliquent aux nouvelles interventions.") }}</p>
            <div
              v-for="priority in ['P0', 'P1', 'P2', 'P3']"
              :key="priority"
              class="ops-sla-row"
            >
              <strong>{{ priority }}</strong
              ><label
                >{{ ui("Intervention (h)") }}<input
                  v-model.number="form.settings.sla[priority].interventionHours"
                  type="number"
                  min="0"
                  step="0.5" /></label
              ><label
                >{{ ui("Rétablissement (h)") }}<input
                  v-model.number="form.settings.sla[priority].restorationHours"
                  type="number"
                  min="0"
                  step="0.5"
              /></label>
              <label>{{ ui('Maximum downtime (h)') }}<input v-model.number="form.settings.sla[priority].maxDowntimeHours" type="number" min="0" step="0.5" /></label>
              <label class="ops-check"><input v-model="form.settings.sla[priority].onCall" type="checkbox" role="switch" />{{ ui('On-call coverage') }}</label>
            </div></fieldset
        ></template>
        <template v-if="editor.type === 'site'"
          ><label
            >{{ ui("Client") }}<select
              v-model="form.clientId"
              required
              @change="form.serviceContractId = ''"
            >
              <option value="">{{ ui("Choisir un client") }}</option>
              <option v-for="c in data.clients" :key="c.id" :value="c.id">
                {{ c.name }}
              </option>
            </select></label
          ><label
            >{{ ui("Contrat") }}<select v-model="form.serviceContractId">
              <option value="">{{ ui("Sans contrat rattaché") }}</option>
              <option
                v-for="c in data.serviceContracts?.filter(
                  (x) => x.clientId === form.clientId,
                )"
                :key="c.id"
                :value="c.id"
              >
                {{ c.name }}
              </option>
            </select></label
          ><label>{{ ui("Nom du site") }}<input v-model.trim="form.name" required /></label
          ><label
            >{{ ui("Code du site") }}<input v-model.trim="form.trigram" required /></label
          ><label>{{ ui("Commune") }}<input v-model.trim="form.commune" /></label
          ><label>{{ ui("Adresse") }}<input v-model.trim="form.address" /></label
          ><label>{{ ui("Code postal") }}<input v-model.trim="form.postcode" maxlength="10" autocomplete="off" /></label
          ><label>{{ ui("Position (latitude, longitude)") }}<input v-model.trim="form.coordinates" maxlength="40" inputmode="text" autocomplete="off" :placeholder="ui('Ex. 48.8566, 2.3522')" /></label
          ><p class="full ops-subtitle">{{ ui("Facultatif. Sert à estimer les trajets de la semaine proposée, sur cet ordinateur : rien n’est envoyé. Sans position, le code postal donne une estimation plus grossière.") }}</p
        ></template>
        <template v-if="editor.type === 'workOrder'"
          ><label class="full"><ZoneClockInput v-model="form.receivedAt" :label="ui('Call / request received at')" :time-zone="formZone" required /></label><label class="full"
            >{{ ui("Objet de l’intervention") }}<input
              v-model.trim="form.title"
              required
              autofocus
              :placeholder='ui("Ex. Climatisation à l’arrêt · accueil")' /></label
          ><label
            >{{ ui("Site") }}<select
              v-model="form.siteId"
              required
              @change="form.assetId = ''"
            >
              <option value="">{{ ui("Choisir un site") }}</option>
              <option v-for="s in scoped.sites" :key="s.id" :value="s.id">
                {{ s.name }}
              </option>
            </select></label
          ><label
            >{{ ui("Équipement") }}<select v-model="form.assetId">
              <option value="">{{ ui("Non renseigné") }}</option>
              <option
                v-for="a in data.assets.filter((a) => a.siteId === form.siteId)"
                :key="a.id"
                :value="a.id"
              >
                {{ a.assetCode }} · {{ a.equipmentType }}
              </option>
            </select></label
          ><label
            >{{ ui("Nature") }}<select v-model="form.type" required>
              <option value="corrective">{{ ui("Correctif") }}</option>
              <option value="preventive">{{ ui("Préventif") }}</option>
            </select></label
          ><label
            >{{ form.type === 'preventive' ? ui("Date prévue") : ui("Date prévue (facultative)") }}<input
              v-model="form.plannedOn" type="date" :required="form.type === 'preventive'" /></label
          ><label
            >{{ ui("Référence OI client") }}<input
              v-model.trim="form.clientOiNumber" /></label
          ><label
            >{{ ui("Priorité") }}<select v-model="form.priority">
              <option>P0</option>
              <option>P1</option>
              <option>P2</option>
              <option>P3</option>
            </select></label
          ><label class="full"
            >{{ ui("Description") }}<textarea
              v-model="form.description"
              rows="4"
              :placeholder='ui("Symptômes, localisation, accès, contact sur place…")'
            ></textarea>
          </label>
          <p v-if="!scoped.sites.length" class="full">{{ ui("Ajoutez d’abord un site depuis Clients.") }}</p></template
        >
        <template v-if="editor.type === 'schedule'"
          ><label
            ><ZoneClockInput v-model="form.scheduledAt" :label="ui('Début du créneau')" :time-zone="formZone" visit required /></label
          ><label
            >{{ ui("Durée (minutes)") }}<input
              v-model.number="form.durationMinutes"
              type="number"
              min="15"
              max="1440"
              step="15"
              required /></label
          ><label class="full"
            >{{ ui("Intervenant responsable") }}<input
              v-model.trim="form.assigneeHuman"
              list="ops-technicians"
              required
              :placeholder='ui("Nom du technicien")'
            /><datalist id="ops-technicians">
              <option v-for="t in technicians" :key="t">{{ t }}</option>
            </datalist></label
          ><label class="full"
            >{{ ui("Consignes terrain") }}<textarea v-model="form.note" rows="3"></textarea>
          </label>
          <p class="full ops-subtitle">{{ ui("Les conflits de créneau sont contrôlés avant l’enregistrement.") }}</p></template
        >
        <template v-if="editor.type === 'field'"
          ><label v-if="editor.returned" class="full"
            >{{ ui("Compte-rendu du technicien (PDF, image ou classeur)") }}<input type="file" :required="!form.reportDocumentId" @change="saveReturnedReport" /><span v-if="form.reportDocumentId">{{ ui("Compte-rendu conservé dans le dossier") }}</span></label
          ><label
            >{{ ui("Technicien") }}<input
              v-model.trim="form.technicianName"
              required /></label
          ><label><ZoneClockInput v-model="form.startedAt" :label="ui('Heure d’arrivée')" :time-zone="formZone" required /></label><label><ZoneClockInput v-model="form.endedAt" :label="ui('Heure de départ')" :time-zone="formZone" required /></label><label
            >{{ ui("Diagnostic") }}<input v-model.trim="form.diagnosis" required /></label
          ><label class="full"
            >{{ ui("Travaux effectivement réalisés") }}<textarea
              v-model="form.workPerformed"
              rows="4"
              required
            ></textarea></label
          ><label
            >{{ ui("Mesures / contrôles") }}<textarea
              v-model="form.measurements"
              rows="3"
              :placeholder='ui("Une mesure par ligne")'
            ></textarea></label
          ><label
            >{{ ui("Pièces utilisées") }}<textarea
              v-model="form.partsUsed"
              rows="3"
              :placeholder='ui("Une pièce par ligne")'
            ></textarea></label
          ><label class="full"
            >{{ ui("Preuves photo") }}<input
              type="file"
              accept="image/*"
              multiple
              @change="savePhotos"
            /><span
              >{{ form.photoRefs?.length || 0 }}{{ ui("photo(s) conservée(s) dans le dossier") }}</span
            ></label
          ><label
            >{{ ui("Résultat") }}<select v-model="form.outcome">
              <option value="resolved">{{ ui("Travaux terminés") }}</option>
              <option value="waiting">{{ ui("En attente, intervention en cours") }}</option>
              <option value="repair">{{ ui("Réparation / pièces nécessaires") }}</option>
            </select></label
          ><MaintenanceFactFields v-if="form.outcome==='waiting'" class="full" kind="blocker" :model-value="form.blocker||{}" @update:model-value="form.blocker=$event" />
          <label v-if="form.outcome === 'repair'"
            >{{ ui("Circuit réparation") }}<select v-model="form.repairMode">
              <option value="with_quote">{{ ui("Devis client requis") }}</option>
              <option value="without_quote">{{ ui("Selon contrat, sans devis") }}</option>
            </select></label
          ><label v-if="form.outcome === 'repair'" class="full"
            >{{ ui("Besoin à transmettre aux Achats") }}<textarea
              v-model="form.repairDescription"
              rows="2"
              required
            ></textarea>
          </label>
          <p class="full ops-subtitle">{{ ui("L’enregistrement trace ce que le technicien a réalisé ; le service fait client restera à recueillir.") }}</p></template
        >
        <template v-if="editor.type === 'registerStage'">
          <p class="full ops-subtitle">{{ ui("Le registre déclare : {state}. La reprise n’envoie rien au client.", {state: editor.declared?.state || ui(editor.declared?.label || '')}) }}</p>
          <template v-if="editor.declared?.quote">
            <label>{{ ui('Numéro du devis transmis') }}<input v-model.trim="form.quoteNumber" required /></label>
            <label>{{ ui('Montant HT du devis (€)') }}<input v-model.number="form.amount" type="number" min="0" step="0.01" required /></label>
            <label v-if="editor.declared?.order">{{ ui('Référence du bon de commande reçu') }}<input v-model.trim="form.purchaseOrder" required /></label>
            <label>{{ ui('Devis ou commande conservé dans le dossier') }}<select v-model="form.documentId"><option value="">{{ ui('Aucun document') }}</option><option v-for="d in documentsFor(editor.workOrderId)" :key="d.id" :value="d.id">{{ d.filename }}</option></select></label>
            <label class="full">{{ ui('Référence de l’envoi ou de la pièce') }}<input v-model.trim="form.evidenceReference" :required="!form.documentId" /></label>
          </template>
          <p v-else class="full ops-subtitle">{{ ui('Le dossier passera à « Devis à préparer » : la demande de proforma devient la prochaine étape.') }}</p>
          <label class="ops-check full"><input v-model="form.confirmed" type="checkbox" required />{{ ui('Je confirme cet état et les pièces associées.') }}</label>
        </template>
        <template v-if="editor.type === 'process'">
          <template v-if="editor.step === 'purchase_order_signed'"><label>{{ ui('Signataire du BC') }}<input v-model.trim="form.signer" required /></label><label>{{ ui('Bon de commande à signer ou déjà signé') }}<select v-model="form.documentId" required><option value="">{{ ui('Choisir un document') }}</option><option v-for="doc in documentsFor(editor.workOrderId)" :key="doc.id" :value="doc.id">{{ doc.filename }}</option></select></label><CompanyPdfSignature v-if="form.documentId && documentsFor(editor.workOrderId).find(d => d.id === form.documentId)?.mimeType === 'application/pdf'" :key="form.documentId" class="full" :document="documentsFor(editor.workOrderId).find(d => d.id === form.documentId)" :signer="form.signer || ''" @signed="saveSignedOrder" /><label class="full">{{ ui('Joindre le bon de commande') }}<input type="file" accept=".pdf,image/*" @change="attachDocument($event, editor.workOrderId)" /></label></template>
          <template v-if="['purchase_order_returned','service_acceptance_requested'].includes(editor.step)">
            <p class="full ops-subtitle">{{ ui('Préparez et validez l’email, puis sélectionnez son reçu d’envoi. Un brouillon ne valide pas cette étape.') }}</p>
            <button type="button" class="bz-btn bz-btn--ghost full" @click="prepareProcessEmail">{{ ui('Préparer l’email') }}</button>
            <label class="full">{{ ui('Email transmis au client') }}<select v-model="form.outboxId" required><option value="">{{ ui('Choisir un envoi confirmé') }}</option><option v-for="mail in data.outbox.filter(m => m.workOrderId === editor.workOrderId && ['submitted','delivered'].includes(m.status) && m.channel === 'email')" :key="mail.id" :value="mail.id">{{ mail.subject }} · {{ mail.recipient }} · {{ statusLabel(mail.status) }}</option></select></label>
          </template>
          <p v-if="editor.step === 'billing_requested'" class="full ops-subtitle">{{ ui('Le dossier sera marqué à facturer. La facture reste à établir par le service facturation.') }}</p>
          <template v-if="editor.step === 'close'"><label>{{ ui('Nom du signataire client') }}<input v-model.trim="form.customerSignatory" required /></label><label>{{ ui('Référence de l’accord de clôture') }}<input v-model.trim="form.evidenceReference" required /></label></template>
          <label class="ops-check full"><input v-model="form.confirmed" type="checkbox" required />{{ ui('Je confirme cette validation et les preuves associées.') }}</label>
        </template>
        <template v-if="editor.type === 'acceptance'"
          ><label
            >{{ ui("Référence du service fait") }}<input
              v-model.trim="form.reference"
              required /></label
          ><label
            >{{ ui("Nom du signataire client") }}<input
              v-model.trim="form.customerSignatory"
              required /></label
          ><label class="full"
            >{{ ui("Document signé") }}<select v-model="form.documentId">
              <option value="">{{ ui("Déclaration du responsable, signataire nommé") }}</option>
              <option
                v-for="d in documentsFor(editor.workOrderId)"
                :key="d.id"
                :value="d.id"
              >
                {{ d.filename }}
              </option>
            </select></label
          ><label class="ops-check full"
            ><input v-model="form.confirmed" type="checkbox" required />{{ ui("Je confirme avoir reçu le service fait de ce client.") }}</label
          ></template
        >
        <template v-if="editor.type === 'procurement'"
          ><label class="full"
            >{{ ui("Besoin fournisseur") }}<textarea
              v-model="form.description"
              rows="3"
              required
            ></textarea></label
          ><label
            >{{ ui("Fournisseur") }}<select v-model="form.supplierId">
              <option value="">{{ ui("À choisir") }}</option>
              <option v-for="s in data.suppliers" :key="s.id" :value="s.id">
                {{ s.name }}
              </option>
            </select></label
          ><label
            >{{ ui("Responsable achats") }}<input
              v-model.trim="form.responsible"
              required /></label
          ><label v-if="form.id"
            >{{ ui("Avancement") }}<select v-model="form.status">
              <option v-for="s in procurementStates" :key="s" :value="s">
                {{ statusLabel(s) }}
              </option>
            </select></label
          ><label
            >{{ ui("Montant HT (€)") }}<input
              v-model.number="form.amount"
              type="number"
              min="0"
              step="0.01" /></label
          ><label
            >{{ ui("Référence proforma") }}<input
              v-model.trim="form.proformaReference"
              :required="form.status === 'proforma_received'" /></label
          ><label
            >{{ ui("Pièce proforma") }}<select v-model="form.proformaDocumentId">
              <option value="">{{ ui("Non jointe") }}</option>
              <option
                v-for="d in documentsFor(editor.workOrderId)"
                :key="d.id"
                :value="d.id"
              >
                {{ d.filename }}
              </option>
            </select></label
          ><label
            >{{ ui("Commande fournisseur") }}<input
              v-model.trim="form.orderReference"
              :required="form.status === 'ordered'" /></label
          ><label
            >{{ ui("Bon de livraison") }}<input
              v-model.trim="form.receiptReference"
              :required="
                ['received', 'partially_received'].includes(form.status)
              "
          /></label>
          <div class="full">
            <div class="ops-section-head">
              <h4>{{ ui("Lignes de commande") }}</h4>
              <button
                type="button"
                class="bz-btn bz-btn--ghost"
                @click="
                  form.items.push({ label: '', quantity: 1, received: 0 })
                "
              >{{ ui("Ajouter une ligne") }}</button>
            </div>
            <div v-for="(line, i) in form.items" :key="i" class="ops-line">
              <label>{{ ui("Pièce") }}<input v-model.trim="line.label" required /></label
              ><label
                >{{ ui("Quantité") }}<input
                  v-model.number="line.quantity"
                  type="number"
                  min="1"
                  required /></label
              ><label
                >{{ ui("Reçue") }}<input
                  v-model.number="line.received"
                  type="number"
                  min="0"
                  :max="line.quantity"
                  required
              /></label>
            </div>
          </div>
          <label
            v-if="
              [
                'ordered',
                'received',
                'partially_received',
                'cancelled',
              ].includes(form.status)
            "
            class="ops-check full"
            ><input v-model="form.confirmed" type="checkbox" required />{{ ui("Je confirme cette opération et ses références. Aucun achat n’est passé automatiquement.") }}</label
          ><button
            v-if="form.id && form.status === 'requested' && supplierEmail(form.supplierId)"
            type="button"
            class="bz-btn bz-btn--ghost full"
            @click="prepareSupplierEmail"
          >{{ ui("Préparer l’email de demande au fournisseur") }}</button
          ><p v-else-if="form.id && form.status === 'requested'" class="full ops-subtitle">{{ ui("Choisissez un fournisseur avec une adresse email pour préparer la demande de proforma.") }}</p
          ><button
            v-if="form.status === 'proforma_received'"
            type="button"
            class="bz-btn bz-btn--ghost full"
            @click="
              edit('quote', {
                workOrderId: editor.workOrderId,
                procurementId: form.id,
                parts: form.amount || 0,
              })
            "
          >{{ ui("Préparer le devis client à partir de cette proforma") }}</button></template
        >
        <div v-if="editor.type === 'quote' && editor.finding" class="quote-need full">
          <strong>{{ ui("Ce que le technicien dit de la suite") }}</strong>
          <span>{{ editor.finding.label }} · {{ editor.finding.nextAction }}</span>
          <ul v-if="editor.finding.estimate">
            <li v-if="editor.finding.estimate.hours">{{ ui("Main-d’œuvre : {hours} h", { hours: editor.finding.estimate.hours }) }}</li>
            <li v-for="(p, i) in editor.finding.estimate.parts" :key="i">{{ p.quantity ? `${p.quantity} × ${p.name}` : ui("{name} : quantité non indiquée", { name: p.name }) }}<template v-if="p.reference"> ({{ p.reference }})</template></li>
          </ul>
          <small>{{ editor.finding.estimate ? ui("Heures reprises dans le devis ; les pièces restent à chiffrer. Aucun prix n’est proposé.") : ui("Le technicien n’a indiqué ni heures ni quantités : elles restent à saisir. Aucun prix n’est proposé.") }}</small>
        </div>
        <template v-if="['quote', 'invoice'].includes(editor.type)"
          ><template v-if="editor.type==='quote' && quotePricingProfile?.id==='contract' && form.quoteType==='outside_bpu'"><label v-for="[key,label] in [['parts','pièces'],['labor','main-d’œuvre'],['travel','déplacement'],['access','accès / levage']]" :key="key" v-show="!(key==='parts' && form.partsFromEvidence)">{{ui('Justificatif')}} · {{ui(label)}}<input v-model="form[key+'Evidence']" :placeholder="ui('Document, référence ou relevé validé')" /></label></template><label v-if="editor.type === 'quote'"><input v-model="form.partsFromEvidence" type="checkbox" />{{ui('Reprendre les pièces du dossier · hors fourniture client')}}</label><label v-if="editor.type === 'quote'">{{ui('Date d’application du tarif')}}<input v-model="form.pricingDate" type="date" :placeholder="ui('Date de réception par défaut')" /></label><label v-if="editor.type === 'quote' && quotePricingProfile && form.quoteType === 'outside_bpu'">{{ ui('Contract equipment category') }}<select v-model="form.pricingCategory" required><option value="">{{ ui('Select a category') }}</option><option v-for="rule in pricingRules" :key="rule.id" :value="rule.id">{{ ui(rule.label) }}</option></select></label><label v-if="editor.type === 'quote'"
            >{{ ui("Méthode") }}<select v-model="form.quoteType">
              <option value="bpu">{{ ui("Pièces + main-d’œuvre") }}</option>
              <option value="outside_bpu">{{ ui("Franchise contractuelle + coefficient") }}</option>
              <option value="improvement">{{ ui("Amélioration + coefficient") }}</option>
            </select></label
          ><SoldWorkLine v-if="editor.type === 'invoice'" invoice :agreed="soldOn(editor.workOrderId)" /><label
            >{{ editor.type === "quote" ? ui("Pièces HT (€)") : ui("Montant HT (€)")
            }}<input
              v-model.number="form.parts"
              :disabled="editor.type==='quote' && form.partsFromEvidence"
              type="number"
              min="0"
              step="0.01"
              required /></label
          ><template v-if="editor.type === 'quote'"
            ><label
              >{{ ui("Main-d’œuvre HT (€)") }}<input
                v-model.number="form.labor"
                type="number"
                min="0"
                step="0.01" /></label
            ><label
              >{{ ui("Déplacement HT (€)") }}<input
                v-model.number="form.travel"
                type="number"
                min="0"
                step="0.01" /></label
            ><label>{{ui('Accès / levage HT (€)')}}<input v-model.number="form.access" type="number" min="0" step="0.01" /></label><label>{{ ui("Heures de main-d’œuvre") }}<input v-model.number="form.laborHours" type="number" min="0" step="0.25" /></label><label v-if="form.quoteType !== 'bpu'"
              >{{ ui("Coefficient contractuel") }}<input
                v-model.number="form.coefficient"
                type="number"
                min="0"
                step="0.01" /></label
            ><label v-if="form.quoteType === 'outside_bpu'"
              >{{ ui("Franchise (€)") }}<input
                v-model.number="form.franchise"
                type="number"
                min="0"
                step="0.01" /></label></template
          ><label
            >{{ ui("TVA (%)") }}<input
              v-model.number="form.vatRate"
              type="number"
              min="0"
              max="100"
              step="0.1"
          /></label>
          <p v-if="rateMissing" class="full ops-rate-missing" data-vat-missing>{{ $t(form.rateUnrecorded ? "companyScreen.vatRateNotOnRecord" : "companyScreen.vatRateToEnter") }}</p>
          <div class="ops-dossier-next full">
            <span>{{ ui("Total TTC") }}</span
            ><strong :class="{ 'bz-metric': !rateMissing }">{{
              quotePreview.error ? ui("À vérifier") : rateMissing ? $t("companyScreen.vatRateMissing") : money(quotePreview.totalCents)
            }}</strong>
          </div><p v-if="quotePreview.error" class="full" role="alert">{{quotePreview.error}}</p></template
        >
        <template v-if="editor.type === 'quoteReview'"
          ><div class="ops-dossier-next full">
            <span>{{ form.quoteNumber }} · {{ statusLabel(form.status) }}</span
            ><strong class="bz-metric">{{ money(form.totalCents) }}</strong>
          </div>
          <button
            type="button"
            class="bz-btn bz-btn--ghost full"
            :disabled="busy"
            @click="generate('quote', form.workOrderId, form.id)"
          >{{ ui("Ouvrir le PDF / préparer l’envoi") }}</button
          ><template v-if="['sent', 'accepted'].includes(form.status)"
            ><label
              >{{ ui("Décision client") }}<select v-model="form.nextStatus">
                <option v-if="form.status === 'sent'" value="accepted">{{ ui("Accord reçu") }}</option>
                <option v-if="form.status === 'sent'" value="rejected">{{ ui("Refus reçu") }}</option>
                <option
                  v-if="form.status === 'accepted'"
                  value="purchase_order_received"
                >{{ ui("Bon de commande reçu") }}</option>
              </select></label
            ><label
              >{{ ui("Référence de la preuve") }}<input
                v-model.trim="form.evidenceReference"
                required
                :placeholder='ui("Email du client, document signé…")' /></label
            ><label v-if="form.nextStatus === 'purchase_order_received'"
              >{{ ui("Référence BC client") }}<input
                v-model.trim="form.purchaseOrder"
                required /></label
            ><label class="ops-check full"
              ><input v-model="form.confirmed" type="checkbox" required />{{ ui("Je confirme avoir reçu cette décision client.") }}</label
            ></template
          ></template
        >
        <template v-if="editor.type === 'message'"
          ><label
            >{{ ui("Canal") }}<select v-model="form.channel" @change="changeChannel">
              <option value="email" :disabled="!statusChannels.includes('email')">{{ ui("Email · avec PDF possible") }}{{ statusChannels.includes('email') ? '' : " " + ui("· compte non configuré") }}</option>
              <option value="sms" :disabled="!statusChannels.includes('sms')">{{ ui("SMS · texte") }}{{ statusChannels.includes('sms') ? '' : " " + ui("· compte non configuré") }}</option>
            </select></label
          ><label
            >{{ ui("Destinataire") }}<input
              v-model.trim="form.recipient"
              :type="form.channel === 'email' ? 'email' : 'tel'"
              required
              :placeholder="
                form.channel === 'sms' ? '+33…' : 'client@entreprise.fr'
              " /></label
          ><label class="full"
            >{{ ui("Expéditeur configuré") }}<input
              v-model.trim="form.sender"
              :type="form.channel === 'email' ? 'email' : 'tel'"
              required
              :placeholder='ui("Adresse vérifiée SendGrid ou numéro Twilio")' /></label
          ><label v-if="form.channel === 'email'" class="full"
            >{{ ui("Objet") }}<input v-model.trim="form.subject" required /></label
          ><label class="full"
            >{{ ui("Message") }}<textarea
              v-model="form.message"
              rows="5"
              required
            ></textarea></label
          ><label v-if="form.channel === 'email'" class="full"
            >{{ ui("Pièce jointe · version conservée") }}<select v-model="form.documentId">
              <option value="">{{ ui("Sans pièce jointe") }}</option>
              <option
                v-for="d in documentsFor(editor.workOrderId)"
                :key="d.id"
                :value="d.id"
              >
                {{ d.filename }}
              </option>
            </select></label
          ></template
        >
        <template v-if="editor.type === 'messageReview'"
          ><dl class="ops-review full">
            <div>
              <dt>{{ ui("Destinataire") }}</dt>
              <dd>{{ form.recipient }}</dd>
            </div>
            <div>
              <dt>{{ ui("Expéditeur") }}</dt>
              <dd>{{ form.sender }}</dd>
            </div>
            <div>
              <dt>{{ ui("État") }}</dt>
              <dd>
                {{ messageStatus(form) }} · {{ ui("Version") }} {{ form.revision }}
              </dd>
            </div>
          </dl>
          <p v-if="whyStayed(form)" class="full" :class="form.status === 'unknown' ? 'tone-warning' : 'tone-danger'" data-part="why">{{ whyStayed(form) }}</p>
          <div class="ops-message-preview full">
            <h3>{{ form.subject }}</h3>
            <p>{{ form.message }}</p>
          </div>
          <button
            v-if="form.documentId"
            type="button"
            class="bz-btn bz-btn--ghost full"
            @click="
              preview(data.documents.find((d) => d.id === form.documentId))
            "
          >
            <span class="material-symbols-outlined" aria-hidden="true"
              >attach_file</span
            >{{
              data.documents.find((d) => d.id === form.documentId)?.filename ||
              ui("Pièce indisponible")
            }}</button
          ><label
            v-if="['draft', 'failed'].includes(form.status)"
            class="ops-check full"
            ><input v-model="form.confirmed" type="checkbox" required />{{ ui("J’autorise l’envoi réel de cette version à ce destinataire, pièce jointe incluse.") }}</label
          ><template v-if="form.status === 'unknown'"
            ><p class="full">{{ ui("Le fournisseur a peut-être accepté ce message. Vérifiez son journal avant toute relance.") }}</p>
            <label
              >{{ ui("Résultat vérifié") }}<select v-model="form.resolution">
                <option value="submitted">{{ i18n.t("companyScreen.sendVerifiedSent") }}</option>
                <option value="failed">{{ i18n.t("companyScreen.sendVerifiedUnsent") }}</option>
              </select></label
            ><label v-if="form.resolution === 'submitted'"
              >{{ i18n.t("companyScreen.sendReceiptIfAny") }}<input
                v-model="form.providerId" /></label
            ><label class="full"
              >{{ ui("Preuve de la vérification") }}<textarea
                v-model="form.evidence"
                required
              ></textarea></label
          ></template>
          <!-- A real sending and a checked result are the owner's: they go under their name (review 75-C). -->
          <label v-if="['draft', 'failed', 'unknown'].includes(form.status)" class="full" data-part="sent-by"
            >{{ i18n.t("companyScreen.ownerName") }}<input v-model.trim="form.sentBy" type="text" maxlength="120" required /></label>
          <p
            v-if="['submitted', 'delivered'].includes(form.status)"
            class="full ops-subtitle"
          >
            {{
              form.providerId
                ? ui("Reçu :") + form.providerId
                : ui("Le fournisseur n’a pas fourni d’identifiant consultable.")
            }}
          </p></template
        >
        <template v-if="editor.type === 'intake'">
          <button
            v-if="form.blobId"
            type="button"
            class="bz-btn bz-btn--ghost full"
            @click="
              preview({
                blobId: form.blobId,
                blobExt: form.originalName.split('.').pop().toLowerCase(),
                filename: form.originalName,
                mimeType: form.mimeType,
              })
            "
          >{{ ui("Ouvrir le document original") }}</button>
          <p class="full">
            {{ form.originalName }} ·
            {{
              form.error || ui("Relisez les champs proposés avant rattachement.")
            }}
          </p>
          <label
            >{{ ui("Type de pièce") }}<select v-model="form.documentType">
              <option
                v-for="(label, key) in documentTypes"
                :key="key"
                :value="key"
              >
                {{ label }}
              </option>
            </select></label
          ><label
            >{{ ui("Intervention") }}<select v-model="form.workOrderId">
              <option value="">{{ ui("Créer une OI (si type OI)") }}</option>
              <option v-for="w in orders" :key="w.id" :value="w.id">
                {{ orderReference(w) }} · {{ w.title }}
              </option>
            </select></label
          ><template
            v-if="form.documentType === 'work_order' && !form.workOrderId"
            ><label
              >{{ ui("Site") }}<select v-model="form.siteId" required>
                <option v-for="s in scoped.sites" :key="s.id" :value="s.id">
                  {{ s.name }}
                </option>
              </select></label
            ><label>{{ ui("Objet") }}<input v-model="form.title" required /></label
            ><label
              >{{ ui("Priorité confirmée") }}<select v-model="form.priority" required>
                <option>P0</option>
                <option>P1</option>
                <option>P2</option>
                <option>P3</option>
              </select></label
            ></template
          ><label v-for="(label, key) in intakeFields" :key="key"
            >{{ label }}<input v-model="form.extractedData[key]" /></label
          ><label v-if="form.documentType === 'supplier_proforma'" class="full"
            >{{ ui("Demande achats") }}<select v-model="form.procurementId" required>
              <option
                v-for="p in data.procurements.filter(
                  (p) => p.workOrderId === form.workOrderId,
                )"
                :key="p.id"
                :value="p.id"
              >
                {{ p.description }}
              </option>
            </select></label
          >
          <label v-if="form.documentType === 'supplier_proforma'"
            >{{ ui("Montant HT de la proforma (€)") }}<input
              v-model.number="form.intakeAmount"
              type="number"
              min="0"
              step="0.01"
              required
          /></label>
          <label v-if="form.documentType === 'purchase_order'" class="full"
            >{{ ui("Devis concerné") }}<select v-model="form.quoteId" required>
              <option
                v-for="q in data.quotes.filter(
                  (q) => q.workOrderId === form.workOrderId,
                )"
                :key="q.id"
                :value="q.id"
              >
                {{ q.quoteNumber }} · {{ money(q.totalCents) }}
              </option>
            </select></label
          >
          <details class="full">
            <summary>{{ ui("Texte extrait") }}</summary>
            <p class="ops-extracted">
              {{ form.extractedText || ui("Aucun texte disponible.") }}
            </p>
          </details>
          <label class="ops-check full"
            ><input v-model="form.confirmed" type="checkbox" required />{{ ui("J’ai vérifié les champs et le rattachement.") }}</label
          ></template
        >
        <template v-if="editor.type === 'cancel'"
          ><p class="full">{{ ui("L’intervention sera annulée et conservée dans l’historique.") }}</p>
          <label class="full"
            >{{ ui("Motif") }}<textarea v-model="form.note" required></textarea></label
          ><label class="ops-check full"
            ><input v-model="form.confirmed" type="checkbox" required />{{ ui("Confirmer l’annulation de cette intervention.") }}</label
          ></template
        >
        <footer class="full">
          <button
            type="button"
            class="bz-btn bz-btn--ghost"
            :disabled="busy"
            @click="closeEditor"
          >{{ ui("Fermer") }}</button
          ><button
            v-if="submitLabel"
            v-tip="saveHeldTip"
            class="bz-btn bz-btn--primary"
            :disabled="busy || rateMissing"
          >
            {{ busy ? ui("En cours…") : submitLabel }}
          </button>
        </footer>
      </form>
    </GmaoDialog>
    <GmaoDialog
      v-if="clientPortal"
      :title="clientPortal.view.client.name"
      :eyebrow='ui("VUE CLIENT · PLANNING PRÉVENTIF ET INTERVENTIONS")'
      :busy="busy"
      @close="clientPortal = null"
      ><p class="ops-portal-note">{{ ui("Ce que ce client peut voir : ses sites, le planning préventif et l’état de ses interventions. Ni prix, ni noms des techniciens, ni notes internes.") }}</p>
      <iframe class="ops-portal" sandbox="" :srcdoc="clientPortal.html" :title='ui("Vue client")'></iframe>
      <div class="ops-dossier-actions">
        <button class="bz-btn bz-btn--ghost" @click="clientFile('planningCsv')">{{ ui("Planning préventif (CSV)") }}</button>
        <button class="bz-btn bz-btn--ghost" @click="clientFile('workOrdersCsv')">{{ ui("Interventions (CSV)") }}</button>
        <button class="bz-btn bz-btn--primary" @click="clientFile('workbook')">{{ ui("Classeur complet (XLSX)") }}</button>
      </div>
      <CompanyExportMapping :company-id="store.state.activeId" :client-id="remote.clientId" :mapping="clientPortal.mapping" :files="clientPortal.files" @download="clientFile" @saved="refreshClientPortal" />
      <section class="ops-remote">
        <h3>{{ ui("Accès à distance") }}</h3>
        <p class="ops-portal-note">{{ ui("Un lien donne à ce client la vue ci-dessus et ses exports, en lecture seule. Il est servi par cet ordinateur : l’application doit rester ouverte, et le lien n’est joignable de l’extérieur que par le tunnel ou le serveur mandataire que vous installez.") }}</p>
        <p class="ops-remote-state" :class="{ on: remote.portal?.listening }">
          {{ remote.portal?.listening ? ui("En écoute sur cet ordinateur seulement : {address}", { address: remote.portal.address }) : remote.portal?.error ? ui("Le port {port} est indisponible. Choisissez-en un autre.", { port: remote.portal.port }) : ui("Aucune écoute : aucun lien actif.") }}
        </p>
        <form class="ops-remote-form" @submit.prevent="saveRemoteSettings">
          <label>{{ ui("Adresse publique de votre tunnel") }}<input v-model.trim="remote.publicUrl" type="url" placeholder="https://suivi.exemple.fr" /></label>
          <label>{{ ui("Port local") }}<input v-model.number="remote.port" type="number" min="1024" max="65535" required /></label>
          <button class="bz-btn bz-btn--ghost" :disabled="busy">{{ ui("Enregistrer") }}</button>
        </form>
        <form class="ops-remote-form" @submit.prevent="createRemoteLink">
          <label>{{ ui("Responsable qui ouvre l’accès") }}<input v-model.trim="remote.approvedBy" required /></label>
          <label>{{ ui("Validité") }}<select v-model.number="remote.days"><option :value="30">{{ ui("30 jours") }}</option><option :value="90">{{ ui("90 jours") }}</option><option :value="365">{{ ui("1 an") }}</option></select></label>
          <label class="ops-check ops-remote-confirm"><input v-model="remote.confirmed" type="checkbox" required />{{ ui("J’ouvre à {client} un accès à distance à son planning et à ses interventions.", { client: clientPortal.view.client.name }) }}</label>
          <button class="bz-btn bz-btn--primary" :disabled="busy || !remote.confirmed">{{ ui("Créer un lien") }}</button>
        </form>
        <div v-if="remote.created" class="ops-remote-new" role="status">
          <strong>{{ ui("Lien créé. Copiez-le maintenant : il ne sera plus affiché.") }}</strong>
          <code>{{ remote.created }}</code>
          <button class="bz-btn bz-btn--ghost" @click="copyRemoteLink">{{ ui("Copier le lien") }}</button>
          <small v-if="!remote.portal?.publicUrl">{{ ui("Sans adresse publique, ce lien ne fonctionne que sur cet ordinateur.") }}</small>
        </div>
        <ul v-if="remote.links.length" class="ops-remote-links">
          <li v-for="l in remote.links" :key="l.id" :class="{ off: linkState(l) !== 'active' }">
            <div>
              <strong>{{ linkState(l) === 'active' ? ui("Actif") : linkState(l) === 'revoked' ? ui("Révoqué") : ui("Expiré") }}</strong>
              <small>{{ ui("Ouvert par {name} le {date}, valable jusqu’au {until}", { name: l.createdBy, date: date(l.createdAt, false), until: date(l.expiresAt, false) }) }}</small>
              <small>{{ l.accessCount ? ui("{count} consultation(s), la dernière le {date}", { count: l.accessCount, date: date(l.lastAccessAt) }) : ui("Jamais consulté") }}</small>
              <small v-if="l.canApprove && linkState(l) === 'active'">{{ ui("Ce lien montre au client ses devis envoyés et lui permet de donner son accord. Un accord n’est pas un bon de commande : le devis n’est accepté que lorsque vous l’acceptez dans le point du jour.") }}</small>
              <small v-if="l.canRequest && linkState(l) === 'active'">{{ ui("Ce lien permet au client de soumettre une demande. Chaque demande attend votre décision dans le point du jour.") }}</small>
            </div>
            <template v-if="linkState(l) === 'active'">
              <button v-if="l.canRequest" class="bz-btn bz-btn--ghost" :disabled="busy" @click="setLinkRequests(l, false)">{{ ui("Retirer les demandes") }}</button>
              <button v-else-if="remote.asking !== l.id" class="bz-btn bz-btn--ghost" :disabled="busy" @click="remote.asking = l.id">{{ ui("Autoriser les demandes") }}</button>
              <button v-else class="bz-btn bz-btn--primary" :disabled="busy || !remote.approvedBy" :title="remote.approvedBy ? '' : ui('Indiquez le responsable qui ouvre l’accès.')" @click="setLinkRequests(l, true)">{{ ui("Confirmer : ce client pourra soumettre des demandes") }}</button>
            </template>
            <template v-if="linkState(l) === 'active'">
              <button v-if="l.canApprove" class="bz-btn bz-btn--ghost" :disabled="busy" @click="setLinkApprovals(l, false)">{{ ui("Retirer l’accord sur devis") }}</button>
              <button v-else-if="remote.askingApprove !== l.id" class="bz-btn bz-btn--ghost" :disabled="busy" @click="remote.askingApprove = l.id">{{ ui("Autoriser l’accord sur devis") }}</button>
              <button v-else class="bz-btn bz-btn--primary" :disabled="busy || !remote.approvedBy" :title="remote.approvedBy ? '' : ui('Indiquez le responsable qui ouvre l’accès.')" @click="setLinkApprovals(l, true)">{{ ui("Confirmer : ce client verra ses devis envoyés et pourra donner son accord") }}</button>
            </template>
            <button v-if="linkState(l) === 'active'" class="bz-btn bz-btn--ghost" :disabled="busy" @click="revokeRemoteLink(l)">{{ ui("Révoquer") }}</button>
          </li>
        </ul>
        <p v-else class="ops-portal-note">{{ ui("Aucun lien n’a été créé pour ce client.") }}</p>
      </section></GmaoDialog
    >
    <GmaoDialog
      v-if="previewDoc"
      :title="previewDoc.filename"
      :eyebrow='ui("DOCUMENT LOCAL · VERSION CONSERVÉE")'
      :busy="busy"
      @close="closePreview"
      ><iframe
        v-if="previewUrl && previewDoc.mimeType === 'application/pdf'"
        class="ops-pdf"
        :src="previewUrl"
        :title='ui("Aperçu PDF")'
      ></iframe
      ><img
        v-else-if="previewUrl && previewDoc.mimeType?.startsWith('image/')"
        :src="previewUrl"
        class="ops-photo"
        :alt='ui("Pièce du dossier")'
      />
      <p v-else>{{ ui("Le fichier est disponible au téléchargement.") }}</p>
      <div class="ops-dossier-actions">
        <a
          v-if="previewUrl"
          class="bz-btn bz-btn--ghost"
          :href="previewUrl"
          :download="previewDoc.filename"
          >{{ ui("Télécharger") }}</a
        ><button
          v-if="previewDoc.workOrderId"
          class="bz-btn bz-btn--primary"
          @click="composeDocument"
        >{{ ui("Joindre à un email") }}</button>
      </div></GmaoDialog
    >
    <CompanyTeamExchanges v-if="sharedPurchase" :company-id="store.state.activeId" :teams="store.state.companies" :procurement="sharedPurchase" @close="sharedPurchase=null" />
  </section>
</template>
<script setup>
import MaintenanceFactFields from './MaintenanceFactFields.vue';
import CompanySiteAliases from './CompanySiteAliases.vue';
import CompanyPricingVersions from './CompanyPricingVersions.vue';
import CompanyCasework from './CompanyCasework.vue';
import "./company-design.css";
import { useCompanyDraft } from "../../services/company/viewDrafts.js";
import CompanyRoutePlanner from "./CompanyRoutePlanner.vue";
import CompanyRecordFlow from "./CompanyRecordFlow.vue";
import { i18n } from "../../i18n/index.js";
import { operationText, operationError } from "../../i18n/operations.js";
const ui = (source,params) => operationText(source, i18n.state.locale, params);
import { computed, reactive, ref, watch, onBeforeUnmount } from "vue";
import { useTransientNotice } from "../../services/company/transientNotice.js";
import { pendingNotifications } from "../../services/company/notificationPresentation.js";
import CompanyTeamExchanges from "./CompanyTeamExchanges.vue";
import CompanyMaintenanceBrief from "./CompanyMaintenanceBrief.vue";
import { stillToDo } from "../../shared/maintenanceWeek.js";
import CompanyMaintenanceFirstRun from "./CompanyMaintenanceFirstRun.vue";
import CompanyFieldCapture from "./CompanyFieldCapture.vue";
import CompanyTechnicianLinks from "./CompanyTechnicianLinks.vue";
import CompanyTechnicianAvailability from "./CompanyTechnicianAvailability.vue";
import CompanyDutyHours from "./CompanyDutyHours.vue";
import DeadlineReading from "./DeadlineReading.vue";
import SoldWorkLine from "./SoldWorkLine.vue";
import { vTip } from "../../services/company/guide/tooltip.js";
import { orderDeadlines } from "../../shared/dutyHours.js";
import CompanyEquipmentManuals from "./CompanyEquipmentManuals.vue";
import CompanyFluidForms from "./CompanyFluidForms.vue";
import CompanyRefrigerantYear from "./CompanyRefrigerantYear.vue";
import CompanyMaintenanceAttestations from "./CompanyMaintenanceAttestations.vue";
import CompanyExportMapping from "./CompanyExportMapping.vue";
import CompanyMaintenanceAutomation from "./CompanyMaintenanceAutomation.vue";
import * as gmaoApi from "../../services/company/gmao.js";
import CompanyTeamDossiers from "./CompanyTeamDossiers.vue";
import CompanyGmaoSettings from "./CompanyGmaoSettings.vue";
import CompanyContractPricing from './CompanyContractPricing.vue';
import CompanyTeamRouting from './CompanyTeamRouting.vue';
import CompanyMaintenanceControls from './CompanyMaintenanceControls.vue';
import { CCTP_PRICING_RULES, calculateContractQuote } from '../../services/company/contractPricing.js';
import CompanyWorkflowProgress from "./CompanyWorkflowProgress.vue";
import CompanyPdfSignature from "./CompanyPdfSignature.vue";
import { interventionProgress, GAS_CONTRACT_TERMS, calculateGasContractQuote, gasProfileApplies } from "../../services/company/gmaoProcess.js";
import GmaoDialog from "./GmaoDialog.vue";
import ZoneClockInput from "./ZoneClockInput.vue";
import { clockAt, dateIn, sharedZone, shortTime, slotWords, slotZone, typedInstant, zoneNote } from "../../shared/proposalDay.js";
import {
  workOrderIntakePayload,
  statusLabel as rawStatusLabel,
  statusTone,
  nextStep,
  PROCESS_ACTION_LABELS,
  scopedOperations,
  monthDays,
  dayKey,
  orderReference,
} from "../../services/company/gmaoPresentation.js";
const statusLabel = value => ui(rawStatusLabel(value));
// A message's state, and why it stayed. A message the owner said had left reads as their statement, never as the
// provider's acceptance; a reason is worded from its cause (review 75-A), or shown as it was written.
const messageStatus = (m) => (statedSent(m) ? i18n.t("companyScreen.sendStatedSent", { name: m.receipt.statedBy }) : statusLabel(m.status));
const whyStayed = (m) => (["failed", "unknown"].includes(m?.status) ? sendFailureText(m.receipt?.failure, i18n.t, m.error) : "");
// An attempt that did not go out, as the journal says it: the channel, who it was for, and why.
const eventNote = (e) => (e.eventType === "message_not_sent" && e.evidence?.cause
  ? i18n.t("companyScreen.sendNotSentNote", { channel: e.evidence.channel === "sms" ? "SMS" : "Email", recipient: e.evidence.recipient || "", reason: sendFailureText(e.evidence, i18n.t) })
  : e.note);
// The name the owner last sent or stated under, in this session: asked once, offered again.
const sender = ref("");
const processFor = w => interventionProgress(w, data.value);
// A step of the process in the owner's language; "" for anything that is not one.
const processActionLabel = step => (PROCESS_ACTION_LABELS[step] ? ui(PROCESS_ACTION_LABELS[step]) : "");
const stateFor = w => { const p = processFor(w), d = p.declared; return d ? {cls:'process-' + d.code + ' is-declared', label:ui('{state} · déclaré', {state:ui(d.label)})} : {cls:'process-' + p.code, label:ui(p.label)}; };
// The banner names the step: the process's, else the one the dossier's state calls for. Never the button's "Continuer".
const nextAction = (value, purchases) => ui(nextStep(value, processFor(value), purchases));
import { needsMessageReview } from "../../services/company/workspaceNavigation.js";
import { sendFailureText, statedSent } from "../../services/company/sendFailure.js";
import { importIntakeFile } from "../../services/company/intakeFiles.js";
import { STATUS_UPDATE_EVENTS, STATUS_UPDATE_CHANNELS } from "../../shared/statusUpdates.js";
import { calculateQuote } from "../../services/company/gmaoDomain.js";
const props = defineProps({
  gmao: Object,
  store: { type: Object, required: true },
  initialView: { type: String, default: "cockpit" },
  embedded: Boolean,
  integrated: Boolean,
  clientFilter: { type: String, default: "" },
  pendingApprovals: { type: Number, default: 0 },
  reviewQueue: Boolean,
  reviewDialogsOnly: Boolean,
});
const emit = defineEmits(["prepare-invoice", "open-invoice", "open-connectors", "open-review", "open-intake", "open-work", "open-task", "view-change", "update:client-filter", "open-cited", "first-steps"]);
const showMessageHistory = ref(false);
const store = props.store;
const sharedPurchase = ref(null);
const data = computed(() =>
  Object.assign(
    {
      clients: [],
      serviceContracts: [],
      suppliers: [],
      sites: [],
      assets: [],
      plans: [],
      workOrders: [],
      procurements: [],
      quotes: [],
      invoices: [],
      documents: [],
      events: [],
      attachmentSheets: [],
      outbox: [],
      handoffs: [],
      notifications: [],
      documentIntake: [],
    },
    props.gmao || {},
  ),
);
const aliases = {
  cockpit: "today",
  "work-orders": "interventions",
  preventive: "planning",
  finance: "interventions",
  ai: "documents",
  assets: "settings",
  compliance: "settings",
};
const view = ref(aliases[props.initialView] || props.initialView),
  clientId = ref(props.clientFilter),
  search = ref(""),
  filter = ref("all"),
  limit = ref(30),
  busy = ref(false),
  notice = ref(""),
  error = ref(false),
  formError = ref(""),
  selectedId = ref(null),
  editor = ref(null),
  form = reactive({}),
  previewDoc = ref(null),
  previewUrl = ref("");
useCompanyDraft(() => (props.store.state?.activeId || props.gmao?.companyId || props.gmao?.contract?.companyId || '') + ':gmao', {editor, form, selectedId});
const now = ref(Date.now());
const clock = setInterval(() => {
  now.value = Date.now();
}, 60000);
watch(clientId, value => {
  planningSite.value = "";
  if (props.integrated) emit('update:client-filter', value);
});
watch(() => props.clientFilter, value => { if (props.integrated) clientId.value = value; });
const month = ref(new Date()),
  technician = ref(""),
  planningSite = ref(""),
  planMode = ref("month");
watch(
  () => props.initialView,
  (v) => {
    view.value = aliases[v] || v;
    selectedId.value = null;
  },
);
// A confirmation answers the action just taken: it does not follow the person to another view.
const stopNotice = useTransientNotice(notice, error, view);
watch(view, value => {
  if (!props.embedded || props.reviewQueue) return;
  if (['outbox', 'documents'].includes(value)) emit('open-review');
  else emit('view-change', value);
});
watch([search, filter, clientId], () => {
  limit.value = 30;
  selectedId.value = null;
});
const scoped = computed(() => scopedOperations(data.value, clientId.value)),
  orders = computed(() => scoped.value.workOrders);
// Inbox spans the team, including drafts whose work-order reference needs
// repair. Hiding these would leave an actionable badge with no visible item.
const reviewData = computed(() => props.reviewQueue ? data.value : scoped.value);
// The same thing to tell the same client is one line, however many times it was queued.
const notificationsToPrepare = computed(() => pendingNotifications(reviewData.value.notifications));
const reviewMessages = computed(() => props.reviewQueue && !showMessageHistory.value
  ? reviewData.value.outbox.filter(needsMessageReview) : reviewData.value.outbox);
const clientName = computed(
  () => data.value.clients.find((c) => c.id === clientId.value)?.name,
);
const selected = computed(() =>
  data.value.workOrders.find((w) => w.id === selectedId.value),
);
const closed = (w) => ["completed", "cancelled"].includes(w.status);
const clientOrders = (id) => {
  const sites = new Set(
    data.value.sites.filter((s) => s.clientId === id).map((s) => s.id),
  );
  return data.value.workOrders.filter((w) => sites.has(w.siteId));
};
const siteName = (id) =>
  data.value.sites.find((s) => s.id === id)?.name || ui("Site à renseigner");
const clientFor = (w) =>
  data.value.clients.find(
    (c) => c.id === data.value.sites.find((s) => s.id === w?.siteId)?.clientId,
  );
const woFor = (r) => data.value.workOrders.find((w) => w.id === r?.workOrderId);
// What the owner's sales team holds on a work order, as main reads it from its cases (soldWork.js): the case that
// prices the dossier now, and the accepted work that came back on it with the amount the customer agreed to.
const pricedAtSales = (workOrderId) => (data.value.soldWork?.pricing || []).find((p) => p.workOrderId === workOrderId) || null;
const soldOn = (workOrderId) => (data.value.soldWork?.agreed || []).filter((a) => a.workOrderId === workOrderId);
// Why no quote is prepared on a dossier the sales team prices: said on the button that would start one.
// An invoice is not saved with no rate of tax: an empty field is not 0 %. The button is held and says why.
const rateMissing = computed(() => editor.value?.type === "invoice" && (form.vatRate === "" || form.vatRate == null));
const saveHeldTip = computed(() => (rateMissing.value ? { name: i18n.t("companyScreen.vatRateMissing"), text: i18n.t("companyScreen.vatRateToEnter") } : null));
const quoteHeldTip = (workOrderId) => { const held = pricedAtSales(workOrderId); return held ? { name: i18n.t("companyScreen.soldPricingBy", { team: held.team }), text: i18n.t("companyScreen.soldNoQuoteHere") } : null; };
// Review 48. The clock the open form's times are typed on: its work order's (the contract's zone, else the company's,
// as main sends it with each record), and for a work order being created its site's. Never the device's: 09:00
// typed in Auckland for a site in Fort-de-France is 09:00 there.
const formZone = computed(() => {
  const e = editor.value;
  const record = e?.type === "workOrder" ? data.value.sites.find((s) => s.id === form.siteId) : woFor(e);
  return slotZone(record?.timeZone || data.value.timeZone);
});
// A new work order opens with "now" on its clock. Its site is often chosen after, and the site's contract can keep
// another zone than the company's: "now" is then written again on that clock, unless the owner typed another time.
let receivedNow = null;
watch(formZone, (zone, was) => {
  if (editor.value?.type === "workOrder" && receivedNow && form.receivedAt === clockAt(receivedNow, was)) form.receivedAt = clockAt(receivedNow, zone);
});
const supplierName = (id) =>
  data.value.suppliers.find((s) => s.id === id)?.name;
// A report draft is working text, never evidence: it is listed apart and kept out of every proof picker.
const documentsFor = (id) =>
  data.value.documents.filter((d) => d.workOrderId === id && d.category !== "report_draft");
const reportDraftsFor = (id) =>
  data.value.documents.filter((d) => d.workOrderId === id && d.category === "report_draft").sort((a, b) => (b.metadata?.revision || 0) - (a.metadata?.revision || 0));
const related = (key) =>
  (data.value[key] || []).filter((r) => r.workOrderId === selectedId.value);
const visibleClients = computed(() =>
  data.value.clients.filter((c) => props.integrated || !clientId.value || c.id === clientId.value),
);
const intake = computed(() =>
  data.value.documentIntake.filter(
    (d) =>
      d.status === "to_review" &&
      (!clientId.value ||
        !d.matchedWorkOrderId ||
        orders.value.some((w) => w.id === d.matchedWorkOrderId)),
  ),
);
// Only work still to be carried out waits for a slot: a job the technician finished does not.
const unplanned = computed(() =>
  orders.value.filter((w) => stillToDo(w.status) && !w.scheduledAt),
);
const attention = computed(() =>
  orders.value
    .filter((w) => !closed(w) || w.billingStatus === "ready_to_invoice")
    .sort(
      (a, b) =>
        ({ P0: 0, P1: 1, P2: 2, P3: 3 })[a.priority] -
          { P0: 0, P1: 1, P2: 2, P3: 3 }[b.priority] ||
        (a.scheduledAt || Infinity) - (b.scheduledAt || Infinity),
    ),
);
const todayOrders = computed(() =>
  orders.value
    .filter(
      (w) =>
        !closed(w) &&
        w.scheduledAt &&
        dayOf(w.scheduledAt, w) === dayOf(now.value, w),
    )
    .sort((a, b) => a.scheduledAt - b.scheduledAt),
);
const kindFilter = ref("all");
const kindLabel = (w) => (w.type === "preventive" ? ui("Préventif") : ui("Correctif"));
const filteredOrders = computed(() =>
  orders.value.filter((w) => {
    const match =
      filter.value === "all" ||
      (filter.value === "open" && !closed(w)) ||
      (filter.value === "unplanned" && stillToDo(w.status) && !w.scheduledAt) ||
      filter.value === w.status;
    return (
      match &&
      (kindFilter.value === "all" || w.type === kindFilter.value) &&
      [
        w.title,
        w.workOrderNumber,
        w.clientOiNumber,
        siteName(w.siteId),
        clientFor(w)?.name,
        data.value.assets.find((a) => a.id === w.assetId)?.assetCode,
      ]
        .join(" ")
        .toLowerCase()
        .includes(search.value.toLowerCase())
    );
  }),
);
const metrics = computed(() => [
  {
    get label() { return ui("Interventions ouvertes"); },
    value: orders.value.filter((w) => !closed(w)).length,
    get detail() { return ui("Dossiers actifs"); },
    view: "interventions",
    filter: "open",
    tone: "accent",
  },
  {
    get label() { return ui("À planifier"); },
    value: unplanned.value.length,
    get detail() { return ui("Prochaine étape : un créneau"); },
    view: "interventions",
    filter: "unplanned",
    tone: unplanned.value.length ? "warning" : "muted",
  },
  {
    get label() { return ui("Pièces attendues"); },
    value: orders.value.filter((w) => w.status === "waiting_parts").length,
    get detail() { return ui("Maintenance ↔ achats"); },
    view: "purchasing",
    tone: "warning",
  },
  {
    get label() { return ui("Service fait attendu"); },
    value: orders.value.filter((w) => w.status === "restored").length,
    get detail() { return ui("Preuve client avant facturation"); },
    view: "interventions",
    filter: "restored",
    tone: "info",
  },
]);
const navigation = computed(() => [
  { id: "today", get label() { return ui("Aujourd’hui"); }, icon: "space_dashboard" },
  { id: "interventions", get label() { return ui("Interventions"); }, icon: "assignment" },
  { id: "planning", get label() { return ui("Planning"); }, icon: "calendar_month" },
  { id: "clients", get label() { return ui("Clients"); }, icon: "domain" },
  {
    id: "purchasing",
    get label() { return ui("Demandes de pièces"); },
    icon: "shopping_bag",
    count: scoped.value.procurements.filter(
      (p) => !["received", "cancelled"].includes(p.status),
    ).length,
  },
  {
    id: "outbox",
    get label() { return ui("Messages"); },
    icon: "outbox",
    count: scoped.value.outbox.filter((m) =>
      ["draft", "unknown", "failed"].includes(m.status),
    ).length,
  },
  {
    id: "documents",
    get label() { return ui("À relire"); },
    icon: "description",
    count: intake.value.length,
  },
].filter(item => !props.embedded || !["outbox", "documents"].includes(item.id)));
const legend = computed(() => [
  {label:ui('Prise en compte'),code:'received'}, {label:ui('Intervention en cours'),code:'working'},
  {label:ui('Terminée par le technicien'),code:'finished'}, {label:ui('Devis à préparer'),code:'quote_needed'},
  {label:ui('Devis à transmettre'),code:'quote_ready'}, {label:ui('Accord client attendu'),code:'approval'}, {label:ui('Bon de commande à signer ou retourner'),code:'order'},
  {label:ui('Service fait demandé'),code:'service'}, {label:ui('À facturer'),code:'billing'}, {label:ui('Clôturée'),code:'closed'},
]);
// The team as the store holds it, whether the store exposes a ref or its value.
const team = computed(() => props.store.activeCompany?.value || (props.store.state.companies || []).find((c) => c.id === props.store.state.activeId) || null);
const technicians = computed(() => [
  ...new Set(
    [
      ...data.value.workOrders.map((w) => w.assigneeHuman),
      ...(
        store.activeCompany?.value?.humanRoster ||
        store.activeCompany?.humanRoster ||
        []
      ).map((h) => h.name || h.displayName),
    ].filter(Boolean),
  ),
]);
const calendarDays = computed(() => {
  if (planMode.value === "week") {
    const d = new Date(month.value);
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    return Array.from(
      { length: 7 },
      (_, i) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + i, 12),
    );
  }
  return monthDays(month.value);
});
const planningDate = (w) => w.scheduledAt || w.preventiveDueAt;
const planned = computed(() =>
  orders.value
    .filter(
      (w) =>
        planningDate(w) &&
        w.status !== "cancelled" &&
        (!planningSite.value || w.siteId === planningSite.value) &&
        (!technician.value || w.assigneeHuman === technician.value) &&
        (planMode.value === "week"
          ? calendarDays.value.some(
              (d) => dayKey(d) === dayOf(planningDate(w), w),
            )
          : dayOf(planningDate(w), w).slice(0, 7) === dayKey(month.value).slice(0, 7)),
    )
    .sort((a, b) => planningDate(a) - planningDate(b)),
);
const onDay = (d) =>
  orders.value
    .filter(
      (w) =>
        planningDate(w) &&
        w.status !== "cancelled" &&
        dayOf(planningDate(w), w) === dayKey(d) &&
        (!planningSite.value || w.siteId === planningSite.value) &&
        (!technician.value || w.assigneeHuman === technician.value),
    )
    .sort((a, b) => planningDate(a) - planningDate(b));
function moveMonth(dir) {
  const d = new Date(month.value);
  if (planMode.value === "week") d.setDate(d.getDate() + dir * 7);
  else {
    d.setDate(1);
    d.setMonth(d.getMonth() + dir);
  }
  month.value = d;
}
const monthLabel = computed(() =>
  planMode.value === "week"
    ? ui("Semaine du") + " " +
      calendarDays.value[0].toLocaleDateString(i18n.state.locale, {
        day: "numeric",
        month: "long",
      })
    : month.value.toLocaleDateString(i18n.state.locale, {
        month: "long",
        year: "numeric",
      }),
);
const preventiveNotice = r => ui("{count} visites préparées.",{count:r.generated})+(r.skipped?.length?' '+ui("{count} gammes sans équipement correspondant.",{count:r.skipped.length}):'');
const todayLabel = computed(() =>
  new Date(now.value).toLocaleDateString(i18n.state.locale, {
    timeZone: slotZone(data.value.timeZone),
    weekday: "long",
    day: "numeric",
    month: "long",
  }),
);
const purchaseLanes = [
  { id: "requested", get label() { return ui("À prendre en charge"); }, statuses: ["requested"] },
  { id: "quote", get label() { return ui("Devis & commande"); }, statuses: ["proforma_received"] },
  {
    id: "waiting",
    get label() { return ui("En approvisionnement"); },
    statuses: ["ordered", "partially_received"],
  },
  { id: "received", get label() { return ui("Prêtes pour le terrain"); }, statuses: ["received"] },
];
const purchases = (lane) =>
  scoped.value.procurements.filter((p) => lane.statuses.includes(p.status));
const procurementStates = computed(() => {
  const state = editor.value?.status || "requested";
  return [
    state,
    ...({
      requested: ["proforma_received", "ordered", "cancelled"],
      proforma_received: ["ordered", "cancelled"],
      ordered: ["partially_received", "received", "cancelled"],
      partially_received: ["received"],
    }[state] || []),
  ];
});
const money = (v) =>
  new Intl.NumberFormat(i18n.state.locale, { style: "currency", currency: "EUR" }).format(
    Number(v || 0) / 100,
  );
// Every date this view lists is read on its record's clock, as the fields that set it are (review 48): a work order or
// a site carries its zone (its contract's, else the company's, as main sends it), what belongs to a dossier reads its
// work order's, and anything else the company's. Never the device's: a visit at 09:00 in Fort-de-France was listed at
// 02:00 the next day from Auckland, and stood on the next day of the planning. An hour is named with its zone when
// the device reads another (slotWords), as in the brief.
const clockOf = (record) => record?.timeZone || data.value.timeZone;
// What a deadline is read against, as main sends it: the team's hours (none until entered) and its on-call periods.
const dutyPanel = ref(null), attestPanel = ref(null), fluidYearPanel = ref(null);
const deadlinesOf = (order) => orderDeadlines(order, { zone: data.value.duty?.zone, hours: data.value.duty?.hours || null, onCall: data.value.onCall || [] }, now.value);
// (`named` false: the line's view names the zone once, in its header.)
const date = (v, withTime = true, record, named = true) =>
  v
    ? (slotWords(v, i18n.state.locale, clockOf(record), {
        day: "2-digit",
        month: "short",
        ...(withTime
          ? shortTime(i18n.state.locale)
          : { year: "numeric" }),
      }, named) ?? ui("date inconnue"))
    : ui("À planifier");
// In the agenda and in the planning the hour is said alone, as the reader's language writes a short time. Its zone is
// named only when the device reads another clock, as a place's time in the reader's language (zoneName), and once:
// in the view's header when every visit shown is on the same zone (review 66: under each hour, the same name filled
// the cards of a month's narrow day), under the hour of each visit when they are on different zones.
const hour = (v, record) => new Date(v).toLocaleTimeString(i18n.state.locale, { ...shortTime(i18n.state.locale), timeZone: slotZone(clockOf(record)) });
const awayZone = (record, shared) => (shared ? "" : zoneNote(clockOf(record), i18n.state.locale));
const hoursOn = (shared) => { const zone = shared ? zoneNote(shared, i18n.state.locale) : ""; return zone ? i18n.t("companyScreen.hoursOn", { zone }) : ""; };
// The zone shared by the hours a view shows: today's visits, and what the planning's grid and list hold as filtered.
const agendaZone = computed(() => sharedZone(todayOrders.value.map(clockOf)));
// The interventions table, as filtered and as far as it is listed: the same place's time beside the hour of every
// row made each date two lines long. One zone is named once above the table; two are named row by row.
const ordersZone = computed(() => sharedZone(filteredOrders.value.slice(0, limit.value).filter((w) => w.scheduledAt).map(clockOf)));
const planningZone = computed(() => sharedZone([...(planMode.value === "list" ? [] : calendarDays.value.flatMap(onDay)), ...planned.value].filter((w) => w.scheduledAt).map(clockOf)));
// The calendar date an instant falls on where its record is, "YYYY-MM-DD": the day the planning puts a visit on, and
// the one "today" is compared with.
const dayOf = (v, record) => dateIn(v, slotZone(clockOf(record)));
// A day of the planning's grid is a calendar date, built from the device's own year, month and day: it is worded as
// built, whatever zone the team keeps.
const gridDay = (day) => day.toLocaleDateString(i18n.state.locale, { day: "2-digit", month: "short", year: "numeric" });
// Today where the team is: the day the grid marks and the agenda is headed with.
const today = computed(() => dateIn(now.value, slotZone(data.value.timeZone)));
const documentTypes = {
  get work_order() { return ui("Ordre d’intervention"); },
  get supplier_proforma() { return ui("Proforma fournisseur"); },
  get quote() { return ui("Devis"); },
  get purchase_order() { return ui("Bon de commande client"); },
  get service_acceptance() { return ui("Service fait"); },
  get invoice() { return ui("Facture"); },
  attachment_sheet: "Compte-rendu terrain",
  get unknown() { return ui("Autre pièce du dossier"); },
};
const intakeFields = {
  get clientOiNumber() { return ui("Référence OI client"); },
  get quoteNumber() { return ui("Référence devis"); },
  get purchaseOrder() { return ui("Référence BC"); },
  get serviceAcceptanceReference() { return ui("Référence service fait"); },
  get proformaReference() { return ui("Référence proforma"); },
};
function eventLabel(type) {
  return (
    {
      get created() { return ui("Dossier créé"); },
      get scheduled() { return ui("Créneau mis à jour"); },
      attachment_recorded: "Compte-rendu terrain",
      get procurement_updated() { return ui("Achats mis à jour"); },
      get returned_report_recorded() { return ui("Compte-rendu du technicien reçu"); },
      get status_mail_sent() { return ui("Message d’état envoyé au client"); },
      get process_register_stage_confirmed() { return ui("État du registre repris"); },
      get purchasing_acknowledged() { return ui("Achats pris en charge"); },
      get message_submitted() { return ui("Message accepté pour envoi"); },
      get message_not_sent() { return i18n.t("companyScreen.sendNotSentEvent"); },
      get calendar_held() { return i18n.t("companyScreen.journalCalendarHeld"); },
      get calendar_moved() { return i18n.t("companyScreen.journalCalendarMoved"); },
      get calendar_updated() { return i18n.t("companyScreen.journalCalendarUpdated"); },
      get calendar_released() { return i18n.t("companyScreen.journalCalendarReleased"); },
      get delivery_reconciled() { return ui("Envoi rapproché"); },
      get service_acceptance_received() { return ui("Service fait reçu"); },
      get invoice_created() { return ui("Facture préparée"); },
      get quote_updated() { return ui("Décision sur le devis"); },
      get evidence_added() { return ui("Preuve ajoutée"); },
    }[type] || ui("Mise à jour du dossier")
  );
}
function open(w) {
  if (w) selectedId.value = w.id;
}
const clientPortal = ref(null);
const remote = reactive({ clientId: null, links: [], portal: null, publicUrl: "", port: 47831, approvedBy: "", days: 90, confirmed: false, created: "", asking: "", askingApprove: "" });
const linkState = (l) => (l.revokedAt ? "revoked" : l.expiresAt <= now.value ? "expired" : "active");
function remoteLoaded(result) {
  if (result.links) remote.links = result.links;
  else if (result.link) remote.links = [result.link, ...remote.links.filter((l) => l.id !== result.link.id)];
  const portal = result.portal || result;
  remote.portal = portal; remote.publicUrl = portal.publicUrl || ""; remote.port = portal.port || remote.port;
}
// The guide's last step: the clients view, on the client's access dialog when there is only one.
const guided = ref(false);
// While the first steps show on Today, their next step is the one filled button of the screen (DESIGN.md: one primary
// action per context): a new work order stays at hand, quieter, and the team's screen is told so for its own buttons.
const firstSteps = computed(() => guided.value && view.value === "today" && !clientId.value);
watch(firstSteps, (shown) => emit("first-steps", shown), { immediate: true });
function openFirstClientLink() {
  view.value = "clients";
  const clients = data.value.clients || [];
  if (clients.length === 1) openClientView(clients[0]);
}
const openClientView = (c) =>
  act(async () => {
    Object.assign(remote, { clientId: c.id, links: [], confirmed: false, created: "" });
    clientPortal.value = await store.gmaoClientView(c.id, { locale: i18n.state.locale });
    remoteLoaded(await store.gmaoClientLinks(c.id));
  }, ui("Vue client préparée."));
const saveRemoteSettings = () =>
  act(async () => remoteLoaded(await store.saveGmaoClientPortal({ port: remote.port, publicUrl: remote.publicUrl })), ui("Enregistré."));
const createRemoteLink = () =>
  act(async () => {
    const result = await store.createGmaoClientLink(remote.clientId, { approvedBy: remote.approvedBy, days: remote.days, confirmed: remote.confirmed });
    remoteLoaded(result); remote.created = result.url; remote.confirmed = false;
  }, ui("Lien créé."));
const revokeRemoteLink = (l) =>
  act(async () => { remoteLoaded(await store.revokeGmaoClientLink(l.id, { revokedBy: remote.approvedBy || "Owner" })); remote.created = ""; }, ui("Lien révoqué."));
const setLinkApprovals = (l, enabled) =>
  act(async () => { const r = await gmaoApi.setClientLinkApprovals(store.state.activeId, l.id, { enabled, confirmed: true, approvedBy: remote.approvedBy }); remote.links = remote.links.map((x) => (x.id === l.id ? { ...x, canApprove: r.canApprove } : x)); remote.askingApprove = ""; }, enabled ? ui("Accord sur devis autorisé sur ce lien.") : ui("Accord sur devis retiré de ce lien."));
const setLinkRequests = (l, enabled) =>
  act(async () => { remoteLoaded(await gmaoApi.setClientLinkRequests(store.state.activeId, l.id, { enabled, confirmed: true, approvedBy: remote.approvedBy })); remote.asking = ""; }, enabled ? ui("Demandes autorisées sur ce lien.") : ui("Demandes retirées de ce lien."));
// The report draft is assembled by the main process from the dossier's records; nothing is sent.
const reportDraft = ref(null);
const draftReport = (w) =>
  act(async () => { reportDraft.value = await gmaoApi.draftReport(store.state.activeId, { workOrderId: w.id, locale: i18n.state.locale }); }, ui("Brouillon assemblé à partir du dossier."));
const saveReportDraft = (w) =>
  act(async () => {
    const saved = await gmaoApi.saveReportDraft(store.state.activeId, { workOrderId: w.id, locale: i18n.state.locale });
    reportDraft.value = { ...reportDraft.value, saved };
    await store.refreshActive();
  }, ui("Brouillon enregistré dans les documents du dossier."));
const reportDocument = ref(null);
const produceReport = (w) =>
  act(async () => {
    reportDocument.value = { workOrderId: w.id, ...(await gmaoApi.produceReport(store.state.activeId, { workOrderId: w.id })) };
    await store.refreshActive();
  }, ui("Compte-rendu produit."));
const copyReportDraft = () => act(() => navigator.clipboard.writeText(reportDraft.value.text), ui("Brouillon copié."));
const copyRemoteLink = () => act(() => navigator.clipboard.writeText(remote.created), ui("Lien copié."));
// After a layout is saved or removed, the view is read again so its files follow it.
const refreshClientPortal = async () => { const id = clientPortal.value && remote.clientId; if (id) clientPortal.value = await store.gmaoClientView(id, { locale: i18n.state.locale }); };
const clientFile = (key) =>
  act(() => store.downloadGmaoClientFile(clientPortal.value.files[key]), ui("Fichier exporté."));
async function act(fn, success) {
  if (busy.value) return;
  busy.value = true;
  error.value = false;
  try {
    const result = await fn();
    notice.value =
      typeof success === "function"
        ? success(result)
        : success || ui("Enregistré.");
    return result;
  } catch (e) {
    error.value = true;
    notice.value = operationError(e, i18n.state.locale) || ui("L’opération a échoué.");
    formError.value = notice.value;
  } finally {
    busy.value = false;
  }
}
function edit(type, row = {}) {
  formError.value = "";
  editor.value = {
    ...row,
    type,
    workOrderId:
      row.workOrderId ||
      (["schedule", "field", "acceptance", "cancel"].includes(type)
        ? row.id
        : undefined),
  };
  for (const k of Object.keys(form)) delete form[k];
  const wo = woFor(editor.value),
    client = clientFor(wo),
    contract = data.value.serviceContracts.find(
      (c) =>
        c.id ===
        data.value.sites.find((s) => s.id === wo?.siteId)?.serviceContractId,
    );
  Object.assign(form, {
    clientId: clientId.value,
    priority: "P2",
    type: "corrective",
    plannedOn: "",
    durationMinutes: 60,
    quoteType: "bpu",
    parts: 0,
    labor: 0,
    travel: 0,
    franchise: 0,
    coefficient: 1,
    vatRate: contract?.vatRate ?? 0,
    items: [],
    status: "requested",
    requestType: "supply",
    resolved: true,
    outcome: "resolved",
    repairMode: "with_quote",
    photoRefs: [],
    ...JSON.parse(JSON.stringify(row)),
    confirmed: false,
  });
  if (type === "workOrder") {
    form.requestKey = crypto.randomUUID();
    receivedNow = Date.now();
    form.receivedAt = clockAt(receivedNow, formZone.value);
    delete form.id;
  }
  if (type === "schedule") form.scheduledAt = row.scheduledAt ? clockAt(row.scheduledAt, formZone.value) : "";
  if (type === "site") {
    const at = row.metadata?.location || {};
    form.postcode = at.postcode || "";
    form.coordinates = Number.isFinite(at.lat) && Number.isFinite(at.lon) ? `${at.lat}, ${at.lon}` : "";
  }
  if (type === "contract") {
    form.useGasProfile = !!form.settings?.gasFranchise;
    form.gasSection = form.settings?.gasFranchise?.technicalSection || '';
    form.gasValidator = form.settings?.gasFranchise?.validatedBy || '';
    form.gasValidated = false;
    form.pricingValidated = false;
    form.statusMailAuto = !!form.settings?.statusMail?.auto;
    form.statusMailSender = form.settings?.statusMail?.sender || '';
    form.statusMailApprover = form.settings?.statusMail?.approvedBy || '';
    form.statusMailValidated = false;
    form.statusMailSmsSender = form.settings?.statusMail?.smsSender || '';
    form.statusMailChannels = (form.settings?.statusMail?.channels || ['email']).filter(c => statusChannels.value.includes(c));
    if (!form.statusMailChannels.length) form.statusMailChannels = statusChannels.value.slice(0, 1);
    form.statusMailEvents = [...(form.settings?.statusMail?.events || Object.keys(STATUS_UPDATE_EVENTS))];
    form.settings ||= {};
    form.settings.sla ||= {};
    for (const p of ["P0", "P1", "P2", "P3"]) form.settings.sla[p] ||= {};
  }
  if (type === "field") {
    delete form.id;
    form.technicianName = wo?.assigneeHuman || "";
    form.startedAt = wo?.interventionStartedAt ? clockAt(wo.interventionStartedAt, formZone.value) : "";
    form.endedAt = clockAt(Date.now(), formZone.value);
    form.measurements = "";
    form.partsUsed = "";
  }
  if (type === "contract") {
    // A contract's days are kept as the calendar date typed, at midnight UTC (submitEditor): they are read back as
    // that date. Read on the device's clock, a device west of Greenwich showed the day before, and saving the form
    // moved the contract a day earlier each time.
    form.startsAt = row.startsAt ? dateIn(row.startsAt, "UTC") : "";
    form.endsAt = row.endsAt ? dateIn(row.endsAt, "UTC") : "";
    // A new contract has no rate on record: its field opens empty and the rate is asked for. Opened on 0, a contract
    // saved without touching it held 0 %, which every invoice then read as the contract's rate. 0 typed is a rate.
    if (row.vatRate == null) form.vatRate = "";
  }
  if (type === "procurement") {
    form.amount = Number(row.amountCents || 0) / 100;
    form.items = row.items?.length
      ? JSON.parse(JSON.stringify(row.items))
      : [{ label: row.description || "", quantity: 1, received: 0 }];
  }
  if(type==='quote' && (data.value.casework?.records||[]).some(r=>r.kind==='pricing' && r.contractId===contract?.id)) {
    form.quoteType='outside_bpu';
    for(const k of ['parts','labor','travel','access','laborHours']) form[k]=row[k] ?? '';
  }
  // The hours the technician gave for the follow-up are a quantity on record; prices are not, and stay empty.
  if (type === "quote" && row.finding?.estimate?.hours) form.laborHours = row.finding.estimate.hours;
  if (type === "invoice") {
    const q = data.value.quotes.find((q) => q.workOrderId === wo?.id);
    // Work sold by the sales team has no quote here: the amount starts from what the customer agreed to there, when
    // every such price is before tax. One that is not is shown above the field and left for the owner to enter.
    const sold = soldOn(wo?.id), agreed = sold.every((a) => a.amountBasis === "ht") ? sold.reduce((sum, a) => sum + a.amountCents, 0) : 0;
    form.parts = (Number(q?.subtotalCents || 0) + agreed) / 100;
    // Its rate comes from the quote made here, else from the site's contract. Sold work with neither has no rate on
    // record: the field opens empty and the invoice waits for it (rateMissing). Opened on 0 %, it was saved so.
    form.vatRate = q?.vatRate ?? contract?.vatRate ?? (sold.length ? "" : 0);
    // Said under the field while it is empty: that no record gives the rate, which is not what an emptied field means.
    form.rateUnrecorded = form.vatRate === "";
  }
  if (type === "quoteReview")
    form.nextStatus =
      row.status === "accepted" ? "purchase_order_received" : "accepted";
  if (type === "registerStage") {
    const declared = processFor(wo).declared;
    editor.value.declared = declared;
    form.quoteNumber = declared?.quoteNumber || "";
    form.purchaseOrder = declared?.purchaseOrder || "";
    form.amount = declared?.amountExclTaxCents != null ? declared.amountExclTaxCents / 100 : "";
    form.documentId = "";
  }
  if (type === "message") {
    delete form.id;
    // Offer the channel the team can actually send on.
    form.channel = row.channel || (statusChannels.value.includes("email") || !statusChannels.value.length ? "email" : statusChannels.value[0]);
    form.recipient = row.recipient || client?.email || "";
    form.sender = "";
    form.subject =
      row.subject ||
      ui("Intervention {reference}", {reference:wo?.clientOiNumber || wo?.workOrderNumber || ""});
    form.message =
      row.message ||
      (wo?.scheduledAt
        ? ui("Visite prévue : {reference}, {site}, {date}.", {reference:wo.clientOiNumber||wo.workOrderNumber,site:siteName(wo.siteId),date:date(wo.scheduledAt)})
        : ui("Bonjour, Voici les informations concernant votre intervention. Cordialement."));
    form.requestKey = row.notificationId ? `notification-${row.notificationId}` : crypto.randomUUID();
  }
  if (type === "intake") {
    form.intakeAmount = Number(row.extractedData?.totalHtCents || 0) / 100;
    form.extractedData = { ...row.extractedData };
    form.workOrderId = row.matchedWorkOrderId || "";
  }
  if (type === "messageReview") { form.resolution = "submitted"; form.sentBy = sender.value; }
}
function closeEditor() {
  if (!busy.value) editor.value = null;
}
function changeChannel() {
  const client = clientFor(woFor(editor.value));
  form.recipient =
    form.channel === "sms" ? client?.phone || "" : client?.email || "";
  form.sender = "";
  if (form.channel === "sms") form.documentId = null;
}
const titles = {
  get client() { return ui("Client"); },
  get site() { return ui("Site d’intervention"); },
  get contract() { return ui("Contrat client"); },
  get supplier() { return ui("Fournisseur"); },
  get workOrder() { return ui("Nouvelle intervention"); },
  get schedule() { return ui("Planifier l’intervention"); },
  field: "Compte-rendu terrain",
  get acceptance() { return ui("Recevoir le service fait"); },
  get procurement() { return ui("Demande achats"); },
  get quote() { return ui("Préparer le devis"); },
  get invoice() { return ui("Préparer la facture"); },
  get quoteReview() { return ui("Devis & accord client"); },
  get message() { return ui("Préparer un message"); },
  get messageReview() { return ui("Vérifier la communication"); },
  get intake() { return ui("Relire le document"); },
  get cancel() { return ui("Annuler l’intervention"); },
  get registerStage() { return ui("Reprendre l’état du registre"); },
};
// A channel is offered only when the team has its connector.
const statusChannels = computed(() => Object.entries(STATUS_UPDATE_CHANNELS).filter(([, kind]) => (store.state.connectors || []).some(c => c.kind === kind && c.status === 'active')).map(([channel]) => channel));
const statusMailChanged = computed(() => { const saved = editor.value?.settings?.statusMail; return !saved?.auto || JSON.stringify([saved.channels || ['email'], saved.events || Object.keys(STATUS_UPDATE_EVENTS), saved.sender || '', saved.smsSender || '', saved.approvedBy]) !== JSON.stringify([form.statusMailChannels, form.statusMailEvents, form.statusMailChannels?.includes('email') ? form.statusMailSender : (saved.sender || ''), form.statusMailChannels?.includes('sms') ? form.statusMailSmsSender : (saved.smsSender || ''), form.statusMailApprover]); });
const editorTitle = computed(() => (editor.value?.type === "process" && processActionLabel(editor.value.step)) || titles[editor.value?.type] || ui("Dossier"));
const pricingAsset = computed(() => data.value.assets.find(a => a.id === woFor(editor.value || {})?.assetId));
const pricingRules = computed(() => (quotePricingProfile.value?.rules || CCTP_PRICING_RULES).filter(rule => rule.section === pricingAsset.value?.technicalSection && (!rule.domain || rule.domain === pricingAsset.value?.domainCode)));
const quotePricingProfile = computed(() => {
  const wo = woFor(editor.value || {}), site = data.value.sites.find(s => s.id === wo?.siteId);
  const date=form.pricingDate || (wo?.reportedAt ? new Date(wo.reportedAt).toISOString().slice(0,10) : '');
  const versions=(data.value.casework?.records||[]).filter(r=>r.kind==='pricing' && r.contractId===site?.serviceContractId);
  return versions.length ? versions.find(r=>r.profile.effectiveFrom<=date && date<=r.profile.effectiveUntil)?.profile : data.value.serviceContracts.find(c => c.id === site?.serviceContractId)?.settings?.pricingProfile;
});
const quotePreview = computed(() => {
  const raw = {partsFromEvidence:form.partsFromEvidence===true,quoteType:editor.value?.type === 'invoice' ? 'bpu' : form.quoteType, partsCents:Math.round(Number(form.parts||0)*100), laborCents:Math.round(Number(form.labor||0)*100), travelCents:Math.round(Number(form.travel||0)*100), accessCents:Math.round(Number(form.access||0)*100), franchiseCents:Math.round(Number(form.franchise||0)*100), laborHours:form.laborHours, coefficient:form.coefficient, vatRate:form.vatRate};
  const wo = woFor(editor.value || {}), site = data.value.sites.find(s => s.id === wo?.siteId), asset = data.value.assets.find(a => a.id === wo?.assetId);
  const profile = data.value.serviceContracts.find(c => c.id === site?.serviceContractId)?.settings?.gasFranchise;
  if(form.partsFromEvidence) {
    const parts=(data.value.casework?.records||[]).filter(r=>r.kind==='part' && r.workOrderId===wo?.id && r.origin!=='customer_supplied');
    if(parts.some(r=>r.unitCostCents==null))return {error:ui('Certains coûts de pièces restent inconnus.')};
    raw.partsCents=parts.reduce((n,r)=>n+Math.round(r.quantity*r.unitCostCents),0);
  }
  raw.pricingCategory = form.pricingCategory;
  raw.pricingDate=form.pricingDate || (wo?.reportedAt ? new Date(wo.reportedAt).toISOString().slice(0,10) : '');
  try {
    if(raw.quoteType==='outside_bpu' && quotePricingProfile.value?.id==='contract') {
      for(const k of ['parts','labor','travel','access','laborHours']) if((k!=='parts'||!form.partsFromEvidence) && (form[k]==null || form[k]==='')) throw new Error('Renseignez chaque coût et les heures, y compris les postes nuls.');
      return calculateContractQuote(raw,quotePricingProfile.value,asset);
    }
    const hasVersions=(data.value.casework?.records||[]).some(r=>r.kind==='pricing' && r.contractId===site?.serviceContractId);
    if(hasVersions && !quotePricingProfile.value) throw new Error('Aucun profil tarifaire validé pour la date de cette intervention.');
    return gasProfileApplies(profile, asset, raw.quoteType) ? calculateGasContractQuote(raw,profile) : quotePricingProfile.value && raw.quoteType === 'outside_bpu' && asset?.domainCode !== 'REG' ? calculateContractQuote(raw, quotePricingProfile.value, asset) : calculateQuote(raw); }
  catch(error) { return {...raw, error:error.message}; }
});
const submitLabel = computed(() => {
  if (editor.value?.type === "quoteReview")
    return ["sent", "accepted"].includes(form.status)
      ? ui("Enregistrer la décision")
      : null;
  if (editor.value?.type === "messageReview")
    return ["draft", "failed"].includes(form.status)
      ? ui("Valider & envoyer réellement")
      : form.status === "unknown"
        ? ui("Enregistrer le rapprochement")
        : ["submitted", "delivered"].includes(form.status) && form.providerId
          ? ui("Vérifier la livraison")
          : null;
  return (
    {
      get message() { return ui("Conserver le brouillon"); },
      get acceptance() { return ui("Enregistrer le service fait"); },
      get field() { return ui("Enregistrer le compte-rendu"); },
      get cancel() { return ui("Confirmer l’annulation"); },
      get intake() { return ui("Valider le rattachement"); },
    }[editor.value?.type] || ui("Enregistrer")
  );
});
async function submitEditor() {
  if (!editor.value || busy.value) return;
  const e = { ...editor.value },
    f = JSON.parse(JSON.stringify(form)),
    zone = formZone.value;
  // "type" in this form is a work order's nature, preventive or corrective. It is kept for the work order and taken
  // off every other record, which has no such field: taken off the work order too, a visit typed as preventive was
  // saved as a repair.
  const nature = f.type;
  delete f.type;
  const result = await act(
    async () => {
      switch (e.type) {
        case "client":
          return store.saveGmaoClient(f);
        case "site":
          return store.saveGmaoSite(f);
        case "supplier":
          return store.saveGmaoSupplier(f);
        case "contract":
          if (f.vatRate === "" || f.vatRate == null) throw new Error(i18n.t("companyScreen.contractVatToEnter"));
          f.settings ||= {};
          if (f.useGasProfile) f.settings.gasFranchise = {...GAS_CONTRACT_TERMS, technicalSection:f.gasSection, validatedBy:f.gasValidator, validatedAt: f.gasValidated ? Date.now() : null};
          else delete f.settings.gasFranchise;
          if (f.statusMailAuto && statusChannels.value.length) f.settings.statusMail = {...f.settings.statusMail, auto:true, channels:f.statusMailChannels, events:f.statusMailEvents, sender:f.statusMailSender, smsSender:f.statusMailSmsSender, approvedBy:f.statusMailApprover};
          else delete f.settings.statusMail;
          for (const policy of Object.values(f.settings.sla))
            for (const key of ["interventionHours", "restorationHours", "maxDowntimeHours"])
              if (policy[key] === "") policy[key] = null;
          return store.saveGmaoServiceContract({
            ...f,
            startsAt: f.startsAt ? new Date(f.startsAt).getTime() : null,
            endsAt: f.endsAt ? new Date(f.endsAt).getTime() : null,
          });
        case "workOrder":
          return store.createGmaoWorkOrder(workOrderIntakePayload({ ...f, type: nature }, zone));
        case "schedule": {
          const w = woFor(e);
          const payload = {
            scheduledAt: typedInstant(f.scheduledAt, zone),
            durationMinutes: Number(f.durationMinutes),
            assigneeHuman: f.assigneeHuman,
            note: f.note,
          };
          await store.updateGmaoWorkOrder(w.id, payload);
          return ["reported", "triaged", "waiting_parts"].includes(w.status)
            ? store.transitionGmaoWorkOrder(w.id, "assigned", payload)
            : true;
        }
        case "field":
          return store[e.returned ? 'recordGmaoReturnedReport' : 'recordGmaoAttachmentSheet'](e.workOrderId, {
            ...f,
            resolved: f.outcome === "resolved", waiting: f.outcome === "waiting",
            blocker: f.outcome === 'waiting' ? f.blocker : undefined,
            startedAt: typedInstant(f.startedAt, zone),
            endedAt: typedInstant(f.endedAt, zone),
            measurements: String(f.measurements || "")
              .split("\n")
              .filter(Boolean),
            partsUsed: String(f.partsUsed || "")
              .split("\n")
              .filter(Boolean),
          });
        case "process":
          return store.validateGmaoProcessStep(e.workOrderId, {...f, step:e.step});
        case "registerStage":
          return store.confirmGmaoRegisterStage(e.workOrderId, {confirmed:f.confirmed === true, quoteNumber:f.quoteNumber || null, amountExclTaxCents:f.amount === '' || f.amount == null ? null : Math.round(Number(f.amount) * 100), purchaseOrder:f.purchaseOrder || null, documentId:f.documentId || null, evidenceReference:f.evidenceReference || null});
        case "acceptance":
          return store.recordGmaoServiceAcceptance(e.workOrderId, {
            ...f,
            documentId: f.documentId || null,
          });
        case "procurement": {
          const p = await store.saveGmaoProcurement({
            ...f,
            workOrderId: e.workOrderId,
            amountCents: Math.round(Number(f.amount || 0) * 100),
            supplierName: supplierName(f.supplierId),
            supplierId: f.supplierId || null,
            proformaDocumentId: f.proformaDocumentId || null,
          });
          return p;
        }
        case "quote":
          if (quotePreview.value.error) throw new Error(quotePreview.value.error);
          return store.createGmaoQuote(e.workOrderId, {
            ...quotePreview.value,
            laborHours: form.laborHours,
            pricingDate: form.pricingDate || undefined,
            partsFromEvidence: form.partsFromEvidence===true,
            costEvidence:{parts:form.partsEvidence,labor:form.laborEvidence,travel:form.travelEvidence,access:form.accessEvidence},
            procurementId: f.procurementId || null,
            useCatalog: false,
          });
        case "invoice":
          return store.saveGmaoInvoice({
            workOrderId: e.workOrderId,
            subtotalCents: Math.round(Number(f.parts || 0) * 100),
            vatRate: Number(f.vatRate),
          });
        case "quoteReview":
          return store.updateGmaoQuote(f.id, {
            status: f.nextStatus,
            purchaseOrder: f.purchaseOrder,
            evidenceReference: f.evidenceReference,
          });
        case "message":
          return store.saveGmaoOutbox({
            ...f,
            workOrderId: e.workOrderId,
            documentId: f.documentId || null,
          });
        case "messageReview":
          if (["draft", "failed"].includes(f.status))
            return store.sendGmaoOutbox(f.id, {
              confirmed: f.confirmed,
              revision: f.revision,
              sentBy: (sender.value = f.sentBy),
            });
          else if (f.status === "unknown")
            return store.resolveGmaoOutbox(f.id, {
              status: f.resolution,
              evidence: f.evidence,
              providerId: f.resolution === "submitted" ? f.providerId : "",
              statedBy: (sender.value = f.sentBy),
            });
          else return store.checkGmaoDelivery(f.id);
        case "intake":
          if (f.documentType === "supplier_proforma")
            f.extractedData.totalHtCents = Math.round(
              Number(f.intakeAmount) * 100,
            );
          return store.applyGmaoDocumentIntake(f.id, {
            ...f,
            workOrderId: f.workOrderId || null,
          });
        case "cancel":
          return store.transitionGmaoWorkOrder(e.workOrderId, "cancelled", {
            note: f.note,
          });
      }
    },
    (r) =>
      e.type === "messageReview"
        ? messageStatus(r || {})
        : ui("Enregistré dans le dossier."),
  );
  if (error.value) return;
  editor.value = null;
  if (e.type === "workOrder") open(result);
  if (e.type === "quote") edit("quoteReview", result);
  if (e.type === "message") edit("messageReview", result);
  if (e.type === "invoice") await generate("invoice", e.workOrderId, result.id);
}
function prepareProcessEmail() {
  const wo = woFor(editor.value), step = editor.value.step, process = processFor(wo);
  edit('message', { workOrderId:wo.id, documentId:step === 'purchase_order_returned' ? process.facts.signed?.evidence?.documentId : null,
    subject:ui(step === 'purchase_order_returned' ? 'Retour du bon de commande signé' : 'Demande de service fait'),
    message: step === 'purchase_order_returned' ? ui('Veuillez trouver le bon de commande signé en pièce jointe.') : ui('Les travaux sont terminés. Merci de nous transmettre le numéro de service fait pour cette intervention.') });
}
const supplierEmail = id => data.value.suppliers.find(s => s.id === id)?.email || '';
function prepareSupplierEmail() {
  const wo = woFor(editor.value), reference = wo?.clientOiNumber || wo?.workOrderNumber || '';
  edit('message', { workOrderId:wo.id, recipient:supplierEmail(form.supplierId),
    subject:ui(form.requestType === 'proforma' ? 'Demande de proforma {reference}' : 'Demande de prix {reference}', {reference}),
    message:ui('Bonjour, Merci de nous transmettre votre proforma pour : {need} Cordialement.', {need:form.description}) });
}
async function advance(w) {
  const process = processFor(w);
  if (['purchase_order_signed','purchase_order_returned','service_acceptance_requested','billing_requested','close'].includes(process.action)) return edit('process', {workOrderId:w.id, step:process.action});
  if (process.action === 'quoteReview') return edit('quoteReview', data.value.quotes.find(q => q.workOrderId === w.id));
  if (process.action === 'procurement') { const p = data.value.procurements.find(p => p.workOrderId === w.id); return edit('procurement', p || {workOrderId:w.id,requestType:'proforma'}); }
  if (process.action === 'acceptance') return edit('acceptance', w);
  const action = {
    reported: "triaged",
    assigned: "acknowledged",
    acknowledged: "en_route",
    en_route: "on_site",
  }[w.status];
  if (action)
    return act(
      () =>
        store.transitionGmaoWorkOrder(w.id, action, {
          actorName: w.assigneeHuman,
          get note() { return ui("État confirmé dans le dossier par l’utilisateur."); },
        }),
      ui("État enregistré."),
    );
  if (["triaged", "waiting_parts"].includes(w.status))
    return edit("schedule", w);
  if (w.status === "on_site") return edit("field", w);
  if (w.status === "restored") return edit("acceptance", w);
  if (w.status === "completed") return edit("invoice", { workOrderId: w.id });
}
async function savePhotos(event) {
  for (const file of [...(event.target.files || [])]) {
    const doc = await act(
      () =>
        store.saveGmaoDocumentFile(file, {
          workOrderId: editor.value.workOrderId,
          category: "field_photo",
        }),
      ui("Photo enregistrée."),
    );
    if (doc) form.photoRefs.push(doc.id);
  }
  event.target.value = "";
}
async function saveReturnedReport(event) {
  const file = event.target.files?.[0];
  if (!file) return;
  const doc = await act(() => store.saveGmaoDocumentFile(file, {workOrderId:editor.value.workOrderId, category:'field_report'}), ui('Compte-rendu conservé dans le dossier'));
  if (doc) form.reportDocumentId = doc.id;
}
async function saveSignedOrder({file,metadata}) {
  const doc = await act(() => store.saveGmaoDocumentFile(file,{workOrderId:editor.value.workOrderId,category:'purchase_order',metadata}),ui('Copie signée conservée. Vérifiez-la avant validation.'));
  if (doc) { form.documentId=doc.id; await preview(doc); }
}
async function attachDocument(event, id) {
  const file = event.target.files?.[0];
  if (file) {
    const doc = await act(
      () =>
        store.saveGmaoDocumentFile(file, {
          workOrderId: id,
          category: "evidence",
        }),
      ui("Pièce jointe enregistrée."),
    );
    if (doc && editor.value?.step === "purchase_order_signed") form.documentId=doc.id;
  }
  event.target.value = "";
}
// The Inbox reuses these validated forms; selecting a queue item never sends it.
function openReview(kind, id) {
  const collection = { document:'documentIntake', message:'outbox', notification:'notifications' }[kind];
  const row = data.value[collection]?.find(item => item.id === id);
  if (!row) return;
  if (kind === 'notification') edit('message', { ...row, notificationId:row.id, channel:'email' });
  else edit(kind === 'document' ? 'intake' : 'messageReview', row);
}
function openWorkOrder(id) {
  open(data.value.workOrders.find(work => work.id === id));
}
// A record the company register cites (review 14), opened on its own form in the clients view: the client, its site
// or its service contract. The client filter is left as it was. Says so when the record is gone from this team.
function openRegisterSource(kind, id) {
  view.value = "clients";
  const site = kind === "site" ? data.value.sites.find((s) => s.id === id) : null;
  const contract = kind === "service_contract" ? data.value.serviceContracts.find((c) => c.id === id) : null;
  // A customer its agent saved opens on the same form: saved there, its values are the owner's (review 32).
  const client = kind === "client" || kind === "client_agent" ? data.value.clients.find((c) => c.id === id) : null;
  if (site) edit("site", site);
  else if (contract) edit("contract", contract);
  else if (client) edit("client", client);
  else notice.value = ui("Cette fiche n’existe plus dans cette équipe.");
}
defineExpose({ openReview, importIntake, openWorkOrder, openRegisterSource });
async function importIntake(event) {
  const files=[...(event.target.files||[])];event.target.value='';
  const batchId=crypto.randomUUID();
  for(const file of files) await act(()=>importIntakeFile(store.state.activeId,file,{batchId}),ui('Document saved. The team will process it in the background.'));
  if(files.length)emit('open-intake');
}

async function generate(kind, workOrderId, recordId) {
  const doc = await act(
    () => store.generateGmaoDocument({ kind, workOrderId, recordId }),
    ui("Version PDF conservée dans le dossier."),
  );
  if (doc) await preview(doc);
}
async function preview(doc) {
  if (!doc) return;
  closePreview();
  await act(async () => {
    if (!doc.blobId || !window.electronAPI?.db?.blobs?.read)
      throw new Error(ui("Le fichier local n’est pas disponible."));
    const encoded = await window.electronAPI.db.blobs.read(
      doc.blobId,
      doc.blobExt,
    );
    const bytes =
      typeof encoded === "string"
        ? Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0))
        : new Uint8Array(encoded);
    previewUrl.value = URL.createObjectURL(
      new Blob([bytes], { type: doc.mimeType || "application/octet-stream" }),
    );
    previewDoc.value = doc;
  }, ui("Document ouvert."));
}
function closePreview() {
  if (previewUrl.value) URL.revokeObjectURL(previewUrl.value);
  previewUrl.value = "";
  previewDoc.value = null;
}
function composeDocument() {
  const doc = previewDoc.value;
  closePreview();
  edit("message", {
    workOrderId: doc.workOrderId,
    documentId: doc.id,
    subject:
      doc.category === "quote"
        ? ui("Votre devis")
        : ui("Votre document d’intervention"),
    get message() { return ui("Bonjour, Veuillez trouver votre document en pièce jointe. Cordialement."); },
  });
}
onBeforeUnmount(() => {
  stopNotice();
  clearInterval(clock);
  closePreview();
});
</script>

<style scoped>
/* A request is written in lines (place, machine, demand): they are kept as lines. */
.gmao-description {
  white-space: pre-line;
  overflow-wrap: anywhere;
}
.ops-page-toolbar{display:flex;align-items:center;flex-wrap:wrap;gap:12px;padding:0 0 20px;margin-bottom:20px;border-bottom:1px solid var(--bz-border)}
.ops-page-toolbar>label{display:flex;align-items:center;gap:8px;min-width:0}.ops-page-toolbar select{max-width:260px}
.ops-page-toolbar__actions{margin-left:auto;display:flex;align-items:center;gap:8px;flex-wrap:wrap}
@media(max-width:600px){.ops-page-toolbar__actions{width:100%;margin-left:0}.ops-page-toolbar>label{flex:1}.ops-page-toolbar select{width:100%}}

.ops-heading--embedded{padding-block:0 12px !important}.ops-heading--embedded .ops-subtitle{margin:0}.ops-history-toggle{display:flex;gap:8px;align-items:center;font-size:13px;color:var(--bz-fg-mid);margin:0 0 16px}.operations .ops-history-toggle input{accent-color:var(--bz-accent);width:16px;height:16px;min-height:16px;flex:0 0 16px;padding:0;margin:0}.operations--review .ops-section-head:not(:first-child){margin-top:24px;padding-top:20px;border-top:1px solid var(--bz-border)}

.ops-contract-sla {
  border: 1px solid var(--bz-border);
  border-radius: 12px;
  padding: 16px;
}
.ops-contract-sla legend {
  font-size: 13px;
}
.ops-sla-row {
  display: flex;
  align-items: center;
  gap: 12px;
  margin: 12px 0;
  flex-wrap: wrap;
}
.ops-sla-row label {
  flex: 1;
  min-width: 0;
}

.operations {
  --ops-radius: 12px;
  color: var(--bz-fg);
  width: 100%;
  min-width: 0;
  padding: 4px 0 24px;
  font-size: 14px;
  line-height: 1.5;
  font-family: var(--bz-font-body);
}
.operations * {
  box-sizing: border-box;
}
.operations h2,
.operations h3,
.operations h4,
.ops-form h3,
.ops-dossier h3 {
  color: var(--bz-fg);
  margin: 0;
}
.ops-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 24px;
  margin-bottom: 24px;
}
.ops-heading h2 {
  font-size: 32px;
  line-height: 1.15;
  margin: 7px 0 10px;
}
.ops-overline {
  font-size: 11px;
  color: var(--bz-fg-mid);
  margin: 0 0 8px;
}
.ops-subtitle {
  color: var(--bz-fg-mid);
  margin: 4px 0;
  font-size: 13px;
}
.ops-subtitle span {
  margin: 0 8px;
}
.ops-context {
  display: flex;
  gap: 14px;
  align-items: center;
  border-top: 1px solid var(--bz-border);
  padding: 12px 0;
}
.ops-context > label {
  display: flex;
  align-items: center;
  gap: 8px;
}
.ops-context select {
  max-width: 240px;
}
.ops-local {
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--bz-fg-mid);
  font-size: 12px;
  flex: 1;
}
.ops-local .material-symbols-outlined {
  font-size: 16px;
}
/* The sections are the shared strip of words over a hairline: the one shown is underlined, never boxed. */
.ops-nav {
  display: flex;
  align-items: flex-end;
  gap: 0 var(--bz-space-5);
  border-bottom: 1px solid var(--bz-border);
  overflow-x: auto;
  margin-bottom: var(--bz-space-5);
  scrollbar-width: thin;
}
.ops-nav button {
  display: flex;
  align-items: center;
  gap: var(--bz-space-2);
  white-space: nowrap;
  background: none;
  border: 0;
  border-bottom: 2px solid transparent;
  margin-bottom: -1px;
  padding: var(--bz-space-2) 0;
  min-height: calc(var(--bz-space-6) + var(--bz-space-2));
  color: var(--bz-fg-mid);
  font: var(--bz-weight-regular) var(--bz-type-label)/var(--bz-leading-label) var(--bz-font-body);
  cursor: pointer;
}
.ops-nav button:hover {
  color: var(--bz-fg);
}
.ops-nav button[aria-current] {
  color: var(--bz-fg);
  border-color: var(--bz-accent);
}
.ops-nav .material-symbols-outlined {
  font-size: var(--bz-type-18);
}
.ops-count {
  color: var(--bz-fg-mid);
  font-size: var(--bz-type-label);
}
.ops-notice {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  border-left: 3px solid var(--bz-accent);
  background: var(--bz-accent-soft);
  color: var(--bz-fg);
  padding: 12px 16px;
  margin-bottom: 16px;
}
.ops-notice.error {
  border-color: var(--bz-danger);
  background: color-mix(in srgb, var(--bz-danger) 8%, var(--bz-card));
}
.ops-notice button {
  font-family: var(--bz-font-ui);
  background: none;
  border: 0;
  color: inherit;
  font-size: 20px;
  cursor: pointer;
}
/* The figures read as the brief's: the figure first, its name under it, hairlines between, no boxes. */
.ops-metrics {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: var(--bz-space-5) 0;
  margin: 0 0 var(--bz-space-6);
}
.ops-metrics > button {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--bz-space-1);
  min-width: 0;
  padding: 0 var(--bz-space-5);
  border: 0;
  border-left: 1px solid var(--bz-border);
  border-radius: 0;
  background: none;
  text-align: left;
  color: var(--bz-fg);
  font: inherit;
  cursor: pointer;
}
.ops-metrics > button:first-child {
  padding-left: 0;
  border-left: 0;
}
.ops-metrics > button:hover > span {
  color: var(--bz-fg);
  text-decoration: underline;
  text-underline-offset: 3px;
}
.ops-metrics strong {
  order: -1;
  font-size: var(--bz-type-metric);
  line-height: var(--bz-leading-metric);
}
.ops-metrics strong.is-none {
  color: var(--bz-fg-low);
}
.ops-metrics span {
  font-size: var(--bz-type-label);
  line-height: var(--bz-leading-label);
  color: var(--bz-fg-mid);
}
.ops-metrics small {
  font-size: var(--bz-type-meta);
  line-height: var(--bz-leading-meta);
  color: var(--bz-fg-low);
}
.ops-cockpit {
  display: grid;
  grid-template-columns: minmax(0, 1.8fr) minmax(270px, 1fr);
  gap: 32px;
}
.ops-section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--bz-space-4);
  margin-bottom: var(--bz-space-4);
}
.ops-section-head h3 {
  display: flex;
  align-items: center;
  gap: var(--bz-space-2);
  font: var(--bz-weight-strong) var(--bz-type-section-title)/var(--bz-leading-section-title) var(--bz-font-body);
}
.ops-task {
  display: flex;
  align-items: center;
  gap: 16px;
  width: 100%;
  padding: 18px 0;
  background: none;
  border: 0;
  border-bottom: 1px solid var(--bz-border);
  color: var(--bz-fg);
  text-align: left;
  cursor: pointer;
  font: inherit;
}
.ops-task:hover {
  background: var(--bz-panel);
}
.ops-task-main {
  display: flex;
  flex: 1;
  min-width: 0;
  flex-direction: column;
  gap: 5px;
}
.ops-task-main small,
.ops-task-main > span {
  font-size: 12px;
  color: var(--bz-fg-mid);
}
.ops-task-main strong {
  font-size: 15px;
  overflow-wrap: anywhere;
}
.ops-priority {
  border: 1px solid color-mix(in srgb, currentColor 25%, transparent);
  background: color-mix(in srgb, currentColor 5%, transparent);
  border-radius: var(--bz-r-sm);
  flex: 0 0 36px;
  text-align: center;
  padding: 6px 0;
  font-size: 11px;
}
.ops-next {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 10px;
  max-width: 190px;
  color: var(--bz-fg-mid);
  font-size: 12px;
}
.ops-next .material-symbols-outlined {
  font-size: 18px;
  color: var(--bz-accent);
}
/* The day beside the actions: not framed, a hairline parts them. */
.ops-day {
  padding: 0 0 0 var(--bz-space-5);
  border-left: 1px solid var(--bz-border);
}
.ops-agenda-item {
  display: flex;
  gap: var(--bz-space-3);
  width: 100%;
  font: inherit;
  text-align: left;
  padding: var(--bz-space-4) 0;
  background: none;
  border: 0;
  border-bottom: 1px solid var(--bz-border);
  color: var(--bz-fg);
  cursor: pointer;
}
.ops-agenda-item time {
  font-size: var(--bz-type-metric-dense);
  min-width: 56px;
  flex-shrink: 0;
  color: var(--bz-accent);
}
/* The zone an hour is said on, under it, in the body's own face: the figure stays the hour. A zone is named in a
   few words ("heure de l’Atlantique"): they wrap under the hour, between words, and the hour's column stays the
   narrow one beside the visit's title. */
.ops-agenda-item time small {
  font-family: var(--bz-font-body);
  font-style: normal;
  font-weight: var(--bz-weight-regular);
  letter-spacing: 0;
  max-width: 14ch;
}
.ops-agenda-item small,
.ops-summary small,
.ops-document small {
  display: block;
  color: var(--bz-fg-mid);
  margin-top: 4px;
  font-size: 12px;
}
.ops-empty {
  display: flex;
  align-items: center;
  text-align: center;
  flex-direction: column;
  gap: 10px;
  padding: 48px 20px;
  color: var(--bz-fg-mid);
}
.ops-empty > .material-symbols-outlined {
  font-size: 38px;
  color: var(--bz-accent);
}
.ops-empty h3 {
  font-size: 20px;
  color: var(--bz-fg);
}
.ops-empty p {
  max-width: 420px;
  margin: 0 0 10px;
}
.ops-empty-text {
  font-size: 13px;
  color: var(--bz-fg-mid);
  padding: 18px 0;
}
.ops-summary {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  text-align: left;
  padding: 12px 0;
  background: none;
  border: 0;
  border-bottom: 1px solid var(--bz-border);
  color: var(--bz-fg);
  cursor: pointer;
  font: inherit;
  overflow-wrap: anywhere;
}
.ops-summary .bz-metric {
  font-size: var(--bz-type-metric-dense);
}
.ops-day > .ops-summary {
  box-sizing: border-box;
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: baseline;
  padding: var(--bz-space-3) 0;
  border-radius: 0;
}
.ops-day > .ops-summary > span {
  min-width: 0;
  line-height: 1.5;
}
.ops-day > .ops-summary > .bz-metric {
  min-width: 3ch;
  text-align: right;
  line-height: 1.2;
  white-space: nowrap;
}
.ops-runtime-note {
  font-size: 12px;
  color: var(--bz-fg-mid);
  margin-top: 24px;
  line-height: 1.65;
}
.ops-divider {
  margin-top: var(--bz-space-5);
  padding-top: var(--bz-space-5);
  border-top: 1px solid var(--bz-border);
}
.ops-toolbar {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  margin-bottom: 20px;
}
.ops-search {
  display: flex;
  align-items: center;
  gap: 10px;
  flex: 1;
  min-width: 220px;
}
.ops-search input {
  width: 100%;
}
.operations input,
.operations select,
.ops-form input:not([type="checkbox"]),
.ops-form select,
.ops-form textarea {
  font: inherit;
  box-sizing: border-box;
  min-width: 0;
  width: 100%;
  border: 1px solid var(--bz-border-strong);
  border-radius: 8px;
  background: var(--bz-panel);
  color: var(--bz-fg);
  padding: 10px 12px;
  min-height: 42px;
}
.operations select {
  width: auto;
  max-width: 100%;
}
.ops-table-wrap {
  overflow: auto;
  border-top: 1px solid var(--bz-border);
}
.ops-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
  min-width: 660px;
}
.ops-table th {
  font-weight: 500;
  font-size: 11px;
  color: var(--bz-fg-mid);
  padding: 12px 16px;
  text-align: left;
}
.ops-table td {
  border-top: 1px solid var(--bz-border);
  padding: 17px 16px;
  vertical-align: middle;
}
.ops-table td small {
  display: block;
  color: var(--bz-fg-mid);
  margin-top: 3px;
}
.ops-title-link {
  font: inherit;
  text-align: left;
  background: none;
  border: 0;
  color: var(--bz-fg);
  cursor: pointer;
  max-width: 350px;
  padding: 0;
}
.ops-title-link strong {
  display: block;
  margin-top: 4px;
}
.ops-status {
  display: inline-flex;
  align-items: center;
  font-size: 12px;
  line-height: 1.4;
  padding: 5px 9px;
  border-radius: var(--bz-r-sm);
  border: 1px solid color-mix(in srgb, currentColor 35%, transparent);
  background: color-mix(in srgb, currentColor 7%, transparent);
  white-space: nowrap;
}
.tone-muted {
  color: var(--bz-fg-mid);
}
.tone-accent {
  color: var(--bz-accent);
}
.tone-warning {
  color: var(--bz-warning);
}
.tone-danger {
  color: var(--bz-danger);
}
.tone-info {
  color: var(--bz-info);
}
.tone-success {
  color: var(--bz-success);
}
.ops-month {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-right: auto;
}
.ops-month h3 {
  font-size: 20px;
  text-transform: capitalize;
  min-width: 150px;
  text-align: center;
}
.ops-legend {
  display: flex;
  gap: 18px;
  flex-wrap: wrap;
  font-size: 11px;
  margin-bottom: 18px;
}
.ops-legend span {
  display: flex;
  align-items: center;
  gap: 5px;
}
.ops-legend i {
  width: 6px;
  height: 6px;
  background: currentColor;
  border-radius: 50%;
}
.ops-calendar {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  border: 1px solid var(--bz-border);
  border-radius: var(--ops-radius);
  overflow: hidden;
}
.ops-weekday {
  padding: 10px;
  color: var(--bz-fg-mid);
  font-size: 11px;
  background: var(--bz-panel);
  text-align: center;
}
.ops-calendar-day {
  padding: 9px;
  min-height: 130px;
  border-top: 1px solid var(--bz-border);
  border-right: 1px solid var(--bz-border);
  min-width: 0;
}
.ops-calendar-day:nth-child(7n) {
  border-right: 0;
}
.ops-calendar-day.outside {
  background: var(--bz-panel);
}
.ops-calendar-day.outside .ops-day-number {
  color: var(--bz-fg-mid);
}
.ops-day-number {
  display: inline-flex;
  font-size: 18px;
  min-width: 26px;
  justify-content: center;
}
.ops-calendar-day.today .ops-day-number {
  background: var(--bz-control-selected-bg);
  color: var(--bz-on-accent);
  border-radius: var(--bz-r-sm);
}
.ops-calendar-day.today { background: color-mix(in srgb, var(--bz-accent) 4%, var(--bz-card)); }
.ops-calendar-event {
  display: flex;
  flex-direction: column;
  text-align: left;
  width: 100%;
  gap: 3px;
  margin-top: 8px;
  border: 0;
  border-left: 3px solid var(--process-color, var(--bz-border-strong));
  border-radius: 4px;
  background: var(--bz-raised);
  color: var(--bz-fg);
  padding: 7px;
  font: inherit;
  cursor: pointer;
  overflow-wrap: anywhere;
}
.ops-calendar-event strong {
  font-size: 12px;
  color: var(--bz-fg);
  font-weight: 500;
}
/* The zone an hour is said on, on its own line under it: a place's time, in a few words that wrap between them. */
.ops-calendar-event .ops-event-zone {
  display: block;
}
/* The zone every hour of the planning is said on, once, between its toolbar and its legend; the interventions table
   has it between its toolbar and its rows. (In the agenda the line follows the day, with a subtitle's own margins.) */
.ops-toolbar + .ops-hours-zone {
  margin: 0 0 var(--bz-space-4);
}
/* Why an invoice waits: the rate of its tax is on no record. Under the field, across the form. */
.ops-rate-missing {
  margin: 0;
  color: var(--bz-fg-mid);
  font-size: var(--bz-type-body);
}
.ops-calendar-event small,
.ops-calendar-event > span {
  font-size: 12px;
  color: var(--bz-fg-mid);
}
.ops-calendar-event .ops-calendar-event__state {
  display: flex;
  align-items: center;
  gap: 7px;
  border-top: 1px solid var(--bz-border);
  padding-top: 6px;
  margin-top: 3px;
  color: var(--bz-fg-mid);
  font-size: 11px;
}
.ops-calendar-event__state::before {
  content: "";
  width: 7px;
  height: 7px;
  flex: 0 0 7px;
  border: 1px solid var(--bz-border-strong);
  border-radius: 2px;
  background: var(--process-color, var(--bz-fg-mid));
}
.ops-calendar-list--mobile {
  display: none;
}
.ops-unscheduled {
  display: flex;
  gap: 12px;
  flex-wrap: wrap;
}
.ops-plan-chip {
  display: flex;
  align-items: center;
  gap: 10px;
  text-align: left;
  padding: 12px 16px;
  border: 1px dashed var(--bz-border-strong);
  border-radius: 8px;
  background: none;
  color: var(--bz-fg);
  font: inherit;
  cursor: pointer;
}
.ops-plan-chip small {
  display: block;
  color: var(--bz-fg-mid);
  font-size: 12px;
}
.ops-client-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 440px), 1fr));
  gap: 20px;
}
.ops-client {
  border: 1px solid var(--bz-border);
  border-radius: var(--ops-radius);
  padding: 22px;
  background: var(--bz-panel);
}
.ops-client-head {
  display: flex;
  gap: 12px;
  align-items: center;
}
.ops-client-head > div {
  flex: 1;
  min-width: 0;
}
.ops-client-head h3 {
  font-size: 19px;
  overflow-wrap: anywhere;
}
.ops-client-head small,
.ops-client > p {
  font-size: 13px;
  color: var(--bz-fg-mid);
}
.ops-client-contact {
  display: grid;
  gap: 9px;
  margin: 20px 0;
  color: var(--bz-fg-mid);
  font-size: 13px;
}
.ops-client-contact > span {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
  overflow-wrap: anywhere;
}
.ops-client-contact .material-symbols-outlined {
  font-size: 17px;
  flex: 0 0 18px;
  color: var(--bz-fg-mid);
}
.ops-monogram {
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  border-radius: 10px;
  background: var(--bz-accent-soft);
  color: var(--bz-accent);
  font-size: 16px;
}
.ops-client-stats {
  display: flex;
  gap: 24px;
  border-block: 1px solid var(--bz-border);
  padding: 16px 0;
  margin: 20px 0;
}
.ops-client-stats span {
  display: flex;
  flex-direction: column;
  color: var(--bz-fg-mid);
  font-size: 12px;
  flex: 1;
  gap: 4px;
}
.ops-client-stats b {
  font-size: 28px;
  color: var(--bz-fg);
}
.ops-client-actions {
  display: flex;
  gap: 4px;
  flex-wrap: wrap;
  padding-bottom: 16px;
}
.ops-client-actions .bz-btn { min-height: 36px; }
.ops-client-sites {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 280px), 1fr));
  column-gap: 24px;
}
.ops-site {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px 0;
  border-top: 1px solid var(--bz-border);
}
.ops-site > div {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
}
.ops-site strong { font-size: 14px; font-weight: 500; }
.ops-site > .material-symbols-outlined { color: var(--bz-fg-mid); font-size: 19px; }
.ops-site small {
  display: block;
  color: var(--bz-fg-mid);
  font-size: 12px;
}
.ops-buy-board {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 16px;
}
.ops-buy-board > section {
  min-width: 0;
}
.ops-buy-board h4 {
  font-size: 12px;
  display: flex;
  justify-content: space-between;
  padding: 12px 0;
  border-bottom: 2px solid var(--bz-border-strong);
}
.ops-buy-board h4 .bz-metric {
  font-size: 17px;
}
.ops-buy-card {
  display: flex;
  flex-direction: column;
  gap: 10px;
  background: var(--bz-panel);
  border: 1px solid var(--bz-border);
  border-radius: var(--ops-radius);
  padding: 16px;
  margin-top: 16px;
}
.ops-buy-card h3 {
  font-size: 15px;
  overflow-wrap: anywhere;
}
.ops-buy-card p {
  margin: 0;
  font-size: 13px;
}
.ops-buy-card small {
  font-size: 11px;
  color: var(--bz-fg-mid);
}
.ops-buy-actions {
  display: flex;
  gap: 8px;
  flex-direction: column;
  padding-top: 8px;
}
.ops-buy-card .ops-status {
  align-self: flex-start;
}
.ops-message {
  display: flex;
  gap: 18px;
  align-items: flex-start;
  padding: 22px 0;
  border-bottom: 1px solid var(--bz-border);
}
.ops-message > div {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
}
.ops-message h3 {
  font-size: 17px;
}
.ops-message p {
  margin: 5px 0;
}
.ops-message small {
  display: block;
  color: var(--bz-fg-mid);
  font-size: 12px;
}
.ops-file {
  position: absolute;
  width: 1px !important;
  height: 1px;
  min-height: 0 !important;
  padding: 0 !important;
  opacity: 0;
  overflow: hidden;
}
.ops-form {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 24px 20px;
  color: var(--bz-fg);
  font-size: 14px;
}
.ops-form label {
  display: flex;
  flex-direction: column;
  gap: 8px;
  font-size: 13px;
  color: var(--bz-fg-mid);
}
.ops-form .full {
  grid-column: 1/-1;
}
.ops-form footer {
  display: flex;
  justify-content: flex-end;
  gap: 12px;
  border-top: 1px solid var(--bz-border);
  padding-top: 22px;
  margin-top: 8px;
}
.ops-form .ops-check {
  display: flex;
  flex-direction: row;
  align-items: flex-start;
  gap: 10px;
  color: var(--bz-fg);
  padding: 14px;
  background: var(--bz-panel);
  border-radius: 8px;
  line-height: 1.6;
}
.ops-check input {
  margin-top: 4px;
  accent-color: var(--bz-accent);
}
.ops-line {
  display: grid;
  grid-template-columns: minmax(0, 3fr) minmax(60px, 1fr) minmax(60px, 1fr);
  gap: 10px;
  margin-top: 10px;
}
.ops-dossier {
  font-size: 14px;
  color: var(--bz-fg);
}
.ops-dossier-summary {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  font-size: 13px;
  color: var(--bz-fg-mid);
}
.ops-dossier-next {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 16px;
  padding: 20px;
  background: var(--bz-accent-soft);
  border: 1px solid var(--bz-border-brand);
  border-radius: var(--bz-r);
  margin: 24px 0;
}
.ops-dossier-next small {
  font-size: 12px;
  color: var(--bz-fg-mid);
}
.ops-dossier-next h3 {
  font: 500 18px/1.4 var(--bz-font-body);
  margin: 6px 0 0;
}
.ops-dossier-next .bz-metric {
  font-size: 28px;
}
.ops-dossier-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  margin: 18px 0 24px;
}
.ops-dossier-cols {
  display: grid;
  grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr);
  gap: 28px;
  border-top: 1px solid var(--bz-border);
  padding-top: 22px;
}
.ops-dossier-cols h3 {
  font: italic 900 21px/1.3 var(--bz-font-metric);
  margin-bottom: 18px;
}
.ops-timeline {
  padding: 0 0 0 17px;
  list-style: none;
  border-left: 1px solid var(--bz-border);
}
.ops-timeline li {
  position: relative;
  margin-bottom: 22px;
}
.ops-timeline li:before {
  content: "";
  position: absolute;
  left: -21px;
  top: 6px;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--bz-accent);
}
.ops-timeline small {
  color: var(--bz-fg-mid);
  font-size: 12px;
  display: block;
}
.ops-timeline strong {
  font-size: 14px;
  font-weight: 500;
}
.ops-timeline p {
  font-size: 13px;
  color: var(--bz-fg-mid);
  margin: 4px 0;
  overflow-wrap: anywhere;
}
.ops-document {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  text-align: left;
  background: none;
  border: 0;
  border-bottom: 1px solid var(--bz-border);
  padding: 12px 0;
  color: var(--bz-fg);
  cursor: pointer;
  font: inherit;
  font-size: 13px;
}
.ops-document > span:nth-child(2) {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
}
.ops-document .material-symbols-outlined {
  font-size: 18px;
  color: var(--bz-fg-mid);
}
.ops-review {
  margin: 0;
}
.ops-review > div {
  display: flex;
  justify-content: space-between;
  gap: 16px;
  border-bottom: 1px solid var(--bz-border);
  padding: 8px 0;
}
.ops-review dt {
  color: var(--bz-fg-mid);
}
.ops-review dd {
  margin: 0;
  overflow-wrap: anywhere;
  text-align: right;
}
.ops-message-preview {
  padding: 22px;
  border: 1px solid var(--bz-border);
  border-radius: var(--bz-r);
  background: var(--bz-panel);
}
.ops-message-preview p,
.ops-extracted {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  max-height: 320px;
  overflow: auto;
  line-height: 1.75;
}
.ops-form :is(input:not([type="checkbox"]), select, textarea) {
  font: 400 14px/1.5 var(--bz-font-body);
  min-height: 44px;
}
.ops-form textarea { resize: vertical; }
.ops-form :is(input, select, textarea):focus-visible { border-color: var(--bz-accent); }
.ops-review > div { padding-block: 12px; }
.ops-contract-sla { padding: 20px; border-radius: var(--bz-r); }
.ops-contract-sla legend { padding-inline: 8px; color: var(--bz-fg); }
.ops-sla-row { gap: 16px; }
.operations :is(.ops-task, .ops-calendar-event, .ops-summary, .ops-agenda-item, .ops-client, .ops-plan-chip) {
  transition: background var(--bz-dur-fast) var(--bz-ease-out), border-color var(--bz-dur-fast) var(--bz-ease-out);
}
.operations :is(.ops-calendar-event, .ops-plan-chip):hover { background: var(--bz-raised); }
.operations :is(.ops-summary, .ops-agenda-item):hover { color: var(--bz-fg); background: color-mix(in srgb, var(--bz-raised) 55%, transparent); }
.ops-task:hover .ops-next { color: var(--bz-fg); }
@media (prefers-reduced-motion: reduce) {
  .operations :is(.ops-task, .ops-calendar-event, .ops-summary, .ops-agenda-item, .ops-client, .ops-plan-chip) { transition: none; }
}
.ops-portal-note { margin: 0 0 12px; color: var(--bz-fg-mid); }
.ops-portal { width: 100%; height: min(58dvh, 640px); border: 1px solid var(--bz-border); border-radius: var(--bz-r); background: var(--bz-panel); }
.ops-remote { margin-top: 20px; padding-top: 16px; border-top: 1px solid var(--bz-border); }
.ops-remote h3 { margin: 0 0 8px; font-size: 15px; }
.ops-remote-state { margin: 0 0 12px; color: var(--bz-fg-mid); }
.ops-remote-state.on { color: var(--bz-fg); font-weight: 600; }
.ops-remote-form { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 12px; margin-bottom: 12px; }
.ops-remote-form label { display: grid; gap: 4px; flex: 1 1 180px; color: var(--bz-fg-mid); font-size: 12px; }
.ops-remote-form .ops-remote-confirm { flex: 1 1 100%; display: flex; align-items: center; gap: 8px; color: var(--bz-fg); font-size: 14px; }
.ops-remote-new { display: grid; gap: 8px; justify-items: start; padding: 12px; margin-bottom: 12px; border: 1px solid var(--bz-border-strong); border-radius: var(--bz-r); background: var(--bz-raised); }
.ops-remote-new code { max-width: 100%; overflow-wrap: anywhere; user-select: all; }
.ops-remote-new small { color: var(--bz-fg-mid); }
.ops-remote-links { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
.ops-remote-links li { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 10px 12px; border: 1px solid var(--bz-border); border-radius: var(--bz-r); }
.ops-remote-links li.off { color: var(--bz-fg-mid); }
.ops-remote-links li { flex-wrap: wrap; }
.ops-remote-links li > div { flex: 1 1 240px; min-width: 0; }
.ops-report-draft { display: grid; gap: 8px; padding: 16px; border: 1px solid var(--bz-border); border-radius: 12px; background: var(--bz-panel); }
.ops-report-draft > small { color: var(--bz-fg-mid); font-size: 12px; letter-spacing: 0.06em; }
.ops-report-draft p { margin: 0; color: var(--bz-fg-mid); font-size: 14px; }
.ops-report-drafts { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
.ops-report-drafts li { display: flex; gap: 12px; align-items: center; justify-content: space-between; flex-wrap: wrap; padding-top: 8px; border-top: 1px solid var(--bz-border); }
.ops-report-draft-actions { display: flex; gap: 8px; flex-wrap: wrap; }
.ops-report-drafts small { display: block; color: var(--bz-fg-mid); font-size: 13px; }
.ops-report-draft textarea { width: 100%; min-width: 0; font: inherit; font-size: 14px; line-height: 1.5; color: var(--bz-fg); background: var(--bz-bg); border: 1px solid var(--bz-border); border-radius: 8px; padding: 12px; resize: vertical; }
.ops-remote-links small { display: block; color: var(--bz-fg-mid); }
.ops-pdf {
  width: 100%;
  height: 58dvh;
  border: 0;
}
.ops-photo {
  max-width: 100%;
  max-height: 58dvh;
  object-fit: contain;
}
.operations button:focus-visible,
.ops-form button:focus-visible,
.operations input:focus-visible,
.operations select:focus-visible,
.ops-form input:focus-visible,
.ops-form textarea:focus-visible {
  outline: 2px solid var(--bz-accent);
  outline-offset: 3px;
}
@media (min-width: 1600px) {
  .ops-heading h2 {
    font-size: 36px;
  }
  .ops-cockpit {
    grid-template-columns: minmax(0, 2.2fr) minmax(330px, 1fr);
  }
  .ops-calendar-day {
    min-height: 150px;
  }
}
@media (max-width: 1100px) {
  .ops-buy-board {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .ops-cockpit {
    grid-template-columns: 1fr;
  }
  .ops-day {
    display: block;
    border: 0;
    border-top: 1px solid var(--bz-border);
    padding: var(--bz-space-5) 0 0;
  }
  .ops-runtime {
    display: none;
  }
  .ops-metrics small {
    display: none;
  }
  .ops-calendar-day {
    min-height: 100px;
    padding: 5px;
  }
}
@media (max-width: 700px) {
  .ops-heading {
    align-items: flex-start;
    gap: 16px;
    flex-direction: column;
  }
  .ops-heading h2 {
    font-size: 27px;
  }
  .ops-heading > .bz-btn {
    align-self: flex-start;
  }
  .ops-context {
    flex-wrap: wrap;
  }
  .ops-local {
    font-size: 11px;
    min-width: 70px;
  }
  .ops-context > label {
    flex: 1;
  }
  .ops-context select {
    max-width: 190px;
  }
  .ops-context > .bz-btn > span:last-child {
    display: none;
  }
  .ops-metrics {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    margin-bottom: var(--bz-space-5);
  }
  .ops-metrics > button {
    padding: 0 var(--bz-space-3);
  }
  .ops-metrics > button:nth-child(odd) {
    padding-left: 0;
    border-left: 0;
  }
  .ops-nav {
    margin-bottom: 18px;
  }
  .ops-nav button {
    padding: 12px 9px;
    font-size: 12px;
  }
  .ops-task {
    gap: 10px;
    align-items: flex-start;
  }
  /* The title keeps the row's width; kind, state and next step wrap under it. */
  .ops-cockpit .ops-task {
    flex-wrap: wrap;
    row-gap: var(--bz-space-2);
  }
  .ops-cockpit .ops-task-main {
    flex: 1 1 calc(100% - 46px);
  }
  .ops-cockpit .ops-task > .ops-kind {
    margin-left: 46px;
  }
  .ops-cockpit .ops-next {
    max-width: none;
    margin-left: auto;
  }
  .ops-next {
    max-width: 100px;
    font-size: var(--bz-type-meta);
  }
  .ops-next > .material-symbols-outlined {
    display: none;
  }
  .ops-client-grid,
  .ops-buy-board,
  .ops-dossier-cols {
    grid-template-columns: 1fr;
  }
  .ops-client {
    padding: 18px;
  }
  .ops-section-head {
    align-items: flex-start;
    flex-wrap: wrap;
  }
  .ops-toolbar > select {
    flex: 1 1 160px;
    min-width: min(160px, 100%);
  }
  .ops-toolbar > .bz-btn {
    font-size: 12px;
  }
  .ops-calendar {
    display: none;
  }
  .ops-calendar-list--mobile {
    display: block;
  }
  .ops-calendar-list .ops-task > time {
    font-size: 11px;
    max-width: 65px;
  }
  .ops-calendar-list .ops-status {
    font-size: 10px;
    white-space: normal;
    max-width: 94px;
  }
  .ops-month {
    width: 100%;
    justify-content: space-between;
  }
  .ops-legend {
    gap: 10px;
  }
  .ops-form {
    grid-template-columns: 1fr;
    gap: 14px;
  }
  .ops-form footer {
    flex-wrap: wrap;
  }
  .ops-dossier-next {
    flex-wrap: wrap;
  }
  .ops-client-actions > .bz-btn {
    font-size: 12px;
  }
  .ops-message {
    gap: 10px;
    flex-wrap: wrap;
  }
  .ops-message > .bz-btn {
    margin-left: 30px;
  }
  .ops-form .ops-line {
    gap: 6px;
  }
  .ops-line label {
    font-size: 11px;
  }
  .ops-review > div {
    flex-direction: column;
    gap: 4px;
  }
  .ops-review dd {
    text-align: left;
  }
  .ops-runtime-note {
    font-size: 11px;
  }
}
.ops-process-state{display:inline-flex;align-items:center;gap:8px;color:var(--bz-fg);font-size:12px;font-weight:600;line-height:1.4}.ops-process-state::before{content:'';width:10px;height:10px;flex:0 0 auto;border-radius:3px;background:var(--process-color,var(--bz-fg-mid));border:1px solid var(--bz-border-strong)}
.process-received{--process-color:#fff}.process-working{--process-color:#16a34a}.process-finished{--process-color:#cbd5e1}.process-closed{--process-color:#52525b}.process-quote_needed{--process-color:#eab308}.process-quote_ready{--process-color:#ef4444}.process-approval{--process-color:#38bdf8}.process-order{--process-color:#1d4ed8}.process-service{--process-color:#a855f7}.process-billing{--process-color:#a16207}
.ops-legend i{background:var(--process-color);border:1px solid var(--bz-border-strong)}
.ops-choice-row{display:flex;flex-wrap:wrap;align-items:center;gap:8px 16px}.ops-choice-row>span{flex:0 0 100%;color:var(--bz-fg-mid);font-size:12px}
.ops-kind{display:inline-flex;align-items:center;margin-right:6px;padding:2px 8px;border-radius:var(--bz-r-sm);border:1px solid var(--bz-border-strong);color:var(--bz-fg);font-size:11px;font-weight:600;line-height:1.5;white-space:nowrap}
.ops-kind.kind-preventive{background:var(--bz-accent-soft);border-color:var(--bz-accent)}
.ops-kind.kind-corrective{background:transparent;border-style:dashed}
.process-row>td:first-child{border-left:4px solid var(--process-color,var(--bz-border))}
.process-row.is-declared>td:first-child{border-left-style:dashed}
.ops-process-state.is-declared::before{background:transparent;border:2px dashed var(--process-color)}
.ops-declared{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;padding:12px 16px;border:1px dashed var(--bz-border-strong);border-radius:8px}
.ops-declared p{display:grid;gap:4px;margin:0;min-width:0;flex:1 1 280px;color:var(--bz-fg-muted);font-size:13px;line-height:1.5}
.ops-declared strong{color:var(--bz-fg)}
.quote-need{display:grid;gap:4px;padding:12px;border:1px solid var(--bz-border);border-radius:8px;background:var(--bz-panel);color:var(--bz-fg);min-width:0;overflow-wrap:anywhere}
.quote-need ul{margin:0;padding-left:18px}.quote-need small{color:var(--bz-fg-mid)}
</style>
