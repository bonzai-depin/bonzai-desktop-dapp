<template>
  <!-- Every label comes from the catalog (`tcgScreen.*`): the phrase bridge for older screens stays out. -->
  <div class="tcg" data-i18n-skip>
    <div class="tcg-page">
      <!-- Where the reading stands against what the team delivers: which card, which printing, what shape, what price. -->
      <section class="tcg-head" :class="{ 'has-photo': !!frontPreview }">
        <figure v-if="frontPreview" class="tcg-slab">
          <img :src="frontPreview" :alt="$t('tcgScreen.photoAlt')" />
        </figure>

        <div class="tcg-status">
          <div class="tcg-status__top">
            <div class="tcg-status__text">
              <p class="tcg-state" :class="`is-${stage}`" role="status">
                <span class="tcg-state__dot" aria-hidden="true"></span>
                <strong>{{ stateLabel }}</strong>
              </p>
              <p v-tip="stage === 'failed' ? scanErrorDetail : null" class="tcg-now" :tabindex="stage === 'failed' && scanErrorDetail ? 0 : null">
                <span v-if="isScanning || modelLoading" class="material-symbols-outlined tcg-spin" aria-hidden="true">progress_activity</span>
                <span>{{ nowText }}</span>
              </p>
            </div>

            <div v-if="scannedCard && !isScanning" class="tcg-actions">
              <button type="button" class="bz-btn bz-btn--primary" @click="reset">
                <span class="material-symbols-outlined" aria-hidden="true">add</span>
                {{ $t('tcgScreen.newCard') }}
              </button>
              <button type="button" class="bz-btn bz-btn--ghost" @click="rescan">
                <span class="material-symbols-outlined" aria-hidden="true">refresh</span>
                {{ $t('tcgScreen.readAgain') }}
              </button>
              <button type="button" class="bz-btn bz-btn--ghost" @click="copyResults">
                <span class="material-symbols-outlined" aria-hidden="true">content_copy</span>
                {{ $t('tcgScreen.copy') }}
              </button>
              <button v-if="canMint" v-tip="pricingBusy ? $t('tcgScreen.tokenizeBusyTip') : $t('tcgScreen.tokenizeTip')" type="button" class="bz-btn bz-btn--ghost" :disabled="pricingBusy" @click="mintCard">
                <span class="material-symbols-outlined" aria-hidden="true">token</span>
                {{ $t('tcgScreen.tokenize') }}
              </button>
            </div>
            <div v-else-if="modelReady && !isScanning" class="tcg-actions">
              <!-- While the camera is open, its capture is the one strong action. -->
              <button type="button" class="bz-btn" :class="{ 'bz-btn--primary': !cameraActive }" @click="pickFile">
                <span class="material-symbols-outlined" aria-hidden="true">photo_library</span>
                {{ $t('tcgScreen.choosePhoto') }}
              </button>
              <button v-if="!cameraActive" type="button" class="bz-btn bz-btn--ghost" @click="openCamera">
                <span class="material-symbols-outlined" aria-hidden="true">photo_camera</span>
                {{ $t('tcgScreen.openCamera') }}
              </button>
              <button v-if="scanError && frontBase64" type="button" class="bz-btn bz-btn--ghost" @click="rescan">
                <span class="material-symbols-outlined" aria-hidden="true">refresh</span>
                {{ $t('tcgScreen.readAgain') }}
              </button>
            </div>
          </div>

          <!-- Each part of the outcome and how far the reading got with it; what cannot be checked is said so. -->
          <dl v-if="marks.length" class="tcg-marks">
            <div v-for="mark in marks" :key="mark.key" v-tip="mark.tip" class="tcg-mark" :class="{ 'is-on': mark.on }" tabindex="0">
              <dt>
                <span class="material-symbols-outlined" aria-hidden="true">{{ mark.on ? 'check_circle' : 'radio_button_unchecked' }}</span>
                {{ mark.label }}
              </dt>
              <dd>{{ mark.value }}</dd>
            </div>
          </dl>

          <Transition name="tcg-fade">
            <p v-if="notification.show" class="tcg-notice" :class="`is-${notification.type}`" role="status">
              <span class="material-symbols-outlined" aria-hidden="true">{{ noticeIcon(notification.type) }}</span>
              <span>{{ notification.message }}</span>
            </p>
          </Transition>
        </div>
      </section>

      <!-- The models, when this screen is the one that fetches them. -->
      <section v-if="modelLoading" class="tcg-section tcg-download">
        <p>
          <span>{{ downloadStatus || $t('tcgScreen.downloadPreparing') }}</span>
          <b v-tip="$t('tcgScreen.downloadTip')" class="bz-metric" tabindex="0">{{ downloadProgress + '%' }}</b>
        </p>
        <BonzaiPulse variant="bar" :progress="downloadProgress" :label="$t('tcgScreen.downloadPreparing')" />
      </section>
      <section v-else-if="!downloadsManaged && !modelReady" class="tcg-section tcg-download">
        <p v-tip="downloadDetail" :tabindex="downloadDetail ? 0 : null">
          <span>{{ downloadStatus || $t('tcgScreen.downloadNeeded') }}</span>
        </p>
        <div class="tcg-row">
          <button type="button" class="bz-btn" @click="ensureModelLoaded">
            <span class="material-symbols-outlined" aria-hidden="true">download</span>
            {{ $t('tcgScreen.downloadModels') }}
          </button>
        </div>
      </section>

      <!-- The camera, while it is open. -->
      <section v-if="cameraActive && !scannedCard" class="tcg-section tcg-camera">
        <h3>{{ $t('tcgScreen.camera') }}</h3>
        <div class="tcg-section__body">
          <video ref="cameraVideo" autoplay playsinline></video>
          <div class="tcg-row">
            <button type="button" class="bz-btn bz-btn--primary" @click="captureFromCamera">
              <span class="material-symbols-outlined" aria-hidden="true">camera</span>
              {{ $t('tcgScreen.capture') }}
            </button>
            <button type="button" class="bz-btn bz-btn--ghost" @click="stopCamera">
              <span class="material-symbols-outlined" aria-hidden="true">close</span>
              {{ $t('tcgScreen.closeCamera') }}
            </button>
          </div>
        </div>
      </section>

      <!-- Before a reading: the game, and whether a price source is asked. -->
      <div v-if="modelReady && !scannedCard && !isScanning" class="tcg-split">
        <section class="tcg-section">
          <h3 id="tcg-game">{{ $t('tcgScreen.game') }}</h3>
          <div class="tcg-choices" role="radiogroup" aria-labelledby="tcg-game">
            <template v-for="col in collections" :key="col.id">
              <input :id="`tcg_game_${col.id}`" type="radio" name="tcg_game" :value="col.id" :checked="selectedCollection === col.id" @change="selectedCollection = col.id" />
              <label :for="`tcg_game_${col.id}`">{{ col.label }}</label>
            </template>
          </div>
        </section>
        <section class="tcg-section">
          <h3>{{ $t('tcgScreen.prices') }}</h3>
          <div class="tcg-section__body">
            <template v-if="priceSourceAvailable">
              <button type="button" class="tcg-switch" role="switch" :aria-checked="priceLookup" @click="setPriceLookup(!priceLookup)">
                <span class="tcg-switch__track" aria-hidden="true"><span></span></span>
                <span>{{ $t('tcgScreen.priceSwitch') }}</span>
              </button>
              <p class="tcg-help tcg-help--net">
                <span class="material-symbols-outlined" aria-hidden="true">public</span>
                <span>{{ $t('tcgScreen.priceSends') }}</span>
              </p>
            </template>
            <p v-else class="tcg-help">{{ $t('tcgScreen.priceNoSource') }}</p>
          </div>
        </section>
      </div>

      <!-- The reading -->
      <div v-if="scannedCard" class="tcg-split tcg-reading">
        <section class="tcg-section">
          <h3>{{ $t('tcgScreen.identification') }}</h3>
          <div class="tcg-section__body">
            <div class="tcg-identity">
              <strong>{{ cardName }}</strong>
              <span v-if="identityLine">{{ identityLine }}</span>
            </div>
            <!-- What tells one printing from another stays in view; the rest of the card's text is one click away. -->
            <dl v-if="identityDetails.length" class="tcg-list">
              <div v-for="(detail, idx) in identityDetails" :key="detail.label + idx" class="tcg-line tcg-line--detail">
                <dt>{{ detailLabel(detail.label) }}</dt>
                <dd>{{ detailValue(detail.value) }}</dd>
              </div>
            </dl>
            <details v-if="cardTextDetails.length" class="tcg-more">
              <summary>
                <span class="material-symbols-outlined" aria-hidden="true">chevron_right</span>
                {{ $t('tcgScreen.cardText') }}
              </summary>
              <dl class="tcg-list">
                <div
                  v-for="(detail, idx) in cardTextDetails"
                  :key="detail.label + idx"
                  class="tcg-line tcg-line--detail"
                  :class="{ 'is-sub': detail.label.startsWith(' ') }"
                >
                  <dt>{{ detailLabel(detail.label) }}</dt>
                  <dd>{{ detailValue(detail.value) }}</dd>
                </div>
              </dl>
            </details>
          </div>
        </section>

        <div class="tcg-column">
          <section class="tcg-section">
            <h3>{{ $t('tcgScreen.condition') }}</h3>
            <div class="tcg-section__body">
              <template v-if="scannedCard.grading">
                <p class="tcg-band">
                  <b v-tip="$t('tcgScreen.bandTip')" class="bz-metric" tabindex="0">{{ gradeFigure(scannedCard.grading.grade) }}</b>
                  <span>
                    <strong>{{ $t('tcgScreen.bandOf') }}</strong>
                    <small>{{ $t('tcgScreen.bandScore', { score: scannedCard.grading.score }) }}</small>
                  </span>
                </p>
                <ul class="tcg-list">
                  <li v-for="sub in scannedCard.grading.subGrades" :key="sub.name" class="tcg-line tcg-line--score">
                    <span>{{ subLabel(sub.name) }}</span>
                    <span class="tcg-track" aria-hidden="true"><span :style="{ width: sub.score / 10 + '%' }"></span></span>
                    <b v-tip="$t('tcgScreen.subTip')" class="bz-metric" tabindex="0">{{ sub.score }}</b>
                  </li>
                </ul>
                <p class="tcg-help">{{ $t('tcgScreen.conditionBasis') }}</p>
              </template>
              <p v-else class="tcg-help">{{ $t('tcgScreen.conditionNone') }}</p>
            </div>
          </section>

          <section class="tcg-section">
            <h3>{{ $t('tcgScreen.prices') }}</h3>
            <div class="tcg-section__body">
              <p v-if="pricingBusy" class="tcg-now">
                <span class="material-symbols-outlined tcg-spin" aria-hidden="true">progress_activity</span>
                <span>{{ $t('tcgScreen.stepPrices') }}</span>
              </p>
              <template v-else-if="priceVariants.length">
                <ul class="tcg-list">
                  <li v-for="variant in priceVariants" :key="variant.type" class="tcg-line tcg-line--price">
                    <span class="tcg-line__who">
                      <strong>{{ finishLabel(variant.type) }}</strong>
                      <small v-if="rangeText(variant)">{{ rangeText(variant) }}</small>
                    </span>
                    <b v-tip="$t('tcgScreen.priceTip')" class="bz-metric" tabindex="0">{{ money(variant.market) }}</b>
                  </li>
                </ul>
                <div class="tcg-meta">
                  <p class="tcg-help">{{ priceSourceLine }}</p>
                  <p class="tcg-help">{{ $t('tcgScreen.priceBasis') }}</p>
                  <p v-if="scannedCard.pricing.url" class="tcg-help">
                    <a :href="scannedCard.pricing.url" target="_blank" rel="noopener noreferrer">{{ $t('tcgScreen.priceOpen') }}</a>
                  </p>
                </div>
              </template>
              <template v-else>
                <p class="tcg-none">
                  <strong>{{ $t('tcgScreen.priceNone') }}</strong>
                  <span v-if="priceReason">{{ priceReason }}</span>
                </p>
                <div v-if="priceCandidates.length" class="tcg-candidates">
                  <p id="tcg-candidates" class="tcg-help">{{ $t('tcgScreen.priceCandidates') }}</p>
                  <ul class="tcg-list" aria-labelledby="tcg-candidates">
                    <li v-for="candidate in priceCandidates" :key="candidate.key" class="tcg-line tcg-line--candidate">
                      <strong>{{ candidate.set }}</strong>
                      <small>{{ candidate.code }}</small>
                    </li>
                  </ul>
                </div>
                <template v-if="canLookUp">
                  <div class="tcg-row">
                    <button type="button" class="bz-btn" @click="lookUpPrices">
                      <span class="material-symbols-outlined" aria-hidden="true">travel_explore</span>
                      {{ $t('tcgScreen.priceLookUp') }}
                    </button>
                  </div>
                  <p class="tcg-help tcg-help--net">
                    <span class="material-symbols-outlined" aria-hidden="true">public</span>
                    <span>{{ $t('tcgScreen.priceSends') }}</span>
                  </p>
                </template>
              </template>
            </div>
          </section>
        </div>

        <details class="tcg-raw">
          <summary>
            <span class="material-symbols-outlined" aria-hidden="true">chevron_right</span>
            {{ $t('tcgScreen.raw') }}
          </summary>
          <pre>{{ scannedCard.rawText }}</pre>
        </details>
      </div>

      <!-- Earlier readings, kept on this device -->
      <section v-if="scanHistory.length > 0" class="tcg-section">
        <h3>
          {{ $t('tcgScreen.history') }}
          <b v-tip="$t('tcgScreen.historyTip')" class="bz-metric" tabindex="0">{{ scanHistory.length }}</b>
        </h3>
        <div class="tcg-section__body">
          <ul class="tcg-list tcg-list--past">
            <li v-for="(entry, idx) in shownHistory" :key="idx" class="tcg-line tcg-line--past">
              <button type="button" class="tcg-open" @click="loadFromHistory(entry)">
                <img :src="entry.thumbnail" alt="" />
                <span class="tcg-line__who">
                  <strong>{{ shownName(entry.name) }}</strong>
                  <small>{{ historyMeta(entry) }}</small>
                </span>
              </button>
              <button v-tip="$t('tcgScreen.historyRemove')" type="button" class="tcg-tool" :aria-label="$t('tcgScreen.historyRemove')" @click="removeHistory(idx)">
                <span class="material-symbols-outlined" aria-hidden="true">close</span>
              </button>
            </li>
          </ul>
          <div v-if="scanHistory.length > HISTORY_SHOWN" class="tcg-row">
            <button type="button" class="bz-btn bz-btn--ghost bz-btn--sm" :aria-expanded="historyAll" @click="historyAll = !historyAll">
              {{ historyAll ? $t('tcgScreen.historyFewer') : $t('tcgScreen.historyAll', { count: scanHistory.length }) }}
            </button>
          </div>
        </div>
      </section>
    </div>

    <MintModal
      v-if="showMintModal"
      :visible="showMintModal"
      inference-type="image"
      :inference-id="mintInferenceId"
      :content="frontPreview"
      content-type="image"
      :prompt="mintPrompt"
      :generation="mintGeneration"
      @close="showMintModal = false"
      @minted="onMinted"
    />

    <canvas ref="processingCanvas" hidden></canvas>
  </div>
</template>

<script>
import { ref, computed, watch, onMounted, onUnmounted } from "vue";
import { v4 as uuid } from "uuid";
import { getAuthHeaders } from "../../services/auth.service.js";
import BonzaiPulse from "../BonzaiPulse.vue";
import MintModal from "../MintModal.vue";
import { i18n } from "../../i18n/index.js";
import { vTip } from "../../services/company/guide/tooltip.js";
import { screenError, serviceFailure, responseFailure, failureText, failureDetail } from "./serviceError.js";
import { web3Service } from "../../services/web3.service.js";

// A grade band such as 8.5 reads with the reader's decimal mark (8,5 in French).
const gradeFigure = (value) => {
  const number = Number(value);
  return value !== "" && Number.isFinite(number) ? new Intl.NumberFormat(i18n.state.locale, { maximumFractionDigits: 1 }).format(number) : value;
};
// A saved grade reads as its number alone: readings saved before carry a band name after it, which is dropped.
const gradeText = (text) => {
  const figure = String(text || "").match(/^\d+(?:\.\d+)?/)?.[0];
  return figure ? gradeFigure(figure) : "";
};


const API_BASE =
  (typeof process !== "undefined" && process.env?.VITE_API_BASE) ||
  (window?.electronAPI?.env && window.electronAPI.env.API_BASE) ||
  "http://127.0.0.1:65000";

const POKEMON_TCG_API = "https://api.pokemontcg.io/v2";

// ─── BonzAI Grading Scale (1000-point, 8 sub-grades) ───────────────
// The mean sub-score placed on a 1 to 10 band. No band names: the screen says "estimate N of 10", never a grader's term.
const GRADE_SCALE = [
  { min: 950, grade: "10" }, { min: 900, grade: "9" }, { min: 850, grade: "8.5" }, { min: 800, grade: "8" },
  { min: 750, grade: "7.5" }, { min: 700, grade: "7" }, { min: 650, grade: "6.5" }, { min: 600, grade: "6" },
  { min: 550, grade: "5.5" }, { min: 500, grade: "5" }, { min: 450, grade: "4.5" }, { min: 400, grade: "4" },
  { min: 350, grade: "3.5" }, { min: 300, grade: "3" }, { min: 250, grade: "2.5" }, { min: 200, grade: "2" },
  { min: 150, grade: "1.5" }, { min: 100, grade: "1" },
];

function scoreToGrade(score) {
  for (const entry of GRADE_SCALE) {
    if (score >= entry.min) return { grade: entry.grade };
  }
  return { grade: "1" };
}

// ─── TCG Card Game Reference Data ───────────────────────────────────
// Provides structural metadata for 7 major TCG systems so the AI knows
// how to parse each card's layout and avoid confusing attack names for card names.
const TCG_REFERENCE = {
  pokemon: {
    game: "Pokémon TCG",
    nameLocation:
      "Top-center of the card in bold. NOT an attack or ability name.",
    structure:
      "Top-left: stage (Basic/Stage 1/Stage 2/ex/VSTAR). Top-center: Pokémon name in bold. Top-right: HP value + energy type icon. Center: illustration. Below art: attacks (energy cost left, name center, damage right) and abilities (red Ability label). Below text box: weakness (type ×2), resistance (type −30), retreat cost (colorless energy icons). Bottom strip: collector number (e.g. 025/198), set symbol, rarity symbol (●◆★), regulation mark letter, illustrator credit.",
    exampleCards: [
      {
        name: "Charizard ex",
        stage: "Stage 2",
        hp: "330",
        type: "Fire",
        attacks: ["Brave Wing 60", "Burning Dark 180+"],
        weakness: "Water ×2",
        resistance: "none",
        retreatCost: "2",
        set: "Obsidian Flames",
        number: "125/197",
        rarity: "Double Rare",
        illustrator: "PLANETA Igarashi",
        regulationMark: "G",
      },
      {
        name: "Pikachu",
        stage: "Basic",
        hp: "60",
        type: "Lightning",
        attacks: ["Thunderbolt 100"],
        weakness: "Fighting ×2",
        resistance: "none",
        retreatCost: "1",
        set: "Base Set",
        number: "025/102",
        rarity: "Rare",
        illustrator: "Mitsuhiro Arita",
        regulationMark: "N/A",
      },
      {
        name: "Kabuto",
        stage: "Stage 1",
        hp: "80",
        type: "Fighting",
        attacks: ["Scratch 10"],
        pokemonPower: "Kabuto Armor — Whenever an attack damages Kabuto, if the attack did Fighting-type damage, reduce it by 10.",
        weakness: "Grass ×2",
        resistance: "none",
        retreatCost: "1",
        set: "Fossil",
        number: "9/62",
        rarity: "Rare",
        regulationMark: "N/A",
        era: "base_wotc",
      },
    ],
  },
  yugioh: {
    game: "Yu-Gi-Oh!",
    nameLocation:
      "Top-left corner in bold. The CARD NAME is the monster/spell/trap name, NOT an effect description.",
    structure:
      "Top-left: card name bold. Top-right: attribute icon (DARK/LIGHT/FIRE/WATER/WIND/EARTH). Below name right-aligned: level stars (orange) or rank stars (yellow). Center: illustration (frame color = card type: orange=Effect, yellow=Normal, purple=Fusion, white=Synchro, black=Xyz, blue=Link, green=Spell, pink=Trap). Below art: type line in brackets [Type/Ability]. Text box: effect text. Bottom-left: ATK/DEF. Bottom-left corner: 8-digit passcode. Bottom-right: set ID code + edition + rarity.",
    exampleCards: [
      {
        name: "Dark Magician",
        attribute: "DARK",
        level: "7",
        monsterType: "[Spellcaster/Normal]",
        atk: "2500",
        def: "2100",
        passcode: "46986414",
        setId: "SDY-006",
        rarity: "Ultra Rare",
        edition: "1st Edition",
        cardCategory: "Normal Monster",
      },
      {
        name: "Blue-Eyes White Dragon",
        attribute: "LIGHT",
        level: "8",
        monsterType: "[Dragon/Normal]",
        atk: "3000",
        def: "2500",
        passcode: "89631139",
        setId: "LOB-001",
        rarity: "Ultra Rare",
        edition: "1st Edition",
        cardCategory: "Normal Monster",
      },
    ],
  },
  mtg: {
    game: "Magic: The Gathering",
    nameLocation:
      "Top-left corner in bold. Separate from mana cost symbols on the right.",
    structure:
      "Top-left: card name bold. Top-right: mana cost symbols (colored circles + generic number). Below name: illustration. Below art thin bar: type line left (e.g. 'Legendary Creature — Human Wizard'), set symbol right (color = rarity: black=Common, silver=Uncommon, gold=Rare, orange=Mythic). Text box: rules text, keywords, flavor text in italics. Bottom-right of text box: power/toughness X/Y for creatures, loyalty for planeswalkers. Bottom border left: collector number + rarity letter. Bottom center: artist credit. Bottom right: set code + copyright.",
    exampleCards: [
      {
        name: "Lightning Bolt",
        manaCost: "{R}",
        cardType: "Instant",
        set: "Alpha",
        rarity: "Common",
        number: "161/295",
        artist: "Christopher Moeller",
        powerToughness: "N/A",
      },
      {
        name: "Sheoldred, the Apocalypse",
        manaCost: "{2}{B}{B}",
        cardType: "Legendary Creature — Phyrexian Praetor",
        set: "Dominaria United",
        rarity: "Mythic Rare",
        number: "107/281",
        artist: "Chris Rahn",
        powerToughness: "4/5",
      },
    ],
  },
  onepiece: {
    game: "One Piece TCG",
    nameLocation:
      "Top-center to top-right in bold. Character name, NOT an effect.",
    structure:
      "Top-left: play cost (large number in colored circle). Top-center/right: card name bold, attribute tags below (e.g. 'Straw Hat Crew'). Top-right: attack attribute icons (Slash/Strike/Ranged/Wisdom/Special). Center: illustration. Left overlay: card type banner (CHARACTER/EVENT/STAGE/LEADER). Text box: effect text with bold keywords [Blocker] [Rush] etc. Bottom-left: power value (large number, Character/Leader only). Bottom-left corner: counter value (+1000/+2000 in shield icon). Bottom strip: collector number (e.g. OP01-001), rarity (C/UC/R/SR/SEC/L), illustrator. Frame color = card color (Red/Green/Blue/Purple/Black/Yellow).",
    exampleCards: [
      {
        name: "Monkey D. Luffy",
        cost: "5",
        cardType: "Leader",
        power: "6000",
        color: "Red",
        attributes: "Straw Hat Crew",
        attackType: "Strike",
        counter: "N/A",
        number: "OP01-003",
        rarity: "L",
        illustrator: "Eiichiro Oda",
      },
      {
        name: "Roronoa Zoro",
        cost: "3",
        cardType: "Character",
        power: "5000",
        color: "Green",
        attributes: "Straw Hat Crew / Supernovas",
        attackType: "Slash",
        counter: "+1000",
        number: "OP01-025",
        rarity: "SR",
        illustrator: "Bandai",
      },
    ],
  },
  lorcana: {
    game: "Disney Lorcana",
    nameLocation:
      "Top-center in bold with subtitle below (e.g. 'Mickey Mouse — True Friend').",
    structure:
      "Top-left: ink cost (large number in hexagonal icon, filled ring = inkable, empty ring = not inkable). Top-center: card name bold + subtitle. Ink type reflected in border color (Amber/Amethyst/Emerald/Ruby/Sapphire/Steel). Center: illustration. Right edge: Strength (sun icon) and Willpower (shield icon) stacked vertically. Below art: type line (Character/Action/Item/Song) + classification tags (e.g. 'Storyborn · Hero · Princess'). Text box: abilities with keywords (Evasive, Bodyguard, Rush, Ward, Shift), flavor text in italics. Bottom-left of text box: Lore value (diamond icon, Character cards). Bottom strip: collector number, rarity gem (none=Common, bronze=Uncommon, silver=Rare, gold=Super Rare, teal=Legendary, special=Enchanted), illustrator, ©Disney.",
    exampleCards: [
      {
        name: "Elsa — Spirit of Winter",
        inkCost: "5",
        inkable: "Yes",
        inkType: "Amethyst",
        cardType: "Character",
        classification: "Storyborn · Hero · Queen",
        strength: "4",
        willpower: "5",
        lore: "2",
        abilities: "Freeze — Exert chosen opposing character",
        number: "42/204",
        rarity: "Legendary",
        illustrator: "Matthew Robert Davies",
        set: "The First Chapter",
      },
      {
        name: "Mickey Mouse — Brave Little Tailor",
        inkCost: "3",
        inkable: "Yes",
        inkType: "Amber",
        cardType: "Character",
        classification: "Storyborn · Hero",
        strength: "3",
        willpower: "3",
        lore: "2",
        abilities: "none",
        number: "1/204",
        rarity: "Uncommon",
        illustrator: "Disney",
        set: "The First Chapter",
      },
    ],
  },
};

// What the reading stores in English is shown in the language of the screen.
const DETAIL_KEYS = {
  "Stage": "tcgScreen.dStage", "HP": "tcgScreen.dHp", "Energy Type": "tcgScreen.dEnergyType", "Era": "tcgScreen.dEra",
  "Pokémon Power": "tcgScreen.dPokemonPower", "Ability": "tcgScreen.dAbility", "Effect": "tcgScreen.dEffect",
  "Attack": "tcgScreen.dAttack", "Attack 1": "tcgScreen.dAttack1", "Attack 2": "tcgScreen.dAttack2",
  "Energy Cost": "tcgScreen.dEnergyCost", "Damage": "tcgScreen.dDamage", "Description": "tcgScreen.dDescription",
  "Weakness": "tcgScreen.dWeakness", "Resistance": "tcgScreen.dResistance", "Retreat Cost": "tcgScreen.dRetreatCost",
  "Rarity": "tcgScreen.dRarity", "Collector #": "tcgScreen.dCollector", "Regulation Mark": "tcgScreen.dRegulation",
  "Edition": "tcgScreen.dEdition", "Attribute": "tcgScreen.dAttribute", "Level / Rank": "tcgScreen.dLevel",
  "Monster Type": "tcgScreen.dMonsterType", "ATK": "tcgScreen.dAtk", "DEF": "tcgScreen.dDef", "LINK": "tcgScreen.dLink",
  "Link Arrows": "tcgScreen.dLinkArrows", "Pendulum Scale": "tcgScreen.dPendScale", "Pendulum Effect": "tcgScreen.dPendEffect",
  "Set ID": "tcgScreen.dSetId", "Passcode": "tcgScreen.dPasscode", "Card Type": "tcgScreen.dCardType",
  "Mana Cost": "tcgScreen.dManaCost", "Power / Toughness": "tcgScreen.dPowerToughness", "Loyalty": "tcgScreen.dLoyalty",
  "Holofoil Stamp": "tcgScreen.dHolofoil", "Set Code": "tcgScreen.dSetCode", "Cost": "tcgScreen.dCost",
  "Power": "tcgScreen.dPower", "Color": "tcgScreen.dColor", "Traits": "tcgScreen.dTraits", "Counter": "tcgScreen.dCounter",
  "Ink Cost": "tcgScreen.dInkCost", "Inkable": "tcgScreen.dInkable", "Ink Type": "tcgScreen.dInkType",
  "Classification": "tcgScreen.dClassification", "Strength": "tcgScreen.dStrength", "Willpower": "tcgScreen.dWillpower",
  "Lore": "tcgScreen.dLore",
};
const VALUE_KEYS = { "Yes": "tcgScreen.vYes", "No": "tcgScreen.vNo", "Present": "tcgScreen.vPresent", "Absent": "tcgScreen.vAbsent" };
const SUB_KEYS = { "Centering": "tcgScreen.subCentering", "Corners": "tcgScreen.subCorners", "Surface": "tcgScreen.subSurface", "Edges": "tcgScreen.subEdges" };
const FINISH_KEYS = {
  "Normal": "tcgScreen.finishNormal", "Holofoil": "tcgScreen.finishHolo", "Reverse Holofoil": "tcgScreen.finishReverse",
  "1st Edition Holofoil": "tcgScreen.finishFirstHolo", "1st Edition Normal": "tcgScreen.finishFirstNormal",
};
// Why a reading carries no price. A request that failed is never told as "not found".
const PRICE_REASONS = {
  off: "tcgScreen.priceOff", unsupported: "tcgScreen.priceNoSource", unnamed: "tcgScreen.priceUnnamed",
  several: "tcgScreen.priceSeveral", unreachable: "tcgScreen.priceUnreachable", notFound: "tcgScreen.priceNotFound",
};
const PRICE_SOURCE = "pokemontcg.io (TCGplayer)";
const UNREAD_NAME = "Unknown Card";

export default {
  name: "TCGScannerSkill",
  components: { BonzaiPulse, MintModal },
  directives: { tip: vTip },

  props: {
    skill: { type: Object, default: null },
    downloadsManaged: { type: Boolean, default: false },
    modelAvailable: { type: [Function, Boolean], default: true },
  },

  emits: ["card-scanned", "status-update"],

  setup(props, { emit }) {
    const processingCanvas = ref(null);
    const cameraVideo = ref(null);

    const selectedMode = ref("file");
    const selectedCollection = ref("pokemon");
    const frontPreview = ref(null);
    const frontBase64 = ref(null);
    const isScanning = ref(false);
    const scanStatus = ref("");
    const modelLoading = ref(false);
    const modelReady = ref(false);
    watch(() => props.modelAvailable, available => {
      if (typeof available === 'boolean') modelReady.value = available;
    }, { immediate: true });
    const cameraActive = ref(false);
    const scannedCard = ref(null);
    const scanHistory = ref([]);
    // A reading that could not run is said as such; it is never laid out as a card.
    const scanError = ref("");
    // Each failure keeps the service's words behind it; a new failure, or none, drops them.
    const scanErrorDetail = ref(null);
    watch(scanError, () => { scanErrorDetail.value = null; }, { flush: "sync" });
    function setStep(text) {
      scanStatus.value = text;
      emit("status-update", text);
    }
    // Prices come from an outside service: nothing is asked of it until the person turns this on.
    const priceLookup = ref(false);
    const PRICE_CHOICE_KEY = "tcg-analysis-price-lookup";
    function setPriceLookup(on) {
      priceLookup.value = !!on;
      try { window.electronAPI?.store?.set?.(PRICE_CHOICE_KEY, priceLookup.value); } catch (e) { /* */ }
    }
    function isPokemonGame(game) { return !!game?.toLowerCase()?.includes("pok"); }
    function priceAbsent(status) { return { status, error: i18n.t(PRICE_REASONS[status]) }; }

    // Notification state (matches SmartAgent pattern)
    const notification = ref({ show: false, message: "", type: "info" });
    let notifTimer = null;
    function showNotification(message, type = "info", duration = 3000) {
      if (notifTimer) clearTimeout(notifTimer);
      notification.value = { show: true, message, type };
      if (duration > 0) {
        notifTimer = setTimeout(() => {
          notification.value.show = false;
        }, duration);
      }
    }

    // Mint modal state
    const showMintModal = ref(false);
    const mintInferenceId = ref("");
    const mintPrompt = ref("");
    const mintGeneration = ref({});

    let cameraStream = null;

    const inputModes = [
      { id: "file", label: "File", icon: "photo_library" },
      { id: "camera", label: "Camera", icon: "photo_camera" },
    ];

    const collections = [
      { id: "pokemon", label: "Pokémon", icon: "" },
      { id: "yugioh", label: "Yu-Gi-Oh!", icon: "" },
      { id: "mtg", label: "Magic: The Gathering", icon: "" },
      { id: "onepiece", label: "One Piece", icon: "" },
      { id: "lorcana", label: "Lorcana", icon: "" },
    ];

    const selectedCollectionLabel = computed(() => collections.find((c) => c.id === selectedCollection.value)?.label || selectedCollection.value);

    const formattedAnalysis = computed(() => {
      if (!scannedCard.value?.analysis) return "";
      return scannedCard.value.analysis
        .replace(/\*\*(.*?)\*\*/g, "<strong>$1</strong>")
        .replace(/\n/g, "<br/>");
    });

    const gradeColorClass = computed(() => {
      const g = parseFloat(scannedCard.value?.grading?.grade || "0");
      if (g >= 9) return "grade-pristine";
      if (g >= 7) return "grade-nm";
      if (g >= 5) return "grade-ex";
      return "grade-low";
    });

    function subGradeColorClass(score) {
      if (score >= 900) return "sg-pristine";
      if (score >= 700) return "sg-nm";
      if (score >= 500) return "sg-ex";
      return "sg-low";
    }

    // ─── Model Download & Readiness ─────────────────────────────────
    // OCR and visual grading share the cross-platform GGUF vision runtime.
    const downloadProgress = ref(0);
    const downloadStatus = ref("");
    const downloadDetail = ref(null);
    watch(downloadStatus, () => { downloadDetail.value = null; }, { flush: "sync" });

    async function prefetchPipeline(pipeline) {
      const res = await fetch(`${API_BASE}/pipelines/prefetch`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...getAuthHeaders() },
        body: JSON.stringify({ pipeline, deep_validate: true }),
      });
      const data = await res.json().catch(() => ({}));
      return { status: res.status, data };
    }

    async function pollPipelineComplete(pipelineId) {
      // Poll /downloads/status/:id until completed or failed
      for (let i = 0; i < 300; i++) { // max 5 minutes (300 × 1s)
        await new Promise(r => setTimeout(r, 1000));
        try {
          const res = await fetch(`${API_BASE}/downloads/status/${pipelineId}`, {
            headers: getAuthHeaders(),
          });
          if (!res.ok) continue;
          const data = await res.json();
          // Compute progress from tasks
          const tasks = Object.values(data.tasks || {});
          if (tasks.length) {
            const completed = tasks.filter(t => t.status === "completed").length;
            downloadProgress.value = Math.round((completed / tasks.length) * 100);
          }
          if (data.status === "completed") return true;
          if (data.status === "failed") return false;
        } catch (e) { /* retry */ }
      }
      return false;
    }

    async function ensureModelLoaded() {
      if (modelReady.value || modelLoading.value) return;
      modelLoading.value = true;
      downloadProgress.value = 0;

      try {
        // One model serves OCR and visual analysis.
        downloadStatus.value = i18n.t("tcgScreen.downloadPreparing");
        const visionResult = await prefetchPipeline("vision");
        // This is the download itself: a failure is never told to go to Download Required.
        if (visionResult.status >= 400 || visionResult.data?.error) throw serviceFailure("tcgScreen.downloadFailed", { error: visionResult.data?.error || `HTTP ${visionResult.status}` });
        if (visionResult.status === 202 && visionResult.data?.pipeline_id) {
          const ok = await pollPipelineComplete(visionResult.data.pipeline_id);
          if (!ok) { downloadStatus.value = i18n.t("tcgScreen.downloadFailed"); return; }
        }

        downloadProgress.value = 100;
        downloadStatus.value = "";
        modelReady.value = true;
        console.log("[TCGAnalysis] Vision model ready");
      } catch (e) {
        console.warn("[TCGAnalysis] Model prefetch failed:", e);
        downloadStatus.value = i18n.t("tcgScreen.downloadFailed");
        downloadDetail.value = failureDetail(e);
      } finally {
        modelLoading.value = false;
      }
    }

    // ─── File Selection ───────────────────────────────────────────────
    function selectImageFile() {
      const input = document.createElement("input");
      input.type = "file";
      input.accept = "image/*";
      input.onchange = (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = (ev) => {
          const dataUrl = ev.target.result;
          frontPreview.value = dataUrl;
          frontBase64.value = dataUrl;
          scannedCard.value = null;
          scanError.value = "";
          analyzeCard();
        };
        reader.readAsDataURL(file);
      };
      input.click();
    }

    function clearImage() {
      frontPreview.value = null;
      frontBase64.value = null;
      scannedCard.value = null;
      scanError.value = "";
    }
    // The two ways in are two buttons; the mode they stand for is still recorded.
    function pickFile() { selectedMode.value = "file"; stopCamera(); selectImageFile("front"); }
    function openCamera() { selectedMode.value = "camera"; startCamera(); }

    // ─── Camera ───────────────────────────────────────────────────────
    async function startCamera() {
      try {
        cameraStream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: "environment",
            width: { ideal: 1920 },
            height: { ideal: 1080 },
          },
        });
        cameraActive.value = true;
        await new Promise((r) => setTimeout(r, 50));
        if (cameraVideo.value) cameraVideo.value.srcObject = cameraStream;
      } catch (e) {
        console.error("[TCGAnalysis] Camera error:", e);
        showNotification(i18n.t("tcgScreen.cameraDenied"), "danger");
      }
    }

    function stopCamera() {
      if (cameraStream) {
        cameraStream.getTracks().forEach((t) => t.stop());
        cameraStream = null;
      }
      cameraActive.value = false;
    }

    function captureFromCamera() {
      if (!cameraVideo.value || !processingCanvas.value) return;
      const video = cameraVideo.value;
      const canvas = processingCanvas.value;
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      canvas.getContext("2d").drawImage(video, 0, 0);
      const dataUrl = canvas.toDataURL("image/jpeg", 0.92);

      frontPreview.value = dataUrl;
      frontBase64.value = dataUrl;
      scannedCard.value = null;
      scanError.value = "";
      stopCamera();
      analyzeCard();
    }

    // ─── pokemontcg.io Pricing ────────────────────────────────────────
    async function fetchPricing(cardName, cardGame, cardRarity, collectorNum) {
      if (!cardName || !cardGame?.toLowerCase()?.includes("pok")) {
        return null;
      }
      try {
        // Build query: name is required, add rarity and number if available for precise matching
        let qParts = [`name:"${cardName}"`];
        if (cardRarity) {
          // Normalize rarity names to pokemontcg.io format
          const rarityMap = {
            "common": "Common", "uncommon": "Uncommon", "rare": "Rare",
            "double rare": "Double Rare", "ultra rare": "Ultra Rare",
            "illustration rare": "Illustration Rare", "special art rare": "Special Art Rare",
            "hyper rare": "Hyper Rare", "crown rare": "Crown Rare",
          };
          const normalized = rarityMap[cardRarity.toLowerCase()] || cardRarity;
          qParts.push(`rarity:"${normalized}"`);
        }
        if (collectorNum) {
          qParts.push(`number:"${collectorNum.split("/")[0]}"`);
        }
        const q = encodeURIComponent(qParts.join(" "));
        let url = `${POKEMON_TCG_API}/cards?q=${q}&select=id,name,rarity,tcgplayer,cardmarket,set&pageSize=5`;
        const res = await fetch(url);
        if (!res.ok) return priceAbsent("unreachable");
        const data = await res.json();
        const candidates = Array.isArray(data.data) ? data.data : [];
        if (candidates.length > 1 || Number(data.totalCount) > 1) {
          return { ...priceAbsent("several"),
            candidates: candidates.map(card => ({ id: card.id, name: card.name, set: card.set?.name, url: card.tcgplayer?.url })) };
        }
        // Never substitute a similarly named edition when the exact card is missing.
        const card = candidates[0];
        if (!card?.tcgplayer?.prices) return null;

        const variants = Object.entries(card.tcgplayer.prices).map(
          ([type, p]) => ({
            type: type
              .replace(/([A-Z])/g, " $1")
              .replace(/^./, (s) => s.toUpperCase()),
            low: p.low,
            mid: p.mid,
            high: p.high,
            market: p.market,
          }),
        );

        return {
          cardId: card.id,
          source: PRICE_SOURCE,
          checkedAt: new Date().toISOString(),
          variants,
          url: card.tcgplayer?.url || "",
          set: card.set?.name || "",
          rarity: card.rarity || "",
        };
      } catch (e) {
        console.warn("[TCGAnalysis] Pricing fetch failed:", e);
        return priceAbsent("unreachable");
      }
    }

    // ─── Grading (PGT — Peer-to-Peer Grading Technology) ──────────────
    function extractScores(text) {
      // Extract all 3-digit numbers (100-999) and 4-digit (1000) from the text
      // Match patterns like "Centering: 850" or "850/1000" or just "850"
      const scores = {};
      const cats = ["centering", "corners", "surface", "edges"];
      for (const cat of cats) {
        // Try "Category: 850" or "Category 850" or "Category - 850"
        const re = new RegExp(cat + "[:\\s\\-]*?(\\d{3,4})\\b", "i");
        const m = text.match(re);
        if (m) {
          const val = parseInt(m[1]);
          if (val >= 100 && val <= 1000) scores[cat] = val;
        }
      }
      // Fallback: if no named scores found, try to grab any 3-digit numbers in order
      if (Object.keys(scores).length === 0) {
        const allNums = [...text.matchAll(/\b(\d{3,4})\b/g)]
          .map(m => parseInt(m[1]))
          .filter(n => n >= 100 && n <= 1000);
        if (allNums.length >= 4) {
          scores.centering = allNums[0];
          scores.corners = allNums[1];
          scores.surface = allNums[2];
          scores.edges = allNums[3];
        } else if (allNums.length > 0) {
          // Use whatever we got
          cats.forEach((cat, i) => {
            if (allNums[i] !== undefined) scores[cat] = allNums[i];
          });
        }
      }
      return scores;
    }

    function parseGrading(frontText) {
      console.log("[PGT] Front grade response:", frontText);

      const frontScores = extractScores(frontText);

      const subGrades = [];
      const cats = [
        { key: "centering", label: "Centering" },
        { key: "corners", label: "Corners" },
        { key: "surface", label: "Surface" },
        { key: "edges", label: "Edges" },
      ];

      for (const cat of cats) {
        if (frontScores[cat.key] !== undefined) {
          subGrades.push({ name: cat.label, score: frontScores[cat.key] });
        }
      }

      if (subGrades.length === 0) return null;

      const avgScore = Math.round(
        subGrades.reduce((s, g) => s + g.score, 0) / subGrades.length,
      );
      const { grade } = scoreToGrade(avgScore);

      // One photo and one model call: an estimate, and saved as one.
      return { grade, score: avgScore, subGrades, estimate: true };
    }

    // ─── Structured Extraction Prompts (per TCG) ──────────────────────
    const EXTRACTION_PROMPTS = {
      pokemon: `You are analyzing a Pokémon TCG card. Extract ALL visible information and reply in KEY: VALUE format, one per line. Use these exact keys:

NAME: (the Pokémon name, including suffixes like ex, V, VSTAR, VMAX, GX)
STAGE: (Basic, Stage 1, Stage 2)
HP: (just the number)
TYPE: (Fire, Water, Grass, Lightning, Psychic, Fighting, Darkness, Metal, Dragon, Fairy, or Colorless)
ABILITY_NAME: (name of the Ability or Pokémon Power, if any)
ABILITY_TEXT: (full effect text of the ability)
ATTACK1_NAME: (first attack name)
ATTACK1_ENERGY: (e.g. "1 Fire, 2 Colorless")
ATTACK1_DAMAGE: (number, or "none")
ATTACK1_EFFECT: (effect text, or "none")
ATTACK2_NAME: (second attack name, if any)
ATTACK2_ENERGY: (energy cost)
ATTACK2_DAMAGE: (number, or "none")
ATTACK2_EFFECT: (effect text, or "none")
WEAKNESS: (e.g. "Water ×2")
RESISTANCE: (e.g. "Fighting −30", or "none")
RETREAT: (number of colorless energy)
COLLECTOR: (format XXX/YYY)
RARITY: (Common, Uncommon, Rare, Double Rare, Ultra Rare, etc.)
REGULATION: (single letter A-I, if present)
ERA: (base_wotc, e_card, ex_ruby_sapphire, diamond_pearl, hgss, bw, xy, sun_moon, sword_shield, or scarlet_violet)
EDITION: (1st Edition or Unlimited, if visible)
FLAVOR: (flavor/Pokédex text, if any)

Only include keys where you can see the value. Skip keys with no visible data.`,

      yugioh: `You are analyzing a Yu-Gi-Oh! TCG card. Extract ALL visible information and reply in KEY: VALUE format, one per line. Use these exact keys:

NAME: (the card name in bold at the top)
ATTRIBUTE: (DARK, LIGHT, FIRE, WATER, WIND, EARTH, DIVINE, SPELL, or TRAP)
LEVEL: (count of star icons, 1-12)
MONSTER_TYPE: (bracketed text like "[Dragon/Effect]")
ATK: (attack value number)
DEF: (defense value number)
LINK_RATING: (Link rating number, if Link monster)
LINK_ARROWS: (active arrow positions, if Link monster)
PEND_SCALE: (Pendulum scale numbers, if Pendulum monster)
PEND_EFFECT: (Pendulum effect text, if Pendulum monster)
EFFECT_TEXT: (card effect or flavor text)
PASSCODE: (8-digit number at bottom-left)
SET_ID: (set code like "ROTD-EN025")
EDITION: (1st Edition or Unlimited)
ERA: (series1_bandai, series2_early, series3_4_psct, series9_pendulum, or series10_plus)

Only include keys where you can see the value. Skip keys with no visible data.`,

      mtg: `You are analyzing a Magic: The Gathering card. Extract ALL visible information and reply in KEY: VALUE format, one per line. Use these exact keys:

NAME: (the card name at top-left)
MANA_COST: (using MTG notation like "{2}{R}{R}")
TYPE_LINE: (e.g. "Legendary Creature — Human Wizard")
RULES_TEXT: (full rules text)
POWER_TOUGHNESS: (format X/Y for creatures)
LOYALTY: (starting loyalty for planeswalkers)
RARITY: (Common, Uncommon, Rare, or Mythic Rare — based on set symbol color)
COLLECTOR: (collector number like "107/281")
SET_CODE: (3-letter set code like "MKM")
HOLOFOIL: (yes or no — silver oval stamp at bottom center)
ERA: (alpha_beta, revised_4th, modern_8th, or m15_current)

Only include keys where you can see the value. Skip keys with no visible data.`,

      onepiece: `You are analyzing a One Piece TCG card. Extract ALL visible information and reply in KEY: VALUE format, one per line. Use these exact keys:

NAME: (character/card name)
COST: (play cost number in circle)
CARD_TYPE: (CHARACTER, EVENT, STAGE, or LEADER)
POWER: (power value in thousands like 5000)
COLOR: (Red, Green, Blue, Purple, Black, or Yellow — from border color)
TRAITS: (slash-separated trait tags like "Straw Hat Crew / Supernovas")
COUNTER: (+1000 or +2000, from shield icon)
EFFECT: (card effect text)
COLLECTOR: (format like OP01-001)
RARITY: (C, UC, R, SR, SEC, L, SP, P, or TR)

Only include keys where you can see the value. Skip keys with no visible data.`,

      lorcana: `You are analyzing a Disney Lorcana card. Extract ALL visible information and reply in KEY: VALUE format, one per line. Use these exact keys:

NAME: (character name at top)
SUBTITLE: (subtitle after em-dash, e.g. "Spirit of Winter")
INK_COST: (number in hexagonal icon)
INKABLE: (yes if ring is filled gold, no if empty outline)
INK_TYPE: (Amber, Amethyst, Emerald, Ruby, Sapphire, or Steel — from border color)
CARD_TYPE: (Character, Action, Item, or Song)
CLASSIFICATION: (dot-separated traits like "Storyborn · Hero · Princess")
STRENGTH: (number in sun/starburst icon)
WILLPOWER: (number in shield icon)
LORE: (number in diamond icon)
COLLECTOR: (format XX/YYY)
RARITY: (Common, Uncommon, Rare, Super Rare, Legendary, or Enchanted)

Only include keys where you can see the value. Skip keys with no visible data.`,
    };

    // ─── Unified Structured Response Parser ─────────────────────────────
    function parseStructured(vlmText) {
      const fields = {};
      for (const line of vlmText.split('\n')) {
        const m = line.match(/^([A-Z][A-Z0-9_]+):\s*(.+)$/);
        if (m) {
          const val = m[2].trim();
          if (val && val.toLowerCase() !== 'n/a' && val !== '-') {
            fields[m[1]] = val;
          }
        }
      }
      return fields;
    }

    // ─── Per-TCG Detail Builders ─────────────────────────────────────────
    function buildPokemonDetails(fields) {
      const details = [];
      if (fields.STAGE) details.push({ label: "Stage", value: fields.STAGE });
      if (fields.HP) details.push({ label: "HP", value: fields.HP.replace(/\D/g, '') });
      if (fields.TYPE) details.push({ label: "Energy Type", value: fields.TYPE.split(/[\s,.]/)[0] });
      if (fields.ERA && fields.ERA !== "scarlet_violet") details.push({ label: "Era", value: fields.ERA.replace(/_/g, " ") });

      // Ability / Pokémon Power
      if (fields.ABILITY_NAME) {
        const isWotc = fields.ERA && ["base_wotc", "e_card"].includes(fields.ERA);
        details.push({ label: isWotc ? "Pokémon Power" : "Ability", value: fields.ABILITY_NAME });
        if (fields.ABILITY_TEXT && fields.ABILITY_TEXT.toLowerCase() !== "none") {
          details.push({ label: " Effect", value: fields.ABILITY_TEXT });
        }
      }

      // Attacks
      for (const i of [1, 2]) {
        const name = fields[`ATTACK${i}_NAME`];
        if (!name) continue;
        const label = fields.ATTACK2_NAME ? `Attack ${i}` : "Attack";
        details.push({ label, value: name });
        if (fields[`ATTACK${i}_ENERGY`]) details.push({ label: " Energy Cost", value: fields[`ATTACK${i}_ENERGY`] });
        const dmg = fields[`ATTACK${i}_DAMAGE`];
        if (dmg && dmg.toLowerCase() !== "none") details.push({ label: " Damage", value: dmg });
        const eff = fields[`ATTACK${i}_EFFECT`];
        if (eff && eff.toLowerCase() !== "none") details.push({ label: " Effect", value: eff });
      }

      if (fields.FLAVOR) details.push({ label: "Description", value: fields.FLAVOR });
      if (fields.WEAKNESS && fields.WEAKNESS.toLowerCase() !== "none") details.push({ label: "Weakness", value: fields.WEAKNESS });
      if (fields.RESISTANCE && fields.RESISTANCE.toLowerCase() !== "none") details.push({ label: "Resistance", value: fields.RESISTANCE });
      // A row only for what was read: an unread retreat cost is not a cost of 0.
      const retreat = String(fields.RETREAT || "").replace(/\D/g, "");
      if (retreat) details.push({ label: "Retreat Cost", value: `${retreat} Colorless` });
      if (fields.RARITY) details.push({ label: "Rarity", value: fields.RARITY });
      if (fields.COLLECTOR) details.push({ label: "Collector #", value: fields.COLLECTOR });
      if (fields.REGULATION) details.push({ label: "Regulation Mark", value: fields.REGULATION });
      if (fields.EDITION) details.push({ label: "Edition", value: fields.EDITION });
      return details;
    }

    function buildYugiohDetails(fields) {
      const details = [];
      if (fields.ATTRIBUTE) details.push({ label: "Attribute", value: fields.ATTRIBUTE.split(/[\s,.]/)[0] });
      if (fields.LEVEL) details.push({ label: "Level / Rank", value: fields.LEVEL });
      if (fields.MONSTER_TYPE) details.push({ label: "Monster Type", value: fields.MONSTER_TYPE });
      if (fields.ATK) details.push({ label: "ATK", value: fields.ATK.replace(/\D/g, '') });
      if (fields.DEF) details.push({ label: "DEF", value: fields.DEF.replace(/\D/g, '') });
      if (fields.LINK_RATING) details.push({ label: "LINK", value: fields.LINK_RATING });
      if (fields.LINK_ARROWS) details.push({ label: "Link Arrows", value: fields.LINK_ARROWS });
      if (fields.PEND_SCALE) details.push({ label: "Pendulum Scale", value: fields.PEND_SCALE });
      if (fields.PEND_EFFECT) details.push({ label: "Pendulum Effect", value: fields.PEND_EFFECT });
      if (fields.SET_ID) details.push({ label: "Set ID", value: fields.SET_ID });
      if (fields.EDITION) details.push({ label: "Edition", value: fields.EDITION });
      if (fields.PASSCODE) details.push({ label: "Passcode", value: fields.PASSCODE });
      if (fields.ERA && fields.ERA !== "series10_plus") details.push({ label: "Era", value: fields.ERA.replace(/_/g, " ") });
      return details;
    }

    function buildMtgDetails(fields) {
      const details = [];
      if (fields.TYPE_LINE) details.push({ label: "Card Type", value: fields.TYPE_LINE });
      if (fields.MANA_COST && fields.MANA_COST.toLowerCase() !== "none") details.push({ label: "Mana Cost", value: fields.MANA_COST });
      if (fields.POWER_TOUGHNESS) details.push({ label: "Power / Toughness", value: fields.POWER_TOUGHNESS });
      if (fields.LOYALTY) details.push({ label: "Loyalty", value: fields.LOYALTY });
      if (fields.RARITY) details.push({ label: "Rarity", value: fields.RARITY.split(/[\s,.]/)[0] });
      if (fields.HOLOFOIL) details.push({ label: "Holofoil Stamp", value: /yes/i.test(fields.HOLOFOIL) ? "Present" : "Absent" });
      if (fields.COLLECTOR) details.push({ label: "Collector #", value: fields.COLLECTOR });
      if (fields.SET_CODE) details.push({ label: "Set Code", value: fields.SET_CODE.match(/[A-Z]{3}/)?.[0] || fields.SET_CODE.trim() });
      if (fields.ERA && fields.ERA !== "m15_current") details.push({ label: "Era", value: fields.ERA.replace(/_/g, " ") });
      return details;
    }

    function buildOnepieceDetails(fields) {
      const details = [];
      if (fields.CARD_TYPE) details.push({ label: "Card Type", value: fields.CARD_TYPE.split(/[\s,.]/)[0] });
      if (fields.COST) details.push({ label: "Cost", value: fields.COST });
      if (fields.POWER) details.push({ label: "Power", value: fields.POWER });
      if (fields.COLOR) details.push({ label: "Color", value: fields.COLOR.split(/[\s,.]/)[0] });
      if (fields.TRAITS && fields.TRAITS.toLowerCase() !== "none") details.push({ label: "Traits", value: fields.TRAITS });
      if (fields.COUNTER) details.push({ label: "Counter", value: fields.COUNTER });
      if (fields.RARITY) details.push({ label: "Rarity", value: fields.RARITY });
      if (fields.COLLECTOR) details.push({ label: "Collector #", value: fields.COLLECTOR });
      return details;
    }

    function buildLorcanaDetails(fields) {
      const details = [];
      if (fields.CARD_TYPE) details.push({ label: "Card Type", value: fields.CARD_TYPE.split(/[\s,.]/)[0] });
      if (fields.INK_COST) details.push({ label: "Ink Cost", value: fields.INK_COST });
      // Unread is not "No".
      if (fields.INKABLE) details.push({ label: "Inkable", value: /yes/i.test(fields.INKABLE) ? "Yes" : "No" });
      if (fields.INK_TYPE) details.push({ label: "Ink Type", value: fields.INK_TYPE.split(/[\s,.]/)[0] });
      if (fields.CLASSIFICATION && fields.CLASSIFICATION.toLowerCase() !== "none") details.push({ label: "Classification", value: fields.CLASSIFICATION });
      if (fields.STRENGTH) details.push({ label: "Strength", value: fields.STRENGTH });
      if (fields.WILLPOWER) details.push({ label: "Willpower", value: fields.WILLPOWER });
      if (fields.LORE) details.push({ label: "Lore", value: fields.LORE });
      if (fields.RARITY) details.push({ label: "Rarity", value: fields.RARITY.split(/[\s,.]/)[0] });
      if (fields.COLLECTOR) details.push({ label: "Collector #", value: fields.COLLECTOR });
      return details;
    }

    // Fallback zones for zone verification (collector#, rarity — bottom strip)
    const FALLBACK_ZONES = {
      pokemon: { collectorNum: [0.06, 0.88, 0.20, 0.04], rarity: [0.38, 0.88, 0.06, 0.04] },
      yugioh: { passcode: [0.04, 0.88, 0.30, 0.04], setId: [0.55, 0.88, 0.40, 0.04] },
      mtg: { collectorNum: [0.06, 0.88, 0.25, 0.04], setCode: [0.72, 0.88, 0.22, 0.04] },
      onepiece: { collectorNum: [0.04, 0.88, 0.30, 0.04], rarity: [0.38, 0.88, 0.15, 0.04] },
      lorcana: { collectorNum: [0.06, 0.90, 0.25, 0.04], rarity: [0.35, 0.90, 0.15, 0.04] },
    };

    // ─── Main Analysis Pipeline ───────────────────────────────────────
    async function analyzeCard() {
      if (!frontBase64.value || isScanning.value || !modelReady.value) return;

      isScanning.value = true;
      scanError.value = "";
      notification.value.show = false;
      setStep(i18n.t("tcgScreen.stepReading", { game: TCG_REFERENCE[selectedCollection.value]?.game || "" }));

      try {
        // ─── Phase 1: Structured Full-Card Extraction (1 VLM call) ─────
        const col = selectedCollection.value;
        const extractionPrompt = EXTRACTION_PROMPTS[col];
        if (!extractionPrompt) throw screenError("tcgScreen.errorGame", { game: col });

        const structuredRes = await fetch(`${API_BASE}/vision/analyze`, {
          method: "POST",
          headers: { "Content-Type": "application/json", ...getAuthHeaders() },
          body: JSON.stringify({
            image_base64: frontBase64.value,
            prompt: extractionPrompt,
            max_tokens: 1000,
            auto_download: false,
          }),
        });
        if (!structuredRes.ok) {
          const errBody = await structuredRes.json().catch(() => ({}));
          // 409, 412 or model_missing: the vision model is listed under Download Required.
          throw responseFailure("tcgScreen.errorReading", structuredRes, errBody);
        }
        const structuredText = (await structuredRes.json()).response || "";
        const rawText = structuredText;
        console.log("[TCGAnalysis] Structured extraction response:", structuredText.substring(0, 800));

        const fields = parseStructured(structuredText);
        console.log("[TCGAnalysis] Parsed fields:", Object.keys(fields).join(", "));

        // ── Canvas ROI cropper (for zone verification) ────────────
        async function cropZone(base64Src, bbox) {
          return new Promise((resolve) => {
            const img = new Image();
            img.onload = () => {
              const canvas = document.createElement("canvas");
              const sx = Math.round(bbox[0] * img.naturalWidth);
              const sy = Math.round(bbox[1] * img.naturalHeight);
              const sw = Math.max(Math.round(bbox[2] * img.naturalWidth), 1);
              const sh = Math.max(Math.round(bbox[3] * img.naturalHeight), 1);
              const scale = sw < 200 ? Math.ceil(200 / sw) : 1;
              canvas.width = sw * scale;
              canvas.height = sh * scale;
              const ctx = canvas.getContext("2d");
              if (scale > 1) ctx.imageSmoothingQuality = "high";
              ctx.drawImage(img, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
              resolve(canvas.toDataURL("image/jpeg", 0.95));
            };
            img.onerror = () => resolve(null);
            img.src = base64Src;
          });
        }

        // ── VLM a single cropped zone ──────────
        async function vlmZone(base64Src, bbox, prompt, maxTok = 60) {
          const cropped = await cropZone(base64Src, bbox);
          if (!cropped) return "";
          try {
            const res = await fetch(`${API_BASE}/vision/analyze`, {
              method: "POST",
              headers: { "Content-Type": "application/json", ...getAuthHeaders() },
              body: JSON.stringify({ image_base64: cropped, prompt, max_tokens: maxTok, auto_download: false }),
            });
            if (res.ok) return ((await res.json()).response || "").trim();
          } catch (e) { console.warn("[TCGAnalysis] Zone VLM failed:", e); }
          return "";
        }

        // ─── Phase 2: Zone Verification (collector# + rarity) ────────
        // Only runs for fields the full-card pass typically misses (tiny bottom-strip text).
        const zones = FALLBACK_ZONES[col] || {};
        const src = frontBase64.value;

        // Verify collector number if Phase 1 missed it
        const collectorKey = col === "yugioh" ? "PASSCODE" : "COLLECTOR";
        if (!fields[collectorKey] && zones.collectorNum) {
          setStep(i18n.t("tcgScreen.stepNumber"));
          const collPrompt = col === "yugioh"
            ? "What 8-digit number is printed here? Reply with ONLY the 8 digits, nothing else."
            : col === "onepiece"
              ? "What is the collector number? Format: OPXX-XXX (e.g. OP01-001). Reply with ONLY the code, nothing else."
              : "What is the collector number shown? Format: XXX/YYY. Reply with ONLY the number, nothing else.";
          const collText = await vlmZone(src, zones.collectorNum, collPrompt, 15);
          if (collText) {
            if (col === "yugioh") {
              const m = collText.match(/(\d{8})/);
              if (m) fields.PASSCODE = m[1];
            } else if (col === "onepiece") {
              const m = collText.match(/(OP\d{2}-\d{3})/i);
              if (m) fields.COLLECTOR = m[1];
            } else {
              const m = collText.match(/(\d{1,3}\s*\/\s*\d{1,3})/);
              if (m) fields.COLLECTOR = m[0].replace(/\s/g, "");
            }
          }
        }
        // Verify set ID for Yu-Gi-Oh! if missed
        if (col === "yugioh" && !fields.SET_ID && zones.setId) {
          const setIdText = await vlmZone(src, zones.setId, "What is the set ID code printed here? Format like 'ROTD-EN025'. Reply with ONLY the code, nothing else.", 20);
          const m = setIdText?.match(/([A-Z0-9]{2,5}-[A-Z]{2}\d{2,4})/i);
          if (m) fields.SET_ID = m[0];
        }

        // Verify rarity if Phase 1 missed it
        if (!fields.RARITY && zones.rarity) {
          setStep(i18n.t("tcgScreen.stepRarity"));
          const rarityPrompt = col === "pokemon"
            ? "What rarity symbol is shown? Reply with ONE of: Common, Uncommon, Rare, Double Rare, Ultra Rare, Illustration Rare, Special Art Rare, Hyper Rare, Crown Rare. Reply with ONLY the rarity name."
            : col === "onepiece"
              ? "What rarity letter code is shown? Reply with ONLY one of: C, UC, R, SR, SEC, L, SP, P, TR."
              : col === "lorcana"
                ? "What color is the small gem icon? Reply: Common, Uncommon, Rare, Super Rare, Legendary, or Enchanted."
                : "What is the rarity? Reply with ONLY the rarity name.";
          const rarityText = await vlmZone(src, zones.rarity, rarityPrompt, 20);
          if (rarityText && !/^none$/i.test(rarityText.trim())) {
            fields.RARITY = rarityText.replace(/[()●◆★]/g, "").trim();
          }
        }

        console.log("[TCGAnalysis] After zone verification:", Object.keys(fields).join(", "));

        // ─── Build details from parsed fields ─────────────────────────
        let cardName = "";
        let cardGame = TCG_REFERENCE[col]?.game || "";
        let cardSet = "";
        let cardRarity = fields.RARITY || "";
        let cardEra = fields.ERA || "";
        let details = [];

        if (col === "pokemon") {
          cardName = fields.NAME || "";
          details = buildPokemonDetails(fields);
        } else if (col === "yugioh") {
          cardName = fields.NAME || "";
          details = buildYugiohDetails(fields);
        } else if (col === "mtg") {
          cardName = fields.NAME || "";
          details = buildMtgDetails(fields);
        } else if (col === "onepiece") {
          cardName = fields.NAME || "";
          details = buildOnepieceDetails(fields);
        } else if (col === "lorcana") {
          cardName = fields.SUBTITLE
            ? `${(fields.NAME || "").trim()} — ${fields.SUBTITLE.trim()}`
            : (fields.NAME || "").trim();
          details = buildLorcanaDetails(fields);
        }

        // Final card name fallback
        if (!cardName) {
          cardName = UNREAD_NAME;
        }

        console.log("[TCGAnalysis] Extracted — Name:", cardName, "| Details:", details.length, "fields");

        // Step 3: PGT Condition grading
        setStep(i18n.t("tcgScreen.stepCondition"));
        const sideGradePrompt = `Grade this trading card's physical condition. Use a scale from 100 (poor) to 1000 (pristine). A new card from a sealed pack is typically 850 to 950.

Reply ONLY with these 4 lines, nothing else:
Centering: 850
Corners: 900
Surface: 875
Edges: 860

Replace the example numbers with your actual scores based on what you see. Check: border alignment (centering), corner sharpness vs wear (corners), scratches or print defects (surface), edge whitening or chips (edges).`;

        let frontGradeText = "";
        const frontGradeRes = await fetch(`${API_BASE}/vision/analyze`, {
          method: "POST",
          headers: { "Content-Type": "application/json", ...getAuthHeaders() },
          body: JSON.stringify({
            image_base64: frontBase64.value,
            prompt: sideGradePrompt,
            max_tokens: 200,
            auto_download: false,
          }),
        });
        if (frontGradeRes.ok) {
          frontGradeText = (await frontGradeRes.json()).response || "";
        }

        const grading = parseGrading(frontGradeText);

        // Build result
        scannedCard.value = {
          name: cardName,
          game: cardGame,
          set: cardSet,
          rarity: cardRarity,
          era: cardEra,
          rawText,
          analysis: details.map(d => `${d.label}: ${d.value}`).join("\n"),
          details,
          grading,
          pricing: { loading: true },
        };

        // Step 4: price references. The outside service is asked only when the person turned the lookup on,
        // and the step is named on screen before the request leaves.
        const collNum = details.find(d => d.label === "Collector #")?.value || "";
        let pricing;
        if (!isPokemonGame(cardGame)) pricing = priceAbsent("unsupported");
        else if (!priceLookup.value) pricing = priceAbsent("off");
        else if (cardName === UNREAD_NAME) pricing = priceAbsent("unnamed");
        else {
          setStep(i18n.t("tcgScreen.stepPrices"));
          pricing = (await fetchPricing(cardName, cardGame, cardRarity, collNum)) || priceAbsent("notFound");
        }
        scannedCard.value = {
          ...scannedCard.value,
          set: scannedCard.value.set || pricing.set || "",
          rarity: scannedCard.value.rarity || pricing.rarity || "",
          pricing,
        };

        // Save to history
        const thumbnail = createThumbnail();
        scanHistory.value.unshift({
          name: cardName,
          grade: grading ? grading.grade : null,
          rawText,
          analysis: scannedCard.value.analysis,
          details,
          grading,
          pricing: scannedCard.value.pricing,
          game: cardGame,
          set: cardSet,
          rarity: cardRarity,
          era: cardEra,
          thumbnail,
          fullImage: frontPreview.value,
          frontBase64: frontBase64.value,
          date: new Date().toLocaleDateString(),
        });
        if (scanHistory.value.length > 20) scanHistory.value.pop();
        saveHistory();

        showNotification(i18n.t("tcgScreen.noticeRead"), "success");
        emit("card-scanned", { ...scannedCard.value, image: frontPreview.value, assessedAt: new Date().toISOString() });
      } catch (e) {
        console.error("[TCGAnalysis] Analysis failed:", e);
        scannedCard.value = null;
        // What failed is said in the language of the screen; the service's own words wait in a tooltip.
        const unreachable = e?.name === "TypeError" && /fetch|network|load/i.test(e.message || "");
        scanError.value = unreachable ? i18n.t("tcgScreen.errorUnreachable") : failureText(e, "tcgScreen.errorReading");
        scanErrorDetail.value = failureDetail(e);
      } finally {
        isScanning.value = false;
        setStep("");
      }
    }

    function createThumbnail() {
      if (!processingCanvas.value || !frontPreview.value)
        return frontPreview.value;
      const canvas = processingCanvas.value;
      const img = new Image();
      img.src = frontPreview.value;
      const maxSize = 120;
      const w = img.naturalWidth || 120;
      const h = img.naturalHeight || 160;
      const ratio = Math.min(maxSize / w, maxSize / h);
      canvas.width = w * ratio;
      canvas.height = h * ratio;
      canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL("image/jpeg", 0.6);
    }

    // ─── Mint ───────────────────────────────────────────────────────────
    function mintCard() {
      if (!scannedCard.value) return;
      const c = scannedCard.value;
      const g = c.grading;
      mintInferenceId.value = uuid();
      mintPrompt.value = i18n.t("tcgScreen.mintPrompt", { card: c.game ? `${shownName(c.name)} (${c.game})` : shownName(c.name) });

      // Build comprehensive metadata for the NFT
      const metadata = {
        cardName: c.name,
        cardGame: c.game,
        set: c.set,
        rarity: c.rarity,
        analysis: c.analysis,
        rawOcrText: c.rawText,
        details: c.details,
      };
      if (g) {
        metadata.grading = {
          grade: g.grade,
          score: g.score,
          subGrades: g.subGrades,
          estimate: true,
        };
      }
      if (c.pricing?.variants) {
        metadata.pricing = {
          variants: c.pricing.variants,
          source: "pokemontcg.io",
          checkedAt: c.pricing.checkedAt || null,
        };
      }

      mintGeneration.value = {
        type: "tcg-analysis",
        metadata,
      };

      showMintModal.value = true;
    }

    function onMinted(result) {
      showMintModal.value = false;
      showNotification(i18n.t("tcgScreen.noticeMinted"), "success");
    }

    // ─── Actions ──────────────────────────────────────────────────────
    function rescan() {
      scannedCard.value = null;
      scanError.value = "";
      analyzeCard();
    }
    function reset() {
      frontPreview.value = null;
      frontBase64.value = null;
      scannedCard.value = null;
      scanError.value = "";
      stopCamera();
    }

    // A price asked for after the reading: the same request, made on the person's click.
    async function lookUpPrices() {
      const card = scannedCard.value;
      if (!card || !canLookUp.value) return;
      scannedCard.value = { ...card, pricing: { loading: true } };
      const collNum = (card.details || []).find(d => d.label === "Collector #")?.value || "";
      const pricing = (await fetchPricing(card.name, card.game, card.rarity, collNum)) || priceAbsent("notFound");
      if (scannedCard.value?.rawText !== card.rawText) return; // another card was opened meanwhile
      scannedCard.value = {
        ...scannedCard.value,
        set: card.set || pricing.set || "",
        rarity: card.rarity || pricing.rarity || "",
        pricing,
      };
      const entry = scanHistory.value.find(e => e.rawText === card.rawText && e.name === card.name);
      if (entry) { entry.pricing = pricing; saveHistory(); }
      // The task's saved result is replaced by one that holds the dated price.
      if (pricing.variants) emit("card-scanned", { ...scannedCard.value, image: frontPreview.value, assessedAt: new Date().toISOString() });
    }

    function loadFromHistory(entry) {
      frontPreview.value = entry.fullImage || entry.thumbnail;
      frontBase64.value =
        entry.frontBase64 || entry.fullImage || entry.thumbnail;
      scanError.value = "";
      scannedCard.value = {
        name: entry.name,
        game: entry.game,
        set: entry.set,
        rarity: entry.rarity,
        rawText: entry.rawText,
        analysis: entry.analysis,
        details: entry.details || [],
        grading: entry.grading,
        pricing: entry.pricing,
      };
    }

    function removeHistory(idx) {
      scanHistory.value.splice(idx, 1);
      saveHistory();
    }

    async function copyResults() {
      if (!scannedCard.value) return;
      const c = scannedCard.value;
      const g = c.grading;
      const row = (key, value) => `${i18n.t(key)}: ${value}`;
      const lines = [
        row("tcgScreen.copyCard", shownName(c.name)),
        c.game ? row("tcgScreen.game", c.game) : "",
        c.set ? row("tcgScreen.copySet", c.set) : "",
        c.rarity ? row("tcgScreen.dRarity", c.rarity) : "",
        i18n.t("tcgScreen.printingNote"),
      ];
      if (g) {
        lines.push(
          "",
          row("tcgScreen.condition", `${i18n.t("tcgScreen.markEstimate", { grade: gradeFigure(g.grade) })} (${i18n.t("tcgScreen.bandScore", { score: g.score })})`),
          i18n.t("tcgScreen.conditionBasis"),
        );
        g.subGrades.forEach((s) => lines.push(` ${subLabel(s.name)}: ${s.score}`));
      }
      lines.push("", `${i18n.t("tcgScreen.prices")}:`);
      if (c.pricing?.variants) {
        c.pricing.variants.forEach((v) => lines.push(` ${finishLabel(v.type)}: ${money(v.market)}`));
        lines.push(` ${priceSourceLine.value}`, ` ${i18n.t("tcgScreen.priceBasis")}`);
      } else {
        lines.push(` ${[i18n.t("tcgScreen.priceNone"), priceReason.value].filter(Boolean).join(" ")}`);
      }
      if (c.analysis) lines.push("", `${i18n.t("tcgScreen.identification")}:`, c.analysis);
      lines.push("", `${i18n.t("tcgScreen.raw")}:`, c.rawText);
      try {
        await navigator.clipboard.writeText(
          lines.filter((l) => l !== undefined).join("\n"),
        );
        showNotification(i18n.t("tcgScreen.noticeCopied"), "success");
      } catch (e) {
        /* */
      }
    }

    // ─── Persistence ──────────────────────────────────────────────────
    const STORE_KEY = "tcg-analysis-history";
    // Through the app's settings store: the readings and the price choice are kept on this device between sessions.
    async function loadHistory() {
      try {
        const store = window.electronAPI?.store;
        const stored = await store?.get?.(STORE_KEY);
        if (Array.isArray(stored)) scanHistory.value = stored;
        priceLookup.value = (await store?.get?.(PRICE_CHOICE_KEY)) === true;
      } catch (e) {
        /* */
      }
    }
    async function saveHistory() {
      try {
        // The full photos stay in memory for this session; the saved reading keeps its thumbnail, which reopening falls back to.
        const kept = scanHistory.value.map(({ fullImage, frontBase64, ...entry }) => entry);
        await window.electronAPI?.store?.set?.(STORE_KEY, JSON.parse(JSON.stringify(kept)));
      } catch (e) {
        /* */
      }
    }

    // ─── What the screen says ─────────────────────────────────────────
    function shownName(name) { return !name || name === UNREAD_NAME ? i18n.t("tcgScreen.nameUnread") : name; }
    function detailLabel(label) { const key = DETAIL_KEYS[String(label).trim()]; return key ? i18n.t(key) : String(label).trim(); }
    function detailValue(value) {
      if (VALUE_KEYS[value]) return i18n.t(VALUE_KEYS[value]);
      // "2 Colorless" is stored in English with the reading; the energy is named in the screen's language.
      const colorless = String(value || "").match(/^(\d+) Colorless$/);
      return colorless ? i18n.t("tcgScreen.vColorless", { n: colorless[1] }) : value;
    }
    function subLabel(name) { return SUB_KEYS[name] ? i18n.t(SUB_KEYS[name]) : name; }
    function finishLabel(type) { return FINISH_KEYS[type] ? i18n.t(FINISH_KEYS[type]) : type; }
    function money(value) {
      if (typeof value !== "number") return "—";
      return new Intl.NumberFormat(i18n.state.locale, { style: "currency", currency: "USD" }).format(value);
    }
    function rangeText(variant) {
      if (typeof variant.low !== "number" || typeof variant.high !== "number") return "";
      return i18n.t("tcgScreen.priceRange", { low: money(variant.low), high: money(variant.high) });
    }
    function whenText(iso) {
      const at = iso ? new Date(iso) : null;
      if (!at || Number.isNaN(at.getTime())) return "";
      return new Intl.DateTimeFormat(i18n.state.locale, { dateStyle: "medium", timeStyle: "short" }).format(at);
    }
    const stage = computed(() => {
      if (modelLoading.value) return "models";
      if (isScanning.value) return "reading";
      if (scannedCard.value) return "read";
      if (scanError.value) return "failed";
      if (!modelReady.value) return "blocked";
      return cameraActive.value ? "camera" : "empty";
    });
    const stateLabel = computed(() => i18n.t({
      models: "tcgScreen.stateModels", reading: "tcgScreen.stateReading", read: "tcgScreen.stateRead",
      failed: "tcgScreen.stateFailed", blocked: "tcgScreen.stateBlocked", camera: "tcgScreen.stateCamera", empty: "tcgScreen.stateEmpty",
    }[stage.value]));
    const nowText = computed(() => {
      if (stage.value === "reading") return scanStatus.value || i18n.t("tcgScreen.stateReading");
      if (stage.value === "failed") return i18n.t("tcgScreen.nowFailed", { reason: scanError.value });
      if (stage.value === "blocked") return i18n.t(props.downloadsManaged ? "tcgScreen.nowBlockedManaged" : "tcgScreen.nowBlocked");
      return i18n.t({ models: "tcgScreen.nowModels", read: "tcgScreen.nowRead", camera: "tcgScreen.nowCamera", empty: "tcgScreen.nowEmpty" }[stage.value]);
    });
    const cardName = computed(() => shownName(scannedCard.value?.name));
    const identityLine = computed(() => [scannedCard.value?.game, scannedCard.value?.set, scannedCard.value?.rarity].filter(Boolean).join(" · "));
    const priceSourceAvailable = computed(() => selectedCollection.value === "pokemon");
    const priceSourceLine = computed(() => {
      const pricing = scannedCard.value?.pricing;
      if (!pricing?.variants) return "";
      const time = whenText(pricing.checkedAt);
      return time
        ? i18n.t("tcgScreen.priceSource", { source: pricing.source || PRICE_SOURCE, time })
        : i18n.t("tcgScreen.priceSourceUndated", { source: pricing.source || PRICE_SOURCE });
    });
    const priceReason = computed(() => {
      const pricing = scannedCard.value?.pricing;
      if (!pricing) return "";
      return PRICE_REASONS[pricing.status] ? i18n.t(PRICE_REASONS[pricing.status]) : (pricing.error || "");
    });
    const priceVariants = computed(() => scannedCard.value?.pricing?.variants || []);
    const pricingBusy = computed(() => !!scannedCard.value?.pricing?.loading);
    // The printings the source matched, shown as found: none is chosen for the person.
    const priceCandidates = computed(() => (scannedCard.value?.pricing?.candidates || [])
      .map((c, idx) => ({ key: `${c.id || ""}-${idx}`, set: c.set || c.name || "", code: c.id || "" }))
      .filter(c => c.set || c.code));
    // Minting publishes onchain: offered only with a reading on screen and a wallet connected; the form asks again.
    const walletConnected = computed(() => !!web3Service?.state?.isConnected);
    const canMint = computed(() => !!scannedCard.value && walletConnected.value);
    const canLookUp = computed(() => {
      const card = scannedCard.value;
      return !!card && isPokemonGame(card.game) && card.name && card.name !== UNREAD_NAME
        && ["off", "unreachable"].includes(card.pricing?.status);
    });
    // Where the reading stands against what the person needs to know: each part, and what is not checked.
    const marks = computed(() => {
      const card = scannedCard.value;
      if (!card) return [];
      const named = !!card.name && card.name !== UNREAD_NAME;
      const pricing = card.pricing;
      const priced = !!pricing?.variants?.length;
      return [
        { key: "name", on: named, label: i18n.t("tcgScreen.markName"), value: i18n.t(named ? "tcgScreen.markRead" : "tcgScreen.markUnread"), tip: i18n.t("tcgScreen.markNameTip") },
        { key: "printing", on: false, label: i18n.t("tcgScreen.markPrinting"), value: i18n.t("tcgScreen.markUnconfirmed"), tip: i18n.t("tcgScreen.markPrintingTip") },
        { key: "condition", on: !!card.grading, label: i18n.t("tcgScreen.markCondition"), value: card.grading ? i18n.t("tcgScreen.markEstimate", { grade: gradeFigure(card.grading.grade) }) : i18n.t("tcgScreen.markNoEstimate"), tip: i18n.t("tcgScreen.bandTip") },
        { key: "price", on: priced, label: i18n.t("tcgScreen.markPrice"), value: i18n.t(priced ? (pricing.checkedAt ? "tcgScreen.markPriceDated" : "tcgScreen.markPriceUndated") : pricing?.loading ? "tcgScreen.stepPrices" : pricing?.status === "off" ? "tcgScreen.markPriceOff" : "tcgScreen.markPriceNone"), tip: i18n.t("tcgScreen.markPriceTip") },
      ];
    });
    // A long collection opens on its most recent readings; the rest is one click away.
    const HISTORY_SHOWN = 6;
    const historyAll = ref(false);
    const shownHistory = computed(() => (historyAll.value ? scanHistory.value : scanHistory.value.slice(0, HISTORY_SHOWN)));
    // The fields that tell one printing from another, kept in view; the card's game text follows on request.
    const IDENTITY_LABELS = ["Rarity", "Collector #", "Edition", "Regulation Mark", "Set ID", "Set Code", "Passcode", "Holofoil Stamp", "Era"];
    const isIdentity = (detail) => IDENTITY_LABELS.includes(String(detail?.label || "").trim());
    const identityDetails = computed(() => (scannedCard.value?.details || []).filter(isIdentity));
    const cardTextDetails = computed(() => (scannedCard.value?.details || []).filter((d) => !isIdentity(d)));
    function historyMeta(entry) {
      const grade = gradeText(entry.grade);
      return [entry.date, grade ? i18n.t("tcgScreen.markEstimate", { grade }) : ""].filter(Boolean).join(" · ");
    }
    function noticeIcon(type) { return type === "success" ? "check_circle" : type === "danger" ? "error" : "info"; }

    onMounted(() => {
      loadHistory();
    });
    onUnmounted(() => {
      stopCamera();
      if (notifTimer) clearTimeout(notifTimer);
    });

    return {
      processingCanvas,
      cameraVideo,
      selectedMode,
      selectedCollection,
      selectedCollectionLabel,
      inputModes,
      collections,
      frontPreview,
      frontBase64,
      isScanning,
      scanStatus,
      modelLoading,
      modelReady,
      cameraActive,
      scannedCard,
      scanHistory,
      notification,
      formattedAnalysis,
      gradeColorClass,
      subGradeColorClass,
      selectImageFile,
      clearImage,
      startCamera,
      stopCamera,
      captureFromCamera,
      analyzeCard,
      rescan,
      reset,
      mintCard,
      onMinted,
      showMintModal,
      mintInferenceId,
      mintPrompt,
      mintGeneration,
      loadFromHistory,
      removeHistory,
      copyResults,
      showNotification,
      downloadProgress,
      downloadStatus,
      ensureModelLoaded,
      scanError, scanErrorDetail, downloadDetail, gradeFigure, priceLookup, setPriceLookup, priceSourceAvailable, pickFile, openCamera, lookUpPrices, canLookUp,
      stage, stateLabel, nowText, marks, cardName, identityLine, shownName,
      detailLabel, detailValue, subLabel, finishLabel, money, rangeText,
      priceSourceLine, priceReason, priceCandidates, historyMeta, noticeIcon,
      priceVariants, pricingBusy, walletConnected, canMint,
      HISTORY_SHOWN, historyAll, shownHistory, identityDetails, cardTextDetails,
    };
  },
};
</script>

<style scoped>
/* One page: a head that says where the reading stands, then unframed sections under hairlines.
   Sections sit 32px apart, 48px on wide views; a title sits with its content. Sizes, spacing and weights come
   from the roles in tokens.css. */
.tcg, .tcg * { box-sizing: border-box; }
.tcg { container-type: inline-size; min-width: 0; color: var(--bz-fg); text-align: start; font-size: var(--bz-type-body); line-height: var(--bz-leading-body); }
.tcg :where(p, h3, dl, dt, dd, ul, figure, pre) { margin: 0; padding: 0; }
.tcg :where(ul) { list-style: none; }
.tcg .material-symbols-outlined { font-size: var(--bz-type-20); flex: none; }
.tcg .bz-btn { width: auto; flex: none; }
.tcg :is(.bz-btn, .tcg-tool, .tcg-switch, .tcg-open, a, summary, [tabindex="0"]):focus-visible { outline: 2px solid var(--bz-accent); outline-offset: 2px; border-radius: var(--bz-r-sm); }
.tcg-page { display: grid; gap: var(--bz-space-6); min-width: 0; }

/* Head: the photo, and beside it where the reading stands. */
.tcg-head { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--bz-space-5) var(--bz-space-6); align-items: start; min-width: 0; }
.tcg-head.has-photo { grid-template-columns: 168px minmax(0, 1fr); }
.tcg-slab { aspect-ratio: 5 / 7; overflow: hidden; border: 1px solid var(--bz-border); border-radius: var(--bz-r); background: var(--bz-panel); }
.tcg-slab img { display: block; width: 100%; height: 100%; object-fit: contain; animation: tcg-in var(--bz-dur-slow) var(--bz-ease-out) both; }

.tcg-status { display: grid; gap: var(--bz-space-5); align-content: start; min-width: 0; }
.tcg-status__top { display: flex; flex-wrap: wrap; gap: var(--bz-space-4) var(--bz-space-5); align-items: flex-start; justify-content: space-between; min-width: 0; }
.tcg-status__text { display: grid; gap: var(--bz-space-2); min-width: 0; flex: 1 1 300px; }
.tcg-state { display: inline-flex; align-items: center; gap: var(--bz-space-2); --tcg-tone: var(--bz-fg-low); }
.tcg-state strong { font-size: var(--bz-type-section-title); line-height: var(--bz-leading-section-title); font-weight: var(--bz-weight-strong); overflow-wrap: anywhere; }
.tcg-state.is-read { --tcg-tone: var(--bz-success); }
.tcg-state.is-reading, .tcg-state.is-models, .tcg-state.is-camera { --tcg-tone: var(--bz-accent); }
.tcg-state.is-failed { --tcg-tone: var(--bz-danger); }
.tcg-state.is-blocked { --tcg-tone: var(--bz-warning); }
.tcg-state__dot { flex: none; width: var(--bz-space-2); height: var(--bz-space-2); border-radius: 50%; background: var(--tcg-tone); }
.tcg-state.is-empty .tcg-state__dot { background: none; border: 1px solid var(--tcg-tone); }
.tcg-now { display: flex; gap: var(--bz-space-2); align-items: flex-start; max-width: var(--bz-measure); color: var(--bz-fg-mid); font-size: var(--bz-type-reading); line-height: var(--bz-leading-reading); overflow-wrap: anywhere; min-width: 0; }
.tcg-now .material-symbols-outlined { color: var(--bz-accent); }
.tcg-actions { display: flex; flex-wrap: wrap; gap: var(--bz-space-2); align-items: center; }

/* The parts of the outcome, side by side under one hairline. */
.tcg-marks { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: var(--bz-space-4) 0; }
.tcg-mark { display: grid; gap: var(--bz-space-1); align-content: start; min-width: 0; padding: 0 var(--bz-space-4); border-left: 1px solid var(--bz-border); }
.tcg-mark:first-child { padding-left: 0; border-left: 0; }
.tcg-mark dt { display: flex; gap: var(--bz-space-1); align-items: center; color: var(--bz-fg-mid); font-size: var(--bz-type-meta); line-height: var(--bz-leading-meta); }
.tcg-mark dt .material-symbols-outlined { font-size: var(--bz-type-16); color: var(--bz-fg-low); }
.tcg-mark dd { color: var(--bz-fg-mid); font-size: var(--bz-type-label); line-height: var(--bz-leading-label); overflow-wrap: anywhere; }
.tcg-mark.is-on dt .material-symbols-outlined { color: var(--bz-success); }
.tcg-mark.is-on dd { color: var(--bz-fg); font-weight: var(--bz-weight-strong); }

/* What just happened, said once under the state. */
.tcg-notice { display: flex; gap: var(--bz-space-3); align-items: flex-start; max-width: var(--bz-measure); padding: var(--bz-space-2) var(--bz-space-4); border-left: 2px solid var(--tcg-tone, var(--bz-info)); border-radius: 0 var(--bz-r-sm) var(--bz-r-sm) 0; background: var(--tcg-tint, var(--bz-info-soft)); color: var(--bz-fg); overflow-wrap: anywhere; }
.tcg-notice .material-symbols-outlined { color: var(--tcg-tone, var(--bz-info)); }
.tcg-notice.is-success { --tcg-tone: var(--bz-success); --tcg-tint: var(--bz-success-soft); }
.tcg-notice.is-danger { --tcg-tone: var(--bz-danger); --tcg-tint: var(--bz-danger-soft); }

/* Sections: a title under its own hairline, close to what it heads. */
.tcg-split { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--bz-space-6); min-width: 0; align-items: start; }
.tcg-reading { animation: tcg-in var(--bz-dur-base) var(--bz-ease-out) both; }
.tcg-column { display: grid; gap: var(--bz-space-6); align-content: start; min-width: 0; }
/* A title stands 12px over its body; the items of a body stand 16px apart. */
.tcg-section { display: grid; gap: var(--bz-space-3); align-content: start; min-width: 0; }
.tcg-section__body { display: grid; gap: var(--bz-space-4); align-content: start; min-width: 0; }
.tcg-section h3 { display: flex; gap: var(--bz-space-2); align-items: baseline; font-family: var(--bz-font-body); font-size: var(--bz-type-item-title); line-height: var(--bz-leading-item-title); font-weight: var(--bz-weight-strong); color: var(--bz-fg); }
.tcg-section h3 .bz-metric { font-size: var(--bz-type-metric-dense); line-height: var(--bz-leading-metric); color: var(--bz-fg-mid); }
.tcg-help { max-width: var(--bz-measure); color: var(--bz-fg-mid); font-size: var(--bz-type-label); line-height: var(--bz-leading-body); overflow-wrap: anywhere; }
.tcg-help a { color: var(--bz-fg); text-decoration: underline; text-underline-offset: 3px; }
.tcg-help--net { display: flex; gap: var(--bz-space-2); align-items: flex-start; }
.tcg-help--net .material-symbols-outlined { font-size: var(--bz-type-16); line-height: var(--bz-leading-body); color: var(--bz-fg-low); }
.tcg-meta { display: grid; gap: var(--bz-space-1); }
.tcg-row { display: flex; flex-wrap: wrap; gap: var(--bz-space-2); }

/* Models fetched from this screen */
.tcg-download p { display: flex; gap: var(--bz-space-3); align-items: baseline; justify-content: space-between; color: var(--bz-fg-mid); overflow-wrap: anywhere; }
.tcg-download .bz-metric { font-size: var(--bz-type-metric-dense); line-height: var(--bz-leading-metric); color: var(--bz-fg); }

/* A choice among a few: the real radio keeps the keyboard, its label is what is seen. */
.tcg-choices { display: flex; flex-wrap: wrap; gap: var(--bz-space-2); }
.tcg-choices input { position: absolute; opacity: 0; width: 1px; height: 1px; pointer-events: none; }
.tcg-choices label { display: inline-flex; align-items: center; min-height: 36px; padding: var(--bz-space-1) var(--bz-space-3); border: 1px solid var(--bz-border-strong); border-radius: var(--bz-r-sm); color: var(--bz-fg-mid); font-size: var(--bz-type-label); line-height: var(--bz-leading-label); cursor: pointer; transition: background var(--bz-dur-fast) var(--bz-ease), border-color var(--bz-dur-fast) var(--bz-ease), color var(--bz-dur-fast) var(--bz-ease); }
.tcg-choices label:hover { color: var(--bz-fg); border-color: var(--bz-fg-low); }
.tcg-choices input:checked + label { background: var(--bz-control-selected-bg); border-color: var(--bz-control-selected-border); color: var(--bz-control-selected-fg); font-weight: var(--bz-weight-strong); }
.tcg-choices input:focus-visible + label { outline: 2px solid var(--bz-accent); outline-offset: 2px; }

/* Switch */
.tcg-switch { display: inline-flex; gap: var(--bz-space-3); align-items: center; justify-self: start; padding: 0; background: none; border: 0; color: var(--bz-fg); font: inherit; text-align: start; cursor: pointer; }
.tcg-switch__track { flex: none; width: 36px; height: 20px; padding: 2px; border-radius: var(--bz-r-pill); background: var(--bz-border-strong); transition: background var(--bz-dur-fast) var(--bz-ease); }
.tcg-switch__track span { display: block; width: 16px; height: 16px; border-radius: 50%; background: var(--bz-fg); transition: transform var(--bz-dur-fast) var(--bz-ease-out); }
.tcg-switch[aria-checked="true"] .tcg-switch__track { background: var(--bz-accent); }
.tcg-switch[aria-checked="true"] .tcg-switch__track span { transform: translateX(16px); background: var(--bz-on-accent); }

/* Camera */
.tcg-camera video { display: block; width: 100%; max-width: 640px; aspect-ratio: 16 / 9; border: 1px solid var(--bz-border); border-radius: var(--bz-r); background: var(--bz-panel); object-fit: contain; }

/* Identification */
.tcg-identity { display: grid; gap: var(--bz-space-1); min-width: 0; }
.tcg-identity strong { font-size: var(--bz-type-section-title); line-height: var(--bz-leading-section-title); font-weight: var(--bz-weight-strong); overflow-wrap: anywhere; }
.tcg-identity span { color: var(--bz-fg-mid); overflow-wrap: anywhere; }

/* Rows under hairlines. */
.tcg-list { display: grid; min-width: 0; }
.tcg-identity + .tcg-list, .tcg-band + .tcg-list, .tcg-candidates .tcg-list { border-top: 1px solid var(--bz-border); }
.tcg-line { display: grid; gap: var(--bz-space-1) var(--bz-space-4); align-items: center; min-width: 0; padding: var(--bz-space-3) 0; border-bottom: 1px solid var(--bz-border); }
.tcg-line--detail { grid-template-columns: minmax(96px, 168px) minmax(0, 1fr); align-items: baseline; padding: var(--bz-space-2) 0; }
.tcg-line--detail dt { color: var(--bz-fg-mid); font-size: var(--bz-type-label); line-height: var(--bz-leading-label); overflow-wrap: anywhere; }
.tcg-line--detail dd { overflow-wrap: anywhere; }
.tcg-line--detail.is-sub dt { padding-left: var(--bz-space-4); }
.tcg-line--score { grid-template-columns: minmax(88px, 136px) minmax(0, 1fr) var(--bz-space-7); padding: var(--bz-space-2) 0; }
.tcg-line--score > span:first-child { color: var(--bz-fg-mid); font-size: var(--bz-type-label); line-height: var(--bz-leading-label); overflow-wrap: anywhere; }
.tcg-line--score .bz-metric { justify-self: end; font-size: var(--bz-type-metric-dense); line-height: var(--bz-leading-metric); }
.tcg-track { height: var(--bz-space-1); border-radius: var(--bz-r-sm); background: var(--bz-border); overflow: hidden; }
.tcg-track span { display: block; height: 100%; background: var(--bz-accent); transition: width var(--bz-dur-slow) var(--bz-ease-out); }
.tcg-line--price { grid-template-columns: minmax(0, 1fr) auto; }
.tcg-line--price .bz-metric { font-size: var(--bz-type-metric); line-height: var(--bz-leading-metric); white-space: nowrap; }
.tcg-line--candidate { grid-template-columns: minmax(0, 1fr) auto; align-items: baseline; padding: var(--bz-space-2) 0; }
.tcg-line--candidate strong { font-weight: var(--bz-weight-strong); overflow-wrap: anywhere; }
.tcg-line--candidate small { color: var(--bz-fg-mid); font-family: var(--bz-font-mono); font-size: var(--bz-type-meta); line-height: var(--bz-leading-meta); }
.tcg-line__who { display: grid; min-width: 0; }
.tcg-line__who strong { font-weight: var(--bz-weight-strong); overflow-wrap: anywhere; }
.tcg-line__who small { font-size: var(--bz-type-meta); line-height: var(--bz-leading-meta); color: var(--bz-fg-mid); overflow-wrap: anywhere; }

/* The estimate: one figure, its band, then how it was reached. */
.tcg-band { display: flex; gap: var(--bz-space-4); align-items: center; min-width: 0; }
.tcg-band .bz-metric { font-size: var(--bz-type-metric); line-height: var(--bz-leading-metric); }
.tcg-band span { display: grid; min-width: 0; }
.tcg-band strong { font-size: var(--bz-type-item-title); line-height: var(--bz-leading-item-title); font-weight: var(--bz-weight-strong); overflow-wrap: anywhere; }
.tcg-band small { font-size: var(--bz-type-label); line-height: var(--bz-leading-label); color: var(--bz-fg-mid); }

/* No price, and why */
.tcg-none { display: grid; gap: var(--bz-space-1); max-width: var(--bz-measure); }
.tcg-none strong { font-size: var(--bz-type-item-title); line-height: var(--bz-leading-item-title); font-weight: var(--bz-weight-strong); }
.tcg-none span { color: var(--bz-fg-mid); overflow-wrap: anywhere; }
.tcg-candidates { display: grid; gap: var(--bz-space-2); min-width: 0; }

/* What the model returned, on request */
.tcg-raw { grid-column: 1 / -1; min-width: 0; padding-top: var(--bz-space-3); border-top: 1px solid var(--bz-border); }
.tcg-more { min-width: 0; }
.tcg-more .tcg-list { margin-top: var(--bz-space-3); border-top: 1px solid var(--bz-border); }
:is(.tcg-raw, .tcg-more) summary { display: inline-flex; gap: var(--bz-space-2); align-items: center; list-style: none; color: var(--bz-fg-mid); font-size: var(--bz-type-label); line-height: var(--bz-leading-label); font-weight: var(--bz-weight-strong); cursor: pointer; }
:is(.tcg-raw, .tcg-more) summary:hover { color: var(--bz-fg); }
:is(.tcg-raw, .tcg-more) summary::-webkit-details-marker { display: none; }
:is(.tcg-raw, .tcg-more) summary .material-symbols-outlined { font-size: var(--bz-type-18); transition: transform var(--bz-dur-fast) var(--bz-ease); }
:is(.tcg-raw, .tcg-more)[open] summary .material-symbols-outlined { transform: rotate(90deg); }
.tcg-raw pre { max-height: 240px; overflow: auto; margin-top: var(--bz-space-3); padding: 0 0 0 var(--bz-space-4); border-left: 2px solid var(--bz-border); background: none; color: var(--bz-fg-mid); font-family: var(--bz-font-mono); font-size: var(--bz-type-label); line-height: var(--bz-leading-body); white-space: pre-wrap; overflow-wrap: anywhere; }

/* Earlier readings */
.tcg-list--past { grid-template-columns: repeat(2, minmax(0, 1fr)); column-gap: var(--bz-space-6); }
.tcg-line--past { grid-template-columns: minmax(0, 1fr) auto; padding: var(--bz-space-2) 0; }
.tcg-open { display: grid; grid-template-columns: 36px minmax(0, 1fr); gap: var(--bz-space-3); align-items: center; min-width: 0; padding: 0; background: none; border: 0; color: inherit; font: inherit; text-align: start; cursor: pointer; }
.tcg-open img { display: block; width: 36px; height: 50px; object-fit: cover; border-radius: var(--bz-r-xs); background: var(--bz-panel); }
.tcg-open:hover strong { text-decoration: underline; text-underline-offset: 3px; }
.tcg-tool { display: inline-grid; place-items: center; width: 36px; height: 36px; background: none; border: 0; border-radius: var(--bz-r); color: var(--bz-fg-mid); cursor: pointer; transition: background var(--bz-dur-fast) var(--bz-ease), color var(--bz-dur-fast) var(--bz-ease); }
.tcg-tool:hover { background: var(--bz-raised); color: var(--bz-fg); }

.tcg-spin { animation: tcg-turn 1s linear infinite; }
.tcg-fade-enter-active, .tcg-fade-leave-active { transition: opacity var(--bz-dur-base) var(--bz-ease); }
.tcg-fade-enter-from, .tcg-fade-leave-to { opacity: 0; }
@keyframes tcg-in { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
@keyframes tcg-turn { to { transform: rotate(360deg); } }

/* Wide: major sections 48px apart. */
@container (min-width: 901px) {
  .tcg-page { gap: var(--bz-space-7); }
  .tcg-split { column-gap: var(--bz-space-7); }
}
@container (max-width: 900px) {
  .tcg-split { grid-template-columns: minmax(0, 1fr); }
  .tcg-head.has-photo { grid-template-columns: 128px minmax(0, 1fr); gap: var(--bz-space-4) var(--bz-space-5); }
  .tcg-marks { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .tcg-mark:nth-child(odd) { padding-left: 0; border-left: 0; }
  .tcg-list--past { grid-template-columns: minmax(0, 1fr); }
}
@container (max-width: 560px) {
  .tcg-head.has-photo { grid-template-columns: minmax(0, 1fr); }
  .tcg-slab { width: 128px; }
  .tcg-actions .bz-btn { flex: 1 1 auto; }
  .tcg-line--detail { grid-template-columns: minmax(0, 1fr); }
}
@media (prefers-reduced-motion: reduce) {
  .tcg-reading, .tcg-slab img, .tcg-spin { animation: none; }
  .tcg-track span, .tcg-switch__track span, .tcg-switch__track, .tcg-choices label, .tcg-tool, :is(.tcg-raw, .tcg-more) summary .material-symbols-outlined, .tcg-fade-enter-active, .tcg-fade-leave-active { transition: none; }
}
</style>
