<!--
  Unreachable staking and token-issuance modals, moved out of SmartAgent.vue unchanged.
  Nothing mounts this component: deleting it awaits the owner's decision. Their notices are emitted
  as "notify" instead of SmartAgent's showNotification.
-->
<template>
  <!-- Position Modal -->
  <div
    v-if="positionModal.show"
    class="position-modal-overlay"
    @click.self="closePositionModal"
  >
    <div
      class="position-modal"
      :class="positionModal.side === 'for' ? 'is-for' : 'is-against'"
    >
      <div class="has-text-right">
        <BzCloseButton size="md" aria-label="Close" @click="closePositionModal" />
      </div>

      <div class="position-modal-header has-text-center">
        <span class="material-symbols-outlined is-size-1">
          {{ positionModal.side === "for" ? "thumb_up" : "thumb_down" }}
        </span>
        <h2
          class="fira-sans-condensed-black-italic is-size-3 has-text-centered"
        >
          Open {{ positionModal.side === "for" ? "FOR" : "AGAINST" }} Position
        </h2>
      </div>

      <div class="position-modal-body">
        <div class="position-market-preview">
          <div class="position-modal-status mb-4">
            <span
              class="position-status-pill fira-sans-condensed-black-italic is-size-6"
            >
              {{
                positionModal.side === "for" ? "STAKING YES" : "STAKING NO"
              }}
            </span>
          </div>
          <p class="position-question has-text-centered">
            {{ positionModal.market?.question }}
          </p>
        </div>

        <div class="position-form-section">
          <div class="position-field">
            <label
              class="position-label fira-sans-condensed-black-italic is-size-5 has-text-left"
            >
              Amount (BONZAI)
            </label>
            <input
              class="position-input"
              type="number"
              v-model="positionModal.amount"
              min="1"
              placeholder="Enter amount"
            />
          </div>
        </div>

        <div class="position-preview-box">
          <p class="position-preview-text p-0 m-0 has-text-centered">
            You are staking
            <strong>{{ positionModal.amount || 0 }} tokens</strong>
            that the condition will
            <strong>
              {{ positionModal.side === "for" ? "be met" : "NOT be met" }}
            </strong>
            by the target date.
          </p>
        </div>
      </div>

      <div class="position-modal-footer mb-5">
        <button
          class="bz-btn bz-btn--primary fira-sans-condensed-black-italic"
          @click="confirmPosition"
          :disabled="!positionModal.amount || positionModal.amount <= 0"
        >
          <span class="material-symbols-outlined mr-2">check</span>
          Confirm Position
        </button>
        <button
          class="bz-btn bz-btn--destructive fira-sans-condensed-black-italic"
          @click="closePositionModal"
        >
          Cancel
        </button>
      </div>
    </div>
  </div>

  <!-- Token Issuance Modal -->
  <div
    v-if="tokenIssuanceModal.show"
    class="tcg-modal-overlay"
    @click.self="closeTokenIssuanceModal"
  >
    <div class="tcg-modal token-modal">
      <div class="has-text-right">
        <BzCloseButton size="md" aria-label="Close" @click="closeTokenIssuanceModal" />
      </div>

      <div class="tcg-modal-header has-text-center">
        <span class="material-symbols-outlined is-size-1">
          generating_tokens
        </span>
        <h2
          class="fira-sans-condensed-black-italic is-size-3 has-text-centered"
        >
          Issue Skill Token
        </h2>
        <p class="token-modal-subtitle">
          {{ tokenIssuanceModal.skill?.name }}
        </p>
      </div>

      <div class="tcg-modal-body">
        <!-- Token Identity -->
        <div class="tcg-form-section has-text-left">
          <h4 class="bz-h3 fira-sans-condensed-black-italic mb-3">
            Token Identity
          </h4>
          <div class="token-modal-grid token-modal-grid--identity">
            <div>
              <div class="tcg-field">
                <label class="tcg-label fira-sans-condensed-black-italic">
                  Token Name
                </label>
                <input
                  class="tcg-input"
                  v-model="tokenIssuanceModal.tokenName"
                  placeholder="My Skill Token"
                  :disabled="tokenIssuanceModal.isIssuing"
                />
              </div>
            </div>
            <div>
              <div class="tcg-field">
                <label class="tcg-label fira-sans-condensed-black-italic">
                  Symbol
                </label>
                <input
                  class="tcg-input"
                  v-model="tokenIssuanceModal.tokenSymbol"
                  placeholder="SKILL"
                  maxlength="8"
                  :disabled="tokenIssuanceModal.isIssuing"
                />
              </div>
            </div>
          </div>

          <div class="tcg-field">
            <label class="tcg-label fira-sans-condensed-black-italic">
              Total Supply
            </label>
            <input
              class="tcg-input"
              v-model="tokenIssuanceModal.totalSupply"
              type="number"
              min="1"
              placeholder="1000000000"
              :disabled="tokenIssuanceModal.isIssuing"
            />
          </div>
        </div>

        <hr class="modal-divider" />

        <!-- Liquidity Settings -->
        <div class="tcg-form-section has-text-left">
          <h4 class="bz-h3 fira-sans-condensed-black-italic token-modal-section-title">
            <span
              class="material-symbols-outlined"
              aria-hidden="true"
            >
              water_drop
            </span>
            Initial Liquidity (Uniswap V3)
          </h4>

          <div class="token-modal-grid">
            <div>
              <div class="tcg-field">
                <label class="tcg-label fira-sans-condensed-black-italic">
                  Tokens for Liquidity
                </label>
                <input
                  class="tcg-input"
                  v-model="tokenIssuanceModal.initialLiquidityTokens"
                  type="number"
                  min="1"
                  :disabled="tokenIssuanceModal.isIssuing"
                />
                <p class="tcg-help">
                  {{
                    Math.round(
                      (tokenIssuanceModal.initialLiquidityTokens /
                        tokenIssuanceModal.totalSupply) *
                        100,
                    ) || 0
                  }}% of supply
                </p>
              </div>
            </div>
            <div>
              <div class="tcg-field">
                <label class="tcg-label fira-sans-condensed-black-italic">
                  ETH for Liquidity
                </label>
                <input
                  class="tcg-input"
                  v-model="tokenIssuanceModal.initialLiquidityEth"
                  type="number"
                  step="0.01"
                  min="0"
                  @input="calculateDslaFromEth"
                  :disabled="tokenIssuanceModal.isIssuing"
                />
              </div>
            </div>
          </div>

          <div class="tcg-field">
            <label class="tcg-label fira-sans-condensed-black-italic">
              Starting Price (ETH per token)
            </label>
            <input
              class="tcg-input"
              v-model="tokenIssuanceModal.startingPriceEth"
              type="number"
              step="0.0000001"
              min="0"
              :disabled="tokenIssuanceModal.isIssuing"
            />
          </div>

          <!-- DSLA Pool (for prediction market skills) -->
          <div
            v-if="isDslaSkill(tokenIssuanceModal.skill)"
            class="dsla-pool-section"
          >
            <h5 class="fira-sans-condensed-black-italic token-modal-subhead">
              <span
                class="material-symbols-outlined"
                aria-hidden="true"
              >
                currency_exchange
              </span>
              DSLA Pool (Prediction Market)
            </h5>

            <div class="bz-notice bz-notice--info">
              <span class="bz-notice__icon"><span class="material-symbols-outlined" aria-hidden="true">info</span></span>
              <div class="bz-notice__body">
              <p class="bz-notice__text">
                As a DSLA prediction market skill, an additional SKILL/DSLA
                liquidity pool will be created.
              </p>
              </div>
            </div>

            <div class="token-modal-grid">
              <div>
                <div class="tcg-field">
                  <label class="tcg-label fira-sans-condensed-black-italic">
                    DSLA for Liquidity
                  </label>
                  <input
                    class="tcg-input"
                    v-model="tokenIssuanceModal.initialLiquidityDsla"
                    type="number"
                    min="0"
                    :disabled="tokenIssuanceModal.isIssuing"
                  />
                </div>
              </div>
              <div>
                <div class="dsla-price-info">
                  <p class="tcg-help">
                    Current DSLA/ETH:
                    <span v-if="isFetchingDslaPrice" class="token-status token-status--warning">
                      Loading...
                    </span>
                    <span v-else-if="dslaEthPrice" class="token-status token-status--success">
                      {{ dslaEthPrice.toFixed(10) }} ETH
                    </span>
                    <span v-else class="token-status token-status--danger">Unavailable</span>
                  </p>
                  <p
                    v-if="dslaEthPrice && tokenIssuanceModal.startingPriceEth"
                    class="tcg-help"
                  >
                    Starting Price in DSLA:
                    <strong class="token-status token-status--info">
                      {{
                        (
                          parseFloat(tokenIssuanceModal.startingPriceEth) /
                          dslaEthPrice
                        ).toFixed(2)
                      }}
                      DSLA
                    </strong>
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- Progress -->
        <div
          v-if="tokenIssuanceModal.isIssuing"
          class="issuance-progress"
        >
          <div class="bz-notice bz-notice--warning bz-notice--stacked">
            <div class="bz-notice__body">
                <p class="bz-notice__title">
                  {{ tokenIssuanceModal.progress.message || "Processing..." }}
                </p>
                <p class="bz-notice__text">
                  Step {{ tokenIssuanceModal.progress.step }} of
                  {{ tokenIssuanceModal.progress.total }}
                </p>
            </div>
            <BonzaiPulse variant="bar" :percent="(tokenIssuanceModal.progress.step / tokenIssuanceModal.progress.total) * 100 || 0" />
          </div>
        </div>

        <!-- Summary -->
        <div
          v-if="!tokenIssuanceModal.isIssuing"
          class="tcg-preview-box"
        >
          <p class="tcg-preview-text">
            <strong>{{ tokenIssuanceModal.tokenSymbol }}</strong>
            token will be created with
            <strong>
              {{ $n(Number(tokenIssuanceModal.totalSupply)) }}
            </strong>
            total supply.
            <br />
            <span class="tcg-preview-subtext">
              SKILL/ETH pool with
              {{ tokenIssuanceModal.initialLiquidityEth }} ETH liquidity
              <span
                v-if="
                  isDslaSkill(tokenIssuanceModal.skill) &&
                  tokenIssuanceModal.initialLiquidityDsla
                "
              >
                + SKILL/DSLA pool with
                {{ $n(Number(tokenIssuanceModal.initialLiquidityDsla)) }}
                DSLA
              </span>
            </span>
          </p>
        </div>
      </div>

      <div class="tcg-modal-footer mb-5">
        <button
          class="bz-btn bz-btn--primary fira-sans-condensed-black-italic"
          @click="issueToken"
          :disabled="
            tokenIssuanceModal.isIssuing ||
            !tokenIssuanceModal.tokenName ||
            !tokenIssuanceModal.tokenSymbol ||
            !tokenIssuanceModal.totalSupply ||
            !tokenIssuanceModal.initialLiquidityEth
          "
        >
          <span
            v-if="tokenIssuanceModal.isIssuing"
            class="material-symbols-outlined rotating mr-2"
          >
            progress_activity
          </span>
          <span v-else class="material-symbols-outlined mr-2">
            rocket_launch
          </span>
          {{
            tokenIssuanceModal.isIssuing
              ? "Issuing..."
              : "Issue Token & Create Pool"
          }}
        </button>
        <button
          class="bz-btn bz-btn--destructive fira-sans-condensed-black-italic"
          @click="closeTokenIssuanceModal"
          :disabled="tokenIssuanceModal.isIssuing"
        >
          Cancel
        </button>
      </div>
    </div>
  </div>
</template>

<script>
import { computed, reactive, ref } from "vue";
import { tokenService } from "../../services/token.service.js";
import BzCloseButton from "../BzCloseButton.vue";
import BonzaiPulse from "../BonzaiPulse.vue";

export default {
  name: "DormantFinanceModals",
  components: { BzCloseButton, BonzaiPulse },
  emits: ["notify"],
  setup(props, { emit, expose }) {
    // Positions
    const positions = ref({});
    // Token issuance modal state
    const tokenIssuanceModal = reactive({
      show: false,
      skill: null,
      tokenName: "",
      tokenSymbol: "",
      totalSupply: "1000000000",
      initialLiquidityTokens: "100000000", // 10% of supply
      initialLiquidityEth: "0.5",
      startingPriceEth: "0.0000001",
      initialLiquidityDsla: "",
      isIssuing: false,
      progress: { step: 0, total: 0, message: "" },
    });
    const dslaEthPrice = computed(() => tokenService.state.dslaEthPrice);
    const isFetchingDslaPrice = computed(
      () => tokenService.state.isFetchingPrice,
    );

    const positionModal = reactive({
      show: false,
      protocol: null,
      marketIdx: null,
      side: null,
      market: null,
      amount: null,
    });

    const openPositionModal = (protocolName, marketIdx, side, market) => {
      positionModal.show = true;
      positionModal.protocol = protocolName;
      positionModal.marketIdx = marketIdx;
      positionModal.side = side;
      positionModal.market = market;
      positionModal.amount = null;
    };

    const closePositionModal = () => {
      positionModal.show = false;
      positionModal.protocol = null;
      positionModal.marketIdx = null;
      positionModal.side = null;
      positionModal.market = null;
      positionModal.amount = null;
    };

    const confirmPosition = () => {
      if (!positionModal.amount || positionModal.amount <= 0) return;

      const key = `${positionModal.protocol}_${positionModal.marketIdx}`;
      const side = positionModal.side;

      if (!positions.value[key]) {
        positions.value[key] = { for: null, against: null };
      }

      positions.value[key][side] = {
        amount: positionModal.amount,
        side,
        timestamp: new Date().toISOString(),
      };

      emit("notify",
        `Position opened: ${positionModal.amount} tokens ${side === "for" ? "FOR" : "AGAINST"}`,
        "success",
      );
      closePositionModal();
    };

    // Token issuance methods
    const openTokenIssuanceModal = async (skill) => {
      tokenIssuanceModal.show = true;
      tokenIssuanceModal.skill = skill;
      tokenIssuanceModal.tokenName = skill.tokenSymbol
        ? `${skill.name} Token`
        : skill.name;
      tokenIssuanceModal.tokenSymbol =
        skill.tokenSymbol || skill.name.substring(0, 4).toUpperCase();
      tokenIssuanceModal.totalSupply = skill.totalSupply || "1000000000";
      tokenIssuanceModal.initialLiquidityTokens = String(
        Math.floor(Number(tokenIssuanceModal.totalSupply) * 0.1),
      );
      tokenIssuanceModal.initialLiquidityEth = "0.5";
      tokenIssuanceModal.startingPriceEth = "0.0000001";
      tokenIssuanceModal.initialLiquidityDsla = "";
      tokenIssuanceModal.isIssuing = false;
      tokenIssuanceModal.progress = { step: 0, total: 0, message: "" };

      // Fetch DSLA price if this is a DSLA skill
      if (isDslaSkill(skill)) {
        await tokenService.fetchDslaEthPrice();
        // Calculate suggested DSLA liquidity based on ETH liquidity
        if (dslaEthPrice.value) {
          const ethAmount =
            parseFloat(tokenIssuanceModal.initialLiquidityEth) || 0;
          const dslaAmount = tokenService.ethToDsla(ethAmount);
          tokenIssuanceModal.initialLiquidityDsla = String(
            Math.floor(dslaAmount),
          );
        }
      }
    };

    const closeTokenIssuanceModal = () => {
      tokenIssuanceModal.show = false;
      tokenIssuanceModal.skill = null;
    };

    const isDslaSkill = (skill) => {
      return skill?.category === "prediction-market" || skill?.useCase;
    };

    const calculateDslaFromEth = () => {
      if (dslaEthPrice.value) {
        const ethAmount =
          parseFloat(tokenIssuanceModal.initialLiquidityEth) || 0;
        const dslaAmount = tokenService.ethToDsla(ethAmount);
        tokenIssuanceModal.initialLiquidityDsla = String(
          Math.floor(dslaAmount),
        );
      }
    };

    const issueToken = async () => {
      const skill = tokenIssuanceModal.skill;
      if (!skill) return;

      tokenIssuanceModal.isIssuing = true;

      try {
        const isDsla = isDslaSkill(skill);
        const result = await tokenService.issueSkillToken({
          skillId: skill.id,
          name: tokenIssuanceModal.tokenName,
          symbol: tokenIssuanceModal.tokenSymbol,
          totalSupply: tokenIssuanceModal.totalSupply,
          initialLiquidityTokens: tokenIssuanceModal.initialLiquidityTokens,
          initialLiquidityEth: tokenIssuanceModal.initialLiquidityEth,
          startingPriceEth: parseFloat(tokenIssuanceModal.startingPriceEth),
          isDslaSkill: isDsla,
          initialLiquidityDsla: isDsla
            ? tokenIssuanceModal.initialLiquidityDsla
            : null,
          onProgress: (progress) => {
            tokenIssuanceModal.progress = progress;
          },
        });

        if (result.success) {
          emit("notify",
            `Token ${tokenIssuanceModal.tokenSymbol} issued successfully! Pool created on Uniswap.`,
            "success",
          );
          closeTokenIssuanceModal();
        } else {
          emit("notify", `Token issuance failed: ${result.error}`, "danger");
        }
      } catch (e) {
        emit("notify", `Token issuance failed: ${e.message}`, "danger");
      } finally {
        tokenIssuanceModal.isIssuing = false;
      }
    };

    expose({ openPositionModal, openTokenIssuanceModal });

    return {
      positionModal,
      openPositionModal,
      closePositionModal,
      confirmPosition,
      tokenIssuanceModal,
      dslaEthPrice,
      isFetchingDslaPrice,
      openTokenIssuanceModal,
      closeTokenIssuanceModal,
      isDslaSkill,
      calculateDslaFromEth,
      issueToken,
    };
  },
};
</script>

<style scoped>
/* Modal styles */
.position-modal-overlay,
.tcg-modal-overlay {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background: var(--bz-scrim-deep);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 9999;
}

.position-modal,
.tcg-modal {
  background: rgba(30, 30, 30, 0.95);
  border-radius: 12px;
  padding: 2em;
  max-width: 500px;
  width: 90%;
  border: 1px solid var(--bz-border);
}

.token-modal {
  max-width: 600px;
}

.modal-divider {
  border-color: var(--bz-border);
  margin: 1.5em 0;
}

.token-issuance-section {
  padding: 1em;
  background: rgba(255, 255, 255, 0.03);
  border-radius: 8px;
}

.dsla-pool-section {
  background: var(--bz-info-soft);
  border-radius: 8px;
  padding: 1em;
  border: 1px solid rgba(62, 142, 208, 0.3);
}

.dsla-price-info {
  padding: var(--bz-space-3);
  border: 1px solid var(--bz-border);
  border-radius: 8px;
  background: var(--bz-panel);
}

.token-modal-subtitle,
.tcg-help {
  margin: 0;
  color: var(--bz-fg-low);
  font-size: var(--bz-size-meta);
  line-height: 1.4;
}

.token-modal-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--bz-space-3);
}

.token-modal-grid--identity {
  grid-template-columns: minmax(0, 2fr) minmax(120px, 1fr);
}

.token-modal-section-title,
.token-modal-subhead {
  display: inline-flex;
  align-items: center;
  gap: var(--bz-space-2);
  margin: 0 0 var(--bz-space-3);
  color: var(--bz-fg);
}

.token-modal-subhead {
  font-size: 1.05rem;
}

.dsla-pool-section,
.issuance-progress {
  display: grid;
  gap: var(--bz-space-3);
  margin-top: var(--bz-space-4);
}

.token-status--warning { color: var(--bz-warning); }
.token-status--success { color: var(--bz-emerald-300); }
.token-status--danger { color: var(--bz-danger); }
.token-status--info { color: var(--bz-info); }

.tcg-preview-subtext {
  display: block;
  margin-top: var(--bz-space-2);
  color: var(--bz-fg-low);
  font-size: var(--bz-size-meta);
}

@media (max-width: 720px) {
  .token-modal-grid,
  .token-modal-grid--identity {
    grid-template-columns: 1fr;
  }
}

.position-modal.is-for {
  border-color: rgba(57, 213, 130, 0.5);
}

.position-modal.is-against {
  border-color: rgba(255, 56, 96, 0.5);
}

.position-modal-header,
.tcg-modal-header {
  margin-bottom: 1.5em;
}

.position-modal-header .material-symbols-outlined,
.tcg-modal-header .material-symbols-outlined {
  font-size: 48px;
  color: var(--bz-fg);
}

.position-market-preview,
.tcg-card-preview {
  background: var(--bz-scrim);
  border-radius: 8px;
  padding: 1em;
  margin-bottom: 1em;
}

.position-status-pill,
.tcg-status-pill {
  background: rgba(62, 142, 208, 0.3);
  padding: 0.5em 1em;
  border-radius: 20px;
  color: var(--bz-fg);
}

.position-question {
  color: var(--bz-fg);
  font-size: 1.1em;
}

.position-field,
.tcg-field {
  margin-bottom: 1em;
}

.position-label,
.tcg-label {
  color: var(--bz-fg);
  display: block;
  margin-bottom: 0.5em;
}

.position-input,
.tcg-input,
.tcg-select {
  width: 100%;
  padding: 0.75em;
  background: var(--bz-border);
  border: 1px solid var(--bz-border-strong);
  border-radius: 4px;
  color: var(--bz-fg);
  font-size: 1em;
}

.position-preview-box,
.tcg-preview-box {
  background: var(--bz-scrim);
  border-radius: 8px;
  padding: 1em;
  margin: 1em 0;
}

.position-preview-text,
.tcg-preview-text {
  color: var(--bz-fg-mid);
}

.position-modal-footer,
.tcg-modal-footer {
  display: flex;
  gap: 1em;
  justify-content: center;
  margin-top: 1.5em;
}

.position-primary-btn,
.tcg-primary-btn {
  background: linear-gradient(135deg, #39d582 0%, #2ecc71 100%);
  border: none;
  color: var(--bz-fg);
}

.rotating {
  animation: bz-spin 1s linear infinite;
}
</style>
