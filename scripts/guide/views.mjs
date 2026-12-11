// Every Vue file of the app belongs to exactly one entry of this list, and each entry says what the
// guide holds it to. `npm run test:guide` reads it (test/guide.test.mjs).
//
//   kind  view    a screen the owner opens; once swept it has a guided tour of three to six steps
//         dialog  opened over a view; a tour never runs across a modal, so it has none of its own
//         part    shared pieces drawn inside the views named in `reason`; their tours cover them
//   state swept      held to every rule: tour, tips, names, no title, no literal without a catalog
//         pending   not swept yet; its counts may only go down (test/fixtures/guide-baseline.json)
//         company   the team screens, swept by the maintenance session; counts may only go down
//         unmounted no file imports it; kept, not deleted, and checked to stay unimported
//   tips  every     a tooltip on every control and field of its files, not only on the icon-only or disable-able
//                   ones every view owes; set on a view swept for its tips before the rest, whatever its state
//
// A swept view names its tour, an id of APP_TOURS in src/services/guide/tours.js; a view whose sub-screens exclude
// each other names one per sub-screen (`tours`), as VIEW_TOURS picks them.
const C = "src/components/";
const at = (...names) => names.map((name) => C + name);
const PENDING = "pending sweep";
const DIALOG = "a dialog: a tour never runs across a modal (G5); its controls follow the same rules";

export const VIEWS = [
  // A. Shell
  { id: "shell", kind: "view", name: "App shell: sidebar, activity bar, devices and the guided tour control", files: ["src/App.vue", ...at("LanguageSelector.vue", "ApplicationActivityBar.vue", "GuideControl.vue", "MeshPresence.vue", "MeshDevices.vue")], state: "swept", tour: "shell" },
  { id: "shell-dialogs", kind: "dialog", name: "Shell dialogs: welcome, connection, palette, inspector, network, themes", files: at("FirstRunWelcome.vue", "ConnectionModal.vue", "CommandPalette.vue", "GenerationInspector.vue", "NetworkSettings.vue", "OpenRouterSettings.vue", "PipelineStatus.vue", "ThemeGallery.vue", "BzDatePicker.vue", "GenerationCelebration.vue"), state: "pending", reason: `${DIALOG}; ${PENDING}` },
  // Opened from the sidebar's model, the chat and the palette; the chat tour's model step says what it holds.
  { id: "model-library", kind: "dialog", name: "Model library", files: at("LlmModelPickerModal.vue"), state: "swept", tips: "every" },
  { id: "shared", kind: "part", name: "Shared controls: tables, empty states, pulse, close button", files: at("BonzaiDataTable.vue", "BonzaiEmptyState.vue", "BonzaiPulse.vue", "BzCloseButton.vue"), state: "pending", reason: `drawn inside every view; ${PENDING}` },

  // B. Creation
  { id: "chat", kind: "view", name: "Chat", files: at("GenerativeText.vue", "chat/ChatHistoryRail.vue", "chat/ChatInput.vue", "chat/ChatLayout.vue", "chat/ChatMessage.vue", "chat/EmptyChat.vue"), state: "swept", tour: "chat" },
  { id: "image", kind: "view", name: "Image", files: at("GenerativeImage.vue", "generative/GenerativeWorkspace.vue"), state: "swept", tour: "image" },
  { id: "audio", kind: "view", name: "Audio", files: at("GenerativeAudio.vue"), state: "swept", tour: "audio" },
  { id: "video", kind: "view", name: "Video", files: at("GenerativeVideo.vue"), state: "swept", tour: "video" },
  { id: "generation-parts", kind: "part", name: "Generation pieces: prompt box, actions, drafts, modes, history, requirements, delete confirmation", files: at("generative/GenerativeInput.vue", "generative/GenerativeActions.vue", "generative/GenerationDrafts.vue", "generative/ModeChipBar.vue", "generative/ConfirmToast.vue", "TaskHistoryRows.vue", "RoleplayHistoryToggle.vue", "AccessRequirements.vue", "DownloadRequirement.vue", "BonzaiWaveform.vue"), state: "swept", reason: "drawn inside Chat, Image, Audio, Video, 3D, Training, Smart Agents and the team screens; their tours cover them" },
  // The 3D player gets control hints, not a tour (G3); the player itself is drawn by gen3d's runtime.
  { id: "3d", kind: "view", name: "3D: generate, edit and build", files: at("Generative3D.vue", "ThreeViewer.vue", "gen3d/ExampleLibrary.vue", "gen3d/SceneEditor.vue", "gen3d/LevelEditor.vue", "gen3d/GameRulesPanel.vue"), state: "pending", reason: PENDING },
  { id: "mint", kind: "dialog", name: "Mint and tokenize", files: at("MintModal.vue", "Mint3DPreview.vue", "TokenizationProgress.vue"), state: "pending", reason: `${DIALOG}; ${PENDING}` },
  { id: "roleplay", kind: "view", name: "Companions: setup and chat", files: at("RoleplayView.vue", "skills/RoleplayChat.vue", "roleplay/RelationshipJourney.vue", "roleplay/HeartbeatStudio.vue", "roleplay/RoleplayMediaProgress.vue", "skills/RoleplayVideoPlayer.vue", "skills/RoleplayImportNotice.vue", "chat/AgentTeamServices.vue", "chat/PublicAgentSession.vue", "chat/ChatWorkflowResult.vue"), state: "pending", reason: `${PENDING}, in stages: RelationshipJourney, RoleplayMediaProgress, AgentTeamServices, PublicAgentSession and ChatWorkflowResult to zero, then RoleplayChat region by region (companion list and header, composer and message actions, settings, scenario and memory panels), then its five-step tour` },

  // C. Ownership and markets
  { id: "ownership", kind: "view", name: "Ownership", files: at("ContributionOwnershipDashboard.vue", "ProtocolGuide.vue"), state: "pending", reason: PENDING },
  { id: "markets", kind: "view", name: "Markets", files: at("Markets.vue", "markets/LiquidityFees.vue", "markets/MarketPriceChart.vue"), state: "pending", reason: PENDING },
  { id: "rewards", kind: "view", name: "Rewards", files: at("RewardsView.vue", "ProviderRewards.vue", "ProtocolRecovery.vue"), state: "swept", tour: "rewards" },
  { id: "legacy-rewards", kind: "part", name: "Epoch pool rewards", files: at("LegacyRewardsModal.vue"), state: "pending", reason: `drawn inside Rewards, behind its epoch pool details; ${PENDING}` },

  // D. Smart Agents and their workflows
  { id: "smart-agents", kind: "view", name: "Smart Agents: create, my agents and the workflow runner", files: at("SmartAgent.vue", "AgentCreator.vue", "AgentLaunchStep.vue", "skills/SkillRunner.vue", "skills/SkillDownloader.vue", "MyAgents.vue", "AgentServiceOfferEditor.vue"), state: "swept", tours: ["agent", "agent-mine"] },
  { id: "workflow-robinhood", kind: "view", name: "Workflow: portfolio council", files: at("RobinhoodCouncil.vue"), state: "pending", reason: PENDING },
  { id: "workflow-polymarket", kind: "view", name: "Workflow: prediction market top performers", files: at("skills/PolymarketSkill.vue"), state: "pending", reason: PENDING },
  { id: "workflow-dsla", kind: "view", name: "Workflow: prediction market maker", files: at("skills/DSLASkill.vue"), state: "pending", reason: PENDING },
  { id: "workflow-meditation", kind: "view", name: "Workflow: meditation forge", files: at("skills/MeditationForgeSkill.vue"), state: "pending", reason: PENDING },
  { id: "workflow-captioning", kind: "view", name: "Workflow: video captioning", files: at("skills/VideoCaptioningSkill.vue"), state: "pending", reason: PENDING },
  { id: "workflow-finger-frame", kind: "view", name: "Workflow: finger-frame director", files: at("skills/FingerFrameSkill.vue"), state: "pending", reason: PENDING },
  { id: "workflow-tcg", kind: "view", name: "Workflow: card scanner", files: at("skills/TCGScannerSkill.vue"), state: "pending", reason: PENDING },
  { id: "workflow-live", kind: "view", name: "Workflow: live streamer", files: at("skills/LiveStreamerSkill.vue"), state: "pending", reason: PENDING },
  { id: "workflow-mass-chat", kind: "view", name: "Workflow: mass chat", files: at("skills/MassChatSkill.vue"), state: "pending", reason: PENDING },
  { id: "workflow-chart", kind: "view", name: "Workflow: chart forecaster", files: at("skills/ChartForecasterSkill.vue"), state: "pending", reason: PENDING },
  { id: "jobs", kind: "view", name: "Agent job board (shown only with VITE_ENABLE_EXPERIMENTAL_JOB_BOARD=1)", files: at("AgentJobBoard.vue"), state: "pending", reason: PENDING },

  // E. Models and tools
  { id: "training", kind: "view", name: "Tune and Uncensor", files: at("GenerativeTraining.vue", "training/TrainingDatasetStudio.vue", "training/TrainingArtifactCard.vue", "HubPublish.vue"), state: "pending", reason: PENDING },
  { id: "memory", kind: "view", name: "Memory graph", files: at("MemoryGraph.vue"), state: "pending", reason: PENDING },
  { id: "benchmark", kind: "view", name: "Performance benchmark", files: at("PerformanceBenchmark.vue"), state: "pending", reason: PENDING },
  { id: "harness", kind: "view", name: "Harness", files: at("HarnessView.vue"), state: "pending", reason: PENDING },
  { id: "licenses", kind: "view", name: "Model licenses", files: at("ModelLicenses.vue"), state: "pending", reason: `${PENDING}: its tour; tips on every control (review 36)`, tips: "every" },

  // F. Teams: the maintenance session keeps src/components/company/** and its tours.
  { id: "company", kind: "view", name: "Teams, their views, dialogs and agent market", under: C + "company/", files: at("Company.vue", "AgentWorkersPanel.vue", "SmartAgentJobsPanel.vue", "SmartAgentHireModal.vue"), state: "company", reason: "company: pending" },

  // G10: nothing is deleted. Each of these is imported by no file.
  { id: "dormant-finance", kind: "part", name: "Dormant finance modals", files: at("smartagent/DormantFinanceModals.vue"), state: "unmounted", reason: "unreachable staking and token-issuance modals; deletion awaits the owner's decision" },
  { id: "unmounted", kind: "part", name: "Components no screen mounts", files: at("BonzaiBottomBar.vue", "BonzaiKbd.vue", "BonzaiSkeleton.vue", "ContextBanner.vue", "FAQ.vue", "ServerStatusOverlay.vue", "chat/CodeBlock.vue", "company/CompanyExecutionBar.vue", "skills/BrowseAgents.vue"), state: "unmounted", reason: "not mounted: no file imports it; kept, not deleted (G10)" },
];

/** The entry each Vue file belongs to. A file listed by name wins over a folder (`under`). */
export function entryOf(file, views = VIEWS) {
  const named = views.filter((view) => view.files.includes(file));
  if (named.length) return named;
  return views.filter((view) => view.under && file.startsWith(view.under));
}
