<template>
  <BzDatePicker />
  <GenerationCelebration :show="generationToast.show" :title="generationToast.title" :description="generationToast.desc" @dismiss="generationToast.show = false" />
  <Transition name="notif">
    <div v-if="authState.isAwaitingSignature" key="auth" class="bz-notif bz-notif--warning">
      <div class="bz-notif__body">
        <span class="bz-notif__title">{{ i18n.t('auth.awaiting') }}</span>
        <span class="bz-notif__desc">{{ i18n.t('auth.signMessage') }}</span>
      </div>
      <BonzaiPulse variant="dot" />
    </div>

    <div v-else-if="skillStore.autonomousMode && skillStore.isIdle" key="companion" class="bz-notif bz-notif--info" role="button" tabindex="0" v-tip="i18n.t('shellScreen.companionOpen')" @click="goToCompanionChat" @keydown.enter.self.prevent="goToCompanionChat" @keydown.space.self.prevent="goToCompanionChat" style="cursor:pointer">
      <div class="bz-notif__body">
        <span class="bz-notif__title">{{ i18n.t('companion.active', { name: skillStore.autonomousSession?.companion?.name || i18n.t('shellScreen.companionFallback') }) }}</span>
        <span class="bz-notif__desc">
          {{ i18n.t('companion.continuing') }}
          <strong v-if="skillStore.missedMessages > 0">({{ i18n.tc('companion.newMessages', skillStore.missedMessages) }})</strong>
        </span>
      </div>
      <BzCloseButton size="sm" variant="subtle" :aria-label="i18n.t('auth.dismiss')" @click.stop="skillStore.updateActivity()" />
    </div>

    <span v-else key="none"></span>
  </Transition>



  <div id="bonzai" :class="{ 'sidebar-compact': sidebarCompact }">
    <nav data-i18n-skip class="bz-sidebar" :aria-label="i18n.t('nav.primary')">
      <div class="bz-sidebar__brand">
        <div class="bz-sidebar__brand-row">
          <span class="bz-sidebar__identity"><img src="./assets/logo.png" alt="" class="bz-sidebar__logo" /><span class="bz-sidebar__wordmark">BonzAI</span></span>
          <button class="bz-iconbtn bz-sidebar__collapse" :aria-label="i18n.t(sidebarCompact ? 'shellScreen.sidebarExpand' : 'shellScreen.sidebarCompact')" v-tip="i18n.t(sidebarCompact ? 'shellScreen.sidebarExpand' : 'shellScreen.sidebarCompact')" :aria-pressed="sidebarCompact" @click="toggleSidebarCompact"><span class="material-symbols-outlined" aria-hidden="true">{{ sidebarCompact ? 'left_panel_open' : 'left_panel_close' }}</span></button>
        </div>
        <div v-if="!isConnected" class="bz-sidebar__auth" data-tour="shell-connect">
          <button type="button" class="bz-sidebar__auth-link" :aria-label="i18n.t('connection.title')" v-tip="sidebarCompact ? { name: i18n.t('connection.title'), text: i18n.t('shellScreen.connectTip') } : i18n.t('shellScreen.connectTip')" @click.prevent="connect">
            <span class="material-symbols-outlined bz-sidebar__auth-icon" aria-hidden="true">account_circle</span>
            <span class="bz-sidebar__auth-label">{{ i18n.t('common.connect') }}</span>
          </button>
        </div>
        <div v-if="isConnected && walletAddress" class="bz-sidebar__wallet bz-sidebar__wallet--top">
          <div class="bz-sidebar__wallet-info">
            <button type="button" class="bz-sidebar__wallet-copy" :aria-label="upDisplayName ? '@' + upDisplayName : truncatedAddress" v-tip="i18n.t(addressCopied ? 'shellScreen.copied' : 'shellScreen.copyAddress')" @click="copyAddress">
              <span v-if="upAvatarUrl" class="bz-sidebar__up-avatar"><img :src="upAvatarUrl" alt="" /></span>
              <span class="bz-sidebar__wallet-addr">{{ upDisplayName ? '@'+upDisplayName : truncatedAddress }}</span>
            </button>
            <span class="bz-sidebar__level" tabindex="0" v-tip="i18n.t('shellScreen.levelTip')">{{ displayedHighestLevelKey || 'LVL0' }}</span>
          </div>
          <div class="bz-sidebar__balance" tabindex="0" v-tip="i18n.t('shellScreen.balanceTip')">
            <span class="bz-sidebar__balance-amt">{{ formatBalance(totalBalance) }}</span>
            <span class="bz-sidebar__balance-token">BONZAI</span>
          </div>
          <div class="bz-sidebar__wallet-actions">
            <button class="bz-sidebar__wallet-btn" @click="refresh" v-tip="i18n.t('shellScreen.refreshTip')" :aria-label="i18n.t('common.refresh')">
              <span class="material-symbols-outlined" :class="{ spinning: isRefreshing }" aria-hidden="true">sync</span>
            </button>
            <button class="bz-sidebar__wallet-btn" @click="disconnect" v-tip="i18n.t('shellScreen.disconnectTip')" :aria-label="i18n.t('common.disconnect')">
              <span class="material-symbols-outlined" aria-hidden="true">logout</span>
            </button>
          </div>
        </div>
        <MeshPresence v-if="!isWeb" embedded :compact="sidebarCompact" />
      </div>

      <div class="bz-sidebar__nav-shell" :class="{ 'has-more': sidebarCanScroll && !sidebarAtBottom }">
      <div ref="sidebarNav" class="bz-sidebar__nav" @scroll="updateSidebarScrollState">
        <div class="bz-sidebar__group" data-tour="shell-nav">
          <span class="bz-sidebar__label">{{ i18n.t('nav.create') }}</span>
          <button v-for="t in createItems" :key="t.id" class="bz-sidebar__item" :class="{ 'is-active': modelMode === t.id, 'bz-sidebar__item--tagged': t.access }" v-tip="itemTip(t)" :aria-label="t.label" @click="openItem(t)" :aria-pressed="modelMode === t.id">
            <span class="bz-sidebar__item-icon material-symbols-outlined" aria-hidden="true">{{ t.icon }}</span>
            <span class="bz-sidebar__item-label">{{ t.label }}</span>
            <span v-if="t.access" class="bz-access-pill" :class="`bz-access-pill--${t.access}`"><span class="material-symbols-outlined" aria-hidden="true">{{ t.access === 'desktop' ? 'lock' : 'cloud' }}</span><span class="bz-access-pill__label">{{ t.access === 'desktop' ? i18n.t('web.shell.desktop') : i18n.t('web.shell.openrouter') }}</span></span>
          </button>
          <button class="bz-sidebar__item" :class="{ 'is-active': modelMode === 'roleplay' }" v-tip="sidebarCompact ? i18n.t('shellScreen.navRoleplay') : ''" :aria-label="i18n.t('shellScreen.navRoleplay')" @click="goToCompanionChat" :aria-pressed="modelMode === 'roleplay'"><span class="bz-sidebar__item-icon material-symbols-outlined" aria-hidden="true">theater_comedy</span><span class="bz-sidebar__item-label">{{ i18n.t('shellScreen.navRoleplay') }}</span></button>
        </div>

        <div class="bz-sidebar__group">
          <span class="bz-sidebar__label">{{ i18n.t('nav.earn') }}</span>
          <button v-for="t in earnItems" :key="t.id" class="bz-sidebar__item" :class="{ 'is-active': modelMode === t.id }" v-tip="sidebarCompact ? t.label : ''" :aria-label="t.label" @click="handleEarnAction(t.id)" :aria-pressed="modelMode === t.id">
            <span class="bz-sidebar__item-icon material-symbols-outlined" aria-hidden="true">{{ t.icon }}</span>
            <span class="bz-sidebar__item-label">{{ t.label }}</span>
          </button>
        </div>

        <div v-if="automateItems.length" class="bz-sidebar__group">
          <span class="bz-sidebar__label">{{ i18n.t('nav.automate') }}</span>
          <button v-for="t in automateItems" :key="t.id" class="bz-sidebar__item" :class="{ 'is-active': modelMode === t.id, 'bz-sidebar__item--tagged': t.access }" v-tip="itemTip(t)" :aria-label="t.label" @click="openItem(t)" :aria-pressed="modelMode === t.id">
            <span class="bz-sidebar__item-icon material-symbols-outlined" aria-hidden="true">{{ t.icon }}</span>
            <span class="bz-sidebar__item-label">{{ t.label }}</span>
            <span v-if="t.access" class="bz-access-pill" :class="`bz-access-pill--${t.access}`"><span class="material-symbols-outlined" aria-hidden="true">{{ t.access === 'desktop' ? 'lock' : 'cloud' }}</span><span class="bz-access-pill__label">{{ t.access === 'desktop' ? i18n.t('web.shell.desktop') : i18n.t('web.shell.openrouter') }}</span></span>
          </button>
        </div>

        <div v-if="trainItems.length" class="bz-sidebar__group">
          <span class="bz-sidebar__label">{{ i18n.t('nav.train') }}</span>
          <button v-for="t in trainItems" :key="t.id" class="bz-sidebar__item" :class="{ 'is-active': modelMode === t.id, 'bz-sidebar__item--tagged': t.access }" v-tip="itemTip(t)" :aria-label="t.label" @click="openItem(t)" :aria-pressed="modelMode === t.id">
            <span class="bz-sidebar__item-icon material-symbols-outlined" aria-hidden="true">{{ t.icon }}</span>
            <span class="bz-sidebar__item-label">{{ t.label }}</span>
            <span v-if="t.access" class="bz-access-pill" :class="`bz-access-pill--${t.access}`"><span class="material-symbols-outlined" aria-hidden="true">{{ t.access === 'desktop' ? 'lock' : 'cloud' }}</span><span class="bz-access-pill__label">{{ t.access === 'desktop' ? i18n.t('web.shell.desktop') : i18n.t('web.shell.openrouter') }}</span></span>
          </button>
        </div>

        <div class="bz-sidebar__group">
          <span class="bz-sidebar__label">{{ i18n.t('nav.help') }}</span>
          <button v-for="t in helpItems" :key="t.id" class="bz-sidebar__item" :class="{ 'is-active': modelMode === t.id, 'bz-sidebar__item--tagged': t.access }" v-tip="itemTip(t)" :aria-label="t.label" @click="openItem(t)" :aria-pressed="modelMode === t.id">
            <span class="bz-sidebar__item-icon material-symbols-outlined" aria-hidden="true">{{ t.icon }}</span>
            <span class="bz-sidebar__item-label">{{ t.label }}</span>
            <span v-if="t.access" class="bz-access-pill" :class="`bz-access-pill--${t.access}`"><span class="material-symbols-outlined" aria-hidden="true">{{ t.access === 'desktop' ? 'lock' : 'cloud' }}</span><span class="bz-access-pill__label">{{ t.access === 'desktop' ? i18n.t('web.shell.desktop') : i18n.t('web.shell.openrouter') }}</span></span>
          </button>
        </div>

        <div v-if="isWeb" class="bz-sidebar__group" data-tour="web-links">
          <span class="bz-sidebar__label">{{ i18n.t('web.shell.group') }}</span>
          <a v-for="t in webLinks" :key="t.id" class="bz-sidebar__item" :href="t.href" :target="t.external ? '_blank' : null" :rel="t.external ? 'noopener noreferrer' : null" v-tip="sidebarCompact ? { name: t.label, text: t.tip } : t.tip" :aria-label="t.label">
            <span class="bz-sidebar__item-icon material-symbols-outlined" aria-hidden="true">{{ t.icon }}</span>
            <span class="bz-sidebar__item-label">{{ t.label }}</span>
          </a>
        </div>

        <div class="bz-sidebar__group bz-sidebar__group--settings">
          <span class="bz-sidebar__label">{{ i18n.t('nav.settings') }}</span>
          <LanguageSelector class="bz-sidebar__language" />
          <div class="bz-sidebar__theme-picker">
            <button class="bz-sidebar__theme-arrow" @click="cycleTheme(-1)" v-tip="i18n.t('theme.previous')" :aria-label="i18n.t('theme.previous')">
              <span class="material-symbols-outlined" aria-hidden="true">chevron_left</span>
            </button>
            <button class="bz-sidebar__theme-display" v-tip="i18n.t('shellScreen.themeBrowse')" @click="showThemeGallery = true">
              <div class="bz-sidebar__theme-swatch">
                <span v-for="c in currentTheme.swatch" :key="c" class="bz-sidebar__theme-dot" :style="{ background: c }"></span>
              </div>
              <span class="bz-sidebar__theme-name">{{ currentTheme.name }}</span>
            </button>
            <button class="bz-sidebar__theme-arrow" @click="cycleTheme(1)" v-tip="i18n.t('theme.next')" :aria-label="i18n.t('theme.next')">
              <span class="material-symbols-outlined" aria-hidden="true">chevron_right</span>
            </button>
          </div>
        </div>
      </div>
      <button
        type="button"
        class="bz-sidebar__scroll-hint"
        :class="{ 'is-spent': !sidebarCanScroll || sidebarAtBottom }"
        v-tip="i18n.t('nav.moreBelow')"
        :aria-label="i18n.t('nav.moreBelow')"
        @click="scrollSidebarForward"
      >
        <span class="material-symbols-outlined" aria-hidden="true">keyboard_arrow_down</span>
      </button>
      </div>

      <div class="bz-sidebar__footer">
        <a v-if="isWeb" class="bz-sidebar__download" :href="DESKTOP_DOWNLOAD_URL" target="_blank" rel="noopener noreferrer" data-tour="web-download" :aria-label="i18n.t('web.shell.download')" v-tip="i18n.t('web.shell.downloadTip')">
          <span class="material-symbols-outlined" aria-hidden="true">download</span>
          <span class="bz-sidebar__download-label">{{ i18n.t('web.shell.download') }}</span>
        </a>
        <button type="button" class="bz-sidebar__footer-action bz-sidebar__model" data-tour="shell-model" @click="openBrowseModels" v-tip="{ name: i18n.t('network.browseModels'), text: i18n.t(alwaysLoaded ? 'shellScreen.modelLoadedTip' : 'shellScreen.modelTip') }">
          <span class="material-symbols-outlined bz-sidebar__model-icon" aria-hidden="true">neurology</span>
          <span class="bz-sidebar__model-name">{{ sidebarModelName || i18n.t('network.noModel') }}</span>
          <span v-if="alwaysLoaded" class="bz-sidebar__model-lock material-symbols-outlined" aria-hidden="true">lock</span>
        </button>

        <button v-if="systemValues?.memBudget" class="bz-sidebar__footer-action bz-sidebar__specs" @click="openSpecsModal" v-tip="i18n.t('shellScreen.memoryBudgetTip')">
          <span class="material-symbols-outlined" aria-hidden="true">memory</span>
          <span>{{ i18n.t('shellScreen.gb', { n: (systemValues.memBudget / 1024**3).toFixed(0) }) }}</span>
        </button>
      </div>
    </nav>

    <main class="bz-main">
      <ApplicationActivityBar :server="serverStatus" :view="modelMode" @open-team="openTeamActivity" @open-mode="modelMode = $event" @open-roleplay="goToCompanionChat" @retry-server="handleServerRestart" />
      <div class="bz-main__workspace">
      <GenerativeText v-if="modelMode == 'chat'" key="chat" />
      <GenerativeAudio v-if="modelMode == 'music'" key="music" />
      <GenerativeImage v-if="modelMode == 'image'" key="image" />
      <GenerativeVideo v-if="modelMode == 'video'" key="video" :existing-image-base64="videoImageBase64" />
      <Generative3D v-if="modelMode == 'game'" key="game" />
      <GenerativeTraining v-if="modelMode == 'tune'" key="tune" mode="tune" />
      <GenerativeTraining v-if="modelMode == 'uncensor'" key="uncensor" mode="uncensor" />
      <GenerativeTraining v-if="modelMode == 'datasets'" key="datasets" mode="tune" initial-tab="datasets" />
      <GenerativeTraining v-if="modelMode == 'finetune'" key="finetune" mode="tune" />
      <GenerativeTraining v-if="modelMode == 'robot-train-chat'" key="robot-train-chat" mode="tune" />
      <RoleplayView v-if="modelMode === 'roleplay'" />
      <SmartAgent v-if="modelMode == 'agent'" key="agent" />
      <ContributionOwnershipDashboard v-if="modelMode == 'economy'" key="economy" />
      <Markets v-if="modelMode == 'markets'" key="markets" />
      <RewardsView v-if="modelMode == 'rewards'" key="rewards" />
      <AgentJobBoard v-if="jobsEnabled && modelMode == 'jobs'" key="jobs" />
      <MemoryGraph v-if="modelMode == 'memory'" key="memory" />
      <KeepAlive>
        <Company v-if="modelMode == 'company'" key="company" :activity-target="teamActivityTarget" />
      </KeepAlive>
      <PerformanceBenchmark v-if="modelMode === 'benchmark'" key="benchmark" />
      <HarnessView v-if="modelMode == 'harness'" key="harness" />
      <ModelLicenses v-if="modelMode == 'licenses'" key="licenses" />
      </div>
    </main>
  </div>

  <ConnectionModal />
  <LlmModelPickerModal />
  <CommandPalette />
  <GenerationInspector />
  <FirstRunWelcome v-if="showFirstRun" @complete="completeFirstRun" />
  <DesktopOffer v-if="isWeb" />


  <Teleport to="body">
    <Transition name="fade">
      <div v-if="showNetworkModal" class="network-modal-overlay" @click.self="showNetworkModal = false">
        <div ref="networkDialog" class="network-modal" role="dialog" aria-modal="true" :aria-label="i18n.t('shellScreen.networkTitle')">
          <div class="network-modal-header">
            <div class="network-titleblock">
              <p class="bz-eyebrow">{{ i18n.t('shellScreen.networkEyebrow') }}</p>
              <h2 class="bz-h2">
                <span class="material-symbols-outlined" aria-hidden="true">{{ p2pModeIcon }}</span>
                {{ i18n.t('shellScreen.networkTitle') }}
              </h2>
            </div>
            <BzCloseButton size="md" :aria-label="i18n.t('shellScreen.networkClose')" @click="showNetworkModal = false" />
          </div>
          <div class="network-modal-body"><NetworkSettings v-if="!isWeb" /><template v-else><ChatSources compact /><OpenRouterSettings /></template></div>
        </div>
      </div>
    </Transition>

    <Transition name="fade">
      <div v-if="showAuthModal" class="auth-modal-overlay" @click.self="showAuthModal = false">
        <div ref="authDialog" class="auth-modal" role="dialog" aria-modal="true" :aria-label="i18n.t('shellScreen.sessionTitle')">
          <div class="auth-modal-header">
            <div class="bz-modal-titleblock">
              <p class="bz-eyebrow">{{ i18n.t('shellScreen.sessionEyebrow') }}</p>
              <h2 class="bz-h1">{{ i18n.t('shellScreen.sessionTitle') }}</h2>
            </div>
            <BzCloseButton size="md" :aria-label="i18n.t('shellScreen.sessionClose')" @click="showAuthModal = false" />
          </div>
          <div class="auth-modal-body">
            <div class="auth-status-banner" :class="authStatusClass">
              <span class="status-dot-large" :class="authStatusClass"></span>
              <span class="status-label fira-sans-condensed-black-italic">{{ authStatusText }}</span>
            </div>
            <div class="auth-details">
              <div class="detail-row"><span class="detail-row__label">{{ i18n.t('shellScreen.wallet') }}</span><span class="value monospace">{{ truncatedAddress }}</span></div>
              <div class="detail-row" v-if="authState.level"><span class="detail-row__label">{{ i18n.t('shellScreen.level') }}</span><span class="value">{{ authState.level }}</span></div>
              <div class="detail-row"><span class="detail-row__label">{{ i18n.t('shellScreen.session') }}</span><span class="value" :class="{ 'value--danger': needsReauth, 'value--warning': tokenExpiringSoon }">{{ formatExpiry(tokenExpiresIn) }}</span></div>
              <div class="detail-row" v-if="pendingOps > 0"><span class="detail-row__label">{{ i18n.t('shellScreen.queued') }}</span><span class="value value--warning">{{ pendingOps }}</span></div>
              <div class="detail-row" v-if="vaultStatus.isUnlocked"><span class="detail-row__label">{{ i18n.t('shellScreen.vault') }}</span><span class="value value--success">{{ i18n.t('shellScreen.unlocked') }}</span></div>
            </div>
            <div class="auth-actions">
              <button v-if="needsReauth" class="bz-btn bz-btn--warning auth-action-btn fira-sans-condensed-black-italic" @click="handleReauth" :disabled="isReauthing" v-tip="i18n.t(isReauthing ? 'shellScreen.reconnecting' : 'shellScreen.reconnectTip')" :class="{ 'bz-btn--running': isReauthing }"><span class="material-symbols-outlined" aria-hidden="true">refresh</span>{{ i18n.t('shellScreen.reconnect') }}</button>
              <button v-else-if="tokenExpiringSoon" class="bz-btn bz-btn--primary auth-action-btn fira-sans-condensed-black-italic" @click="handleRefreshToken" :disabled="isRefreshingToken" v-tip="i18n.t(isRefreshingToken ? 'shellScreen.refreshing' : 'shellScreen.refreshTokenTip')" :class="{ 'bz-btn--running': isRefreshingToken }"><span class="material-symbols-outlined" aria-hidden="true">sync</span>{{ i18n.t('shellScreen.refreshToken') }}</button>
              <p v-else class="auth-ok">{{ i18n.t('shellScreen.sessionOk') }}</p>
            </div>
          </div>
        </div>
      </div>
    </Transition>


  </Teleport>

  <Teleport to="body">
    <Transition name="modal">
      <div v-if="showSpecsModal" class="bz-modal-overlay" @click.self="showSpecsModal = false">
        <div ref="specsDialog" class="bz-modal" role="dialog" aria-modal="true" :aria-label="i18n.t('shellScreen.specsTitle')">
          <div class="bz-modal__header">
            <div><span class="bz-eyebrow">{{ i18n.t('shellScreen.specsEyebrow') }}</span><h2 class="bz-h2" style="margin:0">{{ i18n.t('shellScreen.specsTitle') }}</h2></div>
            <BzCloseButton size="md" @click="showSpecsModal = false" />
          </div>
          <div class="bz-modal__body">
            <div v-if="specsData.hardware" class="bz-specs-grid">
              <div class="bz-specs-item"><span class="bz-specs-item__label">{{ i18n.t('shellScreen.cpu') }}</span><span class="bz-specs-item__value bz-mono">{{ specsData.hardware.cpu }}</span></div>
              <div class="bz-specs-item"><span class="bz-specs-item__label">{{ i18n.t('shellScreen.cores') }}</span><span class="bz-specs-item__value bz-mono">{{ specsData.hardware.cpuCores }} / {{ specsData.hardware.cpuThreads }}</span></div>
              <div class="bz-specs-item"><span class="bz-specs-item__label">{{ i18n.t('shellScreen.cpuSpeed') }}</span><span class="bz-specs-item__value bz-mono">{{ i18n.t('shellScreen.ghz', { n: specsData.hardware.cpuSpeed }) }}</span></div>
              <div class="bz-specs-item"><span class="bz-specs-item__label">{{ i18n.t('shellScreen.gpu') }}</span><span class="bz-specs-item__value bz-mono">{{ specsData.hardware.gpu }}</span></div>
              <div class="bz-specs-item"><span class="bz-specs-item__label">{{ i18n.t('shellScreen.ram') }}</span><span class="bz-specs-item__value bz-mono">{{ i18n.t('shellScreen.gb', { n: (specsData.hardware.ram / 1024**3).toFixed(0) }) }}</span></div>
              <div class="bz-specs-item bz-specs-item--highlight"><span class="bz-specs-item__label" tabindex="0" v-tip="i18n.t('shellScreen.memoryBudgetHelp')">{{ i18n.t('shellScreen.memoryBudget') }}</span><span class="bz-specs-item__value bz-mono" style="color:var(--bz-emerald-500)">{{ i18n.t('shellScreen.gb', { n: (specsData.hardware.memBudget / 1024**3).toFixed(1) }) }}</span></div>
              <div v-if="specsData.hardware.vram > 0" class="bz-specs-item"><span class="bz-specs-item__label">{{ i18n.t('shellScreen.vram') }}</span><span class="bz-specs-item__value bz-mono">{{ i18n.t('shellScreen.gb', { n: (specsData.hardware.vram / 1024).toFixed(0) }) }}</span></div>
              <div class="bz-specs-item"><span class="bz-specs-item__label">{{ i18n.t('shellScreen.os') }}</span><span class="bz-specs-item__value bz-mono">{{ specsData.hardware.os }}</span></div>
              <div class="bz-specs-item"><span class="bz-specs-item__label">{{ i18n.t('shellScreen.arch') }}</span><span class="bz-specs-item__value bz-mono">{{ specsData.hardware.arch }}</span></div>
            </div>
            <div v-if="specsData.performance" class="bz-specs-section">
              <h3 class="bz-h3">{{ i18n.t('shellScreen.performance') }}</h3>
              <p class="bz-specs-help">{{ i18n.t('shellScreen.performanceHelp') }}</p>
              <div class="bz-specs-grid">
                <div v-for="row in performanceRows" :key="row.key" class="bz-specs-item"><span class="bz-specs-item__label">{{ i18n.t(row.label) }}</span><span class="bz-specs-item__value bz-mono" :class="{ 'is-none': !row.value }">{{ row.value || i18n.t('shellScreen.noRun') }}</span></div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
  <ThemeGallery v-if="showThemeGallery" @close="showThemeGallery = false" />
</template>

<script>
import ThemeGallery from "./components/ThemeGallery.vue";

import { startPublicSessions, stopPublicSessions } from "./services/chat/publicRuntime.js";
import { defineAsyncComponent, ref, reactive, provide, computed, onMounted, onUnmounted, watch } from "vue";
import GenerativeText from "./components/GenerativeText.vue";
import GenerationCelebration from "./components/GenerationCelebration.vue";
import ApplicationActivityBar from "./components/ApplicationActivityBar.vue";
import BonzaiPulse from "./components/BonzaiPulse.vue";
import BzCloseButton from "./components/BzCloseButton.vue";
import LlmModelPickerModal from "./components/LlmModelPickerModal.vue";
import CommandPalette from "./components/CommandPalette.vue";
import GenerationInspector from "./components/GenerationInspector.vue";
import LanguageSelector from "./components/LanguageSelector.vue";
import { remoteInference, refreshRemoteInference } from './stores/remoteInference.js';
import { isWeb, modeAvailable, modeAccess, openDesktopDownload, DESKTOP_DOWNLOAD_URL, FOLLOW_URL, CONTACT_URL } from './services/host.js';
import MeshPresence from "./components/MeshPresence.vue";
import ConnectionModal from "./components/ConnectionModal.vue";
import { authService, userInitiatedReAuth, refreshToken } from "./services/auth.service.js";
import { authVault } from "./services/authVault.service.js";
import { themeService } from "./services/theme.service.js";
import { useSkillStore } from "./stores/skillStore.js";
import { initOpenClawHandler } from "./services/openclaw.handler.js";
import { modelStore } from "./stores/modelStore.js";
import BzDatePicker from "./components/BzDatePicker.vue";
import { selectPreferredModel } from "./config/modelDefaults.js";
import { listAllLLMs } from "./skills/flagship.js";
import companyStore from "./stores/companyStore.js";
import meshStore from "./stores/meshStore.js";
import generationStore from "./stores/generationStore.js";
import { taskJournal } from "./stores/taskJournal.js";
import { modelPicker } from "./services/modelPicker.service.js";
import { getPerformanceStats, getHardwareSpecs, initializeStore } from "./stores/inferenceStore.js";
import { useBonzaiWeb3 } from "./composables/useBonzaiWeb3.js";
import { CONFIG } from "./config/web3.config.js";
import { levelService, checkAllLevels } from "./services/level.service.js";
import { useI18n } from "./i18n/index.js";
import { operationText } from "./i18n/operations.js";
import { useModalAccessibility } from "./composables/useModalAccessibility.js";

// A view is fetched when it is first opened: the shell and chat are all that load at start.
const MemoryGraph = defineAsyncComponent(() => import("./components/MemoryGraph.vue"));
const GenerativeImage = defineAsyncComponent(() => import("./components/GenerativeImage.vue"));
const GenerativeVideo = defineAsyncComponent(() => import("./components/GenerativeVideo.vue"));
const GenerativeAudio = defineAsyncComponent(() => import("./components/GenerativeAudio.vue"));
const PerformanceBenchmark = defineAsyncComponent(() => import("./components/PerformanceBenchmark.vue"));
const Generative3D = defineAsyncComponent(() => import("./components/Generative3D.vue"));
const GenerativeTraining = defineAsyncComponent(() => import("./components/GenerativeTraining.vue"));
const ContributionOwnershipDashboard = defineAsyncComponent(() => import("./components/ContributionOwnershipDashboard.vue"));
const Markets = defineAsyncComponent(() => import("./components/Markets.vue"));
const Company = defineAsyncComponent(() => import("./components/Company.vue"));
const HarnessView = defineAsyncComponent(() => import("./components/HarnessView.vue"));
const ModelLicenses = defineAsyncComponent(() => import("./components/ModelLicenses.vue"));
const RoleplayView = defineAsyncComponent(() => import("./components/RoleplayView.vue"));
const SmartAgent = defineAsyncComponent(() => import("./components/SmartAgent.vue"));
const AgentJobBoard = defineAsyncComponent(() => import("./components/AgentJobBoard.vue"));
const RewardsView = defineAsyncComponent(() => import("./components/RewardsView.vue"));
const NetworkSettings = defineAsyncComponent(() => import("./components/NetworkSettings.vue"));
const OpenRouterSettings = defineAsyncComponent(() => import("./components/OpenRouterSettings.vue"));
const ChatSources = defineAsyncComponent(() => import("./components/web/ChatSources.vue"));
const DesktopOffer = defineAsyncComponent(() => import("./components/web/DesktopOffer.vue"));
const FirstRunWelcome = defineAsyncComponent(() => import("./components/FirstRunWelcome.vue"));

export default {
  name: "App",
  components: { GenerationCelebration, ThemeGallery, ApplicationActivityBar, BzDatePicker,
    GenerativeText, GenerativeImage, GenerativeVideo, GenerativeAudio,
    PerformanceBenchmark, Generative3D, GenerativeTraining, RoleplayView, SmartAgent, Company, HarnessView,
    ContributionOwnershipDashboard, Markets, MemoryGraph, ModelLicenses, AgentJobBoard, LanguageSelector,
    BonzaiPulse, BzCloseButton, LlmModelPickerModal, CommandPalette,
    GenerationInspector, RewardsView, NetworkSettings, OpenRouterSettings, ChatSources, DesktopOffer, MeshPresence,
    FirstRunWelcome, ConnectionModal,
  },
  setup() {
    const i18n = useI18n();
    const compactQuery = window.matchMedia('(max-width: 1024px)');
    const readCompactPreference = () => { try { return localStorage.getItem('bonzai.sidebar.compact'); } catch { return null; } };
    const sidebarCompact = ref(readCompactPreference() === null ? compactQuery.matches : readCompactPreference() === 'true');
    const toggleSidebarCompact = () => {
      sidebarCompact.value = !sidebarCompact.value;
      try { localStorage.setItem('bonzai.sidebar.compact', String(sidebarCompact.value)); } catch {}
    };
    const followCompactViewport = () => { if (readCompactPreference() === null) sidebarCompact.value = compactQuery.matches; };
    compactQuery.addEventListener('change', followCompactViewport);
    onUnmounted(() => compactQuery.removeEventListener('change', followCompactViewport));
    const networkDialog = ref(null);
    const authDialog = ref(null);
    const specsDialog = ref(null);
    useModalAccessibility(networkDialog, { onClose: () => { showNetworkModal.value = false; } });
    useModalAccessibility(authDialog, { onClose: () => { showAuthModal.value = false; } });
    useModalAccessibility(specsDialog, { onClose: () => { showSpecsModal.value = false; } });
    const jobsEnabled = import.meta.env.VITE_ENABLE_EXPERIMENTAL_JOB_BOARD === "1";
    const modelMode = ref("chat");
    const firstRunKey = "bonzai.onboarding.v4.completed";
    // In a browser there is no model to pick at first run: the chat itself asks for the OpenRouter sign-in.
    const showFirstRun = ref(!isWeb && localStorage.getItem(firstRunKey) !== "true");
    const completeFirstRun = (mode = "chat") => {
      localStorage.setItem(firstRunKey, "true");
      showFirstRun.value = false;
      if (VALID_MODES.has(mode)) modelMode.value = mode;
    };
    const sidebarNav = ref(null);
    const sidebarCanScroll = ref(false);
    const sidebarAtBottom = ref(true);
    let sidebarResizeObserver = null;

    const updateSidebarScrollState = () => {
      const element = sidebarNav.value;
      if (!element) return;
      sidebarCanScroll.value = element.scrollHeight > element.clientHeight + 2;
      sidebarAtBottom.value = !sidebarCanScroll.value || element.scrollTop + element.clientHeight >= element.scrollHeight - 2;
    };

    const scrollSidebarForward = () => {
      const element = sidebarNav.value;
      if (!element) return;
      element.scrollBy({ top: Math.max(120, element.clientHeight * 0.65), behavior: "smooth" });
    };

    // In a browser a view that needs BonzAI Desktop stays listed and leads to the download; media views say they need OpenRouter.
    const withAccess = item => ({ ...item, access: modeAccess(item.id) });
    const itemTip = (item) => {
      if (!item.access) return sidebarCompact.value ? item.label : '';
      const text = item.access === 'desktop' ? i18n.t('web.shell.desktopTip', { what: item.label }) : i18n.t('web.shell.openrouterTip', { what: item.label });
      return sidebarCompact.value ? { name: item.label, text } : text;
    };
    const openItem = (item) => {
      if (item.access === 'desktop') { openDesktopDownload(); return; }
      modelMode.value = item.id;
    };
    const createItems = computed(() => [
      { id: "chat", label: i18n.t('nav.chat'), icon: "chat" }, { id: "image", label: i18n.t('nav.image'), icon: "image" },
      { id: "music", label: i18n.t('nav.audio'), icon: "headphones" }, { id: "video", label: i18n.t('nav.video'), icon: "movie" },
      { id: "game", label: i18n.t('nav.game'), icon: "sports_esports" },
    ].map(withAccess));
    const earnItems = computed(() => [
      { id: "economy", label: i18n.t('nav.ownership'), icon: "account_tree" }, { id: "markets", label: i18n.t('nav.markets'), icon: "monitoring" },
      { id: "rewards", label: i18n.t('nav.rewards'), icon: "trophy" },
    ]);
    const automateItems = computed(() => [
      { id: "agent", label: i18n.t('nav.agents'), icon: "automation" }, { id: "company", label: i18n.t('nav.company'), icon: "storefront" },
      ...(jobsEnabled ? [{ id: "jobs", label: i18n.t('nav.jobs'), icon: "work" }] : []),
    ].map(withAccess));
    const trainItems = computed(() => [
      { id: "tune", label: i18n.t('nav.tune'), icon: "tune" }, { id: "uncensor", label: i18n.t('nav.uncensor'), icon: "lock_open" },
    ].map(withAccess));
    const helpItems = computed(() => [
      { id: "memory", label: i18n.t('nav.memory'), icon: "neurology" }, { id: "benchmark", label: i18n.t('shellScreen.navBenchmark'), icon: "speed" },
      { id: "harness", label: i18n.t('nav.harness'), icon: "device_hub" }, { id: "licenses", label: i18n.t('nav.licenses'), icon: "article" },
    ].map(withAccess));
    const webLinks = computed(() => [
      { id: "x", label: i18n.t('web.shell.follow'), tip: i18n.t('web.shell.followTip'), icon: "open_in_new", href: FOLLOW_URL, external: true },
      { id: "contact", label: i18n.t('web.shell.contact'), tip: i18n.t('web.shell.contactTip'), icon: "mail", href: CONTACT_URL, external: false },
      { id: "download", label: i18n.t('web.shell.download'), tip: i18n.t('web.shell.downloadTip'), icon: "download", href: DESKTOP_DOWNLOAD_URL, external: true },
    ]);
    const VALID_MODES = new Set(["chat", "image", "video", "music", "game", "roleplay", "agent", "tune", "uncensor", "datasets", "finetune", "robot-train-chat", "company", ...(jobsEnabled ? ["jobs"] : []), "harness", "economy", "markets", "rewards", "memory", "licenses", "benchmark"].filter(modeAvailable));
    const handleEarnAction = (id) => {
      if (id === "rewards") modelMode.value = "rewards";
      if (id === "economy") modelMode.value = "economy";
      if (id === "markets") modelMode.value = "markets";
      if (id === "memory") modelMode.value = "memory";
    };

    const onSetModeEvent = (e) => {
      const next = e?.detail;
      if (typeof next === "string" && VALID_MODES.has(next)) modelMode.value = next;
    };
    const onHireSmartAgent = () => { modelMode.value = 'company'; };
    const onRunAgentWorkflow = (event) => {
      if (!event.detail?.skillId) return;
      import('./services/company/workflowHandoff.js').then(({ requestCompanyWorkflow }) => {
        requestCompanyWorkflow(event.detail);
        modelMode.value = 'company';
      });
    };
    const onNavigateToTab = (e) => {
      const tab = e?.detail?.tab || e?.detail;
      if (typeof tab === "string" && VALID_MODES.has(tab)) modelMode.value = tab;
    };

    const notifClass = computed(() => {
      const m = {
        ready: "bz-notif--success", starting: "bz-notif--info",
        restarting: "bz-notif--info", crashed: "bz-notif--danger",
        error: "bz-notif--danger", stopped: "bz-notif--warning",
      };
      return m[serverStatus.type] || "bz-notif--info";
    });
    const serverStatusIcon = computed(() => {
      if (serverStatus.type === "ready") return "check_circle";
      if (serverStatus.type === "error" || serverStatus.type === "crashed") return "error";
      if (serverStatus.type === "stopped") return "power_settings_new";
      return "dns";
    });
    const serverStatusDescription = computed(() => {
      if (serverStatus.type === "starting") return i18n.t('server.starting');
      if (serverStatus.type === "restarting") return i18n.t('server.restarting');
      if (serverStatus.type === "ready") return i18n.t('server.ready');
      if (serverStatus.type === "stopped") return i18n.t('server.stopped');
      return i18n.t('server.attention');
    });

    const p2pMode = ref("local");
    const p2pStatus = ref({ started: false });
    let p2pStatusInterval = null;

    const p2pModeIcon = computed(() => "sensors");

    const p2pModeLabel = computed(() => {
      if (p2pMode.value === "consumer") return "Consumer Mode";
      if (p2pMode.value === "provider" && p2pStatus.value.started) return "Now Serving";
      if (p2pMode.value === "provider") return "Provider Mode";
      return p2pStatus.value.started ? "Mesh · Private" : "Mesh Offline";
    });

    const refreshP2PStatus = async () => {
      try {
        const status = await window.electronAPI.p2pStatus();
        if (status.ok) p2pStatus.value = status;
        const savedMode = await window.electronAPI.store.get("p2p.networkMode", "local");
        p2pMode.value = savedMode;
      } catch {}
    };

    const systemValues = ref({});
    const videoImageBase64 = ref("");
    let sysInfoInterval = null;
    const showSpecsModal = ref(false);
    const specsData = reactive({ hardware: null, performance: null });
    // Averages of what ran on this device: speed for text and 3D, time per generation for media.
    const performanceRows = computed(() => {
      const p = specsData.performance;
      if (!p) return [];
      const speed = (row) => (row?.count > 0 ? i18n.t('shellScreen.tokensPerSecond', { n: row.avgTokPerSec.toFixed(1) }) : "");
      const time = (row) => (row?.count > 0 ? i18n.t('shellScreen.secondsEach', { n: row.avgElapsed.toFixed(1) }) : "");
      return [
        { key: "text", label: "shellScreen.perfText", value: speed(p.text) },
        { key: "image", label: "nav.image", value: time(p.image) },
        { key: "video", label: "nav.video", value: time(p.video) },
        { key: "audio", label: "nav.audio", value: time(p.audioTts) },
        { key: "music", label: "shellScreen.perfMusic", value: time(p.audioMusic) },
        { key: "object", label: "nav.game", value: speed(p.object) },
      ];
    });

    const openSpecsModal = async () => {
      specsData.hardware = await getHardwareSpecs();
      specsData.performance = getPerformanceStats();
      showSpecsModal.value = true;
    };

    const authState = authService.state;
    const skillStore = useSkillStore();

    const serverStatus = reactive({
      show: false, type: "info", message: "", canRetry: false,
    });

    let unsubscribeServerStatus = null;
    let autoHideTimeout = null;

    const normalizeImageForVideo = (image) => {
      const raw = String(image || "");
      const match = raw.match(/^data:image\/[^;]+;base64,(.+)$/i);
      return match ? match[1] : raw;
    };

    const goAnimateToVideo = (b64) => {
      videoImageBase64.value = normalizeImageForVideo(b64);
      modelMode.value = "video";
    };

    const goToCompanionChat = () => {
      skillStore.clearMissedMessages();
      skillStore.updateActivity();
      modelMode.value = "roleplay";
    };

    const showBrowseModels = () => {
      modelPicker.show();
    };

    const openBrowseModels = () => {
      if (remoteInference.active || isWeb) { showNetworkModal.value = true; return; }
      showBrowseModels();
      window.dispatchEvent(new CustomEvent("bonzai:open-browse-models"));
    };

    provide("goAnimateToVideo", goAnimateToVideo);

    const handleServerRestart = async () => {
      serverStatus.show = true;
      serverStatus.type = "restarting";
      serverStatus.message = "Manually restarting server...";
      serverStatus.canRetry = false;
      try {
        const result = await window.electronAPI.restartServer();
        if (result.success) {
          serverStatus.type = "ready";
          serverStatus.message = "Server restarted successfully!";
          if (autoHideTimeout) clearTimeout(autoHideTimeout);
          autoHideTimeout = setTimeout(() => { serverStatus.show = false; }, 3000);
        } else {
          serverStatus.type = "error";
          serverStatus.message = result.error || "Failed to restart server";
          serverStatus.canRetry = true;
        }
      } catch (e) {
        serverStatus.type = "error";
        serverStatus.message = e.message || "Failed to restart server";
        serverStatus.canRetry = true;
      }
    };

const {
      isConnected, isConnecting, walletAddress, truncatedAddress,
      isUniversalProfile, universalProfileData,
      totalBalance, levels,
      connect: doConnect,
      disconnect: doDisconnect, cancelConnection: doCancelConnection,
      refresh: doRefresh, authProvider,
    } = useBonzaiWeb3();

    const isRefreshing = ref(false);
    const openRewardsView = () => { modelMode.value = 'rewards'; };
    const showNetworkModal = ref(false);
    const showAuthModal = ref(false);
    const isReauthing = ref(false);
    const isRefreshingToken = ref(false);
    const generationToast = reactive({ show: false, title: "", desc: "" });
    let generationToastTimer = null;

    const currentModelName = computed(() => modelStore.state.current?.modelname || selectPreferredModel(listAllLLMs(), modelStore.state.preferredFilename)?.name || null);
    const teamActivityTarget = ref(null);
const onOpenCompany = event => { if (typeof event.detail?.companyId === 'string') openTeamActivity(event.detail.companyId); };
function openTeamActivity(id) {
  teamActivityTarget.value = { id, revision: Date.now() };
  modelMode.value = 'company';
}

const companyModelSummary = computed(() => {
      if (modelMode.value !== "company") return null;
      const charter = companyStore.activeCompany?.value;
      if (!charter) return null;
      // Named for what the slot opens (the model browser), not for the dock's "Team settings".
      return i18n.t("network.browseModels");
    });
    const sidebarModelName = computed(() => remoteInference.provider === 'browser' ? i18n.t('web.sources.deviceName', { model: remoteInference.model }) : remoteInference.active ? `OpenRouter · ${remoteInference.model}` : isWeb ? i18n.t('web.noModel') : companyModelSummary.value || currentModelName.value || null);
    const alwaysLoaded = computed(() => modelStore.state.alwaysLoaded);

    const showThemeGallery = ref(false);
    const currentTheme = computed(() => themeService.active());
    const themes = themeService.list();

    const cycleTheme = (dir) => {
      const idx = themes.findIndex((t) => t.id === themeService.state.current);
      const next = themes[(idx + dir + themes.length) % themes.length];
      themeService.set(next.id);
    };

    const upDisplayName = computed(() => {
      if (!isUniversalProfile.value || !universalProfileData.value) return null;
      return universalProfileData.value.name || null;
    });
    const upAvatarUrl = computed(() => {
      if (!isUniversalProfile.value || !universalProfileData.value) return null;
      const images = universalProfileData.value.profileImage;
      if (!images || !images.length) return null;
      const url = images[0].url;
      if (!url) return null;
      if (url.startsWith("ipfs://")) return url.replace("ipfs://", "https://api.universalprofile.cloud/ipfs/");
      return url;
    });

    const formatBalance = (val) => {
      const n = Number(val || 0);
      if (n >= 1000000) return (n / 1000000).toFixed(1) + "M";
      if (n >= 1000) return (n / 1000).toFixed(1) + "K";
      return n.toFixed(0);
    };

    const isLevelUnlockedOrHolding = (lvl) => {
      if (levelService.state.allLevelsUnlocked) return true;
      const cfg = CONFIG.levels[`LVL${lvl}`];
      const required = cfg?.holdingRequired || 0;
      const levelKey = `LVL${lvl}`;
      if (levels.value[levelKey]?.active) return true;
      if (levels.value[levelKey]?.ethUnlocked) return true;
      return totalBalance.value >= required;
    };

    const displayedHighestLevelKey = computed(() => {
      for (let i = 6; i >= 1; i--) {
        if (isLevelUnlockedOrHolding(i)) return `LVL${i}`;
      }
      return "";
    });

    const vaultStatus = computed(() => authVault.getVaultStatus());
    const isAuthenticated = computed(() => authState.isAuthenticated && authState.accessToken);
    const tokenExpiresIn = computed(() => {
      if (!authState.tokenExpiry) return 0;
      return Math.max(0, Math.round((authState.tokenExpiry - Date.now()) / 1000));
    });
    const tokenExpiringSoon = computed(() => tokenExpiresIn.value > 0 && tokenExpiresIn.value < 300);
    const needsReauth = computed(() => !isAuthenticated.value || tokenExpiresIn.value <= 0);
    const pendingOps = computed(() => vaultStatus.value.pendingOperations);
    const authStatusClass = computed(() => {
      if (authProvider.value === 'privy') return "is-success";
      if (needsReauth.value) return "is-danger";
      if (tokenExpiringSoon.value) return "is-warning";
      return "is-success";
    });
    const authStatusText = computed(() => {
      if (authProvider.value === 'privy') return "Privy";
      if (needsReauth.value) return i18n.t('shellScreen.stateExpired');
      if (tokenExpiringSoon.value) return i18n.t('shellScreen.stateExpiring');
      return i18n.t('shellScreen.stateActive');
    });
    const formatExpiry = (seconds) => {
      if (seconds <= 0) return i18n.t('shellScreen.stateExpired');
      if (seconds < 60) return i18n.t('shellScreen.seconds', { n: seconds });
      if (seconds < 3600) return i18n.t('shellScreen.minutes', { n: Math.round(seconds / 60) });
      return i18n.t('shellScreen.hours', { n: Math.round(seconds / 3600) });
    };

    const handleReauth = async () => {
      isReauthing.value = true;
      try {
        if (!isConnected.value) { await doConnect(); if (!isConnected.value) return; }
        await userInitiatedReAuth();
        showAuthModal.value = false;
      } catch (e) {
        console.error("[App] Re-auth failed:", e);
      } finally {
        isReauthing.value = false;
      }
    };
    const handleRefreshToken = async () => {
      isRefreshingToken.value = true;
      try { await refreshToken(); }
      catch (e) { console.error("[App] Token refresh failed:", e); }
      finally { isRefreshingToken.value = false; }
    };

    const connect = async () => { await doConnect(); };
    const disconnect = async () => { await doDisconnect(); };
    const cancelConnection = async () => { await doCancelConnection(); };

    const refresh = async () => {
      isRefreshing.value = true;
      await doRefresh();
      await checkAllLevels();
      setTimeout(() => (isRefreshing.value = false), 500);
    };

    const addressCopied = ref(false);
    let copiedTimer = 0;
    const copyAddress = async () => {
      if (!walletAddress.value) return;
      try { await navigator.clipboard.writeText(walletAddress.value); } catch { return; }
      addressCopied.value = true;
      clearTimeout(copiedTimer);
      copiedTimer = setTimeout(() => { addressCopied.value = false; }, 2000);
    };

    const handleNeedsReauth = () => { showAuthModal.value = true; };

    onMounted(() => {
      // Tasks the last page left unfinished are found before any view asks the model for anything.
      taskJournal.recover().catch((e) => console.warn("Failed to read unfinished tasks:", e?.message || e));
      refreshRemoteInference().catch(() => {});
      startPublicSessions();
      themeService.init();
      requestAnimationFrame(() => {
        updateSidebarScrollState();
        if (sidebarNav.value && typeof ResizeObserver !== "undefined") {
          sidebarResizeObserver = new ResizeObserver(updateSidebarScrollState);
          sidebarResizeObserver.observe(sidebarNav.value);
        }
      });
      initializeStore();
      companyStore.init().catch((e) => console.warn("Failed to boot companies:", e?.message || e));
      meshStore.init().catch((e) => console.warn("Failed to join inference mesh:", e?.message || e));
      generationStore.ensureGenerationSocket();

      const loadSystemInfo = async () => {
        try { systemValues.value = await window.electronAPI.systemInformation(); }
        catch (e) { console.warn("Failed to load system info:", e.message); }
      };
      loadSystemInfo();
      sysInfoInterval = setInterval(loadSystemInfo, 30000);

      modelStore.initialize().then(() => modelStore.startListening());

      window.electronAPI?.getAppVersion?.()
        ?.then((version) => { document.title = `BonzAI v${version}`; })
        .catch(() => { document.title = "BonzAI"; });

      initOpenClawHandler();
      window.addEventListener("bonzai:open-browse-models", showBrowseModels);
      window.addEventListener("bonzai:set-mode", onSetModeEvent);
      window.addEventListener("bonzai:open-company", onOpenCompany);
      window.addEventListener("navigate-to-tab", onNavigateToTab);
      window.addEventListener("bonzai:hire-smart-agent", onHireSmartAgent);
      window.addEventListener("bonzai:run-agent-workflow", onRunAgentWorkflow);
      window.addEventListener("bonzai:open-specs", openSpecsModal);
      window.addEventListener("bonzai:open-network", () => { showNetworkModal.value = true; });
      window.addEventListener("bonzai:open-rewards", openRewardsView);
      window.addEventListener("auth:needs-reauth", handleNeedsReauth);
      window.addEventListener("auth:expired", handleNeedsReauth);

      if (isConnected.value) checkAllLevels();
      refreshP2PStatus();
      p2pStatusInterval = setInterval(refreshP2PStatus, 30000);

      const applyServerStatus = (data) => {
        if (autoHideTimeout) { clearTimeout(autoHideTimeout); autoHideTimeout = null; }
        serverStatus.show = true;
        serverStatus.type = data.status;
        serverStatus.message = data.message || "";
        serverStatus.canRetry = data.canRetry || false;
        if (data.status === "ready") {
          autoHideTimeout = setTimeout(() => { serverStatus.show = false; }, 3000);
        }
      };
      let receivedServerEvent = false;
      unsubscribeServerStatus = window.electronAPI?.onServerStatus?.(data => { receivedServerEvent = true; applyServerStatus(data); });
      window.electronAPI?.getServerStatus?.()?.then(data => { if (!receivedServerEvent && data) applyServerStatus(data); }).catch(() => {});
    });

    onUnmounted(() => {
      stopPublicSessions();
      sidebarResizeObserver?.disconnect();
      if (unsubscribeServerStatus) unsubscribeServerStatus();
      if (autoHideTimeout) clearTimeout(autoHideTimeout);
      if (sysInfoInterval) clearInterval(sysInfoInterval);
      if (p2pStatusInterval) clearInterval(p2pStatusInterval);
      if (generationToastTimer) clearTimeout(generationToastTimer);
      meshStore.teardown();
      modelStore.stopListening();
      window.removeEventListener("bonzai:open-browse-models", showBrowseModels);
      window.removeEventListener("bonzai:set-mode", onSetModeEvent);
      window.removeEventListener("bonzai:open-company", onOpenCompany);
      window.removeEventListener("navigate-to-tab", onNavigateToTab);
      window.removeEventListener("bonzai:hire-smart-agent", onHireSmartAgent);
      window.removeEventListener("bonzai:run-agent-workflow", onRunAgentWorkflow);
      window.removeEventListener("bonzai:open-specs", openSpecsModal);
      window.removeEventListener("bonzai:open-rewards", openRewardsView);
      window.removeEventListener("auth:needs-reauth", handleNeedsReauth);
      window.removeEventListener("auth:expired", handleNeedsReauth);
    });

    watch([isConnected, walletAddress], async ([connected, addr]) => {
      if (connected && addr) await checkAllLevels();
      requestAnimationFrame(updateSidebarScrollState);
    });

    watch(() => i18n.state.locale, () => requestAnimationFrame(updateSidebarScrollState));

    const generationLabels = computed(() => ({ image: i18n.t('generation.imageComplete'), video: i18n.t('generation.videoComplete'), audio: i18n.t('generation.audioComplete'), text: i18n.t('generation.textComplete'), "3d": i18n.t('generation.threeComplete') }));
    const generationSnapshot = () => ["image", "video", "audio", "text", "3d"].map((key) => ({
      key,
      active: generationStore.state[key]?.active === true,
      stage: generationStore.state[key]?.stage || "idle",
    }));
    watch(
      generationSnapshot,
      (next, prev) => {
        if (!prev) return;
        for (const current of next) {
          const previous = prev.find((item) => item.key === current.key);
          if (previous?.active && !current.active && current.stage === "finished") {
            generationToast.title = generationLabels.value[current.key];
            generationToast.desc = i18n.t('generation.resultReady');
            generationToast.show = true;
            if (generationToastTimer) clearTimeout(generationToastTimer);
            generationToastTimer = setTimeout(() => { generationToast.show = false; }, 4000);
            break;
          }
        }
      },
    );

    return {
      teamActivityTarget, openTeamActivity,
      sidebarCompact, toggleSidebarCompact,
      networkDialog, authDialog, specsDialog,
      i18n, modelMode, jobsEnabled, createItems, earnItems, automateItems, trainItems, helpItems, webLinks, itemTip, openItem, DESKTOP_DOWNLOAD_URL,
      showFirstRun, completeFirstRun, isWeb,
      sidebarNav, sidebarCanScroll, sidebarAtBottom, updateSidebarScrollState, scrollSidebarForward,
      handleEarnAction,
      systemValues, videoImageBase64, goAnimateToVideo, goToCompanionChat,
      serverStatus, notifClass, serverStatusIcon, serverStatusDescription, handleServerRestart,
      authState, skillStore, showSpecsModal, specsData, performanceRows, openSpecsModal, addressCopied,
      showNetworkModal, showAuthModal,
      isConnected, isConnecting, walletAddress, truncatedAddress,
      totalBalance, formatBalance, displayedHighestLevelKey,
      upDisplayName, upAvatarUrl, isRefreshing,
      currentModelName, sidebarModelName, alwaysLoaded, openBrowseModels,
      currentTheme, cycleTheme, showThemeGallery,
      p2pMode, p2pStatus, p2pModeIcon, p2pModeLabel,
      isReauthing, isRefreshingToken, needsReauth, tokenExpiringSoon,
      tokenExpiresIn, pendingOps, vaultStatus, authStatusClass, authStatusText,
      formatExpiry, handleReauth, handleRefreshToken,
      connect, disconnect, cancelConnection,
      refresh, copyAddress,
      generationToast,
    };
  },
};
</script>

<style>
@import "./assets/fonts/fonts.css";
@import "./assets/tokens.css";
@import "./assets/themes.css";
@import "./assets/page-layout.css";
@import "./assets/buttons.css";
@import "./assets/notices.css";
@import "./assets/fields.css";
@import "./assets/guide.css";

html, body {
  -webkit-app-region: no-drag;
  -webkit-user-select: text;
  box-sizing: border-box !important;
  overflow: hidden;
  height: 100%;
  margin: 0;
}

#app {
  -moz-osx-font-smoothing: grayscale;
  -webkit-font-smoothing: antialiased;
  font-family: "Fira Sans", sans-serif;
  font-style: normal;
  font-weight: 400;
  margin: 0 !important;
  padding: 0 !important;
  position: relative;
  text-align: left;
  min-height: 100%;
}

.material-symbols-outlined {
  border-radius: 100%;
  font-variation-settings: "FILL" 0, "wght" 100, "GRAD" -25, "opsz" 48;
}

.fira-sans-condensed-black-italic {
  font-family: 'Fira Sans Condensed', sans-serif;
  font-weight: 900;
  font-style: italic;
}

/* ─── TOP NOTIFICATION BANNERS ──────────────────────────────────── */
.bz-notif {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: var(--bz-space-3) var(--bz-space-5);
  font-size: var(--bz-size-body);
  line-height: 1.4;
  border-bottom: 1px solid var(--bz-border);
  animation: bz-rise 320ms var(--bz-ease-out) both;
}
.bz-notif--info    { background: var(--bz-info-soft);    color: var(--bz-info); }
.bz-notif--success { background: var(--bz-emerald-soft); color: var(--bz-emerald-500); }
.bz-notif--warning { background: var(--bz-warning-soft); color: var(--bz-warning); }
.bz-notif--danger  { background: var(--bz-danger-soft);  color: var(--bz-danger); }

.bz-notif__body { display: flex; flex-direction: column; gap: 2px; }
.bz-notif__title { font-weight: 600; color: var(--bz-fg); }
.bz-notif__desc { font-size: var(--bz-size-meta); color: var(--bz-fg-low); }
.bz-notif--info .bz-notif__title, .bz-notif--success .bz-notif__title,
.bz-notif--warning .bz-notif__title, .bz-notif--danger .bz-notif__title { color: inherit; }
.bz-notif--server {
  padding: var(--bz-space-4) var(--bz-space-5);
  background:
    linear-gradient(90deg, var(--bz-purple-soft), transparent),
    var(--bz-panel);
  border-bottom: 1px solid var(--bz-border-brand);
  box-shadow: var(--bz-elev-2);
}
.bz-notif__server-icon {
  width: 36px;
  height: 36px;
  display: grid;
  place-items: center;
  margin-right: var(--bz-space-3);
  color: var(--bz-purple-300);
  border: 1px solid var(--bz-border-brand);
  background: var(--bz-card);
}
.bz-notif__rail {
  position: relative;
  display: block;
  width: min(360px, 50vw);
  height: 3px;
  margin-top: var(--bz-space-2);
  overflow: hidden;
  background: var(--bz-border);
}
.bz-notif__rail::after {
  content: "";
  position: absolute;
  inset: 0 auto 0 0;
  width: 42%;
  background: var(--bz-gradient-brand);
  animation: bz-server-rail 1300ms var(--bz-ease-in-out) infinite;
}
@keyframes bz-server-rail {
  0% { transform: translateX(-110%); }
  100% { transform: translateX(260%); }
}

.notif-enter-active { animation: bz-rise 320ms var(--bz-ease-out) both; }
.notif-leave-active { animation: bz-fade-in 220ms var(--bz-ease-in) both reverse; }

/* ─── APP SHELL ─────────────────────────────────────────────────── */
#bonzai {
  display: grid;
  grid-template-columns: 240px minmax(0, 1fr);
  height: 100vh;
  overflow: hidden;
  background: var(--bz-canvas);
}

.bz-main {
  display: flex;
  flex-direction: column;
  position: relative;
  min-width: 0;
  height: 100%;
  overflow: hidden;
  background: var(--bz-canvas);
}

.bz-main__workspace { position: relative; flex: 1; min-height: 0; overflow: hidden; }

.bz-tab-shell {
  display: flex;
  flex-direction: column;
  height: 100%;
  width: 100%;
  min-height: 0;
  overflow: hidden;
}

/* ─── SIDEBAR ───────────────────────────────────────────────────── */
.bz-sidebar {
  display: flex;
  flex-direction: column;
  background: var(--bz-panel);
  border-right: 1px solid var(--bz-border);
  height: 100%;
  min-height: 0;
  overflow: hidden;
}

.bz-sidebar__brand {
  border-bottom: 1px solid var(--bz-border);
  padding: var(--bz-space-5) var(--bz-space-5) var(--bz-space-4);
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--bz-space-2);
  flex: 0 0 auto;
}

.bz-sidebar__wordmark {
  font-family: 'Fira Sans Condensed', sans-serif;
  font-weight: 900;
  font-style: italic;
  font-size: 18px;
  color: var(--bz-wordmark-color);
  letter-spacing: -0.01em;
}

/* Auth links — text-only, small, below the wordmark. */
.bz-sidebar__auth {
  display: flex;
  align-items: center;
  gap: 4px;
  white-space: nowrap;
}
.bz-sidebar__auth-link {
  background: transparent;
  border: 0;
  padding: 0;
  min-height: 36px;
  color: var(--bz-fg-low);
  font-size: var(--bz-size-meta);
  white-space: nowrap;
  text-decoration: underline;
  text-underline-offset: 2px;
  cursor: pointer;
  transition: color var(--bz-dur-fast);
}
.bz-sidebar__auth-link:hover {
  color: var(--bz-purple-300);
}
.bz-sidebar__auth-sep {
  color: var(--bz-fg-low);
  font-size: var(--bz-size-meta);
}

.bz-sidebar__nav-shell {
  flex: 1;
  position: relative;
  min-height: 0;
  overflow: hidden;
}

.bz-sidebar__nav {
  display: flex;
  flex-direction: column;
  gap: var(--bz-space-4);
  height: 100%;
  padding: var(--bz-space-3) var(--bz-space-3) var(--bz-space-2);
  min-height: 0;
  overflow-x: hidden;
  overflow-y: auto;
  scrollbar-width: thin;
  scrollbar-color: var(--bz-border) transparent;
}

.bz-sidebar__nav::-webkit-scrollbar { width: 4px; }
.bz-sidebar__nav::-webkit-scrollbar-track { background: transparent; }
.bz-sidebar__nav::-webkit-scrollbar-thumb { background: var(--bz-border); border-radius: 4px; }

.bz-sidebar__nav-shell.has-more::after {
  content: "";
  position: absolute;
  right: 0;
  bottom: 0;
  left: 0;
  height: 44px;
  pointer-events: none;
  background: linear-gradient(transparent, var(--bz-panel));
}

.bz-sidebar__scroll-hint {
  position: absolute;
  z-index: 2;
  right: 10px;
  bottom: 12px;
  display: grid;
  width: 24px;
  height: 24px;
  padding: 0;
  place-items: center;
  border: 0;
  background: transparent;
  color: var(--bz-purple-300);
  cursor: pointer;
  opacity: 1;
  visibility: visible;
  transition: opacity var(--bz-dur-fast), visibility var(--bz-dur-fast), border-color var(--bz-dur-fast), color var(--bz-dur-fast);
}

/* Faded out, not removed: Bulma's is-hidden would cut the fade with display:none. */
.bz-sidebar__scroll-hint.is-spent {
  opacity: 0;
  visibility: hidden;
  pointer-events: none;
}

.bz-sidebar__scroll-hint:hover {
  color: var(--bz-fg);
}

.bz-sidebar__scroll-hint .material-symbols-outlined {
  font-size: 17px !important;
  animation: bz-scroll-hint-bounce 1.4s ease-in-out infinite;
}

@keyframes bz-scroll-hint-bounce {
  0%, 100% { transform: translateY(0); }
  50% { transform: translateY(3px); }
}

@media (prefers-reduced-motion: reduce) {
  .bz-sidebar__scroll-hint .material-symbols-outlined { animation: none; }
}

.bz-sidebar__group {
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.bz-sidebar__group--settings {
  margin-top: auto;
}

.bz-sidebar__language {
  margin-bottom: var(--bz-space-1);
}

.bz-sidebar__label {
  font-size: var(--bz-size-micro);
  font-weight: 500;
  color: var(--bz-fg-low);
  text-transform: uppercase;
  letter-spacing: 0.08em;
  padding: var(--bz-space-1) var(--bz-space-3) var(--bz-space-2);
}

.bz-sidebar__item {
  display: flex;
  align-items: center;
  gap: var(--bz-space-3);
  width: 100%;
  padding: var(--bz-space-2) var(--bz-space-3);
  border: none;
  border-radius: var(--bz-r-sm);
  background: transparent;
  color: var(--bz-fg-mid);
  font-family: var(--bz-font-body);
  font-size: var(--bz-size-body);
  cursor: pointer;
  transition: background var(--bz-dur-fast) var(--bz-ease-out), color var(--bz-dur-fast) var(--bz-ease-out);
  text-align: left;
}

.bz-sidebar__item:hover {
  background: var(--bz-raised);
  color: var(--bz-fg);
}

.bz-sidebar__item.is-active {
  background: var(--bz-purple-soft);
  color: var(--bz-purple-300);
  font-weight: 500;
}

.bz-sidebar__item-icon {
  font-size: 18px !important;
  flex-shrink: 0;
}

.bz-sidebar__item-label {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* ─── WEB ACCESS TAGS ───────────────────────────────────────────── */
/* In a browser: a view that needs BonzAI Desktop, or one that works only with OpenRouter. */
.bz-access-pill {
  display: inline-flex;
  align-items: center;
  gap: var(--bz-space-1);
  margin-left: auto;
  flex-shrink: 0;
  padding: 2px var(--bz-space-2);
  border: 1px solid var(--bz-border);
  border-radius: var(--bz-r-pill);
  color: var(--bz-fg-low);
  font-family: var(--bz-font-body);
  font-size: var(--bz-size-micro);
  font-weight: 500;
  letter-spacing: var(--bz-track-eyebrow);
  line-height: 1.4;
  text-transform: uppercase;
}
.bz-access-pill .material-symbols-outlined { font-size: var(--bz-size-micro) !important; }
/* The tag sits under the label, so a long label or a long translation is never cut. */
.bz-sidebar__item--tagged {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  align-items: center;
  row-gap: 2px;
}
.bz-sidebar__item--tagged .bz-sidebar__item-icon { grid-row: 1 / span 2; }
.bz-sidebar__item--tagged .bz-access-pill { justify-self: start; margin-left: 0; max-width: 100%; }
.bz-access-pill__label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.bz-access-pill--openrouter { border-color: var(--bz-info); background: var(--bz-info-soft); color: var(--bz-info); }

.bz-sidebar__download {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: var(--bz-space-2);
  min-height: 44px;
  padding: var(--bz-space-2) var(--bz-space-3);
  border-radius: var(--bz-r-sm);
  background: var(--bz-control-selected-bg);
  color: var(--bz-control-selected-fg);
  font-family: var(--bz-font-display);
  font-size: var(--bz-size-body);
  font-weight: 800;
  font-style: italic;
  text-decoration: none;
  transition: filter var(--bz-dur-fast) var(--bz-ease-out);
}
.bz-sidebar__download:hover { filter: brightness(1.08); }
.bz-sidebar__download:focus-visible { outline: 2px solid var(--bz-fg); outline-offset: 2px; }
.bz-sidebar__download .material-symbols-outlined { font-size: var(--bz-size-h3) !important; }
a.bz-sidebar__item { text-decoration: none; }

/* ─── SIDEBAR FOOTER ────────────────────────────────────────────── */
.bz-sidebar__footer {
  padding: var(--bz-space-2) var(--bz-space-3) var(--bz-space-3);
  border-top: 1px solid var(--bz-border);
  display: flex;
  flex-direction: column;
  gap: var(--bz-space-2);
  flex: 0 0 auto;
}

@media (max-height: 900px) and (min-width: 1025px) {
  .bz-sidebar__brand {
    padding: var(--bz-space-3) var(--bz-space-4) var(--bz-space-2);
    gap: var(--bz-space-1);
  }

  .bz-sidebar__wallet--top {
    margin-top: var(--bz-space-1);
  }

  .bz-sidebar__nav {
    gap: 2px;
    padding: var(--bz-space-1) var(--bz-space-2);
  }

  .bz-sidebar__group:not(.bz-sidebar__group--settings) {
    display: flex;
    gap: 0;
  }

  .bz-sidebar__label {
    padding: 1px var(--bz-space-2) 2px;
    font-size: 10px;
  }

  .bz-sidebar__item {
    min-height: 44px;
    gap: 6px;
    padding: 2px var(--bz-space-2);
    font-size: var(--bz-size-meta);
    line-height: 1.15;
  }

  .bz-sidebar__item-icon {
    font-size: 15px !important;
  }

  .bz-sidebar__group--settings {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    margin-top: 0;
  }

  .bz-sidebar__group--settings > .bz-sidebar__label {
    grid-column: 1 / -1;
  }

  .bz-sidebar__language {
    margin-bottom: 0;
  }

  .bz-sidebar__footer {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--bz-space-1);
    padding: var(--bz-space-1) var(--bz-space-2) var(--bz-space-2);
  }

  .bz-sidebar__specs,
  .bz-sidebar__download {
    grid-column: 1 / -1;
  }
}

@media (max-height: 680px) and (min-width: 1025px) {
  .bz-sidebar__brand {
    padding: var(--bz-space-2) var(--bz-space-3);
  }
  .bz-sidebar__nav {
    gap: 0;
  }
  .bz-sidebar__label {
    padding-block: 0 1px;
    font-size: 9px;
  }
  .bz-sidebar__item {
    min-height: 44px;
    padding-block: 1px;
    font-size: var(--bz-size-micro);
  }
}

.bz-sidebar__footer-action {
  display: flex;
  align-items: center;
  gap: var(--bz-space-2);
  width: 100%;
  min-height: 36px;
  padding: var(--bz-space-2) var(--bz-space-3);
  background: var(--bz-card);
  border: 1px solid var(--bz-border);
  border-radius: var(--bz-r-sm);
  color: var(--bz-fg-low);
  font-size: var(--bz-size-meta);
  font-family: var(--bz-font-body);
  cursor: pointer;
  transition: border-color var(--bz-dur-fast), color var(--bz-dur-fast);
  justify-content: flex-start;
  text-align: left;
}

.bz-sidebar__footer-action:hover {
  border-color: var(--bz-purple-300);
  color: var(--bz-fg);
}

.bz-sidebar__footer-action .material-symbols-outlined {
  font-size: 14px !important;
  color: var(--bz-purple-300);
}

.bz-sidebar__theme {
  flex: 0;
  padding: var(--bz-space-2) !important;
}

/* ─── SERVE MODE INDICATOR ──────────────────────────────────────── */
.bz-sidebar__serve {
  border-style: solid;
}

.bz-sidebar__serve-label {
  font-weight: 500;
}

/* ─── THEME PICKER ──────────────────────────────────────────────── */
.bz-sidebar__theme-picker {
  display: flex;
  align-items: center;
  gap: 0;
  padding: var(--bz-space-1) var(--bz-space-2);
}

.bz-sidebar__theme-arrow {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  padding: 0;
  background: transparent;
  border: 1px solid var(--bz-border);
  border-radius: var(--bz-r-sm);
  color: var(--bz-fg-mid);
  cursor: pointer;
  flex-shrink: 0;
  transition: border-color var(--bz-dur-fast), color var(--bz-dur-fast);
}

.bz-sidebar__theme-arrow:hover {
  border-color: var(--bz-purple-300);
  color: var(--bz-fg);
}

.bz-sidebar__theme-arrow .material-symbols-outlined {
  font-size: 14px !important;
}

.bz-sidebar__theme-display {
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  cursor: pointer;
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  min-width: 0;
}

.bz-sidebar__theme-swatch {
  display: flex;
  gap: 3px;
}

.bz-sidebar__theme-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  flex-shrink: 0;
  box-shadow: inset 0 0 0 1px var(--bz-fg-low);
}

.bz-sidebar__theme-name {
  font-size: var(--bz-size-micro);
  font-weight: var(--bz-weight-strong);
  color: var(--bz-fg);
  text-transform: uppercase;
  letter-spacing: 0.06em;
}

/* ─── SIDEBAR MODEL INDICATOR ───────────────────────────────────── */
.bz-sidebar__model {
  border-style: solid;
}

.bz-sidebar__model-name {
  flex: 1;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  color: inherit;
  font-family: var(--bz-font-body);
  font-weight: 500;
  font-size: var(--bz-size-meta);
}

.bz-sidebar__model-lock {
  font-size: 12px !important;
  color: var(--bz-emerald-500);
  flex-shrink: 0;
}

/* ─── SIDEBAR WALLET ────────────────────────────────────────────── */
.bz-sidebar__wallet {
  display: flex;
  flex-direction: column;
  gap: var(--bz-space-1);
}

.bz-sidebar__wallet--top {
  width: 100%;
  margin-top: var(--bz-space-2);
}

.bz-sidebar__wallet-btn {
  display: flex;
  align-items: center;
  gap: var(--bz-space-1);
  padding: var(--bz-space-1) var(--bz-space-2);
  background: var(--bz-card);
  border: 1px solid var(--bz-border);
  border-radius: var(--bz-r-sm);
  color: var(--bz-fg-low);
  font-size: var(--bz-size-meta);
  font-family: var(--bz-font-body);
  cursor: pointer;
  transition: border-color var(--bz-dur-fast), color var(--bz-dur-fast);
}

.bz-sidebar__wallet-btn:hover { border-color: var(--bz-purple-300); color: var(--bz-fg); }
.bz-sidebar__wallet-btn .material-symbols-outlined { font-size: 14px !important; }

.bz-sidebar__wallet-btn--primary {
  background: var(--bz-purple-soft);
  border-color: var(--bz-purple-300);
  color: var(--bz-purple-300);
}

.bz-sidebar__wallet-info {
  display: flex;
  align-items: center;
  gap: var(--bz-space-2);
  padding: var(--bz-space-1) var(--bz-space-2);
  background: var(--bz-card);
  border: 1px solid var(--bz-border);
  border-radius: var(--bz-r-sm);
  transition: border-color var(--bz-dur-fast);
  font-size: var(--bz-size-meta);
}

.bz-sidebar__wallet-info:has(.bz-sidebar__wallet-copy:hover) { border-color: var(--bz-purple-300); }
.bz-sidebar__wallet-copy { display: flex; align-items: center; gap: var(--bz-space-2); flex: 1; min-width: 0; padding: 0; border: 0; background: none; color: inherit; font: inherit; text-align: start; cursor: pointer; }
.bz-sidebar__wallet-copy:focus-visible, .bz-sidebar__level:focus-visible, .bz-sidebar__balance:focus-visible, .bz-specs-item__label:focus-visible { outline: 2px solid var(--bz-accent); outline-offset: 2px; border-radius: var(--bz-r-xs); }

.bz-sidebar__up-avatar { width: 16px; height: 16px; border-radius: 50%; overflow: hidden; flex-shrink: 0; }
.bz-sidebar__up-avatar img { width: 100%; height: 100%; object-fit: cover; }

.bz-sidebar__wallet-addr {
  flex: 1;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  font-family: "JetBrains Mono", monospace;
  font-size: 11px;
  color: var(--bz-fg);
}

.bz-sidebar__level {
  font-family: 'Fira Sans Condensed', sans-serif;
  font-weight: 900;
  font-style: italic;
  font-size: 11px;
  color: var(--bz-purple-300);
  flex-shrink: 0;
}

.bz-sidebar__balance {
  display: flex;
  align-items: baseline;
  gap: 4px;
  padding: 0 var(--bz-space-2);
  font-family: 'Fira Sans Condensed', sans-serif;
  font-weight: 900;
  font-style: italic;
}

.bz-sidebar__balance-amt { font-size: 14px; color: var(--bz-fg); }
.bz-sidebar__balance-token { font-size: 10px; color: var(--bz-fg-low); }

.bz-sidebar__wallet-actions {
  display: flex;
  gap: var(--bz-space-1);
}

.bz-sidebar__wallet-actions .bz-sidebar__wallet-btn { flex: 1; justify-content: center; }

.spinning { animation: bz-spin 1s linear infinite; }

/* ─── MODAL ─────────────────────────────────────────────────────── */
.bz-modal-overlay {
  position: fixed;
  inset: 0;
  background: var(--bz-overlay);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: var(--bz-z-modal);
}

.bz-modal {
  background: var(--bz-card);
  border: 1px solid var(--bz-border);
  border-radius: var(--bz-r-lg);
  width: 560px;
  max-height: 85vh;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

.bz-modal__header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  padding: var(--bz-space-5) var(--bz-space-5) var(--bz-space-3);
  border-bottom: 1px solid var(--bz-border);
}

.bz-modal__body {
  padding: var(--bz-space-4) var(--bz-space-5) var(--bz-space-5);
  overflow-y: auto;
}

.modal-enter-active { animation: bz-modal-in var(--bz-dur-base) var(--bz-ease-out) both; }
.modal-leave-active { animation: bz-fade-in var(--bz-dur-fast) var(--bz-ease-in) both reverse; }

/* ─── SPECS GRID ────────────────────────────────────────────────── */
.bz-specs-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 2px;
}

.bz-specs-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: var(--bz-space-2) var(--bz-space-3);
  background: var(--bz-panel);
  border-radius: var(--bz-r-sm);
}

.bz-specs-item--highlight { background: var(--bz-emerald-soft); }
.bz-specs-item__label { font-size: var(--bz-size-meta); color: var(--bz-fg-low); }
.bz-specs-item__value { font-size: var(--bz-size-data); color: var(--bz-fg); }
.bz-specs-section { margin-top: var(--bz-space-5); }
.bz-specs-section .bz-h3 { margin: 0 0 var(--bz-space-2); }
.bz-specs-help { margin: 0 0 var(--bz-space-3); max-width: var(--bz-measure); font-size: var(--bz-size-meta); color: var(--bz-fg-mid); }
.bz-specs-item__value.is-none { color: var(--bz-fg-low); font: var(--bz-weight-regular) var(--bz-type-meta) / var(--bz-leading-meta) var(--bz-font-body); }

/* ─── NETWORK MODAL ─────────────────────────────────────────────── */
.network-modal-overlay {
  position: fixed;
  inset: 0;
  background: var(--bz-overlay);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 10001;
}

.network-modal {
  width: min(1180px, calc(100vw - 32px));
  max-height: min(920px, 92vh);
  background: var(--bz-card);
  border: 1px solid var(--bz-border);
  border-radius: var(--bz-r-lg);
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

.network-modal-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--bz-space-4);
  padding: var(--bz-space-5);
  background: var(--bz-panel);
  border-bottom: 1px solid var(--bz-border);
}

.network-titleblock {
  display: grid;
  gap: var(--bz-space-1);
}

.network-titleblock .bz-eyebrow,
.network-titleblock h2 {
  margin: 0;
}

.network-titleblock h2 {
  display: inline-flex;
  align-items: center;
  gap: var(--bz-space-2);
  color: var(--bz-fg);
}

.network-titleblock .material-symbols-outlined {
  color: var(--bz-purple-300);
  font-size: 24px !important;
}

.network-modal-body {
  flex: 1;
  overflow-y: auto;
  padding: var(--bz-space-5);
}

.network-modal-body :deep(.network-settings) {
  height: auto;
  max-height: none;
  padding: 0;
}

.network-modal-body :deep(.panel) {
  max-width: none;
}

/* ─── AUTH MODAL ────────────────────────────────────────────────── */
.auth-modal-overlay {
  position: fixed;
  inset: 0;
  background: var(--bz-overlay);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 10002;
}

.auth-modal {
  width: 90%;
  max-width: 400px;
  background: var(--bz-card);
  border: 1px solid var(--bz-border);
  border-radius: var(--bz-r-lg);
  overflow: hidden;
}

.auth-modal-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  padding: var(--bz-space-4) var(--bz-space-5);
  border-bottom: 1px solid var(--bz-border);
}

.auth-modal-body { padding: 20px; }

.auth-status-banner {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 12px;
  padding: 16px;
  border-radius: 8px;
  margin-bottom: 20px;
}

.auth-status-banner.is-success { background: var(--bz-emerald-soft); border: 1px solid var(--bz-emerald-soft); }
.auth-status-banner.is-warning { background: rgba(255, 224, 138, 0.15); border: 1px solid var(--bz-warning-soft); }
.auth-status-banner.is-danger { background: var(--bz-danger-soft); border: 1px solid var(--bz-danger-soft); }

.status-dot-large {
  width: 16px;
  height: 16px;
  border-radius: 50%;
}

.status-dot-large.is-success { background: var(--bz-emerald-500); box-shadow: 0 0 12px var(--bz-emerald-500); }
.status-dot-large.is-warning { background: var(--bz-warning); box-shadow: 0 0 12px var(--bz-warning); }
.status-dot-large.is-danger { background: var(--bz-danger); box-shadow: 0 0 12px var(--bz-danger); }

.status-label { font-size: 18px; color: var(--bz-fg); }

.auth-details { margin-bottom: 20px; }
.auth-details .detail-row {
  display: flex;
  justify-content: space-between;
  padding: 10px 0;
  border-bottom: 1px solid var(--bz-border);
}
.auth-details .detail-row:last-child { border-bottom: none; }
.auth-details .detail-row__label { color: var(--bz-fg-mid); font-size: 13px; }
.auth-details .value { color: var(--bz-fg); font-size: 13px; font-weight: 600; }
.auth-details .value.monospace { font-family: "JetBrains Mono", monospace; }
.auth-details .value--danger { color: var(--bz-danger); }
.auth-details .value--warning { color: var(--bz-warning); }
.auth-details .value--success { color: var(--bz-emerald-500); }
.auth-actions { padding-top: 10px; }
.auth-action-btn {
  width: 100%;
  justify-content: center;
  margin-top: 10px;
}
.bz-sidebar__auth {
  width: 100%;
  display: grid;
  gap: 4px;
  margin-top: var(--bz-space-2);
}
.bz-sidebar__auth-sep { display: none; }
.bz-sidebar__auth-link {
  min-width: 0;
  padding: 3px 0;
  color: var(--bz-fg-mid);
  line-height: 1.25;
  overflow-wrap: anywhere;
}
.bz-sidebar__auth-link:hover { color: var(--bz-purple-300); }
.bz-sidebar__auth-icon { display: none; font-size: 18px !important; }
.auth-ok {
  margin: 0;
  color: var(--bz-muted);
  font-size: 13px;
  text-align: center;
}

/* ─── PRIVY MODAL ───────────────────────────────────────────────── */
.privy-modal-overlay {
  position: fixed;
  inset: 0;
  background: var(--bz-overlay);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 10001;
}

.privy-modal {
  background: var(--bz-card);
  border: 1px solid var(--bz-border);
  border-radius: var(--bz-r-lg);
  max-width: 400px;
  width: 90vw;
  overflow: hidden;
}

.privy-modal-header {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  padding: var(--bz-space-4) var(--bz-space-5);
  border-bottom: 1px solid var(--bz-border);
}

.privy-modal-body { padding: 24px; }

.privy-subtitle {
  color: rgba(255, 255, 255, 0.45);
  font-size: 13px;
  margin-bottom: 24px;
}

.privy-error-card {
  display: flex;
  align-items: center;
  gap: var(--bz-space-2);
  padding: var(--bz-space-3);
  background: var(--bz-danger-soft);
  border: 1px solid var(--bz-danger);
  border-radius: var(--bz-r-sm);
  color: var(--bz-danger);
  font-size: var(--bz-size-meta);
}

/* ─── BZ MODAL TITLEBLOCK ───────────────────────────────────────── */
.bz-modal-titleblock { display: grid; gap: var(--bz-space-2); }
.bz-modal-titleblock h1,
.bz-modal-titleblock h2 { margin: 0; color: var(--bz-fg); }
.bz-modal-titleblock .bz-eyebrow { margin: 0; }

/* ─── TRANSITIONS ───────────────────────────────────────────────── */
.fade-enter-active,
.fade-leave-active { transition: opacity 0.2s ease; }
.fade-enter-from,
.fade-leave-to { opacity: 0; }

/* Height-constrained overrides live after the base control rules. */
@media (max-height: 900px) and (min-width: 1025px) {
  .bz-sidebar__theme-picker {
    padding: 2px 3px;
  }

  .bz-sidebar__theme-arrow {
    width: 21px;
    height: 21px;
  }

  .bz-sidebar__theme-name {
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .bz-sidebar__footer-action {
    min-height: 31px;
    padding: 4px var(--bz-space-2);
  }
}

/* ─── COMPACT VIEWPORT ──────────────────────────────────────────── */
#bonzai.sidebar-compact { grid-template-columns: 88px minmax(0, 1fr); }
#bonzai.sidebar-compact .bz-sidebar__wordmark { display: none; }
#bonzai.sidebar-compact .bz-sidebar__brand { padding: var(--bz-space-2); justify-content: center; }
#bonzai.sidebar-compact .bz-sidebar__label { display: none; }
#bonzai.sidebar-compact .bz-sidebar__item { justify-content: center; min-height: 44px; padding: 3px; }
#bonzai.sidebar-compact .bz-sidebar__item-label { display: none; }
#bonzai.sidebar-compact .bz-access-pill { position: absolute; top: 2px; right: 2px; margin: 0; padding: 1px; }
#bonzai.sidebar-compact .bz-access-pill__label, #bonzai.sidebar-compact .bz-sidebar__download-label { display: none; }
#bonzai.sidebar-compact .bz-sidebar__item { position: relative; }
#bonzai.sidebar-compact .bz-sidebar__item--tagged { display: flex; }
#bonzai.sidebar-compact .bz-sidebar__footer { display: flex; padding: 4px; }
#bonzai.sidebar-compact .bz-sidebar__footer-action { justify-content: center; }
#bonzai.sidebar-compact .bz-sidebar__serve-label, #bonzai.sidebar-compact .bz-sidebar__model-name, #bonzai.sidebar-compact .bz-sidebar__model-lock, #bonzai.sidebar-compact .bz-sidebar__specs { display: none; }
#bonzai.sidebar-compact .bz-sidebar__nav { align-items: stretch; gap: 1px; padding: var(--bz-space-1); }
#bonzai.sidebar-compact .bz-sidebar__group { gap: 0; }
#bonzai.sidebar-compact .bz-sidebar__group--settings { margin-top: 0; }
#bonzai.sidebar-compact .bz-sidebar__theme-picker { width: 100%; padding: 1px; }
#bonzai.sidebar-compact .bz-sidebar__theme-arrow { width: 18px; height: 18px; }
#bonzai.sidebar-compact .bz-sidebar__theme-display { min-width: 24px; }
#bonzai.sidebar-compact .bz-sidebar .bz-sidebar__theme-name { display: none; }
#bonzai.sidebar-compact .bz-sidebar__language { margin: 0; }
#bonzai.sidebar-compact .bz-sidebar__auth {
    display: flex;
    flex-direction: row;
    justify-content: center;
    gap: 2px;
    margin-top: 0;
  }
#bonzai.sidebar-compact .bz-sidebar__auth-link {
    width: 26px;
    height: 26px;
    display: grid;
    place-items: center;
    padding: 0;
    border: 1px solid var(--bz-border);
    border-radius: var(--bz-r-sm);
    text-decoration: none;
  }
#bonzai.sidebar-compact .bz-sidebar__auth-icon { display: block; }
#bonzai.sidebar-compact .bz-sidebar__auth-label { display: none; }


/* Keep compact controls usable at every supported height. */
.bz-sidebar__item { min-height: 44px; }
.bz-sidebar__theme-arrow, .bz-sidebar__wallet-btn,
.bz-sidebar__auth-link, .bz-sidebar__scroll-hint { min-width: 36px; min-height: 36px; flex-shrink: 0; }
.bz-sidebar__theme-display { min-width: 0; }
.bz-sidebar__footer-action { min-height: 36px; }
.bz-sidebar__item.is-active { color: var(--bz-fg); }
.bz-sidebar button:focus-visible { outline: 2px solid var(--bz-purple-300); outline-offset: -2px; }
#bonzai.sidebar-compact .bz-sidebar .bz-sidebar__theme-display { display: none; }


.bz-sidebar__identity { display: flex; align-items: center; gap: 8px; }
.bz-sidebar__logo { width: 28px; height: 28px; object-fit: contain; }
#bonzai.sidebar-compact .bz-sidebar__identity { display: none; }
.bz-sidebar__brand-row { display: flex; align-items: center; justify-content: space-between; width: 100%; }
.bz-sidebar__wordmark { font-size: 24px; }
.bz-sidebar__collapse { flex-shrink: 0; }
.bz-sidebar__auth { width: 100%; }
.bz-sidebar__auth-link { display: flex; align-items: center; justify-content: center; gap: 8px; width: 100%; border: 1px solid var(--bz-border); border-radius: var(--bz-r-sm); text-decoration: none; color: var(--bz-fg); background: var(--bz-panel); }
.bz-sidebar__auth-icon { display: block; font-size: 18px; }
#bonzai.sidebar-compact .bz-sidebar__brand-row { justify-content: center; }
#bonzai.sidebar-compact .bz-sidebar__wallet-info { justify-content: center; }
#bonzai.sidebar-compact .bz-sidebar__wallet-addr, #bonzai.sidebar-compact .bz-sidebar__balance, #bonzai.sidebar-compact .bz-sidebar__wallet-actions { display: none; }

/* ─── SUPPRESS SCROLLBARS ───────────────────────────────────────── */
.models__deployment-install { scrollbar-width: none; }
.models__deployment-install::-webkit-scrollbar { display: none; }
</style>
