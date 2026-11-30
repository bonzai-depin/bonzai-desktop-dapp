<template>
  <div ref="threeContainer" class="three-container" :class="{ 'is-level': isLevelScene }">
    <div class="loading-overlay" v-if="isGenerating || isPreparing" role="status">
      <BonzaiPulse variant="dot" />
      <p class="fira-sans-condensed-black-italic">{{ isGenerating ? 'Generating object...' : 'Preparing the light...' }}</p>
    </div>
    <div class="perf-stats">
      <div class="stat-notification">
        <span class="material-symbols-outlined">speed</span>
        <span ref="fpsDisplay" class="fira-sans-condensed-black-italic">
          60 FPS
        </span>
      </div>
      <div class="stat-notification">
        <span class="material-symbols-outlined">category</span>
        <span ref="objectCountDisplay" class="fira-sans-condensed-black-italic">
          0 Objects
        </span>
      </div>
      <div v-if="rendererNote" class="stat-notification stat-renderer" role="note" :data-renderer="backend" :title="rendererNote.text" :aria-label="`${rendererNote.name}. ${rendererNote.text}`">
        <span class="material-symbols-outlined" aria-hidden="true">memory</span>
        <span class="fira-sans-condensed-black-italic">{{ rendererNote.name }}</span>
      </div>
    </div>
    <div v-if="isLevelScene && !hideUI" class="level-navigation" @pointerdown.stop @click.stop>
      <div class="level-navigation__modes" role="group" aria-label="Level navigation">
        <button type="button" :aria-pressed="navigationMode === 'orbit'" @click="setNavigationMode('orbit')"><span class="material-symbols-outlined" aria-hidden="true">360</span>Orbit</button>
        <button v-if="!editMode" type="button" :aria-pressed="navigationMode === 'fly'" @click="setNavigationMode('fly')"><span class="material-symbols-outlined" aria-hidden="true">explore</span>Explore</button>
        <button type="button" @click="frameLevel"><span class="material-symbols-outlined" aria-hidden="true">center_focus_strong</span>Overview</button>
      </div>
      <label v-if="navigationMode === 'fly'">Speed<input type="range" min="1" max="50" step="1" v-model.number="navigationSpeed" @input="_levelNavigation?.setSpeed(navigationSpeed)" /><span>{{ navigationSpeed }} m/s</span></label>
    </div>
    <div v-if="isLevelScene && navigationMode === 'fly' && navigationLocked" class="level-reticle" aria-hidden="true"></div>
    <button v-if="!hideUI && canFullScreen" type="button" class="viewer-fullscreen" :aria-pressed="isFullScreen" :aria-label="fullScreenLabel" :title="fullScreenLabel" @pointerdown.stop @click.stop="toggleFullScreen">
      <span class="material-symbols-outlined" aria-hidden="true">{{ isFullScreen ? 'fullscreen_exit' : 'fullscreen' }}</span>
    </button>
    <div v-if="!hideUI" class="controls-hint">
      <span v-if="isLevelScene && navigationMode === 'fly'">{{ exploreHint }}</span>
      <span v-else>Drag to orbit · Scroll to zoom · Right-drag to pan</span>
    </div>
  </div>
</template>

<script>
import { parse } from "acorn";
import { createLevelNavigation } from "./gen3d/levelNavigation.js";
import { createWalkSurface } from "./gen3d/walkSurface.js";
import { assemble } from './gen3d/parametricAssembly.js';
import { worldHelpers } from './gen3d/worldKit.js';
import { buildActor } from './gen3d/actorKit.js';
import { constructionHelpers } from './gen3d/constructionHelpers.js';
import { productionGeometry } from './gen3d/productionGeometry.js';
import { inspectScene, qualityViews } from './gen3d/sceneInspection.js';
import { inspectGameSession } from './gen3d/gameRuntime.js';
import { prepareGeneratedSurfaces, softenBoxEdges, fitDirectionalShadow, fitLevelOrbit } from './gen3d/renderQuality.js';
import { resolveAtmosphere, findAtmosphere, hazeColor, hazeDensity, hazeFrom, levelLightBalance } from './gen3d/atmosphere.js';
import { reliefMaterial, reliefPending, reliefRevision } from './gen3d/relief.js';
import { VolumetricPass, pickGlows } from './gen3d/volumetric.js';
import { weatherSurfaces } from './gen3d/weathering.js';
import { finishOptics } from './gen3d/optics.js';
import { createVoxels, mergeBlocks, watchBlocks } from './gen3d/voxels.js';
import { createShade, shadeBox, shadeCasters, shadeWaters } from './gen3d/shade.js';
import { buried, createReflections, probeDue, roomAround } from './gen3d/reflections.js';
import { bakeHollows, createWetness, lensRain } from './gen3d/wetness.js';
// For what the ground gives back to a shaded place: how bright the environment is, taken as a whole, for each unit of
// its intensity, and the share of the light lost that comes back.
const SHADE_SKY = .5, SHADE_BOUNCE = .28;
// How much of the picture before it a capture of a level's reflections is lit by (see `_updateReflections`).
const PROBE_CARRY = .65;
import { fitScanTexels } from './gen3d/texelDensity.js';
import { STUDIO_LIGHTS, STUDIO_LOOK, STUDIO_PLACEMENT, STUDIO_ROOM, STUDIO_PANELS, studioBackdrop, studioStage, disposeStage, studioExposure, meterLuminance, steadyStage } from './gen3d/studio.js';
import { WaterPass, waterSwell, carryToHorizon } from './gen3d/water.js';
import { treePlanter } from './gen3d/vegetation.js';
import { shapeNatural, asksForSquare } from './gen3d/naturalOutline.js';
import { upgradeWater, upgradeTrees, upgradeGround, upgradeRocks, upgradeLandforms, upgradeSurfaces, upgradeVehicles, openSeas, settlePonds, keepsAuthoredScene, aboutOpenWater, layBackdropSea, settleBackdrop } from './gen3d/sceneUpgrade.js';
import { rockMaker } from './gen3d/rocks.js';
import { layPaths, scatterCover, raiseDust, findPathStrips, varyGround } from './gen3d/groundCover.js';
import { bringWildlife } from './gen3d/wildlife.js';
import { shapeTerrain, terrainOf, terrainUnder, landCalm } from './gen3d/terrain.js';
import { layRoads } from './gen3d/roads.js';
import { architect, dressOpenings, trimRoofs } from './gen3d/architecture.js';
import { lampMaker, settleLamps } from './gen3d/lamps.js';
import { createRooms } from './gen3d/rooms.js';
import { DETAIL_PIXELS, createDetail } from './gen3d/detail.js';
import { createSweep } from './gen3d/reveal.js';
import { attachSetPieces, findSetPieces, levelPalette, stampAddresses } from './gen3d/setPieces.js';
import { levelFootprint, noteRepaints, partAt, settleSceneEdits, stampParts } from './gen3d/sceneEdits.js';
import { createPaintings } from './gen3d/paintedSurfaces.js';
import { levelEditingHelpers, seededLevelMath, sceneSourceSeed } from './gen3d/levelEditing.js';
import { generatedThreeAPI, awaitSceneConstruction } from './gen3d/runtimeRecovery.js';
import * as THREE from "three";
// The second renderer: nodes on WebGPU for every scene that nothing but nodes can draw (gen3d/gpu.js).
import { WebGPURenderer, PMREMGenerator as NodePMREMGenerator, RenderTarget } from "three/webgpu";
import { backendNote, chooseBackend, glLampShadows, gpuAvailable, gpuFailed, gpuFailure, gpuLimits, maxAnisotropy, registerPairs, resetShadowBudget, sceneNeedsWebGL, shaderTally, shadowBudget, shadowFirst, settleShadows, shadowsDecided, shareShadows, sourceNeedsWebGL } from './gen3d/gpu.js';
import { spritePoints } from './gen3d/pointSprites.js';
import { createGpuPost } from './gen3d/gpuPost.js';
import { skyNodes, cloudNodes, starNodes, groundNodes, gradientNodes, rainNodes } from './gen3d/viewerNodes.js';
import * as CANNON from "cannon-es";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { PMREMGenerator } from "three";
import { HDRLoader } from "three/examples/jsm/loaders/HDRLoader.js";
// Vite resolves `?url` imports to the emitted asset URL so the HDR
// ships correctly with both dev server and packaged Electron renderer.
import skyHdrUrl from "../assets/sky.hdr?url";
// AAA post stack: pmndrs/postprocessing (merged composer) + N8AO (SSAO).
// Replaces the three/examples EffectComposer + UnrealBloomPass +
// SMAAPass + BokehPass + hand-rolled ShaderPasses path. Custom FX
// (FilmGrain, Chromatic, ColorGrade, LensFlare, Underwater, Droplets)
// are now Effect subclasses packed into a single EffectPass so the
// whole chain runs as one merged fullscreen triangle per frame.
import {
  EffectComposer,
  RenderPass,
  EffectPass,
  Effect,
  BloomEffect,
  DepthOfFieldEffect,
  SMAAEffect,
  ToneMappingEffect,
  ToneMappingMode,
  BlendFunction,
  KernelSize,
} from "postprocessing";
import { N8AOPostPass } from "n8ao";
import { Uniform, Vector2 as PPVector2 } from "three";
// three-mesh-bvh: accelerated raycasts + BVH-based bounds, huge win
// for the lens-flare occlusion sweep and any future collision work.
import {
  computeBoundsTree,
  disposeBoundsTree,
  acceleratedRaycast,
} from "three-mesh-bvh";
// New weather system (Bruno + Faraz patterns — see recipes/*.md).
import { WeatherSystem } from "../engine/weather/WeatherSystem.js";
import { RainLines }     from "../engine/weather/RainLines.js";
import { LightningBolt } from "../engine/weather/LightningBolt.js";
// CSM disabled — the three/examples/jsm CSM implementation patches
// every material via onBeforeCompile to inject cascade-sampling GLSL,
// and the shader chunks it reaches for no longer exist in r182, so
// every patched program fails to link (`useProgram: program not valid`
// spammed every frame) and the scene renders black. When a maintained
// CSM port lands we can reinstate it; until then the single high-res
// directional in setupLighting handles shadow-casting.
import { markRaw, shallowRef } from "vue";
import BonzaiPulse from "./BonzaiPulse.vue";

// Install three-mesh-bvh on the three prototypes once at module load.
// acceleratedRaycast is opt-in per-geometry (via computeBoundsTree) —
// meshes without a boundsTree fall back to the default raycast path,
// so patching is zero-cost for code that doesn't build a BVH.
if (!THREE.BufferGeometry.prototype.computeBoundsTree) {
  THREE.BufferGeometry.prototype.computeBoundsTree = computeBoundsTree;
  THREE.BufferGeometry.prototype.disposeBoundsTree = disposeBoundsTree;
  THREE.Mesh.prototype.raycast = acceleratedRaycast;
}

// ═══════════════════════════════════════════════════════════════════════
// CUSTOM EFFECTS (pmndrs/postprocessing Effect subclasses)
// Each subclass carries only the fragment shader + uniform declarations —
// postprocessing supplies the fullscreen vertex shader and pipeline glue.
// The shader entry is `mainImage(const in vec4 inputColor, const in vec2
// uv, out vec4 outputColor)` where inputColor is the previous effect's
// output in the merged pipeline (no tDiffuse sampling needed).
// ═══════════════════════════════════════════════════════════════════════

const filmGrainShader = `
uniform float uTime;
uniform float uStrength;
uniform float uVignette;
float _hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec3 col = inputColor.rgb;
  float g = _hash(uv * vec2(1920.0, 1080.0) + uTime * 60.0);
  col += (g - 0.5) * uStrength;
  vec2 v = uv - 0.5;
  float vig = 1.0 - dot(v, v) * uVignette * 2.2;
  col *= clamp(vig, 0.0, 1.0);
  outputColor = vec4(col, inputColor.a);
}
`;
class FilmGrainEffect extends Effect {
  constructor() {
    super("FilmGrainEffect", filmGrainShader, {
      blendFunction: BlendFunction.NORMAL,
      uniforms: new Map([
        ["uTime", new Uniform(0)],
        ["uStrength", new Uniform(0)],
        ["uVignette", new Uniform(0)],
      ]),
    });
  }
  update(_renderer, _inputBuffer, deltaTime) {
    this.uniforms.get("uTime").value += deltaTime;
  }
}

const chromaticShader = `
uniform float uStrength;
uniform float uFalloff;
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  if (uStrength < 0.001) { outputColor = inputColor; return; }
  vec2 d = uv - 0.5;
  float r = pow(length(d) * 2.0, uFalloff) * uStrength * 0.04;
  vec2 dir = normalize(d + 1e-6);
  vec4 rC = texture2D(inputBuffer, uv - dir * r);
  vec4 gC = texture2D(inputBuffer, uv);
  vec4 bC = texture2D(inputBuffer, uv + dir * r);
  outputColor = vec4(rC.r, gC.g, bC.b, gC.a);
}
`;
class ChromaticEffect extends Effect {
  constructor() {
    super("ChromaticEffect", chromaticShader, {
      blendFunction: BlendFunction.NORMAL,
      uniforms: new Map([
        ["uStrength", new Uniform(0.0)],
        ["uFalloff", new Uniform(2.2)],
      ]),
    });
  }
}

const colorGradeShader = `
uniform float uHueShift;
uniform float uSaturation;
uniform float uContrast;
uniform vec3 uLift;
uniform vec3 uGain;
vec3 _rgb2hsv(vec3 c) {
  vec4 K = vec4(0.0, -1.0 / 3.0, 2.0 / 3.0, -1.0);
  vec4 p = mix(vec4(c.bg, K.wz), vec4(c.gb, K.xy), step(c.b, c.g));
  vec4 q = mix(vec4(p.xyw, c.r), vec4(c.r, p.yzx), step(p.x, c.r));
  float d = q.x - min(q.w, q.y);
  float e = 1.0e-10;
  return vec3(abs(q.z + (q.w - q.y) / (6.0 * d + e)), d / (q.x + e), q.x);
}
vec3 _hsv2rgb(vec3 c) {
  vec4 K = vec4(1.0, 2.0 / 3.0, 1.0 / 3.0, 3.0);
  vec3 p = abs(fract(c.xxx + K.xyz) * 6.0 - K.www);
  return c.z * mix(K.xxx, clamp(p - K.xxx, 0.0, 1.0), c.y);
}
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec3 hsv = _rgb2hsv(inputColor.rgb);
  hsv.x = fract(hsv.x + uHueShift / 6.2831);
  hsv.y *= uSaturation;
  vec3 rgb = _hsv2rgb(hsv);
  rgb = (rgb - 0.5) * uContrast + 0.5;
  rgb = rgb * uGain + uLift;
  outputColor = vec4(rgb, inputColor.a);
}
`;
class ColorGradeEffect extends Effect {
  constructor() {
    super("ColorGradeEffect", colorGradeShader, {
      blendFunction: BlendFunction.NORMAL,
      uniforms: new Map([
        ["uHueShift", new Uniform(0)],
        ["uSaturation", new Uniform(1)],
        ["uContrast", new Uniform(1)],
        ["uLift", new Uniform(new THREE.Color(0x000000))],
        ["uGain", new Uniform(new THREE.Color(0xffffff))],
      ]),
    });
  }
}

const lensFlareShader = `
uniform float uTime;
uniform vec2 uResolution;
uniform vec2 uSunScreen;
uniform float uStrength;
uniform float uOcclusion;
uniform vec3 uTint;
uniform float uAnamorphic;
vec3 _ghost(vec2 uv, vec2 sun, float scale, float falloff, vec3 tint) {
  vec2 dir = sun - vec2(0.5);
  vec2 gUv = vec2(0.5) + dir * scale;
  float d = length(uv - gUv);
  float a = pow(max(0.0, 1.0 - d * falloff), 3.5);
  return tint * a;
}
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  if (uStrength < 0.001 || uOcclusion < 0.01) { outputColor = inputColor; return; }
  float aspect = uResolution.x / uResolution.y;
  vec3 flare = vec3(0.0);
  flare += _ghost(uv, uSunScreen,  0.5,  22.0, vec3(1.00, 0.86, 0.55));
  flare += _ghost(uv, uSunScreen,  0.2,  35.0, vec3(0.55, 0.80, 1.00));
  flare += _ghost(uv, uSunScreen, -0.1,  28.0, vec3(1.00, 0.55, 0.30));
  flare += _ghost(uv, uSunScreen, -0.3,  32.0, vec3(0.50, 1.00, 0.70));
  flare += _ghost(uv, uSunScreen, -0.5,  25.0, vec3(0.90, 0.50, 0.90));
  flare += _ghost(uv, uSunScreen, -0.8,  40.0, vec3(0.70, 0.70, 1.00));
  float haloD = length(uv - uSunScreen);
  flare += uTint * pow(max(0.0, 1.0 - haloD * 3.2), 5.0) * 1.4;
  vec2 streakD = vec2((uv.x - uSunScreen.x) * 0.12, (uv.y - uSunScreen.y));
  float streak = exp(-dot(streakD * vec2(1.0, 18.0), streakD * vec2(1.0, 18.0)));
  flare += uTint * streak * uAnamorphic * 1.2;
  vec2 rDir = (uv - uSunScreen) * vec2(aspect, 1.0);
  float ang = atan(rDir.y, rDir.x);
  float bursts = pow(0.5 + 0.5 * cos(ang * 8.0 + uTime * 0.3), 20.0);
  flare += uTint * bursts * exp(-length(rDir) * 4.0) * 0.8;
  outputColor = vec4(inputColor.rgb + flare * uStrength * uOcclusion, inputColor.a);
}
`;
class LensFlareEffect extends Effect {
  constructor(rw, rh) {
    super("LensFlareEffect", lensFlareShader, {
      blendFunction: BlendFunction.NORMAL,
      uniforms: new Map([
        ["uTime", new Uniform(0)],
        ["uResolution", new Uniform(new PPVector2(rw, rh))],
        ["uSunScreen", new Uniform(new PPVector2(-10, -10))],
        ["uStrength", new Uniform(0)],
        ["uOcclusion", new Uniform(1)],
        ["uTint", new Uniform(new THREE.Color(0xffd8a8))],
        ["uAnamorphic", new Uniform(1)],
      ]),
    });
  }
  update(_renderer, _inputBuffer, deltaTime) {
    this.uniforms.get("uTime").value += deltaTime;
  }
}

const underwaterShader = `
uniform float uTime;
uniform float uActive;
uniform vec3 uColor;
uniform float uDistort;
uniform float uRays;
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  if (uActive < 0.001) { outputColor = inputColor; return; }
  vec2 duv = uv + vec2(
    sin(uv.y * 40.0 + uTime * 1.6) * uDistort,
    sin(uv.x * 30.0 + uTime * 1.2) * uDistort
  );
  vec4 col = texture2D(inputBuffer, duv);
  float tintAmt = uActive * 0.6;
  col.rgb = mix(col.rgb, uColor, tintAmt);
  col.rgb *= mix(1.0, 0.65, uActive);
  float rays = sin(uv.x * 40.0 + sin(uv.y * 3.0 + uTime * 0.4) * 2.0) * 0.5 + 0.5;
  rays *= smoothstep(0.0, 1.0, 1.0 - uv.y);
  col.rgb += vec3(0.7, 0.9, 1.0) * rays * uRays * uActive;
  outputColor = col;
}
`;
class UnderwaterEffect extends Effect {
  constructor() {
    super("UnderwaterEffect", underwaterShader, {
      blendFunction: BlendFunction.NORMAL,
      uniforms: new Map([
        ["uTime", new Uniform(0)],
        ["uActive", new Uniform(0)],
        ["uColor", new Uniform(new THREE.Color(0x0a3c5a))],
        ["uDistort", new Uniform(0.004)],
        ["uRays", new Uniform(0.35)],
      ]),
    });
  }
  update(_renderer, _inputBuffer, deltaTime) {
    this.uniforms.get("uTime").value += deltaTime;
  }
}

const dropletShader = `
uniform float uTime;
uniform vec2 uResolution;
uniform float uDensity;
uniform float uSpeed;
uniform float uSize;
vec2 _hash2(vec2 p){
  return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453);
}
vec3 _cellDroplet(vec2 uv, float t){
  vec2 gridSize = vec2(8.0, 5.0);
  vec2 cellUV = uv * gridSize;
  vec2 cellId = floor(cellUV);
  vec2 cellLocal = fract(cellUV) - 0.5;
  vec2 rnd = _hash2(cellId);
  float fallT = fract(t * uSpeed * (0.6 + rnd.x * 0.8) + rnd.y);
  vec2 center = vec2((rnd.x - 0.5) * 0.6, 0.5 - fallT * 1.0);
  float r = uSize * (0.6 + rnd.x * 0.8);
  float tear = length((cellLocal - center) * vec2(1.0, 0.6));
  float mask = smoothstep(r, r * 0.6, tear);
  float life = smoothstep(0.0, 0.1, fallT) * smoothstep(1.0, 0.8, fallT);
  mask *= life;
  vec2 offs = (cellLocal - center) * mask * 0.35;
  return vec3(mask, offs);
}
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  if (uDensity <= 0.001) { outputColor = inputColor; return; }
  vec3 d = _cellDroplet(uv, uTime);
  vec2 refractUv = uv + d.yz * 0.08 * uDensity;
  vec3 col;
  col.r = texture2D(inputBuffer, refractUv + d.yz * 0.006).r;
  col.g = texture2D(inputBuffer, refractUv).g;
  col.b = texture2D(inputBuffer, refractUv - d.yz * 0.006).b;
  vec3 baseCol = texture2D(inputBuffer, uv).rgb;
  float hl = smoothstep(0.5, 1.0, d.x) * pow(1.0 - length(d.yz) * 4.0, 4.0);
  col += hl * 0.4;
  vec3 outCol = mix(baseCol, col, clamp(d.x * uDensity * 2.0, 0.0, 1.0));
  outputColor = vec4(outCol, 1.0);
}
`;
class DropletEffect extends Effect {
  constructor(rw, rh) {
    super("DropletEffect", dropletShader, {
      blendFunction: BlendFunction.NORMAL,
      uniforms: new Map([
        ["uTime", new Uniform(0)],
        ["uResolution", new Uniform(new PPVector2(rw, rh))],
        ["uDensity", new Uniform(0)],
        ["uSpeed", new Uniform(0.6)],
        ["uSize", new Uniform(0.07)],
      ]),
    });
  }
  update(_renderer, _inputBuffer, deltaTime) {
    this.uniforms.get("uTime").value += deltaTime;
  }
}

// The size a picture of the scene is drawn at when the viewer itself has none.
const SNAPSHOT_SIZE = [1600, 1000];

export default {
  name: "ThreeViewer",
  components: { BonzaiPulse },
  props: {
    hideUI: { type: Boolean, default: false },
    editMode: { type: Boolean, default: false },
    presentation: { type: String, default: "environment" },
    enablePhysics: { type: Boolean, default: true },
    initialTimeOfDay: { type: String, default: "day" },
    initialWeather: { type: String, default: "sunny" },
    inferencePending: { type: Boolean, default: false },
    // Which renderer draws: 'auto' gives a scene to nodes on WebGPU when nodes can draw all of it, 'webgl' never does.
    // Which renderer draws: 'webgl' (GLSL), 'auto' (nodes on WebGPU for every scene they can draw), 'webgpu' (nodes, for checking).
    graphics: { type: String, default: "auto" },
  },
  data() {
    return {
      isGenerating: false,
      // The level's surfaces are being built for the first capture of its light (WebGPU): seconds in which nothing moves.
      isPreparing: false,
      isReady: false,
      isLevelScene: false,
      isFullScreen: false,
      canFullScreen: typeof document !== 'undefined' && !!(document.fullscreenEnabled ?? document.webkitFullscreenEnabled),
      navigationMode: "orbit",
      navigationSpeed: 8,
      // Exploring: whether the mouse is held for looking around, and whether there is ground to walk on.
      navigationLocked: false,
      navigationWalking: false,
      currentTimeOfDay: this.initialTimeOfDay || "day",
      currentWeather: this.initialWeather || "sunny",
      lightIntensity: 1.0,
      // The renderer in use: 'webgl' (GLSL) or 'webgpu' (nodes), and why the scene shown is on the first when it is.
      backend: "webgl",
      backendWhy: [],
      // Why, as one of the reasons `chooseBackend` names ('' on WebGPU). Null until a scene has been given a renderer:
      // an empty viewer waits on WebGL, which says nothing about what its scenes will be drawn with.
      backendReason: null,
      _envMap: null,
      _baseEnvMap: null,
      physics: { world: null, bodies: [], objects: [], constraints: [] },
    };
  },
  setup() {
    const scene = shallowRef(null);
    const camera = shallowRef(null);
    const renderer = shallowRef(null);
    const composer = shallowRef(null);
    const controls = shallowRef(null);
    const clock = shallowRef(null);
    return { scene, camera, renderer, composer, controls, clock };
  },
  created() {
    this._initState();
  },
  async mounted() {
    await this.$nextTick();
    // A scene given before the viewer is made is built once it is.
    this._started = this.initThree();
    await this._started;
    this._listen();
  },
  beforeUnmount() {
    this.cleanup();
    this._paintings?.dispose(); this._paintings = null;
    this._shade?.dispose(); this._shade = null; this._wet = null; this._rooms = null; this._detail = null;
  },
  computed: {
    // The viewer is also mounted on its own, outside the app's translations.
    fullScreenLabel() {
      const key = this.isFullScreen ? 'levelEditor.exitFullScreen' : 'levelEditor.fullScreen';
      return typeof this.$t === 'function' ? this.$t(key) : this.isFullScreen ? 'Exit full screen' : 'Full screen';
    },
    // What the keys and the mouse do while exploring: on foot, with the mouse held or not, or flying where nothing can be stood on.
    exploreHint() {
      const key = !this.navigationWalking ? 'exploreFlying' : this.navigationLocked ? 'exploreLocked' : 'exploreClick';
      if (typeof this.$t === 'function') return this.$t(`levelEditor.${key}`);
      return { exploreClick: 'Click the scene to look around · W A S D to walk · Shift to run · Space to jump · C to crouch',
        exploreLocked: 'Mouse to look · W A S D to walk · Shift to run · Space to jump · C to crouch · Esc frees the mouse',
        exploreFlying: 'No ground to walk on here, so you fly · W A S D to move · Q / E down / up · Shift faster' }[key];
    },
    // Which renderer draws the view, and a sentence on why: nothing while the viewer is being made.
    rendererNote() {
      if (!this.isReady || this.backendReason === null) return null;
      const note = backendNote({ backend: this.backend, reason: this.backendReason, why: this.backendWhy, failure: gpuFailure() });
      return { name: note.name, text: typeof this.$t === 'function' ? this.$t(`levelEditor.${note.key}`, { name: note.name, detail: note.detail }) : note.text };
    },
  },
  watch: {
    presentation() {
      if (this._lightingMetrics) this._retargetLookdevRig(this._lightingMetrics);
    },
    initialTimeOfDay(mode) {
      if (mode && mode !== this.currentTimeOfDay) this.setTimeOfDay(mode);
    },
    initialWeather(mode) {
      if (mode && mode !== this.currentWeather) this.setWeather(mode);
    },
  },
  methods: {
    // Everything the viewer keeps between frames, as it stands before there is a scene. Run when the viewer is made,
    // and again when it changes renderer: nothing made for one renderer is carried over to the other.
    _initState() {
    this._animationId = null;
    this._updateCallbacks = [];
    this._activeEngine = null;
    this._sceneObjects = new Map();
    this._lights = {};
    this._ro = null;
    this._lastFrameTime = 0;
    this._frameCount = 0;
    this._fps = 0;
    this._objectCount = 0;
    this._particleVelocities = [];
    this._weatherParticles = null;
    this._weatherVelocities = [];
    this._targetFogDensity = 0;
    this._rainParticles = null;
    this._rainVelocities = [];
    this._snowParticles = null;
    this._snowVelocities = [];
    this._splashParticles = null;
    this._splashLife = null;
    this._windStrength = 0.5;
    this._lightningEnabled = false;
    this._lightningTimer = 0;
    this._lightningActive = false;
    this._lightningFlashTime = 0;
    this._nextLightning = 5;
    this._cloudLayer2 = null;
    this._lowCloud = null;
    this._cloudGroup = null;
    this._cloudTexture = null;
    this._skyCanvas = null;
    this._skyCtx = null;
    this._skyTexture = null;
    this._skyFrame = 0;
    this._skyMesh = null;
    this._cloudLayer = null;
    this._stars = null;
    this._celestialBody = null;
    this._celestialGlow = null;
    this._moonCraters = null;
    this._sunRays = null;
    this._sunLight = null;
    this._presentationStage = null;
    this._lastHeroMetrics = null;

    // A Mesh-level boundingBox accessor aliases InstancedMesh's aggregate
    // bounds to its source geometry and empties both during computation.
    // Remove the legacy accessor (also handles an existing hot-reloaded viewer).
    if (Object.getOwnPropertyDescriptor(THREE.Mesh.prototype, 'boundingBox')?.get) {
      delete THREE.Mesh.prototype.boundingBox;
    }
    if (!THREE.Mesh.prototype.computeBoundingBox) {
      THREE.Mesh.prototype.computeBoundingBox = function () {
        this.geometry.computeBoundingBox();
        return this.geometry.boundingBox;
      };
    }

    this._presets = {
      sunrise: {
        skyTop: 0x2f2566,
        skyMid: 0xffa178,
        skyBottom: 0xffe6ba,
        horizonGlow: 0xffffdd,
        horizonWidth: 0.025,
        horizonIntensity: 1.2,
        ambient: { color: 0xffd4aa, intensity: 1.0 },
        main: { color: 0xffaa66, intensity: 3.0, position: [60, 15, 50] },
        fill: { color: 0x6688cc, intensity: 1.8 },
        hemisphere: { sky: 0xffaa77, ground: 0x554433, intensity: 1.8 },
        fog: { color: 0xffcc99, density: 0.0015 },
        exposure: 1.45,
        moon: 0,
        groundColor: 0x353540,
        celestialColor: 0xffcc66,
        celestialY: 0.06,
        celestialSize: 18,
        bloomStrength: 0.15,
        starsOpacity: 0.15,
        showCelestial: true,
      },
      day: {
        skyTop: 0x1166dd,
        skyMid: 0x55aaff,
        skyBottom: 0xaaddff,
        horizonGlow: 0xffffff,
        horizonWidth: 0.015,
        horizonIntensity: 0.3,
        ambient: { color: 0xffffff, intensity: 0.6 },
        main: { color: 0xfffff8, intensity: 1.8, position: [20, 60, 30] },
        fill: { color: 0x99ccff, intensity: 1.0 },
        hemisphere: { sky: 0x99ddff, ground: 0x887788, intensity: 0.8 },
        fog: { color: 0xccddff, density: 0.0008 },
        exposure: 1.0,
        moon: 0,
        groundColor: 0x404048,
        celestialColor: 0xffffee,
        celestialY: 0.85,
        celestialSize: 15,
        bloomStrength: 0.11,
        starsOpacity: 0,
        showCelestial: false,
      },
      afternoon: {
        skyTop: 0x2266cc,
        skyMid: 0x66aaee,
        skyBottom: 0xddeeff,
        horizonGlow: 0xffeedd,
        horizonWidth: 0.018,
        horizonIntensity: 0.7,
        ambient: { color: 0xfff8ee, intensity: 1.4 },
        main: { color: 0xffeedd, intensity: 3.2, position: [50, 35, 20] },
        fill: { color: 0x88aacc, intensity: 2.2 },
        hemisphere: { sky: 0xaaccee, ground: 0x776655, intensity: 2.2 },
        fog: { color: 0xddeeff, density: 0.001 },
        exposure: 1.35,
        moon: 0,
        groundColor: 0x3a3a42,
        celestialColor: 0xffeedd,
        celestialY: 0.45,
        celestialSize: 16,
        bloomStrength: 0.11,
        starsOpacity: 0,
        showCelestial: false,
      },
      sunset: {
        skyTop: 0x24124f,
        skyMid: 0xff7248,
        skyBottom: 0xffc86d,
        horizonGlow: 0xffffaa,
        horizonWidth: 0.03,
        horizonIntensity: 1.35,
        ambient: { color: 0xffaa77, intensity: 0.9 },
        main: { color: 0xff6633, intensity: 2.8, position: [80, 8, 30] },
        fill: { color: 0x5533aa, intensity: 1.5 },
        hemisphere: { sky: 0xff7744, ground: 0x443322, intensity: 1.6 },
        fog: { color: 0xff8855, density: 0.0018 },
        exposure: 1.42,
        moon: 0,
        groundColor: 0x302530,
        celestialColor: 0xff5500,
        celestialY: 0.02,
        celestialSize: 22,
        bloomStrength: 0.15,
        starsOpacity: 0.25,
        showCelestial: true,
      },
      night: {
        skyTop: 0x000008,
        skyMid: 0x050818,
        skyBottom: 0x0a1530,
        horizonGlow: 0x203050,
        horizonWidth: 0.012,
        horizonIntensity: 0.45,
        ambient: { color: 0x4466aa, intensity: 0.6 },
        main: { color: 0x6688bb, intensity: 1.0, position: [-30, 50, -20] },
        fill: { color: 0x334466, intensity: 0.8 },
        hemisphere: { sky: 0x223355, ground: 0x151520, intensity: 0.9 },
        fog: { color: 0x080c18, density: 0.002 },
        exposure: 1.1,
        moon: 4.0,
        groundColor: 0x181820,
        celestialColor: 0xddeeff,
        celestialY: 0.6,
        celestialSize: 12,
        bloomStrength: 0.08,
        starsOpacity: 1.0,
        showCelestial: true,
      },
    };
    // Weather presets — scene-level only. Each preset bundles:
    //   fog: built-in FogExp2 density (legacy fallback when height-fog off)
    //   rain/snow: particle multipliers 0..1
    //   cloudOpacity / lightning / windStrength / ambientDim: atmospherics
    //   lensDroplets: screen-space lens rain 0..1
    //   heightFog: {density, distortion, color, direction} for the
    //     domain-warped fBm fog (Faraz Shaikh port). Apply sceneWide.
    this._weatherPresets = {
      sunny: {
        fog: 0, rain: 0, snow: 0, cloudOpacity: 0, lightning: false,
        windStrength: 0.2, ambientDim: 1.0, lensDroplets: 0,
        heightFog: null,
      },
      cloudy: {
        fog: 0.004, rain: 0, snow: 0, cloudOpacity: 0.7, lightning: false,
        windStrength: 0.5, ambientDim: 0.7, lensDroplets: 0,
        heightFog: { density: 0.008, distortion: 0.6, color: 0x9ba3b0,
                     direction: { x: 0.02, y: 0, z: 0.015 } },
      },
      // Fog density recalibrated for hero-object framing (scenes ~50m
      // across). Previous values were tuned for landscape scenes and
      // produced a solid grey band blocking the horizon. Densities
      // below have been roughly halved so the horizon visibly fades
      // without becoming opaque. Distortion also dialed back so fog
      // reads as a soft haze rather than heavy swirling puffs.
      rainy: {
        fog: 0.006, rain: 1.0, snow: 0, cloudOpacity: 0.85, lightning: false,
        windStrength: 1.5, ambientDim: 0.5, lensDroplets: 0.45,
        heightFog: { density: 0.008, distortion: 0.4, color: 0x545b68,
                     direction: { x: 0.08, y: 0, z: 0.05 } },
      },
      stormy: {
        fog: 0.009, rain: 1.0, snow: 0, cloudOpacity: 0.95, lightning: true,
        windStrength: 3.0, ambientDim: 0.3, lensDroplets: 0.75,
        heightFog: { density: 0.012, distortion: 0.6, color: 0x2a303a,
                     direction: { x: 0.15, y: 0, z: 0.1 } },
      },
      snowy: {
        fog: 0.004, rain: 0, snow: 1.0, cloudOpacity: 0.75, lightning: false,
        windStrength: 0.8, ambientDim: 0.6, lensDroplets: 0,
        heightFog: { density: 0.006, distortion: 0.4, color: 0xd6dce4,
                     direction: { x: 0.04, y: 0, z: 0.03 } },
      },
      blizzard: {
        fog: 0.012, rain: 0, snow: 1.0, cloudOpacity: 0.95, lightning: false,
        windStrength: 4.0, ambientDim: 0.35, lensDroplets: 0,
        heightFog: { density: 0.016, distortion: 0.6, color: 0xc0c8d2,
                     direction: { x: 0.2, y: 0, z: 0.15 } },
      },
      foggy: {
        fog: 0.018, rain: 0, snow: 0, cloudOpacity: 0.4, lightning: false,
        windStrength: 0.3, ambientDim: 0.55, lensDroplets: 0,
        heightFog: { density: 0.025, distortion: 0.8, color: 0x8a94a3,
                     direction: { x: 0.01, y: 0, z: 0.01 } },
      },
    };
    },
    _listen() {
      window.addEventListener("resize", this.onWindowResize);
      for (const event of ['fullscreenchange', 'webkitfullscreenchange']) document.addEventListener(event, this.syncFullScreen);
    },
    // Changes renderer. A canvas belongs to the renderer that first drew on it and nothing one renderer holds on the
    // graphics card can be read by the other, so the viewer is made again from nothing: only what was asked of it
    // from outside is carried over (the time of day and weather, the quality, the brief, the paintings).
    async _useBackend(wanted) {
      if (wanted === 'webgpu' && !(await gpuAvailable())) wanted = 'webgl';
      if (!this.renderer || this.backend === wanted) return this.backend;
      const quality = this._renderQuality;
      this.isReady = false;
      this.cleanup();
      const made = this.$.ctx, methods = this.$options.methods || {}, kept = ['_paintings', '_sceneBrief', '_shade', '_wet', '_rooms', '_detail', '_buildQueue'];
      for (const key of Object.keys(made)) if (key.length > 1 && key[0] === '_' && typeof methods[key] !== 'function' && !kept.includes(key)) delete made[key];
      this._envMap = this._baseEnvMap = null;
      this.composer = null;
      this._initState();
      this._backendWanted = wanted;
      this._qualityWanted = quality;
      await this.initThree();
      this._listen();
      return this.backend;
    },
    // What prefilters an environment for the renderer in use.
    _pmrem() {
      if (this.backend !== 'webgpu') return new PMREMGenerator(this.renderer);
      const pmrem = new NodePMREMGenerator(this.renderer);
      // It compiles on first use; the calls that warm the GLSL one up have nothing to do here.
      pmrem.compileCubemapShader = pmrem.compileEquirectangularShader = () => {};
      return pmrem;
    },
    _maxAnisotropy() {
      return maxAnisotropy(this.renderer);
    },
    // `draw` replaces the normal frame; the light meter uses it to look at the object under the studio's own lights.
    _renderScene(draw = null) {
      const render = draw || (() => this._gpuPost ? this._gpuPost.render() : this.composer ? this.composer.render() : this.renderer.render(this.scene, this.camera));
      const studio = (!!draw || this.presentation === 'studio') && !this._activeEngine?.GAME?.active;
      // The studio floor and its mirror image belong to the studio; outdoors the object stands on the ground that is there.
      this._presentationStage?.studioOnly?.forEach(node => { node.visible = studio; });
      if (!studio) return render();
      // Hide only the viewer backdrop during rendering. Restore it immediately
      // so weather, game worlds and environment controls retain their state.
      const backdrop = [this._skyMesh, this._stars, this._cloudShell, this._cloudGroup,
        ...['ground', 'groundTint', 'grid', 'celestial', 'ambientParticles'].map(key => this._sceneObjects.get(key))].filter(Boolean);
      const visibility = backdrop.map(node => node.visible);
      const background = this.scene.background;
      const environment = this.scene.environment;
      const environmentIntensity = this.scene.environmentIntensity;
      const backgroundIntensity = this.scene.backgroundIntensity;
      const exposure = this.renderer.toneMappingExposure;
      const fog = this.scene.fog;
      this._studioEnvironment ||= this._proceduralEnvMap("softbox");
      const strengths = STUDIO_LIGHTS;
      const lights = Object.entries(this._lights || {}).map(([name, light]) => ({
        light, name, intensity: light.intensity, color: light.color.getHex(), ground: light.groundColor?.getHex(),
      }));
      this._studioBackground ||= studioBackdrop();
      try {
        backdrop.forEach(node => { node.visible = false; });
        this.scene.background = this._studioBackground;
        this.scene.environment = this._studioEnvironment;
        this.scene.environmentIntensity = STUDIO_LOOK.environment;
        this.scene.backgroundIntensity = STUDIO_LOOK.exposure / (this._studioExposure ?? STUDIO_LOOK.exposure);
        this.renderer.toneMappingExposure = (this._studioExposure ?? STUDIO_LOOK.exposure) * this.lightIntensity;
        lights.forEach(({light,name}) => {
          light.color.setHex(0xffffff);
          light.groundColor?.setHex(0x777777);
          light.intensity = (strengths[name] ?? 1) * this.lightIntensity;
        });
        this.scene.fog = null;
        render();
      } finally {
        backdrop.forEach((node, i) => { node.visible = visibility[i]; });
        this.scene.background = background;
        this.scene.environment = environment;
        this.scene.environmentIntensity = environmentIntensity;
        this.scene.backgroundIntensity = backgroundIntensity;
        this.renderer.toneMappingExposure = exposure;
        lights.forEach(({light,intensity,color,ground}) => {
          light.intensity = intensity; light.color.setHex(color);
          if (ground != null) light.groundColor.setHex(ground);
        });
        this.scene.fog = fog;
      }
    },
    // Meters the object once, as a photographer would: a small frame of it alone under the studio lights,
    // averaged, sets the exposure. A coal scuttle and a porcelain bowl cannot share one setting.
    _meterStudio() {
      this._studioExposure = null;
      if (!this.renderer || !this.scene || !this._presentationStage) return;
      // The node renderer hands pixels back later, and in rows padded to 256 bytes: 64 pixels of four bytes fill a row exactly.
      const nodes = this.backend === 'webgpu', size = nodes ? 64 : 48, renderer = this.renderer, stage = this._presentationStage;
      const target = nodes ? new RenderTarget(size, size) : new THREE.WebGLRenderTarget(size, size), pixels = new Uint8Array(size * size * 4);
      const previous = renderer.getRenderTarget(), colour = renderer.getClearColor(new THREE.Color()), alpha = renderer.getClearAlpha(), shown = stage.visible;
      const metered = read => {
        this._studioMeter = meterLuminance(read);
        this._studioExposure = studioExposure(this._studioMeter);
        // The exposure moves for the object; the floor and backdrop are held where they were.
        steadyStage(stage, this._studioExposure / STUDIO_LOOK.exposure);
      };
      let waiting = null;
      try {
        this._renderScene(() => {
          stage.visible = false; this.scene.background = null;
          renderer.setRenderTarget(target); renderer.setClearColor(0x000000, 0); renderer.clear();
          renderer.render(this.scene, this.camera);
          if (!nodes) renderer.readRenderTargetPixels(target, 0, 0, size, size, pixels);
        });
        if (nodes) waiting = renderer.readRenderTargetPixelsAsync(target, 0, 0, size, size).then(read => { if (this._presentationStage === stage) metered(read); })
          .catch(error => console.warn('Studio metering skipped:', error?.message || error)).finally(() => target.dispose());
        else metered(pixels);
      } catch (error) {
        console.warn('Studio metering skipped:', error?.message || error);
      } finally {
        stage.visible = shown;
        renderer.setRenderTarget(previous); renderer.setClearColor(colour, alpha);
        if (!waiting) target.dispose();
      }
      return waiting;
    },
    screenToGroundPosition(clientX, clientY, groundY = 0) {
      const element = this.renderer?.domElement || this.$refs.threeContainer;
      if (!element || !this.camera) throw new Error("3D viewer is not ready");
      const rect = element.getBoundingClientRect();
      const pointer = new THREE.Vector2(
        ((clientX - rect.left) / rect.width) * 2 - 1,
        -((clientY - rect.top) / rect.height) * 2 + 1,
      );
      const raycaster = new THREE.Raycaster();
      raycaster.setFromCamera(pointer, this.camera);
      const point = new THREE.Vector3();
      const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -Number(groundY || 0));
      if (!raycaster.ray.intersectPlane(plane, point)) {
        throw new Error("Drop position is outside the level");
      }
      return { x: point.x, y: point.y, z: point.z };
    },
    initPhysicsWorld() {
      const world = new CANNON.World();
      world.gravity.set(0, -9.82, 0);
      world.broadphase = new CANNON.SAPBroadphase(world);
      world.allowSleep = true;
      world.solver.iterations = 10;
      this.physics.world = world;
      const groundShape = new CANNON.Plane();
      const groundBody = new CANNON.Body({
        type: CANNON.Body.STATIC,
        mass: 0,
        shape: groundShape,
      });
      groundBody.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
      this.physics.world.addBody(groundBody);
      this.physics.groundBody = groundBody;
      const groundBoxShape = new CANNON.Box(new CANNON.Vec3(100, 0.5, 100));
      const groundBoxBody = new CANNON.Body({
        type: CANNON.Body.STATIC,
        mass: 0,
        shape: groundBoxShape,
        position: new CANNON.Vec3(0, -0.5, 0),
      });
      this.physics.world.addBody(groundBoxBody);
      const defaultMaterial = new CANNON.Material("default");
      const defaultContact = new CANNON.ContactMaterial(
        defaultMaterial,
        defaultMaterial,
        { friction: 0.4, restitution: 0.3 }
      );
      world.addContactMaterial(defaultContact);
      world.defaultContactMaterial = defaultContact;
    },
    async initThree() {
      let el = this.$refs.threeContainer;
      if (!el) {
        await this.$nextTick();
        el = this.$refs.threeContainer;
        if (!el) return;
      }
      const rect = el.getBoundingClientRect();
      let width = Math.floor(rect.width || 640),
        height = Math.floor(rect.height || 360);
      if (width <= 0) width = 640;
      if (height <= 0) height = 360;
      const scene = new THREE.Scene();
      // Fog FULLY REMOVED. Was producing a visible horizon band against
      // the starfield/particle background. Pristine horizon requires
      // no distance fog at all.
      scene.fog = null;
      scene.background = null;
      this.scene = markRaw(scene);
      const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 3000);
      camera.position.set(4, 3, 5);
      camera.lookAt(0, 0.8, 0);
      this.camera = markRaw(camera);
      // A viewer opens on the renderer its scenes will most often be given: nodes on WebGPU where this device has an
      // adapter, GLSL on WebGL otherwise. Opening on WebGL and making the viewer again at the first scene cost that
      // scene a second start. A viewer made again for a scene is given that scene's renderer instead.
      if (!this._backendWanted) {
        const first = chooseBackend({ preference: this.graphics, available: await gpuAvailable(), failure: gpuFailure() });
        this._backendWanted = first.backend; this.backendWhy = first.why; this.backendReason = first.reason;
      }
      let nodes = this._backendWanted === 'webgpu' && await gpuAvailable(), renderer = null;
      if (nodes) {
        try {
          // The device is asked for as many textures in one shader as its adapter gives: a lit, scanned surface under a
          // few shadows reads more than the 16 a device has unless asked. A device that refuses is asked for a plain one.
          const start = async limits => {
            const made = registerPairs(new WebGPURenderer({ antialias: false, alpha: true, requiredLimits: limits }));
            try {
              await made.init();
              // Without a device three would draw the nodes through WebGL 2 instead: a path nothing here was checked on.
              if (!made.backend?.isWebGPUBackend) throw new Error('no WebGPU device was given');
              return made;
            } catch (error) { try { made.dispose(); } catch { /* nothing was made */ } throw error; }
          };
          const limits = gpuLimits();
          renderer = Object.keys(limits).length ? await start(limits).catch(() => start({})) : await start({});
          // A device that goes away later (a driver reset, a card unplugged) is not asked for again.
          renderer.onDeviceLost = info => { if (info?.reason !== 'destroyed') gpuFailed(`the graphics device was lost (${info?.message || 'no reason given'})`); };
        } catch (error) {
          // An adapter was offered and the renderer still did not start on it: GLSL draws, here and from now on.
          gpuFailed(error);
          try { renderer?.dispose(); } catch { /* nothing was made */ }
          renderer = null; nodes = false;
          const fallen = chooseBackend({ preference: this.graphics, available: false, failure: gpuFailure() });
          this.backendWhy = fallen.why; this.backendReason = fallen.reason;
        }
      }
      renderer ??= shareShadows(new THREE.WebGLRenderer({ antialias: true, alpha: true, premultipliedAlpha: false }));
      this.backend = nodes ? 'webgpu' : 'webgl';
      renderer.setSize(width, height, true);
      // Full Retina — was previously capped at 1.5, which renders a
      // 2.0-DPR display at 75% native resolution and reads as soft /
      // low-res throughout. Cap at 2 to avoid worst-case 3x cost on
      // ultra-high-density displays.
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      renderer.shadowMap.enabled = true;
      // Filtered by the GPU's comparison sampler. The older soft type is no longer
      // honoured by three and fell back to unfiltered, hard-edged shadows.
      renderer.shadowMap.type = THREE.PCFShadowMap;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.1;
      renderer.useLegacyLights = false;
      renderer.localClippingEnabled = true;
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      this.renderer = markRaw(renderer);
      if (!nodes) renderer.debug.checkShaderErrors = false;
      // WebGPU draws a point as one pixel: every `Points` in the scene, now or later, is drawn as squares instead.
      this._pointSprites = nodes ? spritePoints(this.scene) : null;
      while (el.firstChild && el.firstChild.tagName === "CANVAS") {
        el.removeChild(el.firstChild);
      }
      el.insertBefore(renderer.domElement, el.firstChild);
      const pmremGen = this._pmrem();
      pmremGen.compileEquirectangularShader();
      this.renderer.setClearColor(0x0b1830, 1);
      try {
        const hdrLoader = new HDRLoader();
        const hdrTexture = await hdrLoader.loadAsync(skyHdrUrl);
        hdrTexture.wrapS = hdrTexture.wrapT = THREE.ClampToEdgeWrapping;
        hdrTexture.mapping = THREE.EquirectangularReflectionMapping;
        const envMap = pmremGen.fromEquirectangular(hdrTexture).texture;
        this._envMap = envMap;
        this._baseEnvMap = envMap;
        this._hdrSkyTexture = hdrTexture;
        scene.environment = envMap;
        scene.environmentIntensity = 0.7;
        scene.backgroundIntensity = 0.9;
        this.renderer.toneMappingExposure = 1.1;
      } catch (e) {
        console.warn("HDR Environment failed:", e);
      }
      const controls = new OrbitControls(camera, renderer.domElement);
      controls.addEventListener('start', () => { this._orbitInteracting = true; });
      controls.addEventListener('end', () => { this._orbitInteracting = false; });
      controls.enableDamping = true;
      controls.dampingFactor = 0.07;
      controls.minDistance = 1.0;
      controls.maxDistance = 60.0;
      // Clamp camera above ground. `maxPolarAngle` is the max angle
      // from the orbit target's +Y axis. π/2 = horizontal; anything
      // larger puts the camera below the target. Previous value of
      // `Math.PI * 0.85` (153°) allowed the camera to dip deep below
      // the ground plane. Cap just past horizontal so the user can
      // glance slightly down but never go under the scene.
      controls.maxPolarAngle = Math.PI / 2 + 0.05;
      controls.autoRotate = true;
      controls.autoRotateSpeed = 0.65;
      this.controls = markRaw(controls);
      this._levelNavigation = createLevelNavigation({camera, element:renderer.domElement, orbit:controls,
        onState: state => { this.navigationLocked = state.locked; this.navigationWalking = state.walking; }});
      this.clock = markRaw(new THREE.Clock());
      this.setupSkySphere();
      this.setupCloudShell();
      this.setupStars();
      this.setupCelestialBody();
      this.setupSunRays();
      this.setupLighting();
      this.setupEnvironment();
      this.setupPostProcessing();
      this.setupWeatherSystem();
      if (typeof ResizeObserver !== "undefined") {
        this._ro = new ResizeObserver((entries) => {
          const cr = entries[0]?.contentRect;
          if (!cr || !this.renderer || !this.camera) return;
          const w = Math.max(1, Math.floor(cr.width)),
            h = Math.max(1, Math.floor(cr.height));
          this.camera.aspect = w / h;
          this.camera.updateProjectionMatrix();
          this.renderer.setSize(Math.min(w, 3000), Math.min(h, 3000), true);
          if (this.composer)
            this.composer.setSize(Math.min(w, 3000), Math.min(h, 3000));
        });
        this._ro.observe(el);
      }
      this.initPhysicsWorld();
      this.setupDragControls();
      this.applyEnvironmentPreset(this.currentTimeOfDay || this.initialTimeOfDay || "day");
      this.applyWeatherPreset(this.currentWeather || this.initialWeather || "sunny", { immediate: true });
      this._restoreViewerAtmosphere();
      // Apply the default render-quality preset ("high") — tunable by
      // the user via setRenderQuality("low"|"medium"|"high"|"ultra").
      this.setRenderQuality(this._qualityWanted || "high");
      this.startRenderLoop();
      this.isReady = true;
    },
    setupDragControls() {
      const raycaster = new THREE.Raycaster();
      const mouse = new THREE.Vector2();
      const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
      let dragging = null;
      let dragOffset = new THREE.Vector3();
      const el = this.$refs.threeContainer;

      const getIntersects = (event) => {
        const rect = el.getBoundingClientRect();
        mouse.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
        mouse.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
        raycaster.setFromCamera(mouse, this.camera);

        const draggables = [];
        this.scene.traverse((obj) => {
          if (obj.userData?.isDraggable || obj.parent?.userData?.isDraggable) {
            draggables.push(obj);
          }
        });
        return raycaster.intersectObjects(draggables, true);
      };

      const onMouseDown = (event) => {
        if (this.isLevelScene) return;
        if (event.button !== 2) return; // Right click only
        event.preventDefault();
        const intersects = getIntersects(event);
        if (intersects.length > 0) {
          let target = intersects[0].object;
          // Walk up to find draggable parent (group)
          while (target && !target.userData?.isDraggable && target.parent) {
            target = target.parent;
          }
          if (target?.userData?.isDraggable) {
            this.controls.enabled = false;
            dragging = target;
            plane.setFromNormalAndCoplanarPoint(
              new THREE.Vector3(0, 1, 0),
              intersects[0].point
            );
            const intersection = new THREE.Vector3();
            raycaster.ray.intersectPlane(plane, intersection);
            dragOffset.copy(dragging.position).sub(intersection);
            el.style.cursor = "grabbing";
          }
        }
      };

      const onMouseMove = (event) => {
        if (this.isLevelScene) return;
        if (dragging) {
          const rect = el.getBoundingClientRect();
          mouse.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
          mouse.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
          raycaster.setFromCamera(mouse, this.camera);
          const intersection = new THREE.Vector3();
          if (raycaster.ray.intersectPlane(plane, intersection)) {
            const newPos = intersection.add(dragOffset);
            dragging.position.x = newPos.x;
            dragging.position.z = newPos.z;
            // Update physics body if exists
            if (dragging.userData?.physicsBody) {
              const body = dragging.userData.physicsBody;
              body.position.x = newPos.x;
              body.position.z = newPos.z;
              body.velocity.set(0, 0, 0);
              body.angularVelocity.set(0, 0, 0);
            }
          }
        } else {
          // Hover cursor
          const intersects = getIntersects(event);
          let foundDraggable = false;
          for (const hit of intersects) {
            let target = hit.object;
            while (target && !target.userData?.isDraggable && target.parent)
              target = target.parent;
            if (target?.userData?.isDraggable) {
              foundDraggable = true;
              break;
            }
          }
          el.style.cursor = foundDraggable ? "grab" : "grab";
        }
      };

      const onMouseUp = () => {
        if (dragging) {
          // Apply impulse based on movement if has physics
          if (dragging.userData?.physicsBody) {
            const body = dragging.userData.physicsBody;
            body.wakeUp();
          }
          dragging = null;
          this.controls.enabled = true;
          el.style.cursor = "grab";
        }
      };

      el.addEventListener("mousedown", onMouseDown);
      el.addEventListener("mousemove", onMouseMove);
      el.addEventListener("mouseup", onMouseUp);
      el.addEventListener("mouseleave", onMouseUp);

      this._dragCleanup = () => {
        el.removeEventListener("mousedown", onMouseDown);
        el.removeEventListener("mousemove", onMouseMove);
        el.removeEventListener("mouseup", onMouseUp);
        el.removeEventListener("mouseleave", onMouseUp);
      };
    },
    makePhysicsHelpers() {
      const world = this.physics.world;
      return {
        box({ x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1 }) {
          const shape = new CANNON.Box(new CANNON.Vec3(sx / 2, sy / 2, sz / 2));
          const body = new CANNON.Body({ mass: 0 });
          body.addShape(shape);
          body.position.set(x, y, z);
          world.addBody(body);
          return body;
        },
        bodyForMesh(mesh, mass = 1, shape = null) {
          if (!shape) {
            mesh.geometry.computeBoundingBox();
            const b = mesh.geometry.boundingBox;
            const size = new THREE.Vector3();
            b.getSize(size);
            shape = new CANNON.Box(
              new CANNON.Vec3(size.x / 2, size.y / 2, size.z / 2)
            );
          }
          const body = new CANNON.Body({ mass });
          body.addShape(shape);
          body.position.copy(mesh.position);
          body.quaternion.copy(mesh.quaternion);
          this.physics.world.addBody(body);
          body.__mesh = mesh;
          this.physics.objects.push(body);
          return body;
        },
      };
    },
    /* COMPREHENSIVE HELPERS - Low-poly RPG items, physics, interactivity */
    _getSoftCircleTexture() {
      // Shared soft-edged circular sprite so PointsMaterial renders as
      // rounded motes instead of flat squares. Built once, cached on the
      // component instance.
      if (this.__softCircleTex) return this.__softCircleTex;
      const c = document.createElement("canvas");
      c.width = c.height = 64;
      const g = c.getContext("2d");
      const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      grad.addColorStop(0.0, this._resolveCssColor("--bz-fg", "#ffffff"));
      grad.addColorStop(0.35, "rgba(255,255,255,0.65)");
      grad.addColorStop(0.75, "rgba(255,255,255,0.12)");
      grad.addColorStop(1.0, "rgba(255,255,255,0)");
      g.fillStyle = grad;
      g.fillRect(0, 0, 64, 64);
      const t = new THREE.CanvasTexture(c);
      t.minFilter = THREE.LinearFilter;
      t.magFilter = THREE.LinearFilter;
      t.generateMipmaps = false;
      this.__softCircleTex = t;
      return t;
    },
    _resolveCssColor(name, fallback) {
      const source = this.$el || document.documentElement;
      const value = getComputedStyle(source).getPropertyValue(name).trim();
      return value || fallback;
    },
    createHelpers(addUpdateCallback) {
      const self = this;
      const SOFT = this._getSoftCircleTexture();
      return {
        ...levelEditingHelpers,
        ...productionGeometry,
        ...constructionHelpers,
        assemble,
        // Planned worlds and ready-made game pieces: one call, no generated geometry code.
        ...worldHelpers,
        actor: (kind, options) => buildActor(kind, options, addUpdateCallback),
        // Reusable chamfered geometry; dimensions are centred like BoxGeometry.
        bevelBox: (width = 1, height = 1, depth = 1, radius = .04, segments = 3) =>
          new RoundedBoxGeometry(width, height, depth, Math.max(1, Math.min(6, segments)), Math.min(radius, Math.min(width, height, depth) * .49)),
        // ═══════════════════════════════════════════════════════════════════
        // MATERIAL HELPERS - Realistic & Stylized
        // ═══════════════════════════════════════════════════════════════════
        // Realistic PBR materials
        glass: (color = 0xffffff, o = {}) =>
          new THREE.MeshPhysicalMaterial({
            color,
            metalness: 0,
            roughness: o.roughness ?? 0.05,
            transmission: o.transmission ?? 0.95,
            thickness: o.thickness ?? 0.15,
            ior: o.ior ?? 1.5,
            clearcoat: 1,
            clearcoatRoughness: 0.05,
            transparent: true,
            ...o,
          }),
        gem: (color = 0xff0000, o = {}) =>
          new THREE.MeshPhysicalMaterial({
            color,
            metalness: 0,
            roughness: 0.03,
            transmission: 0.92,
            thickness: 1.5,
            ior: o.ior ?? 1.8,
            clearcoat: 1,
            emissive: color,
            emissiveIntensity: o.glow ?? 0.25,
            transparent: true,
            ...o,
          }),
        metal: (color = 0xffd700, o = {}) =>
          new THREE.MeshPhysicalMaterial({
            color,
            metalness: 1,
            roughness: o.roughness ?? 0.2,
            clearcoat: o.clearcoat ?? 0.8,
            emissive: color,
            emissiveIntensity: o.glow ?? 0.1,
            ...o,
          }),
        matte: (color = 0x888888, o = {}) =>
          new THREE.MeshPhysicalMaterial({
            color,
            metalness: o.metalness ?? 0.05,
            roughness: o.roughness ?? 0.7,
            clearcoat: o.clearcoat ?? 0.2,
            ...o,
          }),
        glow: (color = 0x00ffff, o = {}) =>
          new THREE.MeshPhysicalMaterial({
            color,
            emissive: color,
            emissiveIntensity: o.intensity ?? 0.8,
            metalness: 0,
            roughness: 0.3,
            transparent: true,
            opacity: o.opacity ?? 1,
            ...o,
          }),
        // H.liquid(color, opts) — material only (for manual geometry)
        liquid: (color = 0xff0000, o = {}) =>
          new THREE.MeshPhysicalMaterial({
            color,
            roughness: o.roughness ?? 0.2,
            metalness: 0.02,
            clearcoat: 0.5,
            clearcoatRoughness: 0.1,
            transparent: true,
            opacity: o.opacity ?? 0.88,
            depthWrite: false,
            side: THREE.DoubleSide,
            ...o,
          }),
        // H.fillLiquid(containerMesh, color, opts) — builds liquid geometry that
        // perfectly matches the container's interior. Works by extracting the
        // LatheGeometry profile (or using bbox for other geometry types),
        // trimming at fill height, and capping with a surface disc.
        // fillLevel: 0-1 (default 0.7 = 70% full). inset: shrink factor (default 0.93).
        fillLiquid: (containerMesh, color = 0xff0000, o = {}) => {
          const fill = o.fillLevel ?? 0.7;
          const inset = o.inset ?? 0.93;
          const geo = containerMesh.geometry;
          if (!geo.boundingBox) geo.computeBoundingBox();
          const gBox = geo.boundingBox;
          const gMinY = gBox.min.y;
          const gMaxY = gBox.max.y;
          const gHeight = gMaxY - gMinY;
          const fillY = gMinY + gHeight * fill;

          // Realistic liquid — dense colored body visible through transmission glass.
          // Uses opacity-only transparency (NO transmission) so the glass container's
          // transmission pipeline renders correctly on top. The liquid appears as a
          // solid colored volume; the glass refracts it naturally.
          const liqOpacity = o.opacity ?? 0.88;
          const liquidMat = new THREE.MeshPhysicalMaterial({
            color,
            roughness: 0.2,
            metalness: 0.02,
            clearcoat: 0.5,
            clearcoatRoughness: 0.1,
            transparent: true,
            opacity: liqOpacity,
            depthWrite: false,
            side: THREE.DoubleSide,
          });

          let liquidGeo;
          let surfaceRadius;

          // Try to extract LatheGeometry profile for perfect liquid shape
          if (geo.parameters && geo.parameters.points) {
            const origPoints = geo.parameters.points;
            const segments = geo.parameters.segments || 64;
            const CENTER_THRESH = 0.02; // points with r < this are center-axis closures, not wall

            // Find the INTERIOR WALL of the container: skip center-axis
            // closure points (r ≈ 0) which are structural, not wall geometry.
            // Also skip any points past a neck closure (where r returns to ≈ 0
            // mid-profile, e.g. vials with flared lips above a sealed neck).
            const wallPoints = [];
            let passedFirstWall = false;
            for (let i = 0; i < origPoints.length; i++) {
              const pt = origPoints[i];
              const r = pt.x;

              // Once we've seen real wall points and hit center again, stop —
              // we've reached the neck closure (interior ends here)
              if (passedFirstWall && r < CENTER_THRESH) break;

              // Skip center-axis closure points
              if (r < CENTER_THRESH) continue;

              passedFirstWall = true;

              if (pt.y <= fillY) {
                wallPoints.push(new THREE.Vector2(r * inset, pt.y));
              } else {
                // Interpolate the exact fill-level crossing
                if (i > 0) {
                  const prev = origPoints[i - 1];
                  const prevR = Math.max(prev.x, CENTER_THRESH);
                  if (prev.y < fillY) {
                    const t = (fillY - prev.y) / (pt.y - prev.y);
                    const interpR = prevR + (r - prevR) * t;
                    wallPoints.push(new THREE.Vector2(interpR * inset, fillY));
                  }
                }
                break;
              }
            }

            if (wallPoints.length >= 2) {
              const bottomY = gMinY; // Use geometry bbox min, not first wall point
              surfaceRadius = wallPoints[wallPoints.length - 1].x;

              // Build closed profile: center-bottom → wall bottom-to-top → center-top
              const profile = [new THREE.Vector2(0.001, bottomY)];
              for (const wp of wallPoints) profile.push(wp);
              profile.push(new THREE.Vector2(0.001, fillY));

              liquidGeo = new THREE.LatheGeometry(profile, segments);
            }
          }

          // Fallback for non-Lathe geometries: use a cylinder matching bbox
          if (!liquidGeo) {
            const rX = (gBox.max.x - gBox.min.x) / 2 * inset;
            const rZ = (gBox.max.z - gBox.min.z) / 2 * inset;
            const r = Math.max(rX, rZ);
            const liquidH = gHeight * fill;
            liquidGeo = new THREE.CylinderGeometry(r, r, liquidH, 32, 1, false);
            liquidGeo.translate(0, gMinY + liquidH / 2, 0);
            surfaceRadius = r;
          }

          const liquidMesh = new THREE.Mesh(liquidGeo, liquidMat);
          // Surface disc at fill level (visible meniscus — glossy top of liquid)
          if (!surfaceRadius) surfaceRadius = (gBox.max.x - gBox.min.x) / 2 * inset * 0.9;
          const surfaceGeo = new THREE.CircleGeometry(surfaceRadius, 64);
          const surfaceMat = new THREE.MeshPhysicalMaterial({
            color,
            roughness: 0.05,
            metalness: 0.05,
            clearcoat: 1.0,
            clearcoatRoughness: 0.0,
            transparent: true,
            opacity: liqOpacity * 0.95,
            depthWrite: false,
            side: THREE.DoubleSide,
          });
          const surface = new THREE.Mesh(surfaceGeo, surfaceMat);
          surface.rotation.x = -Math.PI / 2;
          surface.position.y = fillY; // geometry-local — group carries world transform

          // The lathe liquid geometry was authored in the container's
          // GEOMETRY-LOCAL frame (Y values come from the container's
          // bbox). The cleanest way to place it correctly is to make
          // the liquid a CHILD of the container — three.js then handles
          // every transform (tilt, gimbal nesting, animation) for free.
          //
          // We auto-parent here. If the user-level code does
          // `someGroup.add(liquidGroup)` afterwards, three.js will
          // move the liquid out of the container and the engine's
          // _snapLiquidsToContainers post-pass moves it back. So
          // either ignoring the return value or doing the obvious
          // root.add(...) both produce a correctly-placed liquid.
          const group = new THREE.Group();
          group.name = "liquid_fill";
          group.add(liquidMesh);
          group.add(surface);
          // Tag for the post-layout validator. The validator finds the
          // group by name + this userData ref and snaps it back into
          // the container if user code moved it out.
          group.userData.liquidContainer = containerMesh;
          // Auto-parent. Identity local transform — geometry already
          // matches the container's local frame.
          containerMesh.add(group);
          return group;
        },
        fire: (o = {}) =>
          new THREE.MeshPhysicalMaterial({
            color: o.color ?? 0xff6600,
            emissive: o.color ?? 0xff4400,
            emissiveIntensity: o.intensity ?? 1.2,
            metalness: 0,
            roughness: 0.5,
            transparent: true,
            opacity: o.opacity ?? 0.9,
            side: THREE.DoubleSide,
            ...o,
          }),
        ice: (color = 0xaaddff, o = {}) =>
          new THREE.MeshPhysicalMaterial({
            color,
            metalness: 0,
            roughness: 0.15,
            transmission: 0.85,
            thickness: 1.2,
            ior: 1.31,
            clearcoat: 1,
            emissive: 0x88ccff,
            emissiveIntensity: 0.1,
            ...o,
          }),
        lava: (o = {}) =>
          new THREE.MeshPhysicalMaterial({
            color: o.color ?? 0xff2200,
            emissive: 0xff4400,
            emissiveIntensity: o.intensity ?? 1.5,
            metalness: 0.3,
            roughness: 0.6,
            ...o,
          }),
        leather: (color = 0x8b4513, o = {}) =>
          new THREE.MeshPhysicalMaterial({
            color,
            metalness: 0,
            roughness: o.roughness ?? 0.8,
            clearcoat: 0.15,
            ...o,
          }),
        velvet: (color = 0x660066, o = {}) =>
          new THREE.MeshPhysicalMaterial({
            color,
            metalness: 0,
            roughness: 0.95,
            sheen: 1,
            sheenRoughness: 0.3,
            sheenColor: new THREE.Color(color).multiplyScalar(1.5),
            ...o,
          }),

        // LOW-POLY / STYLIZED materials (flat shading, no reflections)
        lowPoly: (color = 0x888888, o = {}) => {
          const m = new THREE.MeshLambertMaterial({
            color,
            flatShading: true,
            ...o,
          });
          return m;
        },
        toon: (color = 0x888888, o = {}) => {
          const m = new THREE.MeshToonMaterial({ color, ...o });
          return m;
        },
        cartoon: (color = 0x888888, o = {}) =>
          new THREE.MeshPhysicalMaterial({
            color,
            metalness: 0,
            roughness: 1,
            clearcoat: 0,
            flatShading: true,
            ...o,
          }),

        // ═══════════════════════════════════════════════════════════════════
        // LIGHT HELPERS
        // ═══════════════════════════════════════════════════════════════════
        light: (color = 0xffffff, intensity = 2, distance = 5) => {
          const l = new THREE.PointLight(color, intensity, distance);
          l.castShadow = false;
          return l;
        },
        spot: (color = 0xffffff, intensity = 2, o = {}) => {
          const l = new THREE.SpotLight(color, intensity);
          l.angle = o.angle ?? Math.PI / 6;
          l.penumbra = o.penumbra ?? 0.3;
          l.distance = o.distance ?? 10;
          return l;
        },

        // ═══════════════════════════════════════════════════════════════════
        // PARTICLE HELPERS (auto-animated)
        // ═══════════════════════════════════════════════════════════════════
        particles: (count = 50, o = {}) => {
          const geo = new THREE.BufferGeometry();
          const pos = new Float32Array(count * 3);
          const spread = o.spread ?? 1,
            baseY = o.baseY ?? 0.5,
            heightRange = o.heightRange ?? 1;
          for (let i = 0; i < count; i++) {
            pos[i * 3] = (Math.random() - 0.5) * spread * 2;
            pos[i * 3 + 1] = baseY + Math.random() * heightRange;
            pos[i * 3 + 2] = (Math.random() - 0.5) * spread * 2;
          }
          geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
          const mat = new THREE.PointsMaterial({
            color: o.color ?? 0xffffff,
            size: o.size ?? 0.05,
            transparent: true,
            opacity: o.opacity ?? 0.8,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            map: SOFT, alphaTest: 0.01, sizeAttenuation: true,
          });
          return new THREE.Points(geo, mat);
        },
        sparks: (count = 30, o = {}) => {
          const geo = new THREE.BufferGeometry();
          const pos = new Float32Array(count * 3);
          const vels = [];
          const spread = o.spread ?? 0.5,
            baseY = o.baseY ?? 0;
          for (let i = 0; i < count; i++) {
            pos[i * 3] = (Math.random() - 0.5) * spread * 2;
            pos[i * 3 + 1] = baseY + Math.random() * 0.5;
            pos[i * 3 + 2] = (Math.random() - 0.5) * spread * 2;
            vels.push({
              x: (Math.random() - 0.5) * 0.3,
              y: 0.5 + Math.random() * 0.8,
              z: (Math.random() - 0.5) * 0.3,
            });
          }
          geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
          const mat = new THREE.PointsMaterial({
            color: o.color ?? 0xff6600,
            size: o.size ?? 0.08,
            transparent: true,
            opacity: 0.9,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            map: SOFT, alphaTest: 0.01, sizeAttenuation: true,
          });
          const pts = new THREE.Points(geo, mat);
          pts.userData = { vels, baseY, maxY: o.maxY ?? 2, spread, excludeFromBBox: true };
          addUpdateCallback(({ deltaTime }) => {
            const p = pts.geometry.attributes.position.array;
            for (let i = 0; i < count; i++) {
              p[i * 3] += pts.userData.vels[i].x * deltaTime;
              p[i * 3 + 1] += pts.userData.vels[i].y * deltaTime;
              p[i * 3 + 2] += pts.userData.vels[i].z * deltaTime;
              if (p[i * 3 + 1] > pts.userData.maxY) {
                p[i * 3] = (Math.random() - 0.5) * pts.userData.spread * 2;
                p[i * 3 + 1] = pts.userData.baseY;
                p[i * 3 + 2] = (Math.random() - 0.5) * pts.userData.spread * 2;
              }
            }
            pts.geometry.attributes.position.needsUpdate = true;
          });
          return pts;
        },
        bubbles: (count = 20, o = {}) => {
          const geo = new THREE.BufferGeometry();
          const pos = new Float32Array(count * 3);
          const vels = [];
          const spread = o.spread ?? 0.3,
            baseY = o.baseY ?? 0,
            height = o.height ?? 1;
          for (let i = 0; i < count; i++) {
            pos[i * 3] = (Math.random() - 0.5) * spread * 2;
            pos[i * 3 + 1] = baseY + Math.random() * height;
            pos[i * 3 + 2] = (Math.random() - 0.5) * spread * 2;
            vels.push({
              y: 0.1 + Math.random() * 0.2,
              wobble: Math.random() * Math.PI * 2,
            });
          }
          geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
          const mat = new THREE.PointsMaterial({
            color: o.color ?? 0xffffff,
            size: o.size ?? 0.04,
            transparent: true,
            opacity: 0.6,
            depthWrite: false,
            map: SOFT, alphaTest: 0.01, sizeAttenuation: true,
          });
          const pts = new THREE.Points(geo, mat);
          pts.userData = { vels, baseY, maxY: baseY + height, spread, excludeFromBBox: true };
          addUpdateCallback(({ deltaTime, time }) => {
            const p = pts.geometry.attributes.position.array;
            for (let i = 0; i < count; i++) {
              p[i * 3] +=
                Math.sin(time * 2 + pts.userData.vels[i].wobble) *
                deltaTime *
                0.1;
              p[i * 3 + 1] += pts.userData.vels[i].y * deltaTime;
              p[i * 3 + 2] +=
                Math.cos(time * 2 + pts.userData.vels[i].wobble) *
                deltaTime *
                0.1;
              if (p[i * 3 + 1] > pts.userData.maxY) {
                p[i * 3] = (Math.random() - 0.5) * pts.userData.spread * 2;
                p[i * 3 + 1] = pts.userData.baseY;
                p[i * 3 + 2] = (Math.random() - 0.5) * pts.userData.spread * 2;
              }
            }
            pts.geometry.attributes.position.needsUpdate = true;
          });
          return pts;
        },
        smoke: (count = 40, o = {}) => {
          const geo = new THREE.BufferGeometry();
          const pos = new Float32Array(count * 3);
          const vels = [];
          const spread = o.spread ?? 0.5,
            baseY = o.baseY ?? 0;
          for (let i = 0; i < count; i++) {
            pos[i * 3] = (Math.random() - 0.5) * spread * 2;
            pos[i * 3 + 1] = baseY + Math.random();
            pos[i * 3 + 2] = (Math.random() - 0.5) * spread * 2;
            vels.push({
              x: (Math.random() - 0.5) * 0.2,
              y: 0.15 + Math.random() * 0.2,
              z: (Math.random() - 0.5) * 0.2,
            });
          }
          geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
          const mat = new THREE.PointsMaterial({
            color: o.color ?? 0x888888,
            size: o.size ?? 0.15,
            transparent: true,
            opacity: 0.4,
            depthWrite: false,
            map: SOFT, alphaTest: 0.01, sizeAttenuation: true,
          });
          const pts = new THREE.Points(geo, mat);
          pts.userData = { vels, baseY, maxY: o.maxY ?? 3, spread, excludeFromBBox: true };
          addUpdateCallback(({ deltaTime }) => {
            const p = pts.geometry.attributes.position.array;
            for (let i = 0; i < count; i++) {
              p[i * 3] += pts.userData.vels[i].x * deltaTime;
              p[i * 3 + 1] += pts.userData.vels[i].y * deltaTime;
              p[i * 3 + 2] += pts.userData.vels[i].z * deltaTime;
              if (p[i * 3 + 1] > pts.userData.maxY) {
                p[i * 3] = (Math.random() - 0.5) * pts.userData.spread * 2;
                p[i * 3 + 1] = pts.userData.baseY;
                p[i * 3 + 2] = (Math.random() - 0.5) * pts.userData.spread * 2;
              }
            }
            pts.geometry.attributes.position.needsUpdate = true;
          });
          return pts;
        },
        dust: (count = 50, o = {}) => {
          const geo = new THREE.BufferGeometry();
          const pos = new Float32Array(count * 3);
          const spread = o.spread ?? 2;
          for (let i = 0; i < count; i++) {
            pos[i * 3] = (Math.random() - 0.5) * spread * 2;
            pos[i * 3 + 1] = Math.random() * 2;
            pos[i * 3 + 2] = (Math.random() - 0.5) * spread * 2;
          }
          geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
          const mat = new THREE.PointsMaterial({
            color: o.color ?? 0xffffee,
            size: o.size ?? 0.03,
            transparent: true,
            opacity: 0.5,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            map: SOFT, alphaTest: 0.01, sizeAttenuation: true,
          });
          const pts = new THREE.Points(geo, mat);
          pts.userData.excludeFromBBox = true;
          addUpdateCallback(({ time }) => {
            const p = pts.geometry.attributes.position.array;
            for (let i = 0; i < count; i++) {
              p[i * 3] += Math.sin(time * 0.5 + i) * 0.001;
              p[i * 3 + 1] += Math.sin(time * 0.3 + i * 0.5) * 0.001;
              p[i * 3 + 2] += Math.cos(time * 0.4 + i) * 0.001;
            }
            pts.geometry.attributes.position.needsUpdate = true;
          });
          return pts;
        },

        // ═══════════════════════════════════════════════════════════════════
        // BASIC MESH HELPERS
        // ═══════════════════════════════════════════════════════════════════
        mesh: (geometry, material) => {
          const m = new THREE.Mesh(geometry, material);
          m.castShadow = true;
          m.receiveShadow = true;
          return m;
        },

        // ═══════════════════════════════════════════════════════════════════
        // LOW-POLY RPG ITEM HELPERS
        // ═══════════════════════════════════════════════════════════════════

        // Crystals & Gems
        crystal: (o = {}) => {
          const sides = o.sides ?? 6,
            height = o.height ?? 0.6,
            radius = o.radius ?? 0.2;
          const geo = new THREE.ConeGeometry(radius, height, sides);
          geo.translate(0, height / 2, 0);
          const mat = o.lowPoly
            ? new THREE.MeshLambertMaterial({
                color: o.color ?? 0x9966ff,
                flatShading: true,
                transparent: true,
                opacity: 0.9,
              })
            : new THREE.MeshPhysicalMaterial({
                color: o.color ?? 0x9966ff,
                transmission: 0.8,
                thickness: 1,
                ior: 1.8,
                roughness: 0.1,
                metalness: 0,
                emissive: o.color ?? 0x9966ff,
                emissiveIntensity: o.glow ?? 0.2,
              });
          const m = new THREE.Mesh(geo, mat);
          m.castShadow = true;
          return m;
        },
        gemstone: (o = {}) => {
          const geo =
            o.shape === "round"
              ? new THREE.IcosahedronGeometry(o.size ?? 0.15, 0)
              : new THREE.OctahedronGeometry(o.size ?? 0.15, 0);
          const mat = o.lowPoly
            ? new THREE.MeshLambertMaterial({
                color: o.color ?? 0xff0066,
                flatShading: true,
              })
            : new THREE.MeshPhysicalMaterial({
                color: o.color ?? 0xff0066,
                transmission: 0.85,
                thickness: 1.5,
                ior: 2.0,
                roughness: 0.05,
                emissive: o.color ?? 0xff0066,
                emissiveIntensity: 0.15,
              });
          const m = new THREE.Mesh(geo, mat);
          m.castShadow = true;
          return m;
        },

        // Coins & Currency
        coin: (o = {}) => {
          const geo = new THREE.CylinderGeometry(
            o.radius ?? 0.15,
            o.radius ?? 0.15,
            o.thickness ?? 0.03,
            o.lowPoly ? 12 : 32
          );
          const mat = o.lowPoly
            ? new THREE.MeshLambertMaterial({
                color: o.color ?? 0xffd700,
                flatShading: true,
              })
            : new THREE.MeshPhysicalMaterial({
                color: o.color ?? 0xffd700,
                metalness: 1,
                roughness: 0.3,
                clearcoat: 0.5,
              });
          const m = new THREE.Mesh(geo, mat);
          m.castShadow = true;
          return m;
        },

        // Heart shape
        heart: (o = {}) => {
          const shape = new THREE.Shape();
          const s = o.size ?? 0.3;
          shape.moveTo(0, s * 0.3);
          shape.bezierCurveTo(0, s * 0.6, -s * 0.5, s * 0.8, -s * 0.5, s * 0.5);
          shape.bezierCurveTo(-s * 0.5, s * 0.2, 0, 0, 0, -s * 0.3);
          shape.bezierCurveTo(0, 0, s * 0.5, s * 0.2, s * 0.5, s * 0.5);
          shape.bezierCurveTo(s * 0.5, s * 0.8, 0, s * 0.6, 0, s * 0.3);
          const geo = new THREE.ExtrudeGeometry(shape, {
            depth: o.depth ?? 0.15,
            bevelEnabled: !o.lowPoly,
            bevelThickness: 0.02,
            bevelSize: 0.02,
            bevelSegments: o.lowPoly ? 1 : 3,
          });
          geo.center();
          const mat = o.lowPoly
            ? new THREE.MeshLambertMaterial({
                color: o.color ?? 0xff3366,
                flatShading: true,
              })
            : new THREE.MeshPhysicalMaterial({
                color: o.color ?? 0xff3366,
                roughness: 0.4,
                metalness: 0.1,
                clearcoat: 0.3,
              });
          const m = new THREE.Mesh(geo, mat);
          m.castShadow = true;
          return m;
        },

        // Star shape
        star: (o = {}) => {
          const points = o.points ?? 5,
            outer = o.outer ?? 0.25,
            inner = o.inner ?? 0.12;
          const shape = new THREE.Shape();
          for (let i = 0; i < points * 2; i++) {
            const r = i % 2 === 0 ? outer : inner;
            const angle = (i / (points * 2)) * Math.PI * 2 - Math.PI / 2;
            if (i === 0) shape.moveTo(Math.cos(angle) * r, Math.sin(angle) * r);
            else shape.lineTo(Math.cos(angle) * r, Math.sin(angle) * r);
          }
          shape.closePath();
          const geo = new THREE.ExtrudeGeometry(shape, {
            depth: o.depth ?? 0.08,
            bevelEnabled: false,
          });
          geo.center();
          const mat = o.lowPoly
            ? new THREE.MeshLambertMaterial({
                color: o.color ?? 0xffdd00,
                flatShading: true,
              })
            : new THREE.MeshPhysicalMaterial({
                color: o.color ?? 0xffdd00,
                metalness: 0.8,
                roughness: 0.3,
              });
          const m = new THREE.Mesh(geo, mat);
          m.castShadow = true;
          return m;
        },

        // Key
        key: (o = {}) => {
          const g = new THREE.Group();
          const mat = o.lowPoly
            ? new THREE.MeshLambertMaterial({
                color: o.color ?? 0xd4a84b,
                flatShading: true,
              })
            : new THREE.MeshPhysicalMaterial({
                color: o.color ?? 0xd4a84b,
                metalness: 0.9,
                roughness: 0.35,
              });
          // Handle (ring)
          const handle = new THREE.Mesh(
            new THREE.TorusGeometry(
              o.handleSize ?? 0.12,
              0.025,
              8,
              o.lowPoly ? 6 : 16
            ),
            mat
          );
          handle.rotation.y = Math.PI / 2;
          handle.position.y = 0.35;
          handle.castShadow = true;
          g.add(handle);
          // Shaft
          const shaft = new THREE.Mesh(
            new THREE.BoxGeometry(0.04, 0.4, 0.02),
            mat
          );
          shaft.position.y = 0.08;
          shaft.castShadow = true;
          g.add(shaft);
          // Teeth
          const teeth1 = new THREE.Mesh(
            new THREE.BoxGeometry(0.08, 0.025, 0.02),
            mat
          );
          teeth1.position.set(0.04, -0.08, 0);
          teeth1.castShadow = true;
          g.add(teeth1);
          const teeth2 = new THREE.Mesh(
            new THREE.BoxGeometry(0.06, 0.025, 0.02),
            mat
          );
          teeth2.position.set(0.03, -0.12, 0);
          teeth2.castShadow = true;
          g.add(teeth2);
          return g;
        },

        // Potion bottles (various shapes)
        potionBottle: (o = {}) => {
          const g = new THREE.Group();
          const shape = o.shape ?? "round"; // round, flask, vial, diamond
          const liquidColor = o.liquidColor ?? 0xff3333;
          const glassColor = o.glassColor ?? 0xaaddff;
          let bottleGeo, liquidGeo;

          if (shape === "round") {
            bottleGeo = new THREE.SphereGeometry(
              0.25,
              o.lowPoly ? 8 : 24,
              o.lowPoly ? 6 : 18
            );
            bottleGeo.scale(1, 1.05, 1); // Less stretched
            liquidGeo = new THREE.SphereGeometry(
              0.23, // A bit larger
              o.lowPoly ? 8 : 24,
              o.lowPoly ? 6 : 18
            );
            liquidGeo.scale(1, 0.95, 1); // Scaled to fit

          } else if (shape === "flask") {
            bottleGeo = new THREE.CylinderGeometry(
              0.08,
              0.22,
              0.5,
              o.lowPoly ? 8 : 16
            );
            liquidGeo = new THREE.CylinderGeometry(
              0.06,
              0.19,
              0.42,
              o.lowPoly ? 8 : 16
            );
          } else if (shape === "vial") {
            bottleGeo = new THREE.CylinderGeometry(
              0.08,
              0.08,
              0.5,
              o.lowPoly ? 8 : 16
            );
            liquidGeo = new THREE.CylinderGeometry(
              0.065,
              0.065,
              0.4,
              o.lowPoly ? 8 : 16
            );
          } else {
            // diamond
            bottleGeo = new THREE.OctahedronGeometry(0.25, 0);
            bottleGeo.scale(1, 1.5, 1);
            liquidGeo = new THREE.OctahedronGeometry(0.21, 0);
            liquidGeo.scale(1, 1.4, 1);
          }

          // Liquid FIRST (inside)
          const liqMat = o.lowPoly
            ? new THREE.MeshLambertMaterial({
                color: liquidColor,
                flatShading: true,
              })
            : new THREE.MeshPhysicalMaterial({
                color: liquidColor,
                transmission: 0.5,
                thickness: 1,
                ior: 1.33,
                roughness: 0.1,
                emissive: o.glow ? liquidColor : 0x000000,
                emissiveIntensity: o.glow ? 0.4 : 0,
              });
          const liquid = new THREE.Mesh(liquidGeo, liqMat);
                    bottleGeo.computeBoundingBox();
          liquidGeo.computeBoundingBox();
          const bottleMinY = bottleGeo.boundingBox.min.y;
          const liquidHeight = liquidGeo.boundingBox.max.y - liquidGeo.boundingBox.min.y;
          liquid.position.y = 0.35 + bottleMinY + liquidHeight / 2 + 0.02; // a bit of margin
          liquid.castShadow = true;
          g.add(liquid);

          // Glass bottle SECOND (outside) - needs to render after liquid
          const glassMat = o.lowPoly
            ? new THREE.MeshLambertMaterial({
                color: glassColor,
                transparent: true,
                opacity: 0.35,
                flatShading: true,
                depthWrite: false,
              })
            : new THREE.MeshPhysicalMaterial({
                color: glassColor,
                transmission: 0.9,
                thickness: 0.5,
                ior: 1.5,
                roughness: 0.05,
                transparent: true,
              });
          const bottle = new THREE.Mesh(bottleGeo, glassMat);
          bottle.position.y = 0.35;
          bottle.castShadow = true;
          bottle.renderOrder = 1;
          g.add(bottle);

          // Cork
          const corkMat = o.lowPoly
            ? new THREE.MeshLambertMaterial({
                color: 0x8b5a2b,
                flatShading: true,
              })
            : new THREE.MeshPhysicalMaterial({
                color: 0x8b5a2b,
                roughness: 0.9,
              });
          const corkY =
            shape === "round" ? 0.65 : shape === "diamond" ? 0.72 : 0.62;
          const cork = new THREE.Mesh(
            new THREE.CylinderGeometry(0.06, 0.07, 0.08, o.lowPoly ? 8 : 12),
            corkMat
          );
          cork.position.y = corkY;
          cork.castShadow = true;
          g.add(cork);

          // Glow light for non-lowpoly or if explicitly requested
          if (o.glow) {
            const glow = new THREE.PointLight(
              liquidColor,
              o.lowPoly ? 1.0 : 1.5,
              2
            );
            glow.position.y = 0.35;
            g.add(glow);
          }

          // Diamonds
          if (o.diamonds) {
            const diamondGeo = new THREE.OctahedronGeometry(0.02, 0);
            const diamondMat = new THREE.MeshPhysicalMaterial({
              color: 0xffffff,
              transmission: 1.0,
              ior: 2.4,
              roughness: 0,
            });
            for (let i = 0; i < 5; i++) {
              const diamond = new THREE.Mesh(diamondGeo, diamondMat);
              diamond.position.set(
                (Math.random() - 0.5) * 0.2,
                (Math.random() - 0.5) * 0.2 + 0.2,
                (Math.random() - 0.5) * 0.2
              );
              diamond.rotation.set(
                Math.random() * Math.PI,
                Math.random() * Math.PI,
                Math.random() * Math.PI
              );
              g.add(diamond);
            }
          }

          // Liquid physics sloshing effect
          g.userData.liquid = liquid;
          g.userData.bottle = bottle;
          let time = 0;
          const liquidUpdate = ({ deltaTime }) => {
            time += deltaTime;
            const { liquid, bottle, lastPos } = g.userData;
            if (!liquid || !bottle) return;

            if (!lastPos) {
              g.userData.lastPos = new THREE.Vector3();
              bottle.getWorldPosition(g.userData.lastPos);
            }

            const currentPos = bottle.getWorldPosition(new THREE.Vector3());
            const velocity = new THREE.Vector3()
              .subVectors(currentPos, g.userData.lastPos)
              .divideScalar(deltaTime);
            g.userData.lastPos.copy(currentPos);

            // Sloshing effect
            liquid.rotation.z = -velocity.x * 0.5;
            liquid.rotation.x = velocity.z * 0.5;

            // Gentle bobbing
            const initialY = 0.35 + bottleMinY + liquidHeight / 2 + 0.02;
            liquid.position.y = initialY + Math.sin(time * 5) * 0.005;
          };

          if (o.addUpdateCallback) {
            o.addUpdateCallback(liquidUpdate);
          }

          return g;
        },

        // Sword
        sword: (o = {}) => {
          const g = new THREE.Group();
          const bladeMat = o.lowPoly
            ? new THREE.MeshLambertMaterial({
                color: o.bladeColor ?? 0xcccccc,
                flatShading: true,
              })
            : new THREE.MeshPhysicalMaterial({
                color: o.bladeColor ?? 0xcccccc,
                metalness: 1,
                roughness: 0.2,
                clearcoat: 0.8,
              });
          const handleMat = o.lowPoly
            ? new THREE.MeshLambertMaterial({
                color: o.handleColor ?? 0x4a3728,
                flatShading: true,
              })
            : new THREE.MeshPhysicalMaterial({
                color: o.handleColor ?? 0x4a3728,
                roughness: 0.8,
              });
          const guardMat = o.lowPoly
            ? new THREE.MeshLambertMaterial({
                color: o.guardColor ?? 0xffd700,
                flatShading: true,
              })
            : new THREE.MeshPhysicalMaterial({
                color: o.guardColor ?? 0xffd700,
                metalness: 0.9,
                roughness: 0.3,
              });

          // Blade
          const bladeLen = o.bladeLength ?? 0.8;
          const blade = new THREE.Mesh(
            new THREE.BoxGeometry(0.08, bladeLen, 0.02),
            bladeMat
          );
          blade.position.y = bladeLen / 2 + 0.15;
          blade.castShadow = true;
          g.add(blade);
          // Guard
          const guard = new THREE.Mesh(
            new THREE.BoxGeometry(0.25, 0.04, 0.06),
            guardMat
          );
          guard.position.y = 0.12;
          guard.castShadow = true;
          g.add(guard);
          // Handle
          const handle = new THREE.Mesh(
            new THREE.CylinderGeometry(0.03, 0.035, 0.18, o.lowPoly ? 6 : 12),
            handleMat
          );
          handle.position.y = 0;
          handle.castShadow = true;
          g.add(handle);
          // Pommel
          const pommel = new THREE.Mesh(
            new THREE.SphereGeometry(
              0.04,
              o.lowPoly ? 6 : 12,
              o.lowPoly ? 4 : 8
            ),
            guardMat
          );
          pommel.position.y = -0.12;
          pommel.castShadow = true;
          g.add(pommel);

          return g;
        },

        // Axe
        axe: (o = {}) => {
          const g = new THREE.Group();
          const bladeMat = o.lowPoly
            ? new THREE.MeshLambertMaterial({
                color: o.bladeColor ?? 0x888888,
                flatShading: true,
              })
            : new THREE.MeshPhysicalMaterial({
                color: o.bladeColor ?? 0x888888,
                metalness: 0.9,
                roughness: 0.3,
              });
          const handleMat = o.lowPoly
            ? new THREE.MeshLambertMaterial({
                color: o.handleColor ?? 0x5c4033,
                flatShading: true,
              })
            : new THREE.MeshPhysicalMaterial({
                color: o.handleColor ?? 0x5c4033,
                roughness: 0.85,
              });

          // Handle
          const handle = new THREE.Mesh(
            new THREE.CylinderGeometry(0.03, 0.04, 0.7, o.lowPoly ? 6 : 12),
            handleMat
          );
          handle.castShadow = true;
          g.add(handle);
          // Axe head (wedge shape)
          const headShape = new THREE.Shape();
          headShape.moveTo(0, -0.15);
          headShape.lineTo(0.2, -0.12);
          headShape.lineTo(0.25, 0);
          headShape.lineTo(0.2, 0.12);
          headShape.lineTo(0, 0.15);
          headShape.lineTo(0, -0.15);
          const headGeo = new THREE.ExtrudeGeometry(headShape, {
            depth: 0.04,
            bevelEnabled: false,
          });
          headGeo.center();
          const head = new THREE.Mesh(headGeo, bladeMat);
          head.position.set(0.12, 0.28, 0);
          head.rotation.y = Math.PI / 2;
          head.castShadow = true;
          g.add(head);

          return g;
        },

        // Shield
        shield: (o = {}) => {
          const g = new THREE.Group();
          const shape = o.shape ?? "heater"; // heater, round, kite
          const frameMat = o.lowPoly
            ? new THREE.MeshLambertMaterial({
                color: o.frameColor ?? 0x222222,
                flatShading: true,
              })
            : new THREE.MeshPhysicalMaterial({
                color: o.frameColor ?? 0x222222,
                metalness: 0.3,
                roughness: 0.7,
              });
          const faceMat = o.lowPoly
            ? new THREE.MeshLambertMaterial({
                color: o.faceColor ?? 0xcc2222,
                flatShading: true,
              })
            : new THREE.MeshPhysicalMaterial({
                color: o.faceColor ?? 0xcc2222,
                metalness: 0.2,
                roughness: 0.6,
              });
          const trimMat = o.lowPoly
            ? new THREE.MeshLambertMaterial({
                color: o.trimColor ?? 0xffd700,
                flatShading: true,
              })
            : new THREE.MeshPhysicalMaterial({
                color: o.trimColor ?? 0xffd700,
                metalness: 0.9,
                roughness: 0.3,
              });

          let shieldGeo;
          if (shape === "round") {
            shieldGeo = new THREE.CylinderGeometry(
              0.4,
              0.4,
              0.06,
              o.lowPoly ? 12 : 32
            );
            shieldGeo.rotateX(Math.PI / 2);
          } else {
            // Heater/kite shield shape
            const s = new THREE.Shape();
            s.moveTo(0, 0.5);
            s.quadraticCurveTo(0.35, 0.45, 0.35, 0.2);
            s.lineTo(0.3, -0.2);
            s.quadraticCurveTo(0.15, -0.5, 0, -0.55);
            s.quadraticCurveTo(-0.15, -0.5, -0.3, -0.2);
            s.lineTo(-0.35, 0.2);
            s.quadraticCurveTo(-0.35, 0.45, 0, 0.5);
            shieldGeo = new THREE.ExtrudeGeometry(s, {
              depth: 0.08,
              bevelEnabled: true,
              bevelThickness: 0.02,
              bevelSize: 0.02,
              bevelSegments: o.lowPoly ? 1 : 2,
            });
            shieldGeo.center();
          }

          const shield = new THREE.Mesh(shieldGeo, faceMat);
          shield.castShadow = true;
          g.add(shield);

          // Center boss/medallion
          const boss = new THREE.Mesh(
            new THREE.SphereGeometry(
              0.08,
              o.lowPoly ? 8 : 16,
              o.lowPoly ? 6 : 12
            ),
            trimMat
          );
          boss.position.z = 0.06;
          boss.castShadow = true;
          g.add(boss);

          // Studs around edge
          if (o.studs !== false) {
            const studCount = o.lowPoly ? 8 : 12;
            for (let i = 0; i < studCount; i++) {
              const angle = (i / studCount) * Math.PI * 2;
              const r = shape === "round" ? 0.35 : 0.32;
              const stud = new THREE.Mesh(
                new THREE.SphereGeometry(0.025, 6, 4),
                trimMat
              );
              stud.position.set(
                Math.sin(angle) * r,
                Math.cos(angle) * r * (shape === "round" ? 1 : 0.9),
                0.05
              );
              stud.castShadow = true;
              g.add(stud);
            }
          }

          return g;
        },

        // Book
        book: (o = {}) => {
          const g = new THREE.Group();
          const coverMat = o.lowPoly
            ? new THREE.MeshLambertMaterial({
                color: o.coverColor ?? 0x8b4513,
                flatShading: true,
              })
            : new THREE.MeshPhysicalMaterial({
                color: o.coverColor ?? 0x8b4513,
                roughness: 0.8,
              });
          const pageMat = o.lowPoly
            ? new THREE.MeshLambertMaterial({
                color: 0xfff8dc,
                flatShading: true,
              })
            : new THREE.MeshPhysicalMaterial({
                color: 0xfff8dc,
                roughness: 0.9,
              });
          const trimMat = o.lowPoly
            ? new THREE.MeshLambertMaterial({
                color: o.trimColor ?? 0xffd700,
                flatShading: true,
              })
            : new THREE.MeshPhysicalMaterial({
                color: o.trimColor ?? 0xffd700,
                metalness: 0.8,
                roughness: 0.3,
              });

          if (o.open) {
            // Open book
            const leftCover = new THREE.Mesh(
              new THREE.BoxGeometry(0.35, 0.03, 0.45),
              coverMat
            );
            leftCover.position.set(-0.18, 0.015, 0);
            leftCover.rotation.z = -0.1;
            leftCover.castShadow = true;
            g.add(leftCover);
            const rightCover = new THREE.Mesh(
              new THREE.BoxGeometry(0.35, 0.03, 0.45),
              coverMat
            );
            rightCover.position.set(0.18, 0.015, 0);
            rightCover.rotation.z = 0.1;
            rightCover.castShadow = true;
            g.add(rightCover);
            const pages = new THREE.Mesh(
              new THREE.BoxGeometry(0.32, 0.08, 0.42),
              pageMat
            );
            pages.position.y = 0.05;
            pages.castShadow = true;
            g.add(pages);
          } else {
            // Closed book
            const cover = new THREE.Mesh(
              new THREE.BoxGeometry(0.3, 0.08, 0.4),
              coverMat
            );
            cover.castShadow = true;
            g.add(cover);
            const pages = new THREE.Mesh(
              new THREE.BoxGeometry(0.28, 0.06, 0.38),
              pageMat
            );
            pages.position.x = 0.01;
            pages.castShadow = true;
            g.add(pages);
            const spine = new THREE.Mesh(
              new THREE.BoxGeometry(0.02, 0.082, 0.402),
              trimMat
            );
            spine.position.x = -0.15;
            spine.castShadow = true;
            g.add(spine);
          }

          return g;
        },

        // Scroll
        scroll: (o = {}) => {
          const g = new THREE.Group();
          const paperMat = o.lowPoly
            ? new THREE.MeshLambertMaterial({
                color: o.color ?? 0xfff5e1,
                flatShading: true,
              })
            : new THREE.MeshPhysicalMaterial({
                color: o.color ?? 0xfff5e1,
                roughness: 0.85,
              });
          const woodMat = o.lowPoly
            ? new THREE.MeshLambertMaterial({
                color: 0x5c4033,
                flatShading: true,
              })
            : new THREE.MeshPhysicalMaterial({
                color: 0x5c4033,
                roughness: 0.8,
              });

          // Paper roll
          const paper = new THREE.Mesh(
            new THREE.CylinderGeometry(0.08, 0.08, 0.5, o.lowPoly ? 8 : 16),
            paperMat
          );
          paper.rotation.z = Math.PI / 2;
          paper.castShadow = true;
          g.add(paper);
          // Wooden ends
          const end1 = new THREE.Mesh(
            new THREE.CylinderGeometry(0.03, 0.03, 0.55, o.lowPoly ? 6 : 12),
            woodMat
          );
          end1.rotation.z = Math.PI / 2;
          end1.castShadow = true;
          g.add(end1);
          // End caps
          const cap1 = new THREE.Mesh(
            new THREE.SphereGeometry(0.04, 6, 4),
            woodMat
          );
          cap1.position.x = 0.28;
          cap1.castShadow = true;
          g.add(cap1);
          const cap2 = cap1.clone();
          cap2.position.x = -0.28;
          g.add(cap2);

          return g;
        },

        // Chest
        chest: (o = {}) => {
          const g = new THREE.Group();
          const woodMat = o.lowPoly
            ? new THREE.MeshLambertMaterial({
                color: o.woodColor ?? 0x6b4423,
                flatShading: true,
              })
            : new THREE.MeshPhysicalMaterial({
                color: o.woodColor ?? 0x6b4423,
                roughness: 0.75,
              });
          const metalMat = o.lowPoly
            ? new THREE.MeshLambertMaterial({
                color: o.metalColor ?? 0xffd700,
                flatShading: true,
              })
            : new THREE.MeshPhysicalMaterial({
                color: o.metalColor ?? 0xffd700,
                metalness: 0.9,
                roughness: 0.3,
              });

          const w = o.width ?? 0.5,
            h = o.height ?? 0.3,
            d = o.depth ?? 0.35;

          // Base
          const base = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), woodMat);
          base.position.y = h / 2;
          base.castShadow = true;
          g.add(base);

          // Lid (curved top)
          const lidGeo = new THREE.CylinderGeometry(
            d / 2,
            d / 2,
            w,
            o.lowPoly ? 8 : 16,
            1,
            false,
            0,
            Math.PI
          );
          lidGeo.rotateZ(Math.PI / 2);
          const lid = new THREE.Mesh(lidGeo, woodMat);
          lid.position.y = h;
          lid.castShadow = true;
          if (o.open) {
            lid.rotation.x = -0.8;
            lid.position.z = -d / 2 + 0.05;
            lid.position.y = h + 0.1;
          }
          g.add(lid);

          // Metal bands
          const band1 = new THREE.Mesh(
            new THREE.BoxGeometry(w + 0.02, 0.04, d + 0.02),
            metalMat
          );
          band1.position.y = h / 3;
          band1.castShadow = true;
          g.add(band1);
          const band2 = band1.clone();
          band2.position.y = (2 * h) / 3;
          g.add(band2);

          // Lock
          const lock = new THREE.Mesh(
            new THREE.BoxGeometry(0.06, 0.08, 0.03),
            metalMat
          );
          lock.position.set(0, h, d / 2 + 0.02);
          lock.castShadow = true;
          g.add(lock);

          // Corner studs
          const corners = [
            [w / 2, 0, d / 2],
            [-w / 2, 0, d / 2],
            [w / 2, 0, -d / 2],
            [-w / 2, 0, -d / 2],
          ];
          corners.forEach(([x, y, z]) => {
            const stud = new THREE.Mesh(
              new THREE.SphereGeometry(0.025, 6, 4),
              metalMat
            );
            stud.position.set(x * 0.95, y + 0.03, z * 0.95);
            stud.castShadow = true;
            g.add(stud);
          });

          return g;
        },

        // Crown
        crown: (o = {}) => {
          const g = new THREE.Group();
          const goldMat = o.lowPoly
            ? new THREE.MeshLambertMaterial({
                color: o.color ?? 0xffd700,
                flatShading: true,
              })
            : new THREE.MeshPhysicalMaterial({
                color: o.color ?? 0xffd700,
                metalness: 1,
                roughness: 0.2,
                clearcoat: 0.5,
              });
          const gemMat = o.lowPoly
            ? new THREE.MeshLambertMaterial({
                color: o.gemColor ?? 0xff0000,
                flatShading: true,
              })
            : new THREE.MeshPhysicalMaterial({
                color: o.gemColor ?? 0xff0000,
                transmission: 0.8,
                ior: 1.8,
                roughness: 0.1,
              });

          // Base ring
          const base = new THREE.Mesh(
            new THREE.TorusGeometry(
              0.2,
              0.04,
              o.lowPoly ? 6 : 12,
              o.lowPoly ? 12 : 32
            ),
            goldMat
          );
          base.rotation.x = Math.PI / 2;
          base.castShadow = true;
          g.add(base);

          // Points
          const pointCount = o.points ?? 5;
          for (let i = 0; i < pointCount; i++) {
            const angle = (i / pointCount) * Math.PI * 2;
            const point = new THREE.Mesh(
              new THREE.ConeGeometry(0.04, 0.15, o.lowPoly ? 4 : 8),
              goldMat
            );
            point.position.set(
              Math.cos(angle) * 0.2,
              0.1,
              Math.sin(angle) * 0.2
            );
            point.castShadow = true;
            g.add(point);
            // Gem on each point
            const gem = new THREE.Mesh(
              new THREE.SphereGeometry(0.025, 6, 4),
              gemMat
            );
            gem.position.set(
              Math.cos(angle) * 0.2,
              0.18,
              Math.sin(angle) * 0.2
            );
            gem.castShadow = true;
            g.add(gem);
          }

          return g;
        },

        // Ring (jewelry)
        ring: (radius = 0.15, tube = 0.04, mat = null) => {
          const m = new THREE.Mesh(
            new THREE.TorusGeometry(radius, tube, 16, 32),
            mat ||
              new THREE.MeshPhysicalMaterial({
                color: 0xffd700,
                metalness: 1,
                roughness: 0.2,
                clearcoat: 0.8,
              })
          );
          m.castShadow = true;
          return m;
        },

        // Chain
        chain: (length = 5, linkSize = 0.08, mat = null) => {
          const g = new THREE.Group();
          const m =
            mat ||
            new THREE.MeshPhysicalMaterial({
              color: 0xcccccc,
              metalness: 0.9,
              roughness: 0.3,
            });
          for (let i = 0; i < length; i++) {
            const link = new THREE.Mesh(
              new THREE.TorusGeometry(linkSize, linkSize * 0.3, 8, 16),
              m
            );
            link.position.y = -i * linkSize * 1.8;
            link.rotation.x = i % 2 === 0 ? 0 : Math.PI / 2;
            link.castShadow = true;
            g.add(link);
          }
          return g;
        },

        // Rope
        rope: (points, radius = 0.02, mat = null) => {
          const curve = new THREE.CatmullRomCurve3(
            points.map((p) => new THREE.Vector3(p[0], p[1], p[2]))
          );
          const mesh = new THREE.Mesh(
            new THREE.TubeGeometry(curve, 20, radius, 8, false),
            mat ||
              new THREE.MeshPhysicalMaterial({
                color: 0x8b7355,
                roughness: 0.9,
                metalness: 0,
              })
          );
          mesh.castShadow = true;
          return mesh;
        },

        // Plank
        plank: (w = 1, h = 0.1, d = 0.3, mat = null) => {
          const mesh = new THREE.Mesh(
            new THREE.BoxGeometry(w, h, d),
            mat ||
              new THREE.MeshPhysicalMaterial({
                color: 0x8b6914,
                roughness: 0.7,
                metalness: 0.05,
                clearcoat: 0.2,
              })
          );
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          return mesh;
        },

        // Flame (animated)
        flame: (o = {}) => {
          const g = new THREE.Group();
          const h = o.height ?? 0.5,
            r = o.radius ?? 0.15;
          const inner = new THREE.Mesh(
            new THREE.ConeGeometry(r * 0.6, h * 0.8, 8),
            new THREE.MeshBasicMaterial({
              color: 0xffff00,
              transparent: true,
              opacity: 0.9,
            })
          );
          inner.position.y = h * 0.4;
          g.add(inner);
          const outer = new THREE.Mesh(
            new THREE.ConeGeometry(r, h, 8),
            new THREE.MeshBasicMaterial({
              color: 0xff6600,
              transparent: true,
              opacity: 0.7,
            })
          );
          outer.position.y = h * 0.5;
          g.add(outer);
          const light = new THREE.PointLight(0xff6600, 1, 3);
          light.position.y = h * 0.3;
          g.add(light);
          addUpdateCallback(({ time }) => {
            const f = 0.9 + Math.sin(time * 15) * 0.1;
            inner.scale.set(f, 1 + Math.sin(time * 12) * 0.1, f);
            outer.scale.set(f * 0.95, 1 + Math.sin(time * 10) * 0.15, f * 0.95);
            light.intensity = 0.8 + Math.sin(time * 20) * 0.3;
          });
          return g;
        },

        // ═══════════════════════════════════════════════════════════════════
        // LIQUID HELPERS
        // ═══════════════════════════════════════════════════════════════════
        liquidVolume: (o = {}) => {
          const width = o.width ?? 0.5,
            height = o.height ?? 0.5,
            depth = o.depth ?? 0.5,
            color = o.color ?? 0xff0000,
            segments = o.segments ?? 16;
          const geo = new THREE.BoxGeometry(
            width,
            height,
            depth,
            segments,
            segments,
            segments
          );
          const mat = new THREE.MeshPhysicalMaterial({
            color,
            metalness: 0.1,
            roughness: 0.1,
            transmission: o.transmission ?? 0.6,
            thickness: 2,
            ior: 1.33,
            clearcoat: 0.8,
            emissive: o.glow ? color : 0x000000,
            emissiveIntensity: o.glowIntensity ?? 0.3,
            transparent: true,
          });
          const mesh = new THREE.Mesh(geo, mat);
          mesh.castShadow = true;
          const posAttr = mesh.geometry.attributes.position;
          const origY = new Float32Array(posAttr.count);
          for (let i = 0; i < posAttr.count; i++) {
            origY[i] = posAttr.getY(i);
          }
          mesh.userData = {
            origY,
            waveSpeed: o.waveSpeed ?? 2,
            waveHeight: o.waveHeight ?? 0.02,
            height,
          };
          addUpdateCallback(({ time }) => {
            const pos = mesh.geometry.attributes.position;
            for (let i = 0; i < pos.count; i++) {
              const x = pos.getX(i),
                z = pos.getZ(i);
              if (mesh.userData.origY[i] > mesh.userData.height * 0.4) {
                const wave =
                  Math.sin(x * 5 + time * mesh.userData.waveSpeed) *
                  Math.cos(z * 5 + time * mesh.userData.waveSpeed) *
                  mesh.userData.waveHeight;
                pos.setY(i, mesh.userData.origY[i] + wave);
              }
            }
            pos.needsUpdate = true;
            mesh.geometry.computeVertexNormals();
          });
          return mesh;
        },
        liquidSphere: (o = {}) => {
          const radius = o.radius ?? 0.35,
            color = o.color ?? 0xff0000;
          const geo = new THREE.SphereGeometry(radius, 32, 32);
          if (o.scaleY) geo.scale(1, o.scaleY, 1);
          const mat = new THREE.MeshPhysicalMaterial({
            color,
            metalness: 0.1,
            roughness: 0.1,
            transmission: o.transmission ?? 0.6,
            thickness: 2,
            ior: 1.33,
            clearcoat: 0.8,
            emissive: o.glow ? color : 0x000000,
            emissiveIntensity: o.glowIntensity ?? 0.3,
            transparent: true,
          });
          const mesh = new THREE.Mesh(geo, mat);
          mesh.castShadow = true;
          return mesh;
        },

        // ═══════════════════════════════════════════════════════════════════
        // PHYSICS HELPERS
        // ═══════════════════════════════════════════════════════════════════
        // Add physics body to a mesh (makes it interactive/movable)
        addPhysics: (mesh, o = {}) => {
          if (!self.physics.world) return mesh;
          const mass = o.mass ?? 1;
          const shape = o.shape ?? "box";
          let cannonShape;

          mesh.geometry.computeBoundingBox();
          const bb = mesh.geometry.boundingBox;
          const size = new THREE.Vector3();
          bb.getSize(size);

          if (shape === "sphere") {
            cannonShape = new CANNON.Sphere(
              (Math.max(size.x, size.y, size.z) / 2) * (o.scale ?? 1)
            );
          } else if (shape === "cylinder") {
            cannonShape = new CANNON.Cylinder(
              size.x / 2,
              size.x / 2,
              size.y,
              12
            );
          } else {
            cannonShape = new CANNON.Box(
              new CANNON.Vec3(
                (size.x / 2) * (o.scale ?? 1),
                (size.y / 2) * (o.scale ?? 1),
                (size.z / 2) * (o.scale ?? 1)
              )
            );
          }

          const body = new CANNON.Body({ mass, shape: cannonShape });
          body.position.copy(mesh.position);
          body.quaternion.copy(mesh.quaternion);

          if (o.friction !== undefined)
            body.material = new CANNON.Material({ friction: o.friction });
          if (o.restitution !== undefined) body.restitution = o.restitution;

          self.physics.world.addBody(body);
          body.__mesh = mesh;
          self.physics.objects.push(body);

          mesh.userData.physicsBody = body;
          mesh.userData.isDraggable = o.draggable !== false;

          return mesh;
        },

        // Make an entire group draggable (adds physics to main body)
        makeDraggable: (group, o = {}) => {
          group.userData.isDraggable = true;
          group.userData.dragConfig = o;
          return group;
        },
      };
    },
    _skyColor(hex, alpha = 1) {
      const c = new THREE.Color(hex);
      const r = Math.round(THREE.MathUtils.clamp(c.r, 0, 1) * 255);
      const g = Math.round(THREE.MathUtils.clamp(c.g, 0, 1) * 255);
      const b = Math.round(THREE.MathUtils.clamp(c.b, 0, 1) * 255);
      return `rgba(${r}, ${g}, ${b}, ${alpha})`;
    },
    _mixSkyColor(baseHex, tintHex, amount = 0, dim = 1, lift = 1) {
      const c = new THREE.Color(baseHex);
      const tint = new THREE.Color(tintHex);
      c.lerp(tint, THREE.MathUtils.clamp(amount, 0, 1));
      c.multiplyScalar(dim * lift);
      c.r = THREE.MathUtils.clamp(c.r, 0, 1);
      c.g = THREE.MathUtils.clamp(c.g, 0, 1);
      c.b = THREE.MathUtils.clamp(c.b, 0, 1);
      return c;
    },
    _paintCloudWisp(ctx, x, y, width, height, color, alpha, seed = 0) {
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.globalCompositeOperation = "source-over";
      const steps = 8;
      for (let i = 0; i < steps; i++) {
        const t = i / (steps - 1);
        const cx = x + (t - 0.5) * width + Math.sin(seed + i * 1.7) * width * 0.035;
        const cy = y + Math.sin(seed * 0.7 + i * 1.3) * height * 0.22;
        const rx = width * (0.19 + 0.035 * Math.sin(seed + i));
        const ry = height * (0.58 + 0.12 * Math.cos(seed + i * 0.9));
        const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(rx, ry));
        grad.addColorStop(0, this._skyColor(color, 0.58));
        grad.addColorStop(0.46, this._skyColor(color, 0.24));
        grad.addColorStop(1, this._skyColor(color, 0));
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.ellipse(cx, cy, rx, ry, -0.05 + Math.sin(seed) * 0.08, 0, Math.PI * 2);
        ctx.fill();
      }
      const lowerShade = ctx.createLinearGradient(0, y - height * 0.15, 0, y + height * 0.9);
      lowerShade.addColorStop(0, "rgba(255,255,255,0)");
      lowerShade.addColorStop(1, "rgba(60,68,84,0.16)");
      ctx.globalCompositeOperation = "multiply";
      ctx.fillStyle = lowerShade;
      ctx.fillRect(x - width * 0.58, y - height * 0.1, width * 1.16, height * 1.1);
      ctx.restore();
    },
    _paintSkyTexture(time = this.clock?.elapsedTime || 0) {
      if (!this._skyCanvas || !this._skyCtx) return;
      const p = this._presets[this.currentTimeOfDay || "day"] || this._presets.day;
      const weather = this._weatherPresets[this.currentWeather || "sunny"] || this._weatherPresets.sunny || {};
      const weatherTints = {
        sunny:    { tint: 0xbfd4e8, mix: 0.00, cloud: 0xffffff, fog: 0.00 },
        cloudy:   { tint: 0x9aa2b0, mix: 0.38, cloud: 0xf0f4f8, fog: 0.10 },
        rainy:    { tint: 0x545b68, mix: 0.68, cloud: 0xaeb6c1, fog: 0.22 },
        stormy:   { tint: 0x303a4a, mix: 0.82, cloud: 0x838d9b, fog: 0.32 },
        snowy:    { tint: 0xb8c4d2, mix: 0.50, cloud: 0xf8fbff, fog: 0.22 },
        blizzard: { tint: 0x8a94a5, mix: 0.78, cloud: 0xdce4ee, fog: 0.46 },
        foggy:    { tint: 0xaab0bb, mix: 0.62, cloud: 0xd4d8df, fog: 0.62 },
      };
      const target = weatherTints[this.currentWeather || "sunny"] || weatherTints.sunny;
      const timeBoost = ["sunrise", "sunset"].includes(this.currentTimeOfDay || "day") ? 1.18 : 1;
      const dim = (weather.ambientDim ?? 1) * timeBoost;
      const cover = THREE.MathUtils.clamp(weather.cloudOpacity || 0, 0, 1);
      const fog = THREE.MathUtils.clamp(target.fog + Math.max(weather.fog || 0, 0) * 14, 0, 0.78);
      const w = this._skyCanvas.width;
      const h = this._skyCanvas.height;
      const ctx = this._skyCtx;
      const top = this._mixSkyColor(p.skyTop, target.tint, target.mix, dim, 1.04);
      const mid = this._mixSkyColor(p.skyMid, target.tint, target.mix * 0.82, dim, 1.14);
      const horizon = this._mixSkyColor(p.horizonGlow, target.tint, target.mix * 0.45, dim, 1.34);
      const bottom = this._mixSkyColor(p.skyBottom, target.tint, target.mix * 0.64, dim, 1.12);

      const grad = ctx.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0.00, this._skyColor(top));
      grad.addColorStop(0.62, this._skyColor(mid));
      grad.addColorStop(0.84, this._skyColor(horizon));
      grad.addColorStop(0.94, this._skyColor(bottom));
      grad.addColorStop(1.00, this._skyColor(this._mixSkyColor(p.skyBottom, target.tint, target.mix * 0.55, dim, 0.94)));
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      const horizonBand = ctx.createLinearGradient(0, h * 0.74, 0, h);
      horizonBand.addColorStop(0, "rgba(255,255,255,0)");
      horizonBand.addColorStop(0.46, this._skyColor(horizon, 0.24 + (p.horizonIntensity || 0.8) * 0.08));
      horizonBand.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = horizonBand;
      ctx.fillRect(0, h * 0.72, w, h * 0.28);

      const celestialVisible = ["sunrise", "sunset", "night"].includes(this.currentTimeOfDay || "day") || target.mix < 0.18;
      if (celestialVisible && target.mix < 0.88 && cover < 0.82) {
        const isNight = (this.currentTimeOfDay || "day") === "night";
        const cx = isNight ? w * 0.30 : (this.currentTimeOfDay === "sunset" ? w * 0.23 : w * 0.72);
        const cy = isNight ? h * 0.12 : (this.currentTimeOfDay === "day" ? h * 0.14 : h * 0.28);
        const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, isNight ? 155 : 220);
        glow.addColorStop(0, isNight ? "rgba(235,245,255,0.75)" : "rgba(255,245,205,0.90)");
        glow.addColorStop(0.14, isNight ? "rgba(190,215,255,0.32)" : "rgba(255,218,150,0.42)");
        glow.addColorStop(0.50, isNight ? "rgba(110,150,230,0.10)" : "rgba(255,174,90,0.13)");
        glow.addColorStop(1, "rgba(255,255,255,0)");
        ctx.fillStyle = glow;
        ctx.fillRect(cx - 240, cy - 240, 480, 480);
        ctx.beginPath();
        ctx.arc(cx, cy, isNight ? 15 : 20, 0, Math.PI * 2);
        ctx.fillStyle = isNight ? "rgba(236,246,255,0.92)" : "rgba(255,247,215,0.96)";
        ctx.fill();
      }

      if (cover > 0.02) {
        ctx.save();
        ctx.globalCompositeOperation = "source-over";
        const rows = cover > 0.82 ? 4 : cover > 0.55 ? 3 : 2;
        for (let row = 0; row < rows; row++) {
          const y = h * (0.035 + row * 0.072 + cover * 0.014);
          const drift = (time * (8 + row * 2.5) + row * 211) % (w * 0.55);
          const count = 4 + row * 2;
          for (let i = -1; i < count; i++) {
            const x = ((i / Math.max(count - 1, 1)) * w + drift) % (w + 360) - 180;
            const width = (250 + row * 42 + ((i * 43) % 70)) * (0.82 + cover * 0.34);
            const height = (54 + row * 14 + ((i * 29) % 22)) * (0.78 + cover * 0.24);
            const alpha = THREE.MathUtils.clamp(0.14 + cover * 0.34 - row * 0.025, 0, 0.48);
            this._paintCloudWisp(ctx, x, y + Math.sin(time * 0.14 + i) * 4, width, height, target.cloud, alpha, row * 8.1 + i * 1.7);
          }
        }
        if (cover > 0.72) {
          const overcast = ctx.createLinearGradient(0, 0, 0, h * 0.34);
          overcast.addColorStop(0, this._skyColor(target.cloud, (cover - 0.68) * 0.20));
          overcast.addColorStop(1, "rgba(255,255,255,0)");
          ctx.fillStyle = overcast;
          ctx.fillRect(0, 0, w, h * 0.38);
        }
        ctx.restore();
      }

      if (fog > 0.01) {
        const fogGrad = ctx.createLinearGradient(0, h * 0.74, 0, h);
        fogGrad.addColorStop(0, "rgba(255,255,255,0)");
        fogGrad.addColorStop(0.58, this._skyColor(target.cloud, fog * 0.32));
        fogGrad.addColorStop(1, this._skyColor(target.cloud, fog * 0.58));
        ctx.fillStyle = fogGrad;
        ctx.fillRect(0, h * 0.72, w, h * 0.28);
      }

      ctx.save();
      ctx.globalCompositeOperation = "soft-light";
      for (let i = 0; i < 1400; i++) {
        const x = (i * 97) % w;
        const y = (i * 53) % h;
        const a = ((i * 31) % 100) / 1200;
        ctx.fillStyle = i % 2 ? `rgba(255,255,255,${a})` : `rgba(0,0,0,${a * 0.65})`;
        ctx.fillRect(x, y, 1, 1);
      }
      ctx.restore();

      if (!this._skyTexture) return;
      this._skyTexture.needsUpdate = true;
      if (this.scene) this.scene.background = this._activeSkyBackground();
    },
    _refreshSkyTexture(time) {
      this._paintSkyTexture(time);
    },
    _activeSkyBackground() {
      return null;
    },
    setupSkySphere() {
      const skyGeo = new THREE.SphereGeometry(1200, 64, 64);
      const preset = this._presets[this.currentTimeOfDay || "day"] || this._presets.day;
      const skyMat = new THREE.ShaderMaterial({
        uniforms: {
          topColor: { value: new THREE.Color(preset.skyTop) },
          midColor: { value: new THREE.Color(preset.skyMid) },
          bottomColor: { value: new THREE.Color(preset.skyBottom) },
          horizonColor: { value: new THREE.Color(preset.horizonGlow) },
          horizonWidth: { value: preset.horizonWidth },
          horizonIntensity: { value: preset.horizonIntensity },
          uWeatherDim: { value: 1.0 },
          uWeatherTint: { value: new THREE.Color(0xc0c8d2) },
          uWeatherMix: { value: 0.0 },
        },
        vertexShader: /* glsl */ `
          varying vec3 vPos;
          void main() {
            vPos = (modelMatrix * vec4(position, 1.0)).xyz;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          varying vec3 vPos;
          uniform vec3 topColor;
          uniform vec3 midColor;
          uniform vec3 bottomColor;
          uniform vec3 horizonColor;
          uniform float horizonWidth;
          uniform float horizonIntensity;
          uniform float uWeatherDim;
          uniform vec3 uWeatherTint;
          uniform float uWeatherMix;

          void main() {
            vec3 dir = normalize(vPos);
            float y = dir.y;
            vec3 timeColor;
            if (y > 0.25) {
              timeColor = mix(midColor, topColor, smoothstep(0.25, 1.0, y));
            } else if (y > -0.05) {
              timeColor = mix(bottomColor, midColor, smoothstep(-0.05, 0.25, y));
            } else {
              timeColor = bottomColor;
            }
            float hGlow = exp(-pow(abs(y) / max(horizonWidth, 0.001), 1.15)) * horizonIntensity;
            timeColor = mix(timeColor, horizonColor, clamp(hGlow, 0.0, 0.75));
            vec3 overcastHorizon = uWeatherTint * 1.12;
            vec3 overcastZenith = uWeatherTint * 0.78;
            vec3 weatherColor = mix(overcastHorizon, overcastZenith, smoothstep(-0.2, 0.8, y));
            vec3 color = mix(timeColor, weatherColor, uWeatherMix);
            gl_FragColor = vec4(color * uWeatherDim, 1.0);
          }
        `,
        side: THREE.BackSide,
        depthWrite: true,
      });
      skyNodes(skyMat);
      const skyMesh = new THREE.Mesh(skyGeo, skyMat);
      skyMesh.position.y = 200;
      skyMesh.renderOrder = -1000;
      skyMesh.frustumCulled = false;
      skyMesh.userData.excludeFromBBox = true;
      this.scene.add(skyMesh);
      this._skyMesh = skyMesh;
      this._skyTexture = null;
      this._updateSkyDome(0);
    },
    setupCloudShell() {
      const mat = new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uDensity: { value: 0 },
          uColor: { value: new THREE.Color(0xffffff) },
          uShadow: { value: new THREE.Color(0x3a4050) },
          uWindDir: { value: new THREE.Vector2(0.02, 0.013) },
        },
        transparent: true,
        depthWrite: false,
        side: THREE.BackSide,
        blending: THREE.NormalBlending,
        vertexShader: /* glsl */ `
          varying vec3 vDir;
          void main() {
            vDir = normalize(position);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          varying vec3 vDir;
          uniform float uTime;
          uniform float uDensity;
          uniform vec3 uColor;
          uniform vec3 uShadow;
          uniform vec2 uWindDir;

          float h(vec2 p) {
            return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
          }
          float fbm(vec2 p) {
            float s = 0.0, a = 0.5;
            for (int i = 0; i < 5; i++) {
              vec2 k = floor(p), f = fract(p);
              f = f * f * (3.0 - 2.0 * f);
              float n = mix(
                mix(h(k), h(k + vec2(1.0, 0.0)), f.x),
                mix(h(k + vec2(0.0, 1.0)), h(k + vec2(1.0, 1.0)), f.x),
                f.y
              );
              s += a * n;
              p *= 2.0;
              a *= 0.5;
            }
            return s;
          }

          void main() {
            if (uDensity < 0.01) discard;
            vec2 uv = vDir.xz / max(vDir.y, 0.15);
            uv = uv * 0.35 + uWindDir * uTime * 0.6;
            float base = fbm(uv);
            float detail = fbm(uv * 2.4 + vec2(12.7));
            float cloud = base * 0.65 + detail * 0.35;
            float thresh = mix(0.65, 0.28, uDensity);
            float cov = smoothstep(thresh, thresh + 0.22, cloud);
            vec3 col = mix(uColor, uShadow, cov * 0.5);
            float horizonFade = smoothstep(0.02, 0.25, vDir.y);
            float alpha = cov * uDensity * horizonFade;
            gl_FragColor = vec4(col, alpha);
          }
        `,
      });
      cloudNodes(mat);
      const geom = new THREE.SphereGeometry(900, 48, 24, 0, Math.PI * 2, 0, Math.PI / 2);
      const mesh = new THREE.Mesh(geom, mat);
      mesh.renderOrder = -900;
      mesh.frustumCulled = false;
      mesh.userData.excludeFromBBox = true;
      this.scene.add(mesh);
      this._cloudShellMat = mat;
      this._cloudShell = mesh;
    },
    _updateSkyDome(time = this.clock?.elapsedTime || 0) {
      if (!this._skyMesh?.material?.uniforms) return;
      const p = this._presets[this.currentTimeOfDay || "day"] || this._presets.day;
      const weather = this._weatherPresets[this.currentWeather || "sunny"] || this._weatherPresets.sunny || {};
      const weatherTints = {
        sunny: { tint: 0xbfd4e8, mix: 0.00 },
        cloudy: { tint: 0x9aa2b0, mix: 0.45 },
        rainy: { tint: 0x545b68, mix: 0.75 },
        stormy: { tint: 0x4a5465, mix: 0.78 },
        snowy: { tint: 0xb8c4d2, mix: 0.55 },
        blizzard: { tint: 0x8a94a5, mix: 0.85 },
        foggy: { tint: 0x9aa0ab, mix: 0.65 },
      };
      const target = weatherTints[this.currentWeather || "sunny"] || weatherTints.sunny;
      const weatherDim = this.weather?.ambientDim ?? weather.ambientDim ?? 1;
      const u = this._skyMesh.material.uniforms;
      // A level may bring its own sky, such as the black sky of an airless world.
      const sky = this._atmosphere?.sky;
      u.topColor?.value.set(sky?.[0] ?? p.skyTop);
      u.midColor?.value.set(sky?.[1] ?? p.skyMid);
      u.bottomColor?.value.set(sky?.[2] ?? p.skyBottom);
      u.horizonColor?.value.set(p.horizonGlow);
      if (u.horizonWidth) u.horizonWidth.value = p.horizonWidth ?? 0.012;
      if (u.horizonIntensity) u.horizonIntensity.value = sky ? 0 : p.horizonIntensity ?? 0.45;
      u.uWeatherTint?.value.set(target.tint);
      if (u.uWeatherMix) u.uWeatherMix.value = target.mix;
      if (u.uWeatherDim) u.uWeatherDim.value = THREE.MathUtils.clamp(weatherDim, 0.24, 1.08);
      if (this.camera) this._skyMesh.position.copy(this.camera.position);
    },
    _updateCloudShell(time = this.clock?.elapsedTime || 0) {
      if (!this._cloudShell?.material?.uniforms) return;
      const preset = this._weatherPresets[this.currentWeather || "sunny"] || this._weatherPresets.sunny || {};
      const clouds = Math.max(this.weather?.clouds ?? 0, preset.cloudOpacity ?? 0, this._atmosphere?.clouds ?? 0);
      const wind = this.weather?.windStrength ?? preset.windStrength ?? 0.2;
      const u = this._cloudShell.material.uniforms;
      u.uTime.value = time;
      u.uDensity.value = THREE.MathUtils.clamp(clouds, 0, 1);
      const warmCloud = ["sunrise", "sunset"].includes(this.currentTimeOfDay);
      u.uColor.value.set(warmCloud ? 0xffe0bf : (this.currentTimeOfDay === "night" ? 0xc8d6ff : 0xffffff));
      u.uShadow.value.set(this.currentWeather === "stormy" ? 0x202633 : (this.currentTimeOfDay === "night" ? 0x25304f : 0x3a4050));
      u.uWindDir.value.set(0.02 + wind * 0.006, 0.013 + wind * 0.004);
      if (this.camera) this._cloudShell.position.copy(this.camera.position);
      this._cloudShell.visible = u.uDensity.value > 0.01;
      this._updateLegacyCloudLayers(time, u.uDensity.value, wind);
    },
    _updateLegacyCloudLayers(time = this.clock?.elapsedTime || 0, density = 0, wind = 0.2) {
      const visible = density > 0.01;
      const op = THREE.MathUtils.clamp(density, 0, 1);
      if (this._cloudGroup && this.camera) {
        this._cloudGroup.position.set(this.camera.position.x, 0, this.camera.position.z);
      }
      if (this._cloudLayer?.material) {
        this._cloudLayer.visible = visible;
        this._cloudLayer.material.opacity = op * 0.82;
        this._cloudLayer.rotation.y += 0.0008 * (1 + wind);
      }
      if (this._cloudLayer2?.material) {
        this._cloudLayer2.visible = visible;
        this._cloudLayer2.material.opacity = op * 0.58;
        this._cloudLayer2.rotation.y -= 0.0006 * (1 + wind);
      }
      if (this._lowCloud?.material) {
        this._lowCloud.visible = visible;
        this._lowCloud.material.opacity = op > 0.42 ? (op - 0.32) * 0.34 : 0;
        this._lowCloud.rotation.z = time * 0.004 * (1 + wind);
      }
    },
    _restoreViewerAtmosphere() {
      if (!this.scene) return;
      if (this._skyMesh && this._skyMesh.parent !== this.scene) {
        this.scene.add(this._skyMesh);
      }
      if (this._skyMesh) this._skyMesh.visible = true;
      if (this._cloudShell && this._cloudShell.parent !== this.scene) {
        this.scene.add(this._cloudShell);
      }
      if (this._cloudGroup && this._cloudGroup.parent !== this.scene) {
        this.scene.add(this._cloudGroup);
      }
      const ground = this._sceneObjects?.get?.("ground");
      if (ground && ground.parent !== this.scene) this.scene.add(ground);
      const groundTint = this._sceneObjects?.get?.("groundTint");
      if (groundTint && groundTint.parent !== this.scene) this.scene.add(groundTint);
      const grid = this._sceneObjects?.get?.("grid");
      if (grid && grid.parent !== this.scene) this.scene.add(grid);
      const celestial = this._sceneObjects?.get?.("celestial");
      if (celestial && celestial.parent !== this.scene) this.scene.add(celestial);
      if (this._celestialBody && this._lights?.sun && this._lights.sun.parent !== this._celestialBody.parent) {
        this._celestialBody.parent?.add?.(this._lights.sun);
      }
      if (this._lights?.sun?.target && this._lights.sun.target.parent !== this.scene) {
        this.scene.add(this._lights.sun.target);
      }
      for (const light of Object.values(this._lights || {})) {
        if (light?.isLight && light.parent !== this.scene && light !== this._lights.sun) {
          this.scene.add(light);
        }
        if (light?.target && light.target.parent !== this.scene) {
          this.scene.add(light.target);
        }
      }
      const envMap = this.scene.environment || this._envMap || this._baseEnvMap;
      if (!this.scene.environment && envMap) {
        this.scene.environment = envMap;
      }
      // A level's own reflections are the viewer's to keep; anything else a scene set is its sky from now on.
      if (this.scene.environment && this.scene.environment !== this._reflections?.texture) {
        this._envMap = this.scene.environment;
      }
      if (ground?.material && this.scene.environment && ground.material.envMap !== this.scene.environment) {
        ground.material.envMap = this.scene.environment;
        ground.material.needsUpdate = true;
      }
      // Restoring the backdrop must not silently boost image-based lighting.
      this.scene.background = this._activeSkyBackground();
    },
    setupStars() {
      const starCount = 2600;
      const geo = new THREE.BufferGeometry();
      const pos = new Float32Array(starCount * 3),
        size = new Float32Array(starCount),
        col = new Float32Array(starCount * 3);
      for (let i = 0; i < starCount; i++) {
        const az = Math.random() * Math.PI * 2,
          el = Math.acos(Math.random() * 0.65 + 0.35),
          r = 1100;
        pos[i * 3] = r * Math.sin(el) * Math.cos(az);
        pos[i * 3 + 1] = r * Math.cos(el);
        pos[i * 3 + 2] = r * Math.sin(el) * Math.sin(az);
        size[i] = 0.6 + Math.random() * 2.2;
        const t = Math.random();
        if (t < 0.6) {
          col[i * 3] = 1;
          col[i * 3 + 1] = 1;
          col[i * 3 + 2] = 1;
        } else if (t < 0.8) {
          col[i * 3] = 0.8;
          col[i * 3 + 1] = 0.9;
          col[i * 3 + 2] = 1;
        } else {
          col[i * 3] = 1;
          col[i * 3 + 1] = 0.95;
          col[i * 3 + 2] = 0.8;
        }
      }
      geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
      geo.setAttribute("size", new THREE.BufferAttribute(size, 1));
      geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
      const mat = new THREE.ShaderMaterial({
        uniforms: { t: { value: 0 }, opacity: { value: 0 } },
        vertexShader: `attribute float size; attribute vec3 color; varying vec3 vColor; void main() { vColor = color; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_PointSize = size * (200.0 / -mv.z); gl_Position = projectionMatrix * mv; }`,
        fragmentShader: `varying vec3 vColor; uniform float t; uniform float opacity; void main() { float d = length(gl_PointCoord - vec2(0.5)); if (d > 0.5) discard; float glow = pow(1.0 - d * 2.0, 1.6); gl_FragColor = vec4(vColor, glow * (0.8 + 0.2 * sin(t * 2.8)) * opacity); }`,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      starNodes(mat);
      const stars = new THREE.Points(geo, mat);
      this.scene.add(stars);
      this._stars = stars;
    },
    setupCelestialBody() {
      const group = new THREE.Group();
      const body = new THREE.Mesh(
        new THREE.SphereGeometry(12, 32, 32),
        new THREE.MeshBasicMaterial({
          color: 0xffffee,
          transparent: true,
          opacity: 0,
        })
      );
      group.add(body);
      this._celestialBody = body;
      const glowCanvas = document.createElement("canvas");
      glowCanvas.width = 256;
      glowCanvas.height = 256;
      const gctx = glowCanvas.getContext("2d");
      const grad = gctx.createRadialGradient(128, 128, 0, 128, 128, 128);
      grad.addColorStop(0, "rgba(255,255,240,0.7)");
      grad.addColorStop(0.2, "rgba(255,240,180,0.35)");
      grad.addColorStop(0.5, "rgba(255,200,120,0.1)");
      grad.addColorStop(1, "rgba(255,150,80,0)");
      gctx.fillStyle = grad;
      gctx.fillRect(0, 0, 256, 256);
      const glowTex = new THREE.CanvasTexture(glowCanvas);
      glowTex.colorSpace = THREE.SRGBColorSpace;
      const glow = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: glowTex,
          transparent: true,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          opacity: 0.5,
        })
      );
      glow.scale.set(35, 35, 1);
      glow.visible = false;
      group.add(glow);
      this._celestialGlow = glow;
      // The visible celestial body is not another lighting rig. The main
      // directional below owns sunlight and its scene-fitted shadow map.
      const craterGroup = new THREE.Group();
      const craterMat = new THREE.MeshBasicMaterial({
        color: 0xaabbcc,
        transparent: true,
        opacity: 0.35,
      });
      [
        { x: 4, y: 2, r: 3 },
        { x: -5, y: -3, r: 4 },
        { x: 5, y: -1.5, r: 2.5 },
      ].forEach((c) => {
        const cm = new THREE.Mesh(new THREE.CircleGeometry(c.r, 20), craterMat);
        cm.position.set(c.x, c.y, 11);
        craterGroup.add(cm);
      });
      group.add(craterGroup);
      this._moonCraters = craterGroup;
      craterGroup.visible = false;
      group.position.set(260, 600, -500);
      group.visible = false;
      this.scene.add(group);
      this._sceneObjects.set("celestial", group);
    },
    setupSunRays() {
      const rayGroup = new THREE.Group();
      for (let i = 0; i < 12; i++) {
        const ray = new THREE.Mesh(
          new THREE.PlaneGeometry(10, 360),
          new THREE.MeshBasicMaterial({
            color: 0xffffcc,
            transparent: true,
            opacity: 0.035,
            blending: THREE.AdditiveBlending,
            side: THREE.DoubleSide,
            depthWrite: false,
          })
        );
        ray.rotation.y = (i / 12) * Math.PI * 2;
        ray.rotation.x = Math.PI / 2;
        rayGroup.add(ray);
      }
      this.scene.add(rayGroup);
      this._sunRays = rayGroup;
      rayGroup.visible = false;
    },
    setupEnvironment() {
      const radius = 180;
      const groundGeo = new THREE.CircleGeometry(radius, 256);
      // Beautiful low-opacity grid — baked into a high-res canvas so
      // there's no per-frame line rasterization or aliasing. Lines are
      // drawn with a soft shadowBlur for a glow feel and low alpha so
      // the grid reads as a subtle backdrop, not a dense mesh. Coarser
      // pitch (every 64px on a 1024px canvas = 16 cells per tile,
      // 6× tile repeat = 96 cells across the disc) prevents moiré.
      const texCanvas = document.createElement("canvas");
      texCanvas.width = 1024;
      texCanvas.height = 1024;
      const ctx = texCanvas.getContext("2d");
      ctx.fillStyle = "#3a2388";
      ctx.fillRect(0, 0, 1024, 1024);
      // Soft glowing lines — shadowBlur gives an antialiased-looking
      // edge that stays crisp even at mipmapped distances.
      ctx.shadowColor = "rgba(196, 168, 255, 0.55)";
      ctx.shadowBlur = 2;
      ctx.strokeStyle = "rgba(213, 196, 255, 0.26)";
      ctx.lineWidth = 1.2;
      for (let i = 0; i <= 1024; i += 64) {
        ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, 1024); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(1024, i); ctx.stroke();
      }
      // Accent — every 4th line slightly brighter for a major/minor look.
      ctx.shadowBlur = 3;
      ctx.strokeStyle = "rgba(235, 226, 255, 0.42)";
      ctx.lineWidth = 1.5;
      for (let i = 0; i <= 1024; i += 256) {
        ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, 1024); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(1024, i); ctx.stroke();
      }
      ctx.shadowBlur = 0;
      const tex = new THREE.CanvasTexture(texCanvas);
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = Math.min(8, this._maxAnisotropy());
      tex.repeat.set(18, 18);
      const groundMat = new THREE.MeshPhysicalMaterial({
        color: 0xffffff,
        map: tex,
        envMap: this._envMap || null,
        metalness: 0.55,
        roughness: 0.20,
        clearcoat: 1.0,
        clearcoatRoughness: 0.12,
        envMapIntensity: 1.0,
      });
      const groundWeatherUniforms = {
        uGroundWet:  { value: 0 },    // 0..1 — rain
        uGroundSnow: { value: 0 },    // 0..1 — snow
      };
      groundMat.userData.weatherUniforms = groundWeatherUniforms;
      groundMat.onBeforeCompile = (shader) => {
        shader.uniforms.uGroundWet  = groundWeatherUniforms.uGroundWet;
        shader.uniforms.uGroundSnow = groundWeatherUniforms.uGroundSnow;
        shader.fragmentShader = shader.fragmentShader
          .replace("#include <common>",
            "#include <common>\nuniform float uGroundWet;\nuniform float uGroundSnow;")
          .replace("#include <color_fragment>",
            "#include <color_fragment>\n"
            + "diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.9, 0.93, 0.98), uGroundSnow * 0.95);\n"
            + "diffuseColor.rgb *= mix(1.0, 0.72, uGroundWet);\n");
        // Lower material roughness via onBeforeCompile hook: inject a
        // `roughnessFactor *= mix(1.0, 0.25, uGroundWet)` so wet ground
        // becomes sharply reflective while dry stays matte.
        shader.fragmentShader = shader.fragmentShader.replace(
          "#include <roughnessmap_fragment>",
          "#include <roughnessmap_fragment>\n"
          + "roughnessFactor *= mix(1.0, 0.04, uGroundWet);\n"
          + "roughnessFactor = mix(roughnessFactor, 0.95, uGroundSnow);"
        );
      };
      groundNodes(groundMat, groundWeatherUniforms);
      const ground = new THREE.Mesh(groundGeo, groundMat);
      ground.rotation.x = -Math.PI / 2;
      ground.receiveShadow = true;
      this.scene.add(ground);
      this._sceneObjects.set("ground", ground);
      this._groundMat = groundMat;
      const tint = new THREE.Mesh(
        new THREE.CircleGeometry(radius, 256),
        new THREE.MeshBasicMaterial({
          color: 0x25105f,
          transparent: true,
          opacity: 0.22,
          side: THREE.DoubleSide,
          depthWrite: false,
          blending: THREE.MultiplyBlending,
          premultipliedAlpha: true,
        }),
      );
      tint.rotation.x = -Math.PI / 2;
      tint.position.y = 0.002;
      tint.renderOrder = -5;
      tint.visible = false;
      tint.userData.excludeFromBBox = true;
      this.scene.add(tint);
      this._sceneObjects.set("groundTint", tint);
      this.setupSquareGrid(120);
      this.setupCloudLayer();
      this.setupAmbientParticles();
    },
    setupSquareGrid(radius) {
      // One draw call, not one material and draw call for each grid line.
      const positions = [];
      const colors = [];
      const color = new THREE.Color(0x656b79);
      for (let pos = -radius + 2; pos < radius; pos += 2) {
        const half = Math.sqrt(radius * radius - pos * pos);
        const fade = 1 - Math.abs(pos) / radius;
        positions.push(-half, 0.008, pos, half, 0.008, pos, pos, 0.008, -half, pos, 0.008, half);
        for (let i = 0; i < 4; i++) colors.push(color.r * fade, color.g * fade, color.b * fade);
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
      const grid = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({
        vertexColors: true, transparent: true, opacity: 0.16, depthWrite: false,
      }));
      grid.visible = false;
      this.scene.add(grid);
      this._sceneObjects.set("grid", grid);
    },

    setupCloudLayer() {
      const cloudGroup = new THREE.Group();
      const cloudCanvas = document.createElement("canvas");
      cloudCanvas.width = 1024;
      cloudCanvas.height = 1024;
      const ctx = cloudCanvas.getContext("2d");
      ctx.clearRect(0, 0, 1024, 1024);
      for (let i = 0; i < 320; i++) {
        const x = Math.random() * 1024;
        const y = 120 + Math.random() * 640;
        const radiusX = 55 + Math.random() * 170;
        const radiusY = 16 + Math.random() * 46;
        const alpha = 0.08 + Math.random() * 0.20;
        const gradient = ctx.createRadialGradient(x, y, 0, x, y, radiusX);
        gradient.addColorStop(0, `rgba(255,255,255,${alpha})`);
        gradient.addColorStop(0.42, `rgba(220,230,244,${alpha * 0.62})`);
        gradient.addColorStop(1, "rgba(110,130,160,0)");
        ctx.save();
        ctx.translate(x, y);
        ctx.scale(1, radiusY / radiusX);
        ctx.fillStyle = gradient;
        ctx.beginPath();
        ctx.arc(0, 0, radiusX, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      const cloudTex = new THREE.CanvasTexture(cloudCanvas);
      cloudTex.wrapS = cloudTex.wrapT = THREE.RepeatWrapping;
      cloudTex.repeat.set(1.45, 0.82);
      cloudTex.colorSpace = THREE.SRGBColorSpace;

      const makeMat = (opacity = 0) => new THREE.MeshBasicMaterial({
        map: cloudTex,
        transparent: true,
        opacity,
        side: THREE.BackSide,
        depthWrite: false,
        depthTest: false,
      });
      const dome = new THREE.Mesh(
        new THREE.SphereGeometry(760, 96, 32, 0, Math.PI * 2, 0, Math.PI / 2),
        makeMat(0),
      );
      dome.rotation.x = Math.PI;
      dome.position.y = 32;
      dome.renderOrder = -850;
      dome.frustumCulled = false;
      dome.visible = false;
      dome.userData.excludeFromBBox = true;
      cloudGroup.add(dome);

      const dome2 = new THREE.Mesh(
        new THREE.SphereGeometry(690, 80, 28, 0, Math.PI * 2, 0, Math.PI / 2),
        makeMat(0),
      );
      dome2.rotation.x = Math.PI;
      dome2.rotation.y = Math.PI / 3;
      dome2.position.y = 38;
      dome2.renderOrder = -840;
      dome2.frustumCulled = false;
      dome2.visible = false;
      dome2.userData.excludeFromBBox = true;
      cloudGroup.add(dome2);

      const lowCloud = new THREE.Mesh(
        new THREE.PlaneGeometry(900, 900),
        new THREE.MeshBasicMaterial({
          map: cloudTex,
          transparent: true,
          opacity: 0,
          side: THREE.DoubleSide,
          depthWrite: false,
          depthTest: false,
        }),
      );
      lowCloud.rotation.x = -Math.PI / 2;
      lowCloud.position.y = 34;
      lowCloud.renderOrder = -830;
      lowCloud.frustumCulled = false;
      lowCloud.visible = false;
      lowCloud.userData.excludeFromBBox = true;
      cloudGroup.add(lowCloud);

      this.scene.add(cloudGroup);
      this._cloudLayer = dome;
      this._cloudLayer2 = dome2;
      this._lowCloud = lowCloud;
      this._cloudGroup = cloudGroup;
      this._cloudTexture = cloudTex;
    },
    setupAmbientParticles() {
      const count = 280;
      const geo = new THREE.BufferGeometry();
      const pos = new Float32Array(count * 3),
        col = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) {
        pos[i * 3] = (Math.random() - 0.5) * 60;
        pos[i * 3 + 1] = Math.random() * 14 + 2;
        pos[i * 3 + 2] = (Math.random() - 0.5) * 60;
        const r = Math.random();
        if (r < 0.33) {
          col[i * 3] = 0.7;
          col[i * 3 + 1] = 0.5;
          col[i * 3 + 2] = 1;
        } else if (r < 0.66) {
          col[i * 3] = 0.4;
          col[i * 3 + 1] = 0.8;
          col[i * 3 + 2] = 1;
        } else {
          col[i * 3] = 1;
          col[i * 3 + 1] = 0.6;
          col[i * 3 + 2] = 0.9;
        }
      }
      geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
      geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
      const pts = new THREE.Points(
        geo,
        new THREE.PointsMaterial({
          size: 0.28,
          transparent: true,
          opacity: 0.55,
          vertexColors: true,
          blending: THREE.AdditiveBlending,
          sizeAttenuation: true,
          map: this._getSoftCircleTexture(),
          alphaTest: 0.01,
          depthWrite: false,
        })
      );
      this._particleVelocities = [];
      for (let i = 0; i < count; i++) {
        this._particleVelocities.push({
          orbit: 0.004 + Math.random() * 0.016,
          ySpeed: (Math.random() - 0.5) * 0.18,
        });
      }
      // Atmospheric particles belong to authored content, not every asset preview.
      pts.visible = false;
      this.scene.add(pts);
      this._sceneObjects.set("ambientParticles", pts);
    },
    setupWeatherSystem() {
      const rainCount = 8000;
      const rainGeo = new THREE.BufferGeometry();
      const rainPos = new Float32Array(rainCount * 3);
      const rainVel = [];
      for (let i = 0; i < rainCount; i++) {
        rainPos[i * 3] = (Math.random() - 0.5) * 120;
        rainPos[i * 3 + 1] = Math.random() * 50 + 5;
        rainPos[i * 3 + 2] = (Math.random() - 0.5) * 120;
        rainVel.push({
          x: (Math.random() - 0.5) * 2,
          y: -25 - Math.random() * 15,
          z: (Math.random() - 0.5) * 2,
        });
      }
      rainGeo.setAttribute("position", new THREE.BufferAttribute(rainPos, 3));
      // Rain — elongated streaks via soft sprite + fast falling verts.
      // The soft circle texture scaled down renders as a teardrop at speed.
      const rain = new THREE.Points(
        rainGeo,
        new THREE.PointsMaterial({
          color: 0x99ccff,
          size: 0.22,
          transparent: true,
          opacity: 0,
          blending: THREE.AdditiveBlending,
          sizeAttenuation: true,
          map: this._getSoftCircleTexture(),
          alphaTest: 0.01,
          depthWrite: false,
        })
      );
      this.scene.add(rain);
      this._rainParticles = rain;
      this._rainVelocities = rainVel;
      const snowCount = 5000;
      const snowGeo = new THREE.BufferGeometry();
      const snowPos = new Float32Array(snowCount * 3);
      const snowVel = [];
      for (let i = 0; i < snowCount; i++) {
        snowPos[i * 3] = (Math.random() - 0.5) * 120;
        snowPos[i * 3 + 1] = Math.random() * 50 + 5;
        snowPos[i * 3 + 2] = (Math.random() - 0.5) * 120;
        snowVel.push({
          x: (Math.random() - 0.5) * 0.8,
          y: -1.5 - Math.random() * 1.5,
          z: (Math.random() - 0.5) * 0.8,
          wobbleSpeed: 1 + Math.random() * 2,
          wobbleAmp: 0.3 + Math.random() * 0.5,
        });
      }
      snowGeo.setAttribute("position", new THREE.BufferAttribute(snowPos, 3));
      const snow = new THREE.Points(
        snowGeo,
        new THREE.PointsMaterial({
          color: 0xffffff,
          size: 0.32,
          transparent: true,
          opacity: 0,
          sizeAttenuation: true,
          map: this._getSoftCircleTexture(),
          alphaTest: 0.01,
          depthWrite: false,
        })
      );
      this.scene.add(snow);
      this._snowParticles = snow;
      this._snowVelocities = snowVel;
      const splashCount = 500;
      const splashGeo = new THREE.BufferGeometry();
      const splashPos = new Float32Array(splashCount * 3);
      const splashLife = new Float32Array(splashCount);
      for (let i = 0; i < splashCount; i++) {
        splashPos[i * 3] = (Math.random() - 0.5) * 80;
        splashPos[i * 3 + 1] = 0.05;
        splashPos[i * 3 + 2] = (Math.random() - 0.5) * 80;
        splashLife[i] = Math.random();
      }
      splashGeo.setAttribute(
        "position",
        new THREE.BufferAttribute(splashPos, 3)
      );
      const splash = new THREE.Points(
        splashGeo,
        new THREE.PointsMaterial({
          color: 0xaaddff,
          size: 0.08,                  // much smaller — was 0.3
          transparent: true,
          opacity: 0,
          blending: THREE.AdditiveBlending,
          sizeAttenuation: true,
          map: this._getSoftCircleTexture(),
          alphaTest: 0.01,
          depthWrite: false,
        })
      );
      this.scene.add(splash);
      this._splashParticles = splash;
      this._splashLife = splashLife;
      this._weatherParticles = rain;
      this._weatherVelocities = rainVel;

      // ── New weather pipeline (Bruno + Faraz patterns) ───────────────
      // WeatherSystem owns smoothly-eased properties (rain, snow,
      // fog, etc). Every visual consumer reads from it.
      this.weather = new WeatherSystem();
      // Hide the legacy Points-based rain/snow; the new RainLines mesh
      // is the single precipitation visual. The old particle pools stay
      // allocated so nothing crashes on reference, but they never render.
      if (this._rainParticles) this._rainParticles.visible = false;
      if (this._snowParticles) this._snowParticles.visible = false;
      // Instanced line-quad rain/snow with in-shader camera-wrap +
      // rain↔snow length/speed morph. Single draw call, zero CPU.
      this._rainLines = new RainLines({ count: 6000, tileSize: 40 });
      rainNodes(this._rainLines.material);
      // Apply the current quality tier (if set; defaults to "high").
      this._rainLines.setQuality(this._renderQuality || "high");
      this.scene.add(this._rainLines.mesh);
      // Visible lightning arcs + impact particles.
      this._lightningBolt = new LightningBolt();
      this.scene.add(this._lightningBolt.group);
    },
    setupLighting() {
      const p = this._presets[this.currentTimeOfDay];
      // Reduced-intensity lighting rig so surface details aren't washed out.
      // Previously: ambient×1.0 + hemi×1.0 + fill×1.0 + fill2×0.6 + rim×0.5 +
      // bounce×0.4 on top of a DirectionalLight(5.0) sun blew past highlight
      // headroom and crushed PBR detail. Dialed back to a classic three-point
      // rig at physically-plausible intensities.
      const ambient = new THREE.AmbientLight(
        p.ambient.color,
        p.ambient.intensity * 0.8
      );
      this.scene.add(ambient);
      const hemi = new THREE.HemisphereLight(
        p.hemisphere.sky,
        p.hemisphere.ground,
        p.hemisphere.intensity * 0.8
      );
      hemi.position.set(0, 50, 0);
      this.scene.add(hemi);
      const fill = new THREE.DirectionalLight(0xaaccff, p.fill.intensity * 0.7);
      fill.position.set(-20, 30, 40);
      this.scene.add(fill);
      const fill2 = new THREE.DirectionalLight(
        0xffddcc,
        p.fill.intensity * 0.45
      );
      fill2.position.set(30, 20, -30);
      this.scene.add(fill2);
      const rim = new THREE.DirectionalLight(0xffffff, 0.38);
      rim.position.set(0, 10, -50);
      this.scene.add(rim);
      const bounce = new THREE.PointLight(0xccbbff, 0.32, 30);
      bounce.position.set(0, 0.5, 0);
      this.scene.add(bounce);

      // ── Primary shadow-casting directional ──────────────────────────
      // Single high-resolution directional map (4096²) tuned for our
      // hero-object framing. Soft PCF filtering smooths the penumbra
      // so we don't need CSM to avoid jagged edges on the scale we
      // render.
      const main = new THREE.DirectionalLight(0xffffff, 0.9);
      main.position.set(-3, 7, 4);
      main.target.position.set(0, 0, 0);
      main.castShadow = true;
      // Where a scene brings more lamps than its surfaces have room to take shadows from, the sun keeps its own first.
      shadowFirst(main);
      main.shadow.mapSize.width = 4096;
      main.shadow.mapSize.height = 4096;
      main.shadow.bias = -0.0003;
      main.shadow.normalBias = 0.04;
      main.shadow.radius = 4;
      const s = main.shadow.camera;
      s.near = 0.1; s.far = 30;
      s.left = -4; s.right = 4; s.top = 4; s.bottom = -4;
      this.scene.add(main);
      this.scene.add(main.target);
      this._csm = null;

      this._lights = {
        ambient,
        hemi,
        main,
        fill,
        fill2,
        rim,
        bounce,
      };
    },
    setupPostProcessing() {
      if (this.backend === 'webgpu') {
        // The same steps as below, as nodes. The viewer keeps the names it has for the composer's passes.
        const post = createGpuPost({ renderer: this.renderer, scene: this.scene, camera: this.camera }), passes = post.passes;
        this._gpuPost = post;
        this._n8aoPass = passes.ao; this._volumetricPass = passes.volumetric; this._bloomPass = passes.bloom; this._dofEffect = passes.dof;
        this._grainPass = passes.grain; this._chromaPass = passes.chroma; this._gradePass = passes.grade; this._lensFlarePass = passes.flare;
        this._underwaterPass = passes.underwater; this._dropletPass = passes.droplet; this._waterPass = passes.water;
        this._toneMappingEffect = passes.toneMapping;
        this._dofTargetProxy = new THREE.Object3D();
        return;
      }
      // pmndrs/postprocessing EffectComposer — merged-pass architecture.
      // multisampling: 0  — MSAA + N8AO triggers a GL depth/stencil
      //   blit-format mismatch on WebGL 2 (Depth/stencil buffer format
      //   combination not allowed for blit). SMAAEffect at the end of
      //   the chain handles AA instead. Keeping MSAA off is the
      //   recommended setup when any effect reads depth.
      // HalfFloat frame buffer for HDR bloom/tonemap headroom.
      const composer = new EffectComposer(this.renderer, {
        multisampling: 0,
        frameBufferType: THREE.HalfFloatType,
      });
      // postprocessing.setSize takes CSS dimensions; it internally uses
      // renderer.getDrawingBufferSize() (pixelRatio-aware) for the
      // render-target allocations. Previously we passed the domElement's
      // physical width/height (CSS × pixelRatio), which caused
      // setSize() to shrink the renderer to CSS-as-physical dimensions
      // → canvas became half its intended size on Retina.
      const cssSize = this.renderer.getSize(new THREE.Vector2());
      const rw = Math.min(cssSize.x, 3000);
      const rh = Math.min(cssSize.y, 3000);
      composer.setSize(rw, rh);
      // Water is taken out of the scene pass and drawn over the finished frame, which it reads to look through itself.
      const water = new WaterPass(this.scene, this.camera);
      this._waterPass = water;
      composer.addPass(water.hold);
      composer.addPass(new RenderPass(this.scene, this.camera));
      composer.addPass(water);

      // ── N8AO: screen-space ambient occlusion ────────────────────────
      // The single biggest quality win in this migration. Grounds every
      // contact surface (gems on a pedestal, water meeting stone, rim
      // meets base) with the dark seam the brain expects from real
      // geometry. Tuned for hero-object framing: ~0.6-unit scenes, so
      // aoRadius sits around 0.6 world units.
      const n8ao = new N8AOPostPass(this.scene, this.camera, rw, rh);
      n8ao.configuration.aoRadius = 0.6;
      n8ao.configuration.distanceFalloff = 0.25;
      n8ao.configuration.intensity = 3.0;
      n8ao.configuration.color = new THREE.Color(0x000000);
      n8ao.setQualityMode("High");
      this._n8aoPass = n8ao;
      composer.addPass(n8ao);
      // Sun shafts and lamp halos in the air of a level. Off until a level sets its air.
      const volumetric = new VolumetricPass(this.camera);
      volumetric.enabled = false;
      this._volumetricPass = volumetric;
      composer.addPass(volumetric);

      // ── Custom effects packed into a single EffectPass ─────────────
      // postprocessing merges multiple Effects into ONE fragment shader
      // when they share a pipeline slot, so chromatic + color-grade +
      // lens-flare + droplets + underwater + film-grain all run in one
      // fullscreen triangle. Defining each as an Effect subclass means
      // we keep our shader logic verbatim but pay post costs once.
      const filmGrain = new FilmGrainEffect();
      const chromatic = new ChromaticEffect();
      const colorGrade = new ColorGradeEffect();
      const lensFlare = new LensFlareEffect(rw, rh);
      const underwater = new UnderwaterEffect();
      const droplet = new DropletEffect(rw, rh);
      this._grainPass = filmGrain;
      this._chromaPass = chromatic;
      this._gradePass = colorGrade;
      this._lensFlarePass = lensFlare;
      this._underwaterPass = underwater;
      this._dropletPass = droplet;

      // Bloom — native, selective-threshold. KernelSize.LARGE is the
      // archviz default and gives the soft halo rather than the fuzzy
      // veil that smaller kernels produce.
      const bloom = new BloomEffect({
        intensity: 0.8,
        luminanceThreshold: 0.85,
        luminanceSmoothing: 0.2,
        mipmapBlur: true,
        kernelSize: KernelSize.LARGE,
        radius: 0.7,
      });
      this._bloomPass = bloom;

      // DoF — native depth of field. Focus auto-tracks the orbit
      // target via the effect's `target` property (set in _updateDoF
      // each frame); focalLength/bokehScale control blur shape/size.
      const dof = new DepthOfFieldEffect(this.camera, {
        focusDistance: 0.0,
        focalLength: 0.05,
        bokehScale: 0.0,         // 0 = off; setDoF bumps it
      });
      this._dofEffect = dof;
      // Reusable THREE.Object3D the effect reads for world-space focus.
      this._dofTargetProxy = new THREE.Object3D();

      // SMAA — native implementation, faster than the examples one.
      const smaa = new SMAAEffect();

      // Pack non-depth-dependent effects into a shared EffectPass so
      // they merge into one pipeline; bloom + dof get their own passes
      // since they sample the depth buffer.
      composer.addPass(new EffectPass(this.camera, bloom));
      composer.addPass(new EffectPass(this.camera, dof));
      composer.addPass(
        new EffectPass(
          this.camera,
          droplet,
          underwater,
          chromatic,
          lensFlare,
          colorGrade,
          filmGrain,
        ),
      );
      // Offscreen HDR render targets bypass WebGLRenderer's toneMapping. Map
      // highlights once at the end, before output conversion and antialiasing.
      this._toneMappingEffect = new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC });
      composer.addPass(new EffectPass(this.camera, this._toneMappingEffect));
      composer.addPass(new EffectPass(this.camera, smaa));

      this.composer = markRaw(composer);
    },
    setFilmGrain(strength = 0.04, vignette = 0.25) {
      if (!this._grainPass) return;
      this._grainPass.uniforms.get("uStrength").value = strength;
      this._grainPass.uniforms.get("uVignette").value = vignette;
    },
    setChromatic(strength = 0.3, falloff = 2.2) {
      if (!this._chromaPass) return;
      this._chromaPass.uniforms.get("uStrength").value = strength;
      this._chromaPass.uniforms.get("uFalloff").value = falloff;
    },
    setColorGrade(opts = {}) {
      if (!this._gradePass) return;
      const u = this._gradePass.uniforms;
      if (opts.hue !== undefined)        u.get("uHueShift").value   = opts.hue;
      if (opts.saturation !== undefined) u.get("uSaturation").value = opts.saturation;
      if (opts.contrast !== undefined)   u.get("uContrast").value   = opts.contrast;
      if (opts.lift !== undefined) u.get("uLift").value.set(opts.lift);
      if (opts.gain !== undefined) u.get("uGain").value.set(opts.gain);
    },
    setDoF(opts = {}) {
      if (!this._dofEffect) return;
      // Honor the render-quality gate — low/medium skip bokeh entirely.
      if (this._dofAllowed === false) {
        this._dofEffect.bokehScale = 0;
        return;
      }
      // Legacy {aperture, maxblur, focus} → postprocessing {bokehScale}.
      // Mapping recalibrated: the previous *260 factor turned a 0.006
      // "subtle" aperture into bokehScale 1.56, blurring the whole
      // frame. *40 keeps subtle subtle (0.24) and still allows *2-4*
      // strong blur at aperture 0.05-0.1 for dolly-zoom looks.
      if (opts.aperture !== undefined) {
        this._dofEffect.bokehScale = Math.max(0, opts.aperture * 40.0);
      }
      if (opts.maxblur !== undefined) {
        this._dofEffect.bokehScale = Math.max(
          this._dofEffect.bokehScale,
          opts.maxblur * 40.0,
        );
      }
      if (opts.focus !== undefined) this._dofFixedFocus = opts.focus;
      this._dofAutoFocus = opts.autoFocus !== false;
    },
    _updateDoF() {
      if (!this._dofEffect) return;
      if (this._dofEffect.bokehScale <= 0.01) return;
      // Use the effect's built-in `target` property — postprocessing
      // computes focusDistance from the target's world position and
      // camera projection internally. Hand-rolling focusDistance via
      // (d - near) / (far - near) produced ~0.003 values on typical
      // scenes (near=0.1, far=1000) which is effectively "focus at
      // the near plane," blurring everything else.
      if (!this._dofAutoFocus && this._dofFixedFocus !== undefined) {
        this._dofTargetProxy.position.set(0, 0, 0);
        const forward = new THREE.Vector3();
        this.camera.getWorldDirection(forward);
        this._dofTargetProxy.position
          .copy(this.camera.position)
          .addScaledVector(forward, this._dofFixedFocus);
        this._dofEffect.target = this._dofTargetProxy;
        return;
      }
      if (!this.controls || !this.controls.target) return;
      this._dofTargetProxy.position.copy(this.controls.target);
      this._dofEffect.target = this._dofTargetProxy;
    },
    setLensFlare(opts = {}) {
      if (!this._lensFlarePass) return;
      const u = this._lensFlarePass.uniforms;
      if (opts.strength !== undefined) u.get("uStrength").value = opts.strength;
      if (opts.tint)   u.get("uTint").value.set(opts.tint);
      if (opts.anamorphic !== undefined) u.get("uAnamorphic").value = opts.anamorphic;
      if (opts.position) {
        this._lensFlareSun = opts.position.isVector3
          ? opts.position.clone()
          : new THREE.Vector3(opts.position.x, opts.position.y, opts.position.z);
      }
      if (opts.occlusionTest !== undefined) this._lensFlareOcclusion = opts.occlusionTest;
    },
    setAO(opts = {}) {
      if (!this._n8aoPass) return;
      const c = this._n8aoPass.configuration;
      if (opts.radius !== undefined) c.aoRadius = opts.radius;
      if (opts.intensity !== undefined) c.intensity = opts.intensity;
      if (opts.falloff !== undefined) c.distanceFalloff = opts.falloff;
      if (opts.color !== undefined) c.color = new THREE.Color(opts.color);
      if (opts.quality) this._n8aoPass.setQualityMode(opts.quality); // 'Performance'|'Low'|'Medium'|'High'|'Ultra'
    },
    setBloom(opts = {}) {
      if (!this._bloomPass) return;
      if (opts.intensity !== undefined) this._bloomPass.intensity = opts.intensity;
      if (opts.threshold !== undefined) this._bloomPass.luminanceMaterial.threshold = opts.threshold;
      if (opts.smoothing !== undefined) this._bloomPass.luminanceMaterial.smoothing = opts.smoothing;
      if (opts.radius !== undefined) this._bloomPass.mipmapBlurPass.radius = opts.radius;
    },
    // ─── Height fog (Faraz Shaikh port) ────────────────────────────────
    // Overrides THREE.ShaderChunk fog chunks globally so EVERY material
    // picks up a domain-warped fBm fog with optional SDF-box bounds and
    // wind direction. Pass `enabled: false` to revert to built-in fog.
    // opts: { enabled, color, density, distortion, scale, direction,
    //         speed, boundsMin, boundsMax }
    //   - enabled:     toggle; false restores default FogExp2.
    //   - color:       fog color (hex).
    //   - density:     base FogExp2 density (0..1).
    //   - distortion:  0..1 fBm amount (0 = flat exp, 1 = heavy swirl).
    //   - scale:       noise frequency (world-space).
    //   - direction:   { x, y, z } wind vector for animated domain offset.
    //   - speed:       animation speed.
    //   - boundsMin/Max: optional world-space AABB; fog only inside the box.
    setHeightFog(opts = {}) {
      // FULLY DISABLED. The Faraz-style height-fog chunk override was
      // producing the horizon grey band. No-op for now; full body
      // retained below so re-enabling is a one-line toggle.
      return;
      // eslint-disable-next-line no-unreachable
      const ON = opts.enabled !== false;
      if (!this.scene) return;
      if (!ON) {
        if (this._heightFog) {
          this._heightFog.enabled = false;
          this.scene.fog = this._heightFog.prevSceneFog || null;
        }
        return;
      }
      // Install the override ONCE on THREE.ShaderChunk. After that we
      // only update uniforms.
      if (!this._heightFog) {
        const prevFogPars = THREE.ShaderChunk.fog_pars_fragment;
        const prevFog = THREE.ShaderChunk.fog_fragment;
        const prevFogParsVert = THREE.ShaderChunk.fog_pars_vertex;
        const prevFogVert = THREE.ShaderChunk.fog_vertex;
        // Every custom-fog branch below is gated by USE_HEIGHT_FOG so
        // materials that don't opt in (Water reflectors, three internal
        // materials, anything outside our patch broadcast) keep their
        // original chunk output and don't reference our custom uniforms.
        THREE.ShaderChunk.fog_pars_vertex = `
          #ifdef USE_FOG
            varying float vFogDepth;
            #ifdef USE_HEIGHT_FOG
              varying vec3 vFogWorldPos;
            #endif
          #endif
        `;
        THREE.ShaderChunk.fog_vertex = `
          #ifdef USE_FOG
            vFogDepth = -mvPosition.z;
            #ifdef USE_HEIGHT_FOG
              vFogWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
            #endif
          #endif
        `;
        THREE.ShaderChunk.fog_pars_fragment = `
          #ifdef USE_FOG
            uniform vec3 fogColor;
            varying float vFogDepth;
            #ifdef FOG_EXP2
              uniform float fogDensity;
            #else
              uniform float fogNear;
              uniform float fogFar;
            #endif
            #ifdef USE_HEIGHT_FOG
            varying vec3 vFogWorldPos;
            uniform float uFogTime;
            uniform float uFogDistortion;
            uniform float uFogScale;
            uniform vec3  uFogDirection;
            uniform vec3  uFogBoundsMin;
            uniform vec3  uFogBoundsMax;
            uniform float uFogBoundsActive;

            // Cheap value noise + fBm for domain-warped density.
            float hFog(vec3 p){
              return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453);
            }
            float vnFog(vec3 p){
              vec3 i = floor(p), f = fract(p);
              f = f * f * (3.0 - 2.0 * f);
              return mix(
                mix(mix(hFog(i), hFog(i + vec3(1,0,0)), f.x),
                    mix(hFog(i + vec3(0,1,0)), hFog(i + vec3(1,1,0)), f.x), f.y),
                mix(mix(hFog(i + vec3(0,0,1)), hFog(i + vec3(1,0,1)), f.x),
                    mix(hFog(i + vec3(0,1,1)), hFog(i + vec3(1,1,1)), f.x), f.y),
                f.z
              );
            }
            float fbmFog(vec3 p){
              float s = 0.0, a = 0.5;
              for (int i = 0; i < 4; i++) { s += a * vnFog(p); p *= 2.0; a *= 0.5; }
              return s;
            }
            // SDF for AABB — positive outside, negative inside.
            float sdBoxF(vec3 p, vec3 b){
              vec3 q = abs(p) - b;
              return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0);
            }
            #endif
          #endif
        `;
        THREE.ShaderChunk.fog_fragment = `
          #ifdef USE_FOG
            #ifdef USE_HEIGHT_FOG
              vec3 samp = vFogWorldPos * uFogScale + uFogDirection * uFogTime;
              float d1 = fbmFog(samp);
              float d2 = fbmFog(samp + vec3(d1 * 2.0));
              float heightK = clamp(1.0 - vFogWorldPos.y * 0.08, 0.0, 1.0);
              float noiseMul = mix(1.0, d2 * 1.6, uFogDistortion);
              #ifdef FOG_EXP2
                float rawFog = 1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
              #else
                float rawFog = smoothstep(fogNear, fogFar, vFogDepth);
              #endif
              float fogFactor = rawFog * noiseMul * heightK;
              if (uFogBoundsActive > 0.5) {
                vec3 center = 0.5 * (uFogBoundsMin + uFogBoundsMax);
                vec3 half_  = 0.5 * (uFogBoundsMax - uFogBoundsMin);
                float dIn = -sdBoxF(vFogWorldPos - center, half_);
                fogFactor *= smoothstep(0.0, 1.0, dIn);
              }
              fogFactor = clamp(fogFactor, 0.0, 1.0);
              gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, fogFactor);
            #else
              // Stock fog path — preserves default three.js behavior for
              // any material that didn't opt into USE_HEIGHT_FOG.
              #ifdef FOG_EXP2
                float fogFactor = 1.0 - exp(- fogDensity * fogDensity * vFogDepth * vFogDepth);
              #else
                float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );
              #endif
              gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );
            #endif
          #endif
        `;
        this._heightFog = {
          enabled: true,
          // Name collision trap: `prevFog` would clash with the shader
          // chunk string shorthand below (JS keeps only the last key),
          // corrupting the scene fog restore path. Use a disambiguated
          // property name so teardown points at the correct value.
          prevSceneFog: this.scene.fog,
          prevFogPars, prevFog, prevFogParsVert, prevFogVert,
          uniforms: {
            uFogTime:        { value: 0 },
            uFogDistortion:  { value: 1.0 },
            uFogScale:       { value: 0.04 },
            uFogDirection:   { value: new THREE.Vector3(0.02, 0, 0.03) },
            uFogBoundsMin:   { value: new THREE.Vector3(-100, -100, -100) },
            uFogBoundsMax:   { value: new THREE.Vector3( 100,  100,  100) },
            uFogBoundsActive:{ value: 0.0 },
          },
        };
        // Patch every existing + future material so they pick up the
        // new uniforms. We hook onBeforeCompile globally via a Proxy
        // on WebGLRenderer.compile isn't portable — simpler is to
        // traverse the scene on each setHeightFog call AND subclass
        // future material creations. The traversal approach is enough
        // for our LLM-generated scenes (they're recreated per
        // generate() call anyway).
        this._patchMaterialsForHeightFog = () => {
          const fogUniforms = this._heightFog.uniforms;
          this.scene.traverse((n) => {
            if (!n.material) return;
            const mats = Array.isArray(n.material) ? n.material : [n.material];
            for (const m of mats) {
              if (!m || m.userData?._heightFogPatched) continue;
              // Opt this material into the custom fog branch via a
              // compile-time define. Materials without this define
              // (Water reflectors, three internal materials, anything
              // outside our traversal) keep the stock fog path and
              // don't reference our custom uniforms — which is why
              // they were failing to link before.
              m.defines = m.defines || {};
              m.defines.USE_HEIGHT_FOG = "";
              m.userData = m.userData || {};
              m.userData._heightFogPatched = true;
              const prev = m.onBeforeCompile;
              m.onBeforeCompile = (shader, renderer) => {
                if (prev) prev(shader, renderer);
                Object.assign(shader.uniforms, fogUniforms);
              };
              m.needsUpdate = true;
            }
          });
        };
      }
      const st = this._heightFog;
      st.enabled = true;
      // Install FogExp2 on the scene so USE_FOG + FOG_EXP2 defines are set.
      if (!(this.scene.fog instanceof THREE.FogExp2)) {
        st.prevFog = this.scene.fog;
      }
      const color = opts.color ?? (this.scene.fog && this.scene.fog.color ? this.scene.fog.color.getHex() : 0x0a0a14);
      const density = opts.density ?? 0.018;
      this.scene.fog = new THREE.FogExp2(color, density);
      if (opts.distortion !== undefined) st.uniforms.uFogDistortion.value = opts.distortion;
      if (opts.scale !== undefined) st.uniforms.uFogScale.value = opts.scale;
      if (opts.direction) st.uniforms.uFogDirection.value.set(
        opts.direction.x ?? 0.02,
        opts.direction.y ?? 0.0,
        opts.direction.z ?? 0.03,
      );
      if (opts.boundsMin && opts.boundsMax) {
        st.uniforms.uFogBoundsMin.value.set(opts.boundsMin.x, opts.boundsMin.y, opts.boundsMin.z);
        st.uniforms.uFogBoundsMax.value.set(opts.boundsMax.x, opts.boundsMax.y, opts.boundsMax.z);
        st.uniforms.uFogBoundsActive.value = 1.0;
      } else if (opts.boundsMin === null) {
        st.uniforms.uFogBoundsActive.value = 0.0;
      }
      this._patchMaterialsForHeightFog();
    },
    async setEnvironment(urlOrPreset, opts = {}) {
      // Accepts either a direct HDR/EXR URL or a preset name:
      //   'studio' → neutral softbox IBL (procedural)
      //   'day'    → bundled sky.hdr
      //   'sunset' → warm tinted sky.hdr variant
      //   'night'  → deep-blue procedural
      // Any other string is treated as a URL. Falls back to procedural
      // if the HDR load fails, so generator code never blocks on a
      // missing asset.
      // Preset name → either an asset URL or a procedural fallback.
      // The bundled sky.hdr reaches us through Vite's ?url asset import
      // so it works in both `npm run start` (dev server) and the
      // packaged Electron renderer. Any load failure falls back to the
      // procedural env so a generate() call never hard-fails on IBL.
      const PRESETS = {
        studio: { procedural: "softbox" },
        day:    { url: skyHdrUrl },
        sunset: { url: skyHdrUrl, tint: 0xffc890 },
        night:  { procedural: "night" },
      };
      const preset = typeof urlOrPreset === "string" ? PRESETS[urlOrPreset] : null;
      const resolvedUrl = preset?.url ?? (preset ? null : urlOrPreset);
      const proceduralFallback = preset?.procedural || "softbox";
      let envMap = null;
      if (resolvedUrl) {
        try {
          const loader = new HDRLoader();
          const hdrTex = await loader.loadAsync(resolvedUrl);
          hdrTex.wrapS = hdrTex.wrapT = THREE.ClampToEdgeWrapping;
          const pmrem = this._pmrem();
          pmrem.compileEquirectangularShader();
          envMap = pmrem.fromEquirectangular(hdrTex).texture;
          hdrTex.dispose();
          pmrem.dispose();
        } catch (e) {
          console.warn(`setEnvironment("${urlOrPreset}") HDR load failed — falling back to procedural:`, e?.message || e);
          envMap = this._proceduralEnvMap(proceduralFallback);
        }
      } else if (preset?.procedural) {
        envMap = this._proceduralEnvMap(preset.procedural);
      } else {
        console.warn(`setEnvironment: unknown preset "${urlOrPreset}" — using procedural softbox.`);
        envMap = this._proceduralEnvMap("softbox");
      }
      if (!envMap) return null;
      if (this._envMap && this._envMap !== envMap && this._envMap !== this._baseEnvMap && this._envMap.dispose) {
        this._envMap.dispose();
      }
      this._envMap = envMap;
      this.scene.environment = this._envMap;
      this.scene.background = this._activeSkyBackground();
      if (opts.intensity !== undefined) this.scene.environmentIntensity = opts.intensity;
      return this._envMap;
    },
    _proceduralEnvMap(preset) {
      // Render a minimal scene (colored gradient sphere or dome) into
      // a PMREM cubemap for cheap procedural IBL. Returns an envMap
      // texture suitable for scene.environment.
      const pmrem = this._pmrem();
      pmrem.compileCubemapShader();
      const envScene = new THREE.Scene();
      const geom = new THREE.SphereGeometry(5, 32, 16);
      let top, bottom;
      if (preset === "softbox") {
        top = new THREE.Color(STUDIO_ROOM.top); bottom = new THREE.Color(STUDIO_ROOM.bottom);
      } else if (preset === "night") {
        top = new THREE.Color(0x0a1428); bottom = new THREE.Color(0x020308);
      } else {
        top = new THREE.Color(0xaaccff); bottom = new THREE.Color(0x221a1a);
      }
      const mat = new THREE.ShaderMaterial({
        side: THREE.BackSide,
        uniforms: { topCol: { value: top }, botCol: { value: bottom } },
        vertexShader: `varying vec3 v; void main(){ v = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: `varying vec3 v; uniform vec3 topCol; uniform vec3 botCol; void main(){ float t = v.y * 0.5 + 0.5; gl_FragColor = vec4(mix(botCol, topCol, t), 1.0); }`,
      });
      gradientNodes(mat);
      envScene.add(new THREE.Mesh(geom, mat));
      if(preset === 'softbox') {
        // Large HDR emitters provide broad highlights plus dark intervals for
        // metal/glass readability. No network HDR or light geometry in the asset.
        for(const {at:position,size,strength} of STUDIO_PANELS) {
          const panel=new THREE.Mesh(new THREE.PlaneGeometry(...size),new THREE.MeshBasicMaterial({color:new THREE.Color().setRGB(strength,strength,strength),side:THREE.DoubleSide,toneMapped:false}));
          panel.position.set(...position);panel.lookAt(0,0,0);envScene.add(panel);
        }
      }
      const envMap = pmrem.fromScene(envScene, 0.04).texture;
      pmrem.dispose();
      envScene.traverse(node=>{node.geometry?.dispose();node.material?.dispose();});
      return envMap;
    },
    setUnderwater(active = true, opts = {}) {
      if (!this._underwaterPass) return;
      const u = this._underwaterPass.uniforms;
      u.get("uActive").value = typeof active === 'number' ? active : (active ? 1.0 : 0.0);
      if (opts.color)   u.get("uColor").value.set(opts.color);
      if (opts.distort !== undefined) u.get("uDistort").value = opts.distort;
      if (opts.rays    !== undefined) u.get("uRays").value    = opts.rays;
      if (opts.waterY !== undefined) this._waterPlaneY = opts.waterY;
      this._underwaterAuto = opts.auto !== false;
    },
    _updateLensFlareSun() {
      if (!this._lensFlarePass || !this._lensFlareSun) return;
      const projected = this._lensFlareSun.clone().project(this.camera);
      const onScreen = projected.z < 1.0;
      const sx = projected.x * 0.5 + 0.5;
      const sy = projected.y * 0.5 + 0.5;
      this._lensFlarePass.uniforms.get("uSunScreen").value.set(sx, sy);
      let occ = onScreen ? 1.0 : 0.0;
      if (onScreen && this._lensFlareOcclusion && this._rayOcclusion) {
        const hits = this._rayOcclusion(this._lensFlareSun);
        if (hits) occ *= 0.15;
      }
      this._lensFlarePass.uniforms.get("uOcclusion").value = occ;
    },
    _rayOcclusion(sunWorldPos) {
      // Cheap occlusion test — cast from camera to sun, return true if any
      // opaque mesh intersects. Hardened against sprites and detached
      // children: the raycaster needs .camera set for sprites, and we
      // swallow any error from a child whose matrix isn't updated yet.
      if (!this._occlusionRay) this._occlusionRay = new THREE.Raycaster();
      this._occlusionRay.camera = this.camera;   // required for Sprite
      const dir = sunWorldPos.clone().sub(this.camera.position).normalize();
      this._occlusionRay.set(this.camera.position, dir);
      const maxDist = this.camera.position.distanceTo(sunWorldPos);
      this._occlusionRay.near = 0.01;
      this._occlusionRay.far = maxDist;
      // Build a filtered candidate list — skip sprites (don't contribute
      // to occlusion), particles, and anything marked non-raycastable.
      const candidates = [];
      this.scene.traverse((o) => {
        if (!o || !o.isMesh) return;                     // Meshes only
        if (!o.visible) return;
        if (!o.matrixWorld) return;                      // guard nulls
        if (o.userData?.excludeFromBBox) return;         // decorative shells
        if (o.userData?.isWaterPlane) return;            // water refracts
        if (!o.material) return;
        if (o.material.transparent) return;
        if (o.material.transmission > 0) return;
        candidates.push(o);
      });
      try {
        const hits = this._occlusionRay.intersectObjects(candidates, false);
        return hits.length > 0;
      } catch (_) {
        return false;   // don't let post-FX crash the render loop
      }
    },
    _updateUnderwater() {
      if (!this._underwaterPass || !this._underwaterAuto) return;
      let planeY = this._waterPlaneY;
      if (planeY === undefined) {
        // The lens is under water only where water lies over it: a river on a plateau does not flood the valley below,
        // and nobody is under a stream for standing lower down the hill than its spring.
        const eye = this.camera.position, box = this._underwaterBox ??= new THREE.Box3();
        let highest = -Infinity;
        this.scene.traverse((o) => {
          if (!o.userData?.isWaterPlane || !o.visible || o.userData.flow || !o.geometry?.attributes?.position) return;
          if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
          box.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld);
          if (eye.x < box.min.x || eye.x > box.max.x || eye.z < box.min.z || eye.z > box.max.z) return;
          if (box.max.y > highest) highest = box.max.y;
        });
        if (highest !== -Infinity) planeY = highest;
      }
      // With no water over the lens the effect is off, and not left as it was where the camera last swam.
      if (planeY === undefined) { this._underwaterPass.uniforms.get("uActive").value = 0; return; }
      const dy = this.camera.position.y - planeY;
      const t = 1.0 - Math.min(1.0, Math.max(0.0, (dy + 0.1) / 0.2));
      // A water surface drawn by the water pass fills the view with its own depth and light; the lens effect only adds its wobble.
      this._underwaterPass.uniforms.get("uActive").value = this._waterPass?.submerged ? t * 0.25 : t;
    },
    // Drops on the lens that a scene asks for by itself. While it does, the weather leaves the lens to it.
    setScreenDroplets(density = 1.0, opts = {}) {
      this._lensAuthored = density > 0;
      this._setLensDrops(density, opts);
    },
    _setLensDrops(density = 1.0, opts = {}) {
      if (!this._dropletPass) return;
      this._dropletPass.uniforms.get("uDensity").value = density;
      if (opts.speed !== undefined) this._dropletPass.uniforms.get("uSpeed").value = opts.speed;
      if (opts.size !== undefined)  this._dropletPass.uniforms.get("uSize").value = opts.size;
    },
    applyEnvironmentPreset(presetName) {
      const p = this._presets[presetName];
      if (!p) return;
      this.currentTimeOfDay = presetName;
      if (this.scene) this.scene.background = this._activeSkyBackground();
      if (this.renderer) this.renderer.setClearColor(p.skyMid ?? p.skyTop, 1);
      this._updateSkyDome();
      this._updateCloudShell();
      this._celestialBody.material.color.set(p.celestialColor);
      this._celestialGlow.material.color.set(p.celestialColor);
      const showCelestial =
        presetName === "sunrise" ||
        presetName === "sunset" ||
        presetName === "night";
      const cbGroup = this._sceneObjects.get("celestial");
      if (cbGroup) {
        cbGroup.visible = true;
        cbGroup.position.y = p.celestialY * 520 + 200;
      }
      if (this._celestialBody) {
        this._celestialBody.visible = showCelestial;
        this._celestialBody.material.opacity = showCelestial ? 0.85 : 0;
      }
      if (this._celestialGlow) {
        this._celestialGlow.visible = showCelestial;
        this._celestialGlow.material.opacity = showCelestial ? 0.4 : 0;
      }
      if (this._lights.sun) {
        this._lights.sun.visible = true;
        this._lights.sun.intensity = showCelestial ? 4.0 : 6.0;
        this._lights.sun.color.set(p.celestialColor);
      }
      this._moonCraters.visible = p.moon > 0;
      this._stars.material.uniforms.opacity.value = p.starsOpacity;
      const L = this._lights;
      if (L.ambient) {
        L.ambient.color.set(p.ambient.color);
        L.ambient.intensity = p.ambient.intensity;
      }
      if (L.hemi) {
        L.hemi.color.set(p.hemisphere.sky);
        L.hemi.groundColor.set(p.hemisphere.ground);
        L.hemi.intensity = p.hemisphere.intensity;
      }
      if (L.fill) {
        L.fill.color.set(p.fill.color);
        L.fill.intensity = p.fill.intensity * this.lightIntensity;
      }
      // Fog removed — skip color/density updates (scene.fog is null).
      // if (this.scene.fog) this.scene.fog.color.set(p.fog.color);
      this._targetFogDensity = 0;
      if (this._bloomPass && p.bloomStrength !== undefined) {
        // postprocessing BloomEffect uses .intensity, not .strength.
        this._bloomPass.intensity = p.bloomStrength;
      }
      this._sunRays.visible = false;
      if (this.currentWeather === "sunny") this._syncSkyWeatherUniforms("sunny");
      this.renderer.toneMappingExposure = p.exposure * this.lightIntensity;
      this._applyLightingBalance();
      if (this._lightingMetrics) this._retargetLookdevRig(this._lightingMetrics);
    },
    // Engine-level quality preset. Trades visual richness for FPS so
    // users on integrated GPUs or on battery can stay at 60. Call with:
    //   setRenderQuality("low")     // every expensive effect off
    //   setRenderQuality("medium")
    //   setRenderQuality("high")    // baseline (default)
    //   setRenderQuality("ultra")   // crank everything
    // Engine-level fallback ambience. Runs AFTER autoEnhanceObject and
    // fills in the atmospheric layer that the orrery has but weaker LLM
    // generations often skip: celestial backdrop, flow-particle aura,
    // emissive-hero glow shell, lens flare on the dominant emissive
    // source. Each check is guarded so a richer generation that already
    // supplied these won't double up.
    // Detect any mesh whose LatheGeometry profile reads as a VESSEL
    // (open-top container: bowl, basin, flask, cup, jar, tub, goblet).
    // Returns an array of { mesh, fillBottomY, openRadius, profileHeight }
    // — a structured list the liquid-validator can auto-fill.
    //
    // Heuristic: the profile must start at or near the axis (closed
    // bottom), reach a maximum radius somewhere in the middle, then
    // shrink back toward the axis BUT end at a non-zero radius (the
    // open rim). Purely solid shapes (spheres, closed bottles) end at
    // r~0, so they're excluded. This catches 95% of vessel shapes the
    // LLM produces without any naming convention.
    _detectVessels(rootObj) {
      const vessels = [];
      rootObj.traverse((n) => {
        if (!n.isMesh || !n.geometry || n.userData?.excludeFromBBox) return;
        if (n.name === "liquid_fill" || n.parent?.name === "liquid_fill") return;
        // Skip anything already wrapped as a water pool.
        if (n.userData?.isWaterPlane) return;
        const g = n.geometry;
        // Must be a LatheGeometry with its original profile data.
        if (!g.parameters || !Array.isArray(g.parameters.points)) return;
        const pts = g.parameters.points;
        if (pts.length < 4) return;

        const CENTER_THRESH = 0.02;
        const firstR = pts[0].x;
        const lastR  = pts[pts.length - 1].x;

        // Closed at both ends → not a vessel (solid sphere/ball/orb).
        if (firstR < CENTER_THRESH && lastR < CENTER_THRESH) return;

        // Find max radius and whether the profile opens "up" (increases
        // in Y direction with a non-zero final rim).
        let maxR = 0;
        let maxRidx = 0;
        let yMin = Infinity, yMax = -Infinity;
        for (let i = 0; i < pts.length; i++) {
          if (pts[i].x > maxR) { maxR = pts[i].x; maxRidx = i; }
          if (pts[i].y < yMin) yMin = pts[i].y;
          if (pts[i].y > yMax) yMax = pts[i].y;
        }
        if (maxR < 0.02) return;                // too narrow — probably a stem
        const profileHeight = yMax - yMin;
        if (profileHeight < 0.04) return;        // too short — probably a disc/rim

        // Decide which end is the OPEN one (bigger r) vs the CLOSED one.
        const openTop = lastR > firstR;
        const openR = openTop ? lastR : firstR;
        if (openR < maxR * 0.3) return;          // neck tapers too narrow → closed vial

        // Depth-to-width ratio: avoid counting shallow plates as vessels.
        if (profileHeight < maxR * 0.3) return;

        vessels.push({
          mesh: n,
          openTop,
          openRadiusGeom: openR,
          maxRadiusGeom: maxR,
          fillBottomYGeom: openTop ? yMin : yMax,
          profileHeight,
        });
      });
      return vessels;
    },

    // Auto-fill detected vessels with liquid and wire pouring streams
    // between stacked ones (fountain pattern). Branches on geometry:
    //   Shallow open basin (rim ≥ 55% of max radius, depth ≤ 1.0 × max
    //     radius)  → FLUID.oceanWater ring at rim height. This is the
    //     same AAA reflector-based water the orrery's moat uses — real
    //     reflections of the sky + scene, animated ripples, Fresnel
    //     edge tint. Use for: fountain tiers, shallow bowls, pools,
    //     tubs, bird baths, cauldrons.
    //   Deep narrow vessel  → H.fillLiquid + FLUID.upgradeFill. The
    //     liquid is mostly hidden behind glass refraction, so we use
    //     a colored volume + animated surface disc. Use for: flasks,
    //     vials, potion bottles, tall goblets, narrow jars.
    _autoFillVessels(rootObj, helpers, _engine) {
      const { FLUID } = _engine || {};
      if (!helpers?.fillLiquid || !FLUID) return;

      // Walk up the tree from `n` and return true if any ancestor was
      // built by an engine helper (FLUID.fountainBasin, etc.). Lets a
      // single ancestor mark protect every mesh in the subtree without
      // tagging each one individually.
      const _isInsideEngineBuiltGroup = (n) => {
        let cur = n.parent;
        while (cur) {
          if (cur.userData?.engineBuilt) return true;
          cur = cur.parent;
        }
        return false;
      };

      const vessels = this._detectVessels(rootObj);
      if (vessels.length === 0) return;
      // Drop any detected vessel that lives inside an engine-built group
      // — the helper has already filled it; the heuristic auto-fill must
      // not add a duplicate water surface on top.
      for (let i = vessels.length - 1; i >= 0; i--) {
        const v = vessels[i];
        if (v.mesh.userData?.engineBuilt || _isInsideEngineBuiltGroup(v.mesh)) {
          vessels.splice(i, 1);
        }
      }
      if (vessels.length === 0) return;

      // Pre-pass: strip LLM-added water ONLY IF it spatially overlaps
      // with a vessel the auto-filler is about to fill. Standalone
      // water (moats, lakes, ponds, orrery water rings) is left alone
      // — it's not a misplaced duplicate, it's an intentional surface.
      //
      // Vessel → bounding cylinder in world space (center XZ + max
      // radius + Y range). Water whose center sits inside any vessel's
      // cylinder is considered a duplicate and stripped; anything
      // outside all cylinders is preserved.
      const _vesselCyls = vessels.map((v) => {
        v.mesh.updateMatrixWorld(true);
        const wp = v.mesh.getWorldPosition(new THREE.Vector3());
        // Convert geometry-local radius to world scale if mesh has scale.
        const ws = v.mesh.getWorldScale(new THREE.Vector3());
        const horizScale = Math.max(ws.x, ws.z);
        return {
          cx: wp.x, cz: wp.z,
          r: v.maxRadiusGeom * horizScale * 1.1,
          yMin: wp.y - v.profileHeight * 0.2,
          yMax: wp.y + v.profileHeight * 1.2,
        };
      });
      const _isInsideAnyVessel = (worldPos) => {
        for (const c of _vesselCyls) {
          if (worldPos.y < c.yMin || worldPos.y > c.yMax) continue;
          const dx = worldPos.x - c.cx, dz = worldPos.z - c.cz;
          if (dx * dx + dz * dz <= c.r * c.r) return true;
        }
        return false;
      };
      const _toStripWater = [];
      rootObj.traverse((n) => {
        if (!n.isMesh || !n.geometry) return;
        if (n.userData?.autoFilled) return;
        // Engine-built helpers (FLUID.fountainBasin, FLUID.tieredFountain,
        // FLUID.stream) tag every mesh they produce. Without this, the
        // stripper kills the helper's own water surface as a "duplicate
        // CircleGeometry inside a vessel," then auto-fill adds its own
        // RingGeometry at a different Y — broken bowls + missing water.
        if (n.userData?.engineBuilt) return;
        if (_isInsideEngineBuiltGroup(n)) return;
        if (n.name === "liquid_fill" || n.parent?.name === "liquid_fill") return;

        const g = n.geometry;
        const isWaterTagged = n.userData?.isWaterPlane === true;
        const isPlanar = g.type === "PlaneGeometry"
                      || g.type === "CircleGeometry"
                      || g.type === "RingGeometry";
        if (!isWaterTagged && !isPlanar) return;
        if (isPlanar) {
          const rx = Math.abs(n.rotation.x);
          const isHorizontal = Math.abs(rx - Math.PI / 2) < 0.3 || rx < 0.3;
          if (!isHorizontal) return;
          const m = n.material;
          if (!m) return;
          const transmissive = m.transmission && m.transmission > 0.3;
          const lowRough = m.roughness !== undefined && m.roughness < 0.15;
          let waterishColor = false;
          if (m.color) {
            const r = m.color.r, gC = m.color.g, b = m.color.b;
            waterishColor = (b > 0.4 && b > r * 1.2) || (r + gC + b < 0.5 && b > r);
          }
          if (!transmissive && !lowRough && !waterishColor) return;
        }
        // Only strip if this water is INSIDE a vessel we're about to fill.
        n.updateMatrixWorld(true);
        const wp = n.getWorldPosition(new THREE.Vector3());
        if (_isInsideAnyVessel(wp)) _toStripWater.push(n);
      });
      for (const w of _toStripWater) {
        try {
          w.parent?.remove(w);
          w.geometry?.dispose?.();
          if (Array.isArray(w.material)) w.material.forEach((x) => x.dispose?.());
          else w.material?.dispose?.();
        } catch (_) {}
      }

      const filledVessels = [];
      const FILL_KEYWORDS = {
        potion: 0x40ff80,
        elixir: 0xa855f7,
        lava:   0xff5a1a,
        blood:  0xb00020,
        acid:   0x7fff40,
        oil:    0x1a1408,
        mercury: 0xc8cce0,
      };

      for (const v of vessels) {
        // Skip if vessel already has liquid.
        let hasLiquid = false;
        v.mesh.traverse?.((c) => {
          if (c.name === "liquid_fill") hasLiquid = true;
          if (c.userData?.isWaterPlane) hasLiquid = true;
        });
        if (!hasLiquid && v.mesh.parent) {
          v.mesh.parent.children?.forEach((c) => {
            if (c === v.mesh) return;
            if (c.name === "liquid_fill" && c.userData?.liquidContainer === v.mesh) hasLiquid = true;
            if (c.userData?.isWaterPlane && c.userData?.waterForContainer === v.mesh) hasLiquid = true;
          });
        }
        if (hasLiquid) { filledVessels.push({ vessel: v, filled: true }); continue; }

        // Pick a color — water blue by default, keyword override.
        let color = 0x5fb4ff;
        const nm = (v.mesh.name || v.mesh.parent?.name || "").toLowerCase();
        for (const [kw, hex] of Object.entries(FILL_KEYWORDS)) {
          if (nm.includes(kw)) { color = hex; break; }
        }

        // Vessel classification:
        //   SHALLOW-OPEN  ≈ basin (fountain tier, bowl, pool, tub)
        //   DEEP-NARROW   ≈ container (flask, goblet, jar)
        const openRatio = v.openRadiusGeom / v.maxRadiusGeom;
        const depthRatio = v.profileHeight / v.maxRadiusGeom;
        const isShallowOpen = openRatio >= 0.55 && depthRatio <= 1.0;

        try {
          if (isShallowOpen) {
            // AAA reflector-based water surface, identical parameters
            // to the orrery's moat. Tessellated RingGeometry with
            // multiple radial segments so the ripple shader actually
            // has vertices to displace — a plain CircleGeometry has
            // only a central vertex and one outer ring, which gave
            // the flat disc look from the last iteration.
            const rimRGeom = v.openRadiusGeom * 0.95;
            // Fill level: 75% of profile height for open basins — the
            // water should sit near the rim, not halfway down.
            const surfaceY = v.profileHeight * 0.75;
            const waterGeo = new THREE.RingGeometry(
              rimRGeom * 0.02,      // tiny inner radius (~center)
              rimRGeom,             // outer radius = fill radius
              128,                  // theta segments
              Math.max(4, Math.round(rimRGeom * 8)), // radial segments for ripple tess.
            );
            // Bake the horizontal rotation INTO the geometry so the
            // water surface is authored flat-on-XZ regardless of what
            // the mesh.rotation ends up being. Prevents vertical water
            // when some other code accidentally mutates rotation.z.
            waterGeo.rotateX(-Math.PI / 2);
            const water = FLUID.oceanWater(waterGeo, {
              color,
              distortionScale: 2.2,
              speed: 1.2,
              rippleDensity: 10.0,
              textureWidth: 1024,
              textureHeight: 1024,
              normalMapSize: 512,
              sunDirection: new THREE.Vector3(0.3, 0.9, 0.4).normalize(),
              sunColor: 0xffffff,
            });
            water.userData.autoFilled = true;
            water.userData.isWaterPlane = true;
            water.userData.waterForContainer = v.mesh;
            v.mesh.add(water);
            water.position.set(0, surfaceY, 0);
            filledVessels.push({
              vessel: v, filled: true, autoFilled: true,
              kind: "basin", rimRGeom, surfaceY,
            });
          } else {
            // Enclosed container — solid liquid body + animated surface.
            const liquid = helpers.fillLiquid(v.mesh, color, { fillLevel: 0.65 });
            if (liquid) {
              liquid.userData.autoFilled = true;
              v.mesh.add(liquid);
              liquid.position.set(0, 0, 0);
              liquid.quaternion.identity();
              liquid.scale.set(1, 1, 1);
              FLUID?.upgradeFill?.(liquid, { waveAmp: 0.002, caustics: 0.85 });
              filledVessels.push({
                vessel: v, filled: true, autoFilled: true, kind: "container",
              });
            }
          }
        } catch (err) {
          console.warn("[ThreeViewer] vessel auto-fill skipped:", err?.message);
        }
      }

      // Stacked vessels → auto-wire pouring streams between them.
      // Sort by world-space Y, then connect consecutive vessels if they
      // share a roughly aligned XZ axis.
      if (filledVessels.length >= 2 && FLUID?.stream) {
        const withY = filledVessels.map((f) => {
          const wp = f.vessel.mesh.getWorldPosition(new THREE.Vector3());
          return { ...f, worldY: wp.y, worldPos: wp };
        }).sort((a, b) => a.worldY - b.worldY);
        // Pair each upper vessel with the next lower one.
        for (let i = withY.length - 1; i > 0; i--) {
          const upper = withY[i];
          const lower = withY[i - 1];
          const horizDist = Math.hypot(
            upper.worldPos.x - lower.worldPos.x,
            upper.worldPos.z - lower.worldPos.z,
          );
          // Only pair vessels that are roughly on the same axis AND
          // vertically separated enough for a stream to make sense.
          const axisTol = Math.max(upper.vessel.maxRadiusGeom, lower.vessel.maxRadiusGeom) * 1.2;
          if (horizDist > axisTol) continue;
          if ((upper.worldY - lower.worldY) < 0.05) continue;
          // Already has a stream between them? Mark + skip.
          const key = `${upper.vessel.mesh.uuid}->${lower.vessel.mesh.uuid}`;
          if (this._autoStreamKeys?.has?.(key)) continue;
          this._autoStreamKeys = this._autoStreamKeys || new Set();
          this._autoStreamKeys.add(key);
          try {
            const from = upper.worldPos.clone();
            from.y += upper.vessel.profileHeight * 0.1;
            const to = lower.worldPos.clone();
            to.y += lower.vessel.profileHeight * 0.5;
            const stream = FLUID.stream({
              from, to,
              radius: Math.min(upper.vessel.maxRadiusGeom, lower.vessel.maxRadiusGeom) * 0.08,
              color: 0x9fd8ff,
            });
            stream.userData.autoAdded = true;
            rootObj.add(stream);
          } catch (_) {}
        }
      }
    },
    /**
     * Move every `liquid_fill` group back into its container mesh.
     *
     * Why this exists: H.fillLiquid auto-parents the liquid into the
     * container at build time, but LLM codegen often follows up with
     * `someParent.add(liquidGroup)` out of habit (because the helper
     * returns the group). three.js's add() removes from previous
     * parent and re-adds to the new one, breaking the auto-parent.
     *
     * The reparent is idempotent — if the liquid is already a child of
     * its container, nothing happens. After reparent we zero the local
     * transform because the lathe geometry was authored in the
     * container's local frame; identity local + container's parent
     * transform = correct world position.
     *
     * Wrapped in try/catch per-node so one bogus group can't kill the
     * whole pass. Runs in its own dedicated pre-pass — never bundled
     * with anything that might crash.
     */
    _snapLiquidsToContainers(root) {
      if (!root || !root.traverse) return;
      const targets = [];
      try {
        root.traverse((n) => {
          if (n && n.name === "liquid_fill" && n.userData?.liquidContainer) {
            targets.push(n);
          }
        });
      } catch (err) {
        console.warn("[ThreeViewer] liquid re-snap traversal failed:", err?.message);
        return;
      }
      // Reparent in a separate loop — modifying the tree mid-traverse
      // changes children arrays under three.js's recursive walk and
      // can skip nodes silently.
      for (const n of targets) {
        try {
          const c = n.userData.liquidContainer;
          if (!c || !c.isObject3D) continue;
          if (n.parent !== c) {
            c.add(n);
            n.position.set(0, 0, 0);
            n.quaternion.identity();
            n.scale.set(1, 1, 1);
          }
        } catch (err) {
          console.warn("[ThreeViewer] liquid re-snap on one node failed:", err?.message);
        }
      }
    },

    async _applyFallbackAmbience(root, _engine) {
      try {
        if (!_engine) return;
        // Defensive: if user code threw (and the wrapper somehow returned
        // a non-Object3D) OR if a downstream pass set result to undefined,
        // bail with a clear log instead of crashing inside three.js's
        // recursive traverse.
        if (!root || !root.traverse || !root.isObject3D) {
          console.warn(
            "[ThreeViewer] fallback ambience skipped — root is not a valid Object3D " +
            "(likely the user code threw before returning, or returned a non-Object3D value)."
          );
          return;
        }
        const { SHADER, FX, CELESTIAL } = _engine;

        // 0a. Ground-plane auto-strip. Generations must never add their
        // own ground/floor — the viewer provides the visual ground and
        // P.init now auto-creates the physics ground collider. Any
        // large horizontal mesh the LLM added at y≈0 becomes a
        // transmission-buffer artifact ("glitched square") when the
        // scene has transparent heroes. Detect + remove them defensively.
        const _floorsToRemove = [];
        root.traverse((n) => {
          if (!n.isMesh || !n.geometry) return;
          n.geometry.computeBoundingBox?.();
          const bb = n.geometry.boundingBox;
          if (!bb) return;
          const sx = bb.max.x - bb.min.x;
          const sy = bb.max.y - bb.min.y;
          const sz = bb.max.z - bb.min.z;
          const worldY = n.getWorldPosition(new THREE.Vector3()).y;
          const isHorizontalSlab = (sy < 0.2) && Math.max(sx, sz) > 2.0;
          const isGrounded = worldY < 0.15;
          if (isHorizontalSlab && isGrounded) _floorsToRemove.push(n);
        });
        for (const f of _floorsToRemove) {
          try {
            f.parent?.remove(f);
            f.geometry?.dispose?.();
            if (Array.isArray(f.material)) f.material.forEach((m) => m.dispose?.());
            else f.material?.dispose?.();
          } catch (_) {}
        }

        // Liquid re-snap moved out — runs unconditionally before this
        // pass via _snapLiquidsToContainers(root), so a crash in the
        // ambience code below can't strand a liquid in the wrong frame.

        // 1. Hero bbox (excludes backdrops)
        const tmpBox = new THREE.Box3();
        const heroBox = new THREE.Box3().makeEmpty();
        let hasStarfield = false;
        let hasNebulaCloud = false;
        let hasAura = false;
        let emissiveHero = null;
        let emissiveScore = 0;
        root.traverse((n) => {
          if (n.userData?.excludeFromBBox) {
            if (n.name === "Starfield" || n.userData?.kind === "starfield") hasStarfield = true;
            if (n.name === "NebulaDome" || n.userData?.kind === "nebula")   hasNebulaCloud = true;
            if (n.name === "FlowAura"   || n.userData?.kind === "aura")     hasAura = true;
            return;
          }
          if ((n.isMesh || n.isPoints) && n.geometry) {
            try { tmpBox.setFromObject(n); if (!tmpBox.isEmpty()) heroBox.union(tmpBox); } catch (_) {}
          }
          // Detect the most-emissive mesh in the scene — biggest
          // (emissiveIntensity × color sum) wins.
          if (n.isMesh && n.material) {
            const m = n.material;
            const ei = m.emissiveIntensity || 0;
            const e = m.emissive;
            if (e && ei > 0.3) {
              const score = ei * (e.r + e.g + e.b);
              if (score > emissiveScore) {
                emissiveScore = score;
                emissiveHero = n;
              }
            }
          }
        });
        if (heroBox.isEmpty()) return;
        const center = heroBox.getCenter(new THREE.Vector3());
        const size = heroBox.getSize(new THREE.Vector3());
        const heroR = Math.max(size.x, size.y, size.z) * 0.5;

        // 2. Starfield backdrop — only auto-add for clear night/studio
        //    lighting. Cloudy/rainy/storm/snow presets own the sky, and
        //    a generated star dome can render over the volumetric cloud
        //    shell after refresh.
        const weatherPreset = this._weatherPresets?.[this.currentWeather] || {};
        const cloudCover = Math.max(
          this.weather?.clouds ?? 0,
          weatherPreset.cloudOpacity ?? 0,
        );
        const canAddBackdropStars =
          cloudCover < 0.12 && ["night", "studio"].includes(this.currentTimeOfDay);
        if (!hasStarfield && canAddBackdropStars && CELESTIAL?.starfield) {
          const stars = CELESTIAL.starfield({
            count: 900, radius: Math.max(8, heroR * 15),
            size: 28, twinkle: 0.6,
          });
          stars.name = "Starfield";
          stars.userData.excludeFromBBox = true;
          stars.userData.kind = "starfield";
          stars.userData.autoAdded = true;
          stars.position.copy(center);
          root.add(stars);
        }

        // 3. Flow-particle aura centered on the hero — adds the
        //    "breathing" motion of the orrery's magic halo.
        if (!hasAura && SHADER?.flowParticles) {
          const b = Math.max(heroR * 1.4, 0.4);
          const aura = SHADER.flowParticles({
            count: 500,
            bounds: { x: b, y: b * 1.2, z: b },
            color: 0x8b5cf6, color2: 0x10b981,
            size: 24, speed: 0.3, swirl: 0.45,
          });
          aura.name = "FlowAura";
          aura.userData.excludeFromBBox = true;
          aura.userData.kind = "aura";
          aura.userData.autoAdded = true;
          aura.position.copy(center);
          root.add(aura);
        }

        // 4. Emissive-hero glow shell — if the scene has a clearly
        //    emissive hero but no fresnel shell around it, wrap it.
        if (emissiveHero && FX?.withGlow) {
          const hasChildGlow = emissiveHero.children?.some(
            (c) => c.userData?.kind === "glow-shell"
          );
          if (!hasChildGlow) {
            const emissiveColor = emissiveHero.material.emissive?.getHex?.() || 0x8b5cf6;
            const glow = FX.withGlow(emissiveHero, emissiveColor, {
              scale: 1.08, intensity: 1.1, power: 2.6,
            });
            if (glow && glow !== emissiveHero) {
              glow.userData = glow.userData || {};
              glow.userData.kind = "glow-shell";
              glow.userData.autoAdded = true;
              root.add(glow);
            }
          }
        }

        // 5. Subtle lens flare at the emissive hero's world position.
        //    Skip if the generation already set a flare strength.
        if (emissiveHero) {
          const u = this._lensFlarePass?.uniforms?.get?.("uStrength");
          const existingStrength = u?.value || 0;
          if (existingStrength < 0.01) {
            const heroWorld = new THREE.Vector3();
            emissiveHero.getWorldPosition(heroWorld);
            const emissiveColor = emissiveHero.material.emissive?.getHex?.() || 0xffd8a8;
            this.setLensFlare({
              position: heroWorld,
              strength: 0.25,
              tint: emissiveColor,
              anamorphic: 0.9,
              occlusionTest: true,
            });
          }
        }
      } catch (err) {
        console.warn("[ThreeViewer] fallback ambience failed:", err);
      }
    },
    setRenderQuality(level = "high") {
      const presets = {
        low: {
          pixelRatio: 1.0,
          n8ao: { enabled: false },
          smaa: false,
          dofAllowed: false,
          bvhTriThreshold: Infinity,   // never build BVHs
          shadowMapSize: 1024,
          relief: null, air: false, lampShadows: 0,
        },
        medium: {
          pixelRatio: Math.min(window.devicePixelRatio, 1.25),
          n8ao: { enabled: true, quality: "Low" },
          smaa: true,
          dofAllowed: false,
          bvhTriThreshold: 2000,
          shadowMapSize: 2048,
          relief: null, air: false, lampShadows: 0,
        },
        high: {
          pixelRatio: Math.min(window.devicePixelRatio, 2),
          n8ao: { enabled: true, quality: "High" },
          smaa: true,
          dofAllowed: true,
          bvhTriThreshold: 500,
          shadowMapSize: 4096,
          relief: { steps: 18, far: 14 }, air: true, lampShadows: 3,
        },
        ultra: {
          pixelRatio: Math.min(window.devicePixelRatio, 2),
          n8ao: { enabled: true, quality: "Ultra" },
          smaa: true,
          dofAllowed: true,
          bvhTriThreshold: 300,
          shadowMapSize: 4096,
          relief: { steps: 28, far: 22 }, air: true, lampShadows: 5,
        },
      };
      const q = presets[level] || presets.high;
      this._renderQuality = level;
      this._bvhTriThreshold = q.bvhTriThreshold;
      // Materials already traced keep their program; the tier decides for surfaces met from now on.
      this._reliefOptions = q.relief; this._reliefDirty = true;
      this._airEnabled = q.air; this._lampShadows = q.lampShadows;
      // On the upper tiers a level's reflections are taken again wherever the viewer goes (gen3d/reflections.js).
      const followed = this._probeFollows;
      this._probeFollows = level === 'high' || level === 'ultra';
      if (this._atmosphere && followed !== this._probeFollows && this._lights) this._applyLightingBalance();
      else if (this._atmosphere) this._applyLevelAir();
      // Renderer + composer resolution.
      if (this.renderer) {
        this.renderer.setPixelRatio(q.pixelRatio);
        const sz = this.renderer.getSize(new THREE.Vector2());
        if (this.composer) this.composer.setSize(sz.x, sz.y);
      }
      // Shadow map resolution.
      if (this._lights?.main?.shadow && this._lights.main.shadow.mapSize.width !== q.shadowMapSize) {
        this._lights.main.shadow.mapSize.width = q.shadowMapSize;
        this._lights.main.shadow.mapSize.height = q.shadowMapSize;
        // The GLSL renderer makes a map again when it finds none. The node renderer keeps the one it made and sizes
        // it to `mapSize` itself the next time it draws the shadow; taken away here, the map was never given back, and
        // the light in a level's air, which reads it, had no shadow to cut its shafts with from then on.
        if (this.backend === 'webgpu') this._lights.main.shadow.needsUpdate = true;
        else if (this._lights.main.shadow.map) {
          this._lights.main.shadow.map.dispose();
          this._lights.main.shadow.map = null;
        }
      }
      // N8AO — enable/disable + quality tier.
      if (this._n8aoPass) {
        this._n8aoPass.enabled = q.n8ao.enabled;
        if (q.n8ao.enabled) {
          this._n8aoPass.setQualityMode(q.n8ao.quality);
        }
      }
      // Chromatic + bloom + film grain + color grade — post axes.
      // Performance presets change sampling quality, not the asset's art direction.
      // DoF gating — low/medium skip bokeh entirely regardless of
      // what the generated scene tries to set.
      this._dofAllowed = q.dofAllowed;
      if (!q.dofAllowed && this._dofEffect) this._dofEffect.bokehScale = 0;
      // Weather system particle count + motion blur scale with perf.
      if (this._rainLines) this._rainLines.setQuality(level);
    },
    _broadcastRainFactor(factor) {
      // Traverse the scene and update any CSM-based wet-surface material's
      // uRainFactor uniform. Safe to call every weather change; tagged
      // materials are identified via userData.wetSurface = true so we
      // don't stomp on anything else.
      this._rainFactor = factor;
      if (!this.scene) return;
      this.scene.traverse((n) => {
        if (!n.material) return;
        const mats = Array.isArray(n.material) ? n.material : [n.material];
        for (const m of mats) {
          if (m && m.userData?.wetSurface && m.uniforms?.uRainFactor) {
            m.uniforms.uRainFactor.value = factor;
          }
        }
      });
    },
    _syncSkyWeatherUniforms() {
      this._updateSkyDome();
      this._updateCloudShell();
    },
    applyWeatherPreset(mode, opts = {}) {
      const p = this._weatherPresets[mode];
      if (!p) return;
      this.currentWeather = mode;
      // Tween WeatherSystem properties toward the new preset's targets
      // over ~2 seconds — replaces the previous hard-switch. Every new
      // visual subsystem (RainLines, LightningBolt, wet-surface broadcast)
      // reads from `this.weather` each frame so they transition smoothly.
      if (this.weather) this.weather.setMode(mode, opts.immediate ? 0 : 2.0);
      if (opts.immediate && this.weather?.properties) {
        for (const prop of Object.values(this.weather.properties)) {
          prop.value = prop.target;
        }
      }
      // Legacy FogExp2 density TEMPORARILY forced to 0 alongside the
      // dome + height-fog disables. Atmospheric fog on the starfield +
      // particle background was adding its own horizon haze. Restore
      // `p.fog` when the dome is back.
      this._targetFogDensity = 0;
      // Dome + horizon + ground are transformed together so there's no
      // tiled/dropped-in look. Sky dome mixes to the weather tint and
      // dims. The CircleGeometry ground shares the same tint/dim/mix
      // uniforms, plus a radial alpha fade at its outer edge → the
      // disc dissolves into the sky color at the horizon instead of
      // ending as a hard circle. Grid lines fade uniformly with the
      // weather dim.
      this._syncSkyWeatherUniforms(mode);
      // Cloud cover and fog are painted into scene.background so they
      // cannot clip, bisect, or parallax through the generated object.
      // Legacy Points-based rain/snow are permanently disabled — the new
      // RainLines instanced mesh is the single precipitation visual.
      if (this._rainParticles)   this._rainParticles.visible = false;
      if (this._splashParticles) this._splashParticles.visible = p.rain > 0;
      if (this._snowParticles)   this._snowParticles.visible = false;
      if (this._splashParticles) {
        this._splashParticles.material.opacity = p.rain > 0 ? 0.5 * p.rain : 0;
      }
      this._windStrength = p.windStrength || 0.5;
      const wasLightning = this._lightningEnabled;
      this._lightningEnabled = p.lightning || false;
      // If switching OFF lightning mid-strike, force-cancel the active
      // flash so the ambient intensity doesn't stay stuck at peak.
      if (wasLightning && !this._lightningEnabled && this._lightningActive) {
        this._lightningActive = false;
        this._lightningFlashTime = 0;
      }
      this._applyLightingBalance();
      // Scene-level lens rain — tied to the weather preset so the
      // droplets-on-lens post FX matches the particle rain and fog.
      // What it puts there in the open: how much is on the lens at any moment follows the camera (`_updateLensRain`).
      if (p.lensDroplets !== undefined) {
        this._lensBase = p.lensDroplets;
        if (opts.immediate) { this._lensOn = p.lensDroplets; if (!this._lensAuthored) this._setLensDrops(p.lensDroplets); }
      }
      // Broadcast rain factor to every material marked as wet-surface
      // (SHADER.wetSurface tags userData.wetSurface = true). Each
      // material carves its own fBm puddle mask + ripples from this
      // single float, so the dais, pavers, or any generated stone/
      // tile/wood surface all wet together.
      const wetFactor = Math.max(p.rain || 0, (p.lensDroplets || 0) * 0.6);
      this._broadcastRainFactor(wetFactor);
      // Keep material-injected fog disabled. The visible fog preset is
      // now part of the camera background, avoiding the old scene-split
      // artifact in rain, storm, and blizzard.
      this.setHeightFog({ enabled: false });
    },
    startRenderLoop() {
      let sinceRender = 0;
      const loop = () => {
        if (this._celestialBody && this._lights.sun) {
          const sunWorldPos = new THREE.Vector3();
          this._celestialBody.getWorldPosition(sunWorldPos);
          this._lights.sun.position.copy(sunWorldPos);
          this._lights.sun.target.position.set(0, 0, 0);
          this._lights.sun.target.updateMatrixWorld();
        }
        const dt = this.clock.getDelta(),
          t = this.clock.elapsedTime;
        if (this.physics.world && this.enablePhysics) {
          this.physics.world.step(1 / 60, dt, 3);
          for (const body of this.physics.objects) {
            if (body.__mesh) {
              body.__mesh.position.copy(body.position);
              body.__mesh.quaternion.copy(body.quaternion);
            }
          }
        }
        if (this._skyMesh) {
          this._skyMesh.position.copy(this.camera.position);
        }
        if (this._stars) {
          this._stars.position.copy(this.camera.position);
        }
        const pts = this._sceneObjects.get("ambientParticles");
        if (pts) {
          const pos = pts.geometry.attributes.position;
          for (let i = 0; i < pos.count; i++) {
            pos.array[i * 3] += this._particleVelocities[i].orbit;
            pos.array[i * 3 + 1] += this._particleVelocities[i].ySpeed * dt;
            if (pos.array[i * 3 + 1] > 16) pos.array[i * 3 + 1] -= 14;
          }
          pos.needsUpdate = true;
        }
        if (this._rainParticles && this._rainParticles.visible) {
          const rp = this._rainParticles.geometry.attributes.position;
          const wind = this._windStrength || 1;
          for (let i = 0; i < rp.count; i++) {
            const vel = this._rainVelocities[i];
            rp.array[i * 3] += vel.x * wind * dt;
            rp.array[i * 3 + 1] += vel.y * dt;
            rp.array[i * 3 + 2] += vel.z * wind * dt;
            if (rp.array[i * 3 + 1] < 0) {
              rp.array[i * 3] =
                this.camera.position.x + (Math.random() - 0.5) * 100;
              rp.array[i * 3 + 1] = 40 + Math.random() * 20;
              rp.array[i * 3 + 2] =
                this.camera.position.z + (Math.random() - 0.5) * 100;
            }
          }
          rp.needsUpdate = true;
        }
        if (
          this._splashParticles &&
          this._splashParticles.visible &&
          this._splashLife
        ) {
          const sp = this._splashParticles.geometry.attributes.position;
          for (let i = 0; i < this._splashLife.length; i++) {
            this._splashLife[i] -= dt * 0.9;
            if (this._splashLife[i] < 0) {
              this._splashLife[i] = 1;
              sp.array[i * 3] =
                this.camera.position.x + (Math.random() - 0.5) * 60;
              sp.array[i * 3 + 1] = 0.05 + Math.random() * 0.1;
              sp.array[i * 3 + 2] =
                this.camera.position.z + (Math.random() - 0.5) * 60;
            }
          }
          sp.needsUpdate = true;
        }
        if (this._snowParticles && this._snowParticles.visible) {
          const sp = this._snowParticles.geometry.attributes.position;
          const wind = this._windStrength || 0.5;
          for (let i = 0; i < sp.count; i++) {
            const vel = this._snowVelocities[i];
            const wobble = Math.sin(t * vel.wobbleSpeed + i) * vel.wobbleAmp;
            sp.array[i * 3] += (vel.x * wind + wobble * 0.5) * dt;
            sp.array[i * 3 + 1] += vel.y * dt;
            sp.array[i * 3 + 2] += (vel.z * wind + wobble * 0.3) * dt;
            if (sp.array[i * 3 + 1] < 0) {
              sp.array[i * 3] =
                this.camera.position.x + (Math.random() - 0.5) * 100;
              sp.array[i * 3 + 1] = 35 + Math.random() * 20;
              sp.array[i * 3 + 2] =
                this.camera.position.z + (Math.random() - 0.5) * 100;
            }
          }
          sp.needsUpdate = true;
        }
        if (this._lightningEnabled) {
          // Spawn new strikes only when enabled.
          this._lightningTimer += dt;
          if (this._lightningTimer > this._nextLightning) {
            this._lightningActive = true;
            this._lightningFlashTime = 0.35;
            this._lightningTimer = 0;
            this._nextLightning = 3 + Math.random() * 8;
            if (this._lightningBolt && this.camera) {
              const angle = Math.random() * Math.PI * 2;
              const dist  = 8 + Math.random() * 18;
              const gx = this.camera.position.x + Math.cos(angle) * dist;
              const gz = this.camera.position.z + Math.sin(angle) * dist;
              const origin = new THREE.Vector3(gx + (Math.random() - 0.5) * 2, 22 + Math.random() * 6, gz + (Math.random() - 0.5) * 2);
              const target = new THREE.Vector3(gx, 0, gz);
              this._lightningBolt.strike(origin, target);
            }
          }
        }
        // Flash-decay runs REGARDLESS of _lightningEnabled so that
        // turning lightning off mid-strike still cleanly fades the
        // ambient intensity back to baseline (no stuck-bright bug).
        if (this._lightningActive) {
          this._lightningFlashTime -= dt;
          const elapsed = 0.35 - this._lightningFlashTime;
          const curve = elapsed < 0.08
            ? Math.pow(elapsed / 0.08, 0.5)
            : Math.max(0, 1 - (elapsed - 0.08) / 0.27);
          const n = Math.sin(elapsed * 31.0) * 0.5 + 0.5;
          const spike = Math.pow(n, 3);
          const peak = curve * (0.5 + spike * 0.5) * 8.0;
          if (this._lights.ambient) this._lights.ambient.intensity = peak;
          if (this._lightningFlashTime <= 0) {
            this._lightningActive = false;
            this._applyLightingBalance();
          }
        }
        // Fog removed — skip density lerp (scene.fog is null).
        // Isolate each LLM-registered update callback. A throw from a
        // single callback used to tank the entire render loop every
        // frame (e.g. `mat.map.uniforms.time.value` on a texture that
        // has no uniforms). After 3 consecutive throws the callback is
        // disabled so the console stops drowning and the rest of the
        // animation (physics, orbit, post FX) keeps running.
        // ── New weather pipeline tick (Bruno + Faraz) ─────────────────
        if (this.weather) this.weather.update(dt);
        if (this._rainLines) this._rainLines.update(dt, t, this.camera, this.weather);
        if (this._lightningBolt) this._lightningBolt.update(dt);
        this._updateSkyDome(t);
        this._updateCloudShell(t);
        this._updateLevelHaze();
        this._applyRelief();
        if (this._shadeDue && performance.now() >= this._shadeDue) this._measureShade();
        // A merged build of blocks goes back to boxes when the scene has moved one of them (gen3d/voxels.js).
        if (this._blockWatch && ++this._blockWatch.tick % 20 === 0 && this._blockWatch.check()) this.shadeChanged();
        this._updateLevelAir();
        this._updateDetail(dt);
        this._updateReflections(dt);
        this._rooms?.hour(this.currentTimeOfDay || 'day', dt, t);
        // Rain wets what it reaches and dries off after it (gen3d/wetness.js).
        if (this._wet && this._wet.rain(this.weather?.rain ?? 0, dt, t) > 0 && this._wetGround) this._surveyGround();
        this._updateLensRain(dt);
        this._updateSweeps(dt);
        if (this._waterPass) this._waterPass.viewCamera = this.camera;
        this._restoreViewerAtmosphere();
        // Ground wet/snow shader uniforms track WeatherSystem values
        // each frame so the ground reacts smoothly as weather tweens.
        if (this._groundMat?.userData?.weatherUniforms && this.weather) {
          const wu = this._groundMat.userData.weatherUniforms;
          wu.uGroundWet.value  = this.weather.rain ?? 0;
          wu.uGroundSnow.value = this.weather.snow ?? 0;
        }

        for (const cb of this._updateCallbacks) {
          if (cb._disabled || this._isEditingLevel) continue;
          try { cb({ deltaTime: dt, time: t }); cb._errorCount = 0; }
          catch (err) {
            cb._errorCount = (cb._errorCount || 0) + 1;
            if (cb._errorCount >= 3) {
              cb._disabled = true;
              console.warn("[ThreeViewer] update callback disabled after 3 errors:", err?.message);
            }
          }
        }
        if (this._levelNavigation?.enabled) this._levelNavigation.update(dt);
        else if (this.controls?.enabled && !this._activeEngine?.GAME?.active) {
          this.controls.update();
          for (const sea of this._openSeas ?? []) if (sea.root.parent && this.camera.position.y < sea.level + sea.clear) this.camera.position.y = sea.level + sea.clear;
        }
        // CSM must update its cascade frustums each frame so the shadow
        // maps stay aligned with the moving camera.
        if (this._csm) this._csm.update();
        // Advance the height-fog animation time every frame so the fBm
        // fog swirls in the configured wind direction.
        if (this._heightFog?.enabled) this._heightFog.uniforms.uFogTime.value = t;
        // uTime on each Effect is advanced in its update() hook
        // (postprocessing calls Effect.update every frame with deltaTime).
        // Nothing to do here for the merged effect chain.
        // Project lens-flare sun to screen space each frame, auto-
        // submerge the underwater pass when the camera crosses a marked
        // water plane, and track DoF focus to the orbit target so the
        // subject stays sharp regardless of zoom.
        this._updateLensFlareSun();
        this._updateUnderwater();
        this._updateDoF();
        if (this.scene) this.scene.background = this._activeSkyBackground();
        this._restoreViewerAtmosphere();
        const clearPreset = this._presets[this.currentTimeOfDay] || this._presets.day;
        if (this.renderer && clearPreset) this.renderer.setClearColor(clearPreset.skyMid ?? clearPreset.skyTop, 1);
        sinceRender += dt;
        // Share the GPU with local inference. Simulation/input still update on
        // every tick; captures render directly at full quality. Never throttle
        // a running game or the user-controlled level walkthrough.
        const limitPreview = this.inferencePending && !this._orbitInteracting && this._activeEngine?.GAME?.active?.phase !== 'running' && this.navigationMode === 'orbit';
        if (!limitPreview || sinceRender >= 1 / 8) {
          this._renderScene();
          this.updateStats(sinceRender);
          sinceRender = 0;
        }
        this._animationId = requestAnimationFrame(loop);
      };
      loop();
    },
    updateStats(dt) {
      this._frameCount++;
      this._lastFrameTime += dt;
      if (this._lastFrameTime >= 0.25) {
        const fps = this._frameCount / this._lastFrameTime;
        if (this.$refs.fpsDisplay) {
          this.$refs.fpsDisplay.innerText = fps.toFixed(1) + " FPS";
        }
        if (this.$refs.objectCountDisplay) {
          let objects = 0;
          this.scene?.getObjectByName('GeneratedObject')?.traverse(node => {
            if (node.isMesh && node.visible && !node.userData?.excludeFromBBox) objects += node.isInstancedMesh ? node.count : 1;
          });
          this.$refs.objectCountDisplay.innerText = objects + " Objects";
        }
        this._frameCount = 0;
        this._lastFrameTime = 0;
      }
    },
    // What the person asked for, kept beside the scene it produced. A build reads it to honour a drawn style
    // (low-poly, voxel, toon) on every render of that scene: drafts, repairs, reopened history and exports.
    /** What stands in the level on show that could be built on its own, and the scans the level is made of. */
    /** The paintings the scene on show still wants: [{ key, kind, description, prompt, width, height, seed }]. */
    pendingPaintings() {
      return this.scene?.getObjectByName('GeneratedObject') ? this._paintings?.pending() ?? [] : [];
    },
    /** Lays one painting (anything a canvas can draw) over every surface of the scene that asked for it. */
    applyPainting(key, image) {
      const root = this.scene?.getObjectByName('GeneratedObject');
      return root && this._paintings ? this._paintings.apply(root, key, image, this.renderer) : 0;
    },
    /**
     * Has one surface of the scene on show wait for another painting: `entry` is { kind, description, seed, match }, as
     * a click in edit mode describes it. Returns { jobs, undo }: what the image model is to be asked for, and a way back.
     */
    repaintSurface(entry) {
      const root = this.scene?.getObjectByName('GeneratedObject');
      if (!root || !this._paintings) return { jobs: [], undo() {} };
      const made = this._paintings.repaint(entry?.match?.part ? partAt(root, entry.match.part) ?? root : root, [entry]);
      const keep = () => { if (this._paintings.asked().length) root.userData.generatedAssets = this._paintings.asked(); };
      keep();
      return { jobs: made.jobs, undo: () => { made.undo(); keep(); } };
    },
    /** The track the game on show would like the music model to make, or null: { key, kind, mood, prompt, duration, bpm, seed }. */
    pendingSoundtrack() {
      return this._activeEngine?.GAME?.active?.audio?.wanted?.() ?? null;
    },
    /** Gives the game on show its track (the bytes of a WAV or MP3) and keeps it for when the game is rebuilt. */
    async applySoundtrack(key, bytes) {
      const { keepTrack } = await import('./gen3d/gameAudio.js');
      keepTrack(key, bytes);
      const audio = this._activeEngine?.GAME?.active?.audio;
      return audio && !audio.muted && this._activeEngine.GAME.active.phase !== 'ready' ? audio.track(bytes).catch(() => false) : false;
    },
    /** Sound on or off for games, now and from now on. */
    setGameSound(on) {
      const audio = this._activeEngine?.GAME?.active?.audio;
      if (audio) audio.setMuted(!on);
      else { try { localStorage.setItem('bonzai-3d-game-sound', on ? 'on' : 'off'); } catch { /* private mode */ } }
    },
    /** What a web page of the scene on show must carry: its scan files, the keys of its paintings and of its soundtrack. */
    describeExport() {
      const root = this.scene?.getObjectByName('GeneratedObject');
      if (!root || !this._activeEngine) return null;
      return { title: this._activeEngine.GAME?.active?.spec?.title ?? null,
        scans: this._activeEngine.MAT.scanFiles(), track: this._activeEngine.GAME?.active?.audio?.soundtrack?.key ?? null,
        paintings: (root.userData?.generatedAssets ?? []).map(item => item.key).filter(key => this._paintings?.has(key)) };
    },
    describeSetPieces() {
      const root = this.scene?.getObjectByName('GeneratedObject');
      if (!root) return { candidates: [], palette: [], report: [], entry: null };
      const entry = root.userData?.entry;
      return { candidates: findSetPieces(root), palette: levelPalette(root), report: root.userData?.setPieces ?? [],
        entry: entry && Number.isFinite(entry.x) && Number.isFinite(entry.z) ? { x: entry.x, z: entry.z } : null };
    },
    /** Where the shadows of the scene stand on this graphics device (`shadowBudget` in gen3d/gpu.js). */
    shadowBudget() { return shadowBudget(this.renderer); },
    /** How many shaders the node renderer has had built for this viewer, and the time that took (`shaderTally` in gen3d/gpu.js). */
    shaderTally() { return shaderTally(this.renderer); },
    describeScene(brief) {
      this._sceneBrief = String(brief ?? '');
    },
    setTimeOfDay(mode) {
      if (this._presets[mode]) this.applyEnvironmentPreset(mode);
    },
    setWeather(mode) {
      if (this._weatherPresets[mode]) this.applyWeatherPreset(mode);
    },
    setLightIntensity(i) {
      this.lightIntensity = i;
      this._applyLightingBalance();
    },
    // Measures how much of the sky each place in the scene sees and has its surfaces take that (gen3d/shade.js).
    // Called when a scene is built and again, a moment later, whenever something in it is moved by hand.
    _measureShade(root = this.scene?.getObjectByName('GeneratedObject')) {
      this._shadeDue = 0;
      const shade = this._shade ||= markRaw(createShade()), kept = this._shadeFor;
      if (!root || !kept || kept.off) { shade.clear(); return null; }
      root.updateMatrixWorld(true);
      // What a game moves about is no part of the place: it takes the shade and casts none.
      const moving = new Set();
      for (const actor of this._activeEngine?.GAME?.active?.actors?.values?.() ?? []) if (actor?.object) moving.add(actor.object);
      const casters = shadeCasters(root, { skip: moving });
      if (!casters.length) { shade.clear(); return null; }
      const box = new THREE.Box3();
      for (const [mesh] of casters) box.expandByObject(mesh);
      // An object stands on the viewer's floor, which is not among what it built.
      const floor = this._sceneObjects.get('ground'), stood = !kept.walked && (floor?.visible || this.presentation === 'studio');
      // What lies under water keeps the light it had: water is lit by shaders of its own, bed and all.
      const waters = shadeWaters(root);
      const stats = shade.measure(casters, shadeBox(box, { object: !kept.walked }), kept.walked ? { waters } : { waters, whole: true, floor: stood ? (floor?.position.y ?? 0) : null });
      shade.dress(root);
      if (floor?.visible) shade.dress(floor);
      // What takes the shade takes the rain (gen3d/wetness.js). Where water would stand is worked out when it first
      // rains: most scenes never see a drop.
      if (this._wet?.shade !== shade) this._wet = markRaw(createWetness(shade));
      this._wet.dress(root);
      if (floor?.visible) this._wet.dress(floor);
      this._wetGround = { meshes: casters.filter(([, weight]) => weight === 1).map(([mesh]) => mesh), box: box.clone() };
      if (this._wet.film > 0) this._surveyGround();
      // What was built since the level's reflections were taken mirrors the same place as the rest.
      if (this._reflections?.held) this._reflections.dress(root);
      this._shadeLight();
      return stats;
    },
    // Tells the ground of the scene where it is low, so that rain pools there. Done once for each scene as measured.
    _surveyGround() {
      const ground = this._wetGround;
      this._wetGround = null;
      if (!ground?.meshes.length) return 0;
      try {
        const size = ground.box.getSize(new THREE.Vector3());
        return bakeHollows(ground.meshes.filter(mesh => mesh.parent), [ground.box.min.x, ground.box.min.z], [size.x, size.z]);
      } catch (error) {
        console.warn('[ThreeViewer] The ground could not be surveyed for rain:', error?.message || error);
        return 0;
      }
    },
    // Something in the scene was moved: its shade is measured again once the hand has let go.
    shadeChanged() { if (this._shadeFor && !this._shadeFor.off) this._shadeDue = performance.now() + 250; },
    // Runs a band of light up `object` once (gen3d/reveal.js): what an edit has just built again, so the eye finds it
    // among everything that stayed as it was. Returns whether there was anything to show.
    sweepOver(object, options = {}) {
      if (!object || !this.scene) return false;
      object.updateWorldMatrix(true, true);
      const box = new THREE.Box3().setFromObject(object);
      if (box.isEmpty() || !Number.isFinite(box.min.y + box.max.y)) return false;
      const sweep = createSweep(box, options);
      this.scene.add(sweep.object);
      (this._sweeps ||= []).push(sweep);
      return true;
    },
    _updateSweeps(dt) {
      if (!this._sweeps?.length) return;
      this._sweeps = this._sweeps.filter(sweep => { if (!sweep.update(dt)) return true; sweep.object.removeFromParent(); sweep.dispose(); return false; });
    },
    _clearSweeps() { for (const sweep of this._sweeps || []) { sweep.object.removeFromParent(); sweep.dispose(); } this._sweeps = []; },
    // How much of the measured shade is taken, and what the ground gives back where the sky does not reach.
    _shadeLight() {
      const shade = this._shade, L = this._lights;
      if (!shade) return;
      // A room is lit by its own lamps and by what its probe saw of them: only its corners are held back.
      const amount = this._atmosphere?.interior ? .4 : .85;
      const bounce = new THREE.Color(0x000000);
      if (L?.hemi) bounce.copy(L.hemi.groundColor).lerp(L.hemi.color, .35).multiplyScalar(L.hemi.intensity);
      if (L?.ambient) bounce.add(new THREE.Color().copy(L.ambient.color).multiplyScalar(L.ambient.intensity));
      const sky = (this.scene?.environmentIntensity ?? 0) * SHADE_SKY;
      if (L?.hemi) bounce.add(new THREE.Color().copy(L.hemi.groundColor).lerp(L.hemi.color, .35).multiplyScalar(sky * Math.PI));
      shade.light({ amount, bounce: bounce.multiplyScalar(SHADE_BOUNCE / Math.PI) });
    },
    _applyLightingBalance() {
      const p = this._presets[this.currentTimeOfDay] || this._presets.day;
      const dim = this._weatherPresets[this.currentWeather]?.ambientDim ?? 1;
      const L = this._lights;
      if (this._atmosphere) return this._applyLevelLighting(p, dim);
      if (L.main) { L.main.intensity = p.main.intensity * this.lightIntensity; L.main.color.set(p.main.color); }
      if (L.ambient) L.ambient.intensity = p.ambient.intensity * .1 * dim * this.lightIntensity;
      if (L.hemi) { L.hemi.intensity = p.hemisphere.intensity * .22 * this.lightIntensity; L.hemi.color.set(p.hemisphere.sky); L.hemi.groundColor.set(p.hemisphere.ground); }
      if (L.fill) L.fill.intensity = p.fill.intensity * .18 * this.lightIntensity;
      if (L.fill2) L.fill2.intensity = .1 * this.lightIntensity;
      if (L.rim) L.rim.intensity = .28 * this.lightIntensity;
      if (L.bounce) L.bounce.intensity = .05 * this.lightIntensity;
      this.scene.environmentIntensity = this.currentTimeOfDay === 'night' ? .25 : .65;
      this.renderer.toneMappingExposure = (this.currentTimeOfDay === 'night' ? 1.05 : 1) * this.lightIntensity;
      this._shadeLight();
    },
    // A level is lit by its sun, sky and own lamps, and read through haze.
    // The object lookdev fills would flatten it, so they are switched off.
    _applyLevelLighting(p, weatherDim) {
      const a = this._atmosphere, L = this._lights;
      const balance = levelLightBalance(p, a, { lightIntensity: this.lightIntensity, weatherDim, night: this.currentTimeOfDay === 'night', probe: this._probeWanted() });
      if (L.main) { L.main.intensity = balance.main; L.main.color.set(p.main.color); }
      // Indoors the little sky light left is cool, against the warm lamps: shade that keeps a colour of its own.
      if (L.hemi) { L.hemi.color.set(a.interior ? 0x8fa6c8 : p.hemisphere.sky); L.hemi.groundColor.set(a.interior ? 0x2a2622 : p.hemisphere.ground); }
      for (const [name, key] of [['ambient','ambient'],['hemi','hemi'],['fill','fill'],['fill2','fill2'],['rim','rim'],['bounce','bounce']]) {
        if (L[name]) L[name].intensity = balance[key];
      }
      // An interior waits for its own probe: the sky must not light a sealed room, even for a frame.
      this._probeIntensity = balance.environment;
      this.scene.environmentIntensity = a.interior && this._probeWanted() && !this._reflections?.held ? 0 : balance.environment;
      this.renderer.toneMappingExposure = balance.exposure;
      this._hazeDensity = hazeDensity(a, this._atmosphereExtent || 100);
      this._applyLevelAir();
      this._shadeLight();
      if (this._probeWanted()) this._probeDue = 3;
      if (this._hazeDensity <= 0) { this.scene.fog = null; return; }
      const color = hazeColor(p, a);
      if (this.scene.fog?.isFogExp2) this.scene.fog.color.setHex(color);
      else this.scene.fog = new THREE.FogExp2(color, this._hazeDensity);
      this._updateLevelHaze();
    },
    // Surfaces with a height field on record are traced for real depth. The
    // heights of the bundled scans arrive after their pictures, so materials
    // are looked at again whenever one lands or a build adds meshes.
    _applyRelief() {
      const options = this._reliefOptions, revision = reliefRevision();
      if (!options || !this.scene || (!this._reliefDirty && this._reliefRevision === revision)) return;
      this._reliefRevision = revision; this._reliefDirty = false;
      this._reliefSeen ||= new WeakSet();
      this.scene.traverse(node => {
        if (!node.isMesh) return;
        for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
          if (!material || this._reliefSeen.has(material)) continue;
          if (reliefMaterial(material, options) || !material.normalMap) this._reliefSeen.add(material);
        }
      });
    },
    // Called every frame: the haze a camera looks through depends on where it stands.
    _updateLevelHaze() {
      const fog = this.scene?.fog;
      if (!this._atmosphere || !fog?.isFogExp2 || !this._levelBounds || !this.camera) return;
      fog.density = hazeFrom(this._hazeDensity, this._levelBounds.distanceToPoint(this.camera.position), this._atmosphereExtent);
    },
    // Light in the air and lamp shadows follow the level and the quality tier.
    _applyLevelAir() {
      const pass = this._volumetricPass, a = this._atmosphere, bounds = this._levelBounds, studio = this._lights?.bounce;
      this._levelLamps = [];
      if (!a || !bounds) { if (pass) pass.enabled = false; return; }
      this.scene.traverse(node => { if ((node.isPointLight || node.isSpotLight) && node !== studio) this._levelLamps.push({ light: node, at: node.getWorldPosition(new THREE.Vector3()), beam: node.isSpotLight ? this._beamOf(node) : null }); });
      if (pass) {
        pass.enabled = !!this._airEnabled && this._hazeDensity > 0 && a.air > 0;
        pass.sun = a.interior ? null : this._lights.main;
        pass.floor = bounds.min.y;
        // Indoors the haze fills the rooms; outdoors it lies under the crowns and thins into the sky.
        pass.ceiling = a.interior ? bounds.max.y + .5 : bounds.min.y + Math.min(40, Math.max(14, bounds.max.y - bounds.min.y + 6));
        pass.ceilingFade = a.interior ? 1.5 : (pass.ceiling - bounds.min.y) * .5;
        pass.density = a.haze * a.air * (a.interior ? .04 : .022);
        pass.reach = a.interior ? 46 : 70;
      }
      // A few lamps nearest the start cast shadows. The level stands still, so each map is drawn once and kept.
      // GLSL has a fixed number of texture units and no count of what a surface reads, so its lamps are held to what
      // is known to fit. Nodes count each material as it is built and leave dark what does not fit (gen3d/gpu.js).
      const origin = this._levelProbeAt || bounds.getCenter(new THREE.Vector3());
      const wanted = this.backend === 'webgpu' ? this._lampShadows || 0 : Math.min(this._lampShadows || 0, glLampShadows(this.renderer?.capabilities?.maxTextures));
      [...this._levelLamps].sort((x, y) => x.at.distanceToSquared(origin) - y.at.distanceToSquared(origin)).forEach(({ light }, index) => {
        const cast = index < wanted;
        if (cast) {
          // The near plane sits beyond the fitting, so a lamp is never shadowed by its own cord or shade.
          light.shadow.mapSize.set(1024, 1024); light.shadow.camera.near = light.isSpotLight ? .3 : .5; light.shadow.camera.far = light.distance > 0 ? light.distance : 40;
          light.shadow.bias = light.isSpotLight ? -.0012 : -.0025; light.shadow.normalBias = .03; light.shadow.radius = 2.5; light.shadow.autoUpdate = false;
          // Its map is drawn by the very next picture, whoever asks for it. A lamp that casts with no map yet hands
          // every surface it lights a shadow sampler with nothing behind it, and GLSL refuses to draw them: a level
          // lost a frame of everything lit, each time its lamps were decided outside the frame loop.
          light.shadow.needsUpdate = true;
        }
        light.castShadow = cast;
      });
      // Of these, the device may still have room for fewer: the node renderer then leaves the weakest dark (gen3d/gpu.js).
      shadowsDecided(this.renderer, this._levelLamps.map(lamp => lamp.light));
      this._lampShadowFrames = 4;
    },
    // Called every frame: rain on the lens follows whoever holds the camera. None under a roof, where what was on it runs
    // off; more when walked through or looked up into (gen3d/wetness.js). Shelter is read from the level's measured
    // shade a few times a second; a scene with none is open to the sky.
    _updateLensRain(dt = 0) {
      if (!this._dropletPass || !this.camera) return;
      const eye = this.camera.getWorldPosition(this._lensEye ||= new THREE.Vector3()), last = this._lensLast ||= eye.clone();
      const moved = dt > 0 ? Math.min(30, eye.distanceTo(last) / dt) : 0;
      last.copy(eye);
      this._lensSpeed = (this._lensSpeed || 0) + (moved - (this._lensSpeed || 0)) * Math.min(1, dt * 4);
      const base = (this._lensBase || 0) * Math.min(1, this.weather?.rain ?? 1);
      if (this._lensAuthored || (!(base > 0) && !(this._lensOn > 0))) return;
      this._lensAge = (this._lensAge ?? 1) + dt;
      if (this._lensAge > .25) {
        this._lensAge = 0;
        const grid = this._shade?.measured ? this._shade.grid : null;
        this._lensOpen = grid ? (roomAround(grid, [eye.x, eye.y, eye.z]).open[3] ? 1 : 0) : 1;
      }
      const up = this.camera.getWorldDirection(this._lensWay ||= new THREE.Vector3()).y;
      this._lensOn = lensRain(this._lensOn || 0, { base, open: this._lensOpen ?? 1, speed: this._lensSpeed, up }, dt);
      this._setLensDrops(this._lensOn);
    },
    // Called every frame: what is too small to see from where the camera stands is not drawn (gen3d/detail.js). The
    // scene is listed again when things have been added to it or taken away. While the lamps of a level draw the
    // shadows they keep, everything is drawn: a crate left out then would stand in lamplight without a shadow for good.
    _updateDetail(dt = 0) {
      const root = this.scene?.getObjectByName('GeneratedObject'), canvas = this.renderer?.domElement;
      if (!root || !canvas || !this.camera) return;
      const detail = this._detail ||= markRaw(createDetail());
      detail.small = DETAIL_PIXELS[this._renderQuality] ?? DETAIL_PIXELS.high;
      this._detailAge = (this._detailAge ?? 9) + dt;
      if (this._detailAge > 1.5) { this._detailAge = 0; if (detail.stale(root)) detail.survey(root); }
      if (this._lampShadowFrames > 0) this._detailHold = 2;
      if (this._detailHold > 0) { this._detailHold--; detail.restore(); return; }
      detail.update(this.camera, canvas.clientHeight || canvas.height);
    },
    // Where a lamp that points sends its beam, and how far that goes before it lands: the beam drawn in the haze stops there.
    _beamOf(light) {
      const at = light.getWorldPosition(new THREE.Vector3()), aim = light.target.getWorldPosition(new THREE.Vector3()).sub(at);
      if (aim.lengthSq() < 1e-8) return null;
      aim.normalize();
      const far = light.distance > 0 ? light.distance : 40, ray = this._probeRay ||= markRaw(new THREE.Raycaster()), root = this.scene.getObjectByName('GeneratedObject');
      ray.set(at, aim); ray.near = .3; ray.far = far; ray.camera = this.camera;
      let lands = null;
      try { lands = root ? ray.intersectObject(root, true).find(hit => hit.object.isMesh && hit.object.visible && !hit.object.material?.transparent)?.distance ?? null : null; } catch { lands = null; }
      ray.near = 0;
      const cosine = Math.cos(Math.min(1.5, light.angle));
      return { aim, cosine, span: Math.min(far, (lands ?? far) + .3) / Math.max(cosine, .35) };
    },
    // Called every frame: the halos drawn are those of the lamps brightest from where the camera stands.
    _updateLevelAir() {
      if (!this._atmosphere) return;
      if (this._lampShadowFrames > 0) { this._lampShadowFrames--; for (const { light } of this._levelLamps || []) if (light.castShadow) light.shadow.needsUpdate = true; }
      if (this._probeDue > 0 && --this._probeDue === 0) {
        // A surface whose height field is still being worked out changes when it lands (gen3d/relief.js), and a
        // surface changed after the first capture is built again in play. The capture waits for it, two seconds at most.
        const since = this._probeWaits ||= performance.now(), first = !this._reflections?.held;
        if (first && reliefPending() && performance.now() - since < 2000) this._probeDue = 1;
        // On WebGPU the first capture builds every surface of the level, and nothing moves while it does. That is
        // said before it starts, and the page is given two frames to show it. Not while editing: there the scene is
        // built again at every change, and a notice over it would take the clicks meant for it.
        else if (first && this.backend === 'webgpu' && !this.editMode && !this.isPreparing) { this.isPreparing = true; this._probeDue = 3; }
        else { this._probeWaits = 0; try { this._captureLevelProbe(); } finally { this.isPreparing = false; } }
      }
      const pass = this._volumetricPass;
      if (!pass?.enabled || !this.camera) return;
      pass.viewCamera = this.camera;
      const lamps = new Map((this._levelLamps || []).map(lamp => [lamp.light, lamp]));
      pass.glows = pickGlows([...lamps.keys()], pass.viewCamera.getWorldPosition(new THREE.Vector3()), .03, light => lamps.get(light).at, light => lamps.get(light).beam);
    },
    // Image-based light comes from the level itself: the lit scene is captured
    // where the player starts, then again so the second capture holds one
    // bounce of the first. Shade takes the colour of what is lit around it,
    // and a sealed room is lit by its lamps, not by a sky it cannot see. The
    // capture is shown through the level's one picture (gen3d/reflections.js),
    // bent to the room it was taken in, and on the upper tiers taken again
    // wherever the viewer goes (`_updateReflections`).
    _captureLevelProbe() {
      const a = this._atmosphere;
      if (!a || !this.renderer || !this.scene || !this._probeWanted()) return;
      const mirror = this._reflections ||= markRaw(createReflections({ renderer: this.renderer, webgpu: this.backend === 'webgpu', pmrem: () => this._pmrem() }));
      // Taken where the level says its player starts, or where the camera is if it names no such place. Taken again,
      // when the hour or the weather has changed, it is taken where the last one was: same place, new light.
      const start = this._levelProbeAt;
      const place = mirror.held?.at ?? (start ? [start.x, start.y, start.z] : this._reflectionPlace()?.at);
      if (!place) return;
      const room = this._probeRoom(place), pass = this._volumetricPass, shown = this._probeHide(), first = !mirror.held;
      const draw = (eye, target, face) => this._probeDraw(eye, target, face);
      try {
        // Surfaces are bent to the room from here on. A scene that takes no measured shade is left as it was drawn.
        // They are dressed before the capture, not after it: a surface dressed afterwards is a new surface to the
        // renderer, built again for the next capture, which is taken while someone is walking.
        if (this._shadeFor && !this._shadeFor.off) {
          mirror.dress(this.scene.getObjectByName('GeneratedObject'));
          const floor = this._sceneObjects.get('ground');
          if (floor?.visible) mirror.dress(floor);
        }
        // The first time there is only the sky to start from. After that the picture already shown is the start, and
        // one more round lets what it held of another hour die away.
        if (first) { if (this._envMap) this.scene.environment = this._envMap; this.scene.environmentIntensity = a.interior ? 0 : this._probeIntensity; }
        else this.scene.environmentIntensity = this._probeIntensity * PROBE_CARRY;
        for (let bounce = 0; bounce < (first ? 2 : 3); bounce++) {
          if (!mirror.capture(place, room, draw)) throw new Error('the capture is not laid out as expected');
          // The level has now been drawn all the way round, so every surface has been built and counted: which lamps
          // have room for a shadow is decided here, and the next round is drawn with them, not a second into play.
          if (first && bounce === 0) settleShadows(this.renderer);
          this.scene.environment = mirror.texture;
          this.scene.environmentIntensity = this._probeIntensity * (first ? 1 : PROBE_CARRY);
        }
      } catch (error) {
        console.warn('[ThreeViewer] Level light probe failed:', error?.message || error);
        if (first) this.scene.environment = this._envMap || null;
      } finally {
        shown();
        this.scene.environmentIntensity = this._probeIntensity;
        // Looked round before play or a walk, not before the next edit.
        if (first && !this.editMode) this._warmSurfaces();
        if (pass) pass.viewCamera = this.camera;
      }
    },
    // Whether the level is lit by a capture of itself: it names where its player starts, or the tier follows the viewer.
    _probeWanted() { return !!this._atmosphere && (!!this._levelProbeAt || !!this._probeFollows); },
    // Where whoever is looking is, as { at: [x, y, z], stands }: the player of a game under way, the eye of someone
    // walking, or the camera turned about the level by hand, which stands on nothing and may be anywhere: over the
    // roofs, outside the walls of a sealed room, inside a rock. Reflections follow only who stands in the level. Seen
    // from the air a level keeps the picture taken where its player starts, as a place worth being lit from.
    _reflectionPlace() {
      const player = this._activeEngine?.GAME?.active?.actors?.get?.('player')?.object;
      if (player?.parent) { const at = player.getWorldPosition(new THREE.Vector3()); return { at: [at.x, at.y + 1.1, at.z], stands: true }; }
      if (!this.camera) return null;
      const at = this.camera.getWorldPosition(new THREE.Vector3());
      return { at: [at.x, at.y, at.z], stands: !!this._levelNavigation?.enabled };
    },
    // The room around a place, from the grid the level's shade was measured into. `floor` adds the exact height of what
    // lies under it, which the grid knows only to a cell: it is the floor that mirrors most.
    _probeRoom(place, { floor = false } = {}) {
      let under = null;
      const root = floor ? this.scene?.getObjectByName('GeneratedObject') : null;
      if (root) {
        const ray = this._probeRay ||= markRaw(new THREE.Raycaster());
        ray.set(new THREE.Vector3(place[0], place[1], place[2]), new THREE.Vector3(0, -1, 0)); ray.near = 0; ray.far = 40; ray.camera = this.camera;
        const hit = ray.intersectObject(root, true).find(found => found.object.isMesh && found.object.visible && !found.object.userData?.probeHidden && found.face?.normal && found.distance > .2);
        if (hit) under = hit.point.y;
      }
      return roomAround(this._shade?.measured ? this._shade.grid : null, place, { floor: under });
    },
    // Hides what a reflection must not hold: sprites and lines, which face one camera only, and whatever a game moves
    // about, which would be left standing in every mirror after it had gone. Lights keep the shadows they have: those
    // do not depend on who looks. Returns what puts it all back.
    _probeHide() {
      const hidden = [], held = [], moving = new Set();
      for (const actor of this._activeEngine?.GAME?.active?.actors?.values?.() ?? []) if (actor?.object) moving.add(actor.object);
      this.scene.traverse(node => {
        if (node.visible && (node.isPoints || node.isSprite || node.isLine || node.userData?.probeHidden || moving.has(node))) { node.visible = false; hidden.push(node); }
        if (node.isLight && node.castShadow && node.shadow?.autoUpdate && node.shadow.map) { node.shadow.autoUpdate = false; held.push(node); }
      });
      return () => { hidden.forEach(node => { node.visible = true; }); held.forEach(light => { light.shadow.autoUpdate = true; }); };
    },
    // Draws the scene into one face of a capture's cube. `eye` is the capture's own camera, turned to that face: one
    // camera for all six, and never the viewer's. The node renderer files the shader it builds for a surface under the
    // camera that drew it and the lights that camera saw, and a capture leaves out whatever a game moves about, lights
    // and all: drawn by the viewer's camera it had every surface built again for each picture, and again for the next
    // frame of play.
    _probeDraw(eye, target, face) { this.renderer.setRenderTarget(target, face); this.renderer.render(this.scene, eye); },
    // Looks all the way round a level once through the viewer's own camera, drawn the way every frame is, while the
    // level is still being put up. The node renderer builds a surface's shader the first time a camera sees it, a few
    // hundredths of a second each: the kinds of surface a corner brought into view were a frame held for half a second. What
    // is too small to draw from here is drawn for this once, so it is not built the moment it is walked up to. It
    // stops when it has taken `seconds`: a level too large to look round in that time builds the rest as it is seen.
    _warmSurfaces(seconds = 4) {
      const camera = this.camera;
      if (this.backend !== 'webgpu' || !camera?.isPerspectiveCamera || camera.parent || !this.renderer || !this.scene) return 0;
      const was = { quaternion: camera.quaternion.clone(), up: camera.up.clone(), fov: camera.fov, aspect: camera.aspect, far: camera.far, zoom: camera.zoom, view: camera.view };
      const set = lens => { Object.assign(camera, lens); camera.updateProjectionMatrix(); camera.updateMatrixWorld(true); };
      const began = performance.now(), at = camera.position;
      let looked = 0;
      try {
        this._detail?.restore();
        // A little wider than a quarter turn each way, so nothing falls between two looks.
        set({ fov: 100, aspect: 1, far: Math.max(camera.far, 2400), zoom: 1, view: null });
        for (const [x, y, z] of [[0, 0, -1], [0, 0, 1], [1, 0, 0], [-1, 0, 0], [0, -1, 0], [0, 1, 0]]) {
          if (looked && performance.now() - began > seconds * 1000) break;
          camera.up.set(0, y ? 0 : 1, y ? 1 : 0); camera.lookAt(at.x + x, at.y + y, at.z + z); camera.updateMatrixWorld(true);
          this._renderScene();
          looked++;
        }
      } catch (error) {
        console.warn('[ThreeViewer] The level was not looked round before play:', error?.message || error);
      } finally {
        camera.up.copy(was.up); camera.quaternion.copy(was.quaternion);
        set({ fov: was.fov, aspect: was.aspect, far: was.far, zoom: was.zoom, view: was.view });
        if (this._volumetricPass) this._volumetricPass.viewCamera = camera;
      }
      return looked;
    },
    // Draws the level into one face of the cube a capture is taken into, as a reflection should hold it.
    _drawProbeFace(camera, target, face) {
      const shown = this._probeHide(), pass = this._volumetricPass, lit = this.scene.environmentIntensity;
      // What a capture holds of the one before it is held back, so light handed on from picture to picture settles
      // where two bounces put it instead of building up.
      this.scene.environmentIntensity = this._probeIntensity * PROBE_CARRY;
      try { this._probeDraw(camera, target, face); }
      finally { shown(); this.scene.environmentIntensity = lit; if (pass) pass.viewCamera = this.camera; }
    },
    // Called every frame. Moves a capture under way on by one face of its cube, eases the picture shown towards a new
    // one, and begins another capture when the viewer has left the room the last was taken for.
    _updateReflections(dt) {
      const mirror = this._reflections;
      if (!mirror?.held || !this._atmosphere || this._probeDue > 0) return;
      if (this._probeFollows && !mirror.taking && !mirror.fading && mirror.since >= .9) {
        const stood = this._reflectionPlace(), was = mirror.held.at;
        if (stood && Math.hypot(stood.at[0] - was[0], stood.at[1] - was[1], stood.at[2] - was[2]) > 1.2) {
          const room = this._probeRoom(stood.at);
          if (probeDue(mirror.held, stood.at, room, { since: mirror.since }) && (stood.stands || (!this._levelProbeAt && !buried(room)))) {
            mirror.begin(stood.at, this._probeRoom(stood.at, { floor: true }), (camera, target, face) => this._drawProbeFace(camera, target, face));
          }
        }
      }
      try { mirror.step(dt); } catch (error) {
        console.warn('[ThreeViewer] Reflections stopped following:', error?.message || error);
        this._probeFollows = false;
      }
    },
    _applyLevelAtmosphere(root, bounds) {
      this._clearLevelAtmosphere(false);
      const size = bounds.getSize(new THREE.Vector3());
      this._atmosphere = resolveAtmosphere(findAtmosphere(root));
      // Planned worlds say where the player starts; that is where the level's light is sampled.
      let start = null;
      root.traverse(node => { const spawn = node.userData?.world?.spawn; if (!start && spawn && [spawn.x, spawn.z].every(Number.isFinite)) start = node.localToWorld(new THREE.Vector3(spawn.x, (spawn.y || 0) + 1.7, spawn.z)); });
      // A hand-built level declares its entry in world metres, already at eye height.
      const entry = root.userData?.entry;
      if (!start && entry && [entry.x, entry.y, entry.z].every(Number.isFinite)) start = new THREE.Vector3(entry.x, entry.y, entry.z);
      this._levelProbeAt = start;
      this._atmosphereExtent = Math.max(size.x, size.z, 1);
      this._levelBounds = bounds.clone();
      if (this._atmosphere.interior) {
        // An opaque shell inside the sky layers: an interior has no sky, at any time of day.
        const shell = new THREE.Mesh(
          new THREE.SphereGeometry(Math.min(600, Math.max(60, size.length() * 8)), 24, 16),
          new THREE.MeshBasicMaterial({ color: this._atmosphere.color, side: THREE.BackSide, fog: false }));
        shell.name = 'InteriorVoid';
        shell.position.copy(bounds.getCenter(new THREE.Vector3()));
        shell.renderOrder = -900; shell.frustumCulled = false; shell.userData.excludeFromBBox = true;
        this.scene.add(shell);
        this._interiorShell = shell;
      }
      this._applyLightingBalance();
    },
    _clearLevelAtmosphere(rebalance = true) {
      if (this._interiorShell) {
        this.scene?.remove(this._interiorShell);
        this._interiorShell.geometry.dispose(); this._interiorShell.material.dispose();
        this._interiorShell = null;
      }
      const had = !!this._atmosphere;
      this._atmosphere = null;
      this._levelProbeAt = null; this._probeDue = 0; this._probeWaits = 0; this.isPreparing = false; this._levelLamps = [];
      if (this._volumetricPass) this._volumetricPass.enabled = false;
      if (this._reflections) {
        if (this.scene?.environment === this._reflections.texture) this.scene.environment = this._envMap || null;
        this._reflections.clear();
      }
      if (had && this.scene) this.scene.fog = null;
      if (had && rebalance && this._lights) this._applyLightingBalance();
    },
    setAutoRotate(enabled) {
      if (this.controls) {
        this.controls.autoRotate = this.isLevelScene ? false : enabled;
        if(this.controls.enabled) this.controls.update();
      }
    },
    setNavigationMode(mode) {
      if (!this.isLevelScene || this._activeEngine?.GAME?.active) return;
      this.navigationMode = mode;
      if (mode === 'fly') {
        // Exploring is on foot: the level is read once for its ground, walls and water.
        const root = this.scene?.getObjectByName('GeneratedObject');
        if (root && this._walkSurface?.root !== root) this._walkSurface = { root, surface: createWalkSurface(root) };
        this._levelNavigation?.setTerrain(root ? this._walkSurface.surface : null);
        // From the overview a walk starts at the level's entry; from anywhere else, under what the view was centred on.
        const overview = this._levelFrameTarget && this.controls.target.distanceTo(this._levelFrameTarget) < 1e-4;
        this._levelNavigation?.setSpeed(this.navigationSpeed);
        this._levelNavigation?.setEnabled(true, { start: overview ? this._levelProbeAt : null });
        return;
      }
      this._levelNavigation?.setEnabled(false);
      this._levelNavigation?.setSpeed(this.navigationSpeed);
    },
    frameLevel() {
      if (!this._levelBounds) return;
      const size=this._levelBounds.getSize(new THREE.Vector3());
      this._levelNavigation?.setEnabled(false);
      const frame=fitLevelOrbit(this._levelBounds,this.camera.getEffectiveFOV(),this.camera.aspect);
      this.controls.target.copy(frame.target);
      this.camera.position.copy(frame.position);
      this.camera.far=Math.max(2500,frame.distance*80);
      this.controls.maxDistance=Math.max(12,size.length()*6);
      // A level needs a near plane suitable for close inspection even after
      // framing a large map. Object framing scales it too aggressively.
      this.camera.near=.05;this.camera.updateProjectionMatrix();
      this.controls.minDistance=.1;
      this.controls.autoRotate=false;
      this.controls.update();
      // An overview is seen from the air: it ends a walk.
      this.navigationMode='orbit';
      this._levelFrameTarget=frame.target.clone();
    },
    _configureLevel(root, bounds) {
      this.isLevelScene=true;this._levelBounds=bounds.clone();
      this.navigationMode='orbit';
      const size=bounds.getSize(new THREE.Vector3());
      // A walking pace, a little brisker in a wide level. Shift runs.
      this.navigationSpeed=Math.max(4,Math.min(8,Math.round(Math.max(size.x,size.z)/40)));
      this._levelNavigation?.setSpeed(this.navigationSpeed);
      this._lightingMetrics = { box: bounds.clone(), center: bounds.getCenter(new THREE.Vector3()), size, radius: size.length()/2 };
      this._retargetLookdevRig(this._lightingMetrics);
      this._applyLevelAtmosphere(root, bounds);
      this.frameLevel();
      for(const key of ['ground','groundTint','grid']) {const item=this._sceneObjects.get(key);if(item)item.visible=false;}
    },
    /** Shows the scene over the whole screen, or brings it back into the page. Esc leaves it too. */
    toggleFullScreen() {
      const element = this.$refs.threeContainer, shown = document.fullscreenElement ?? document.webkitFullscreenElement;
      if (shown) return (document.exitFullscreen ?? document.webkitExitFullscreen)?.call(document);
      const asked = (element?.requestFullscreen ?? element?.webkitRequestFullscreen)?.call(element);
      asked?.catch?.(() => {});
    },
    syncFullScreen() {
      this.isFullScreen = !!this.$refs.threeContainer && (document.fullscreenElement ?? document.webkitFullscreenElement) === this.$refs.threeContainer;
    },
    resetCamera() {
      if(this.isLevelScene) return this.frameLevel();
      if (this.camera && this.controls) {
        this.camera.position.set(4, 3, 5);
        this.controls.target.set(0, 0.8, 0);
        this.controls.update();
      }
    },
    captureSnapshot(label = "Preview", opts = {}) {
      if (!this.renderer || !this.scene || !this.camera) return null;
      const quality = opts.quality || "history";
      const oldPixelRatio = this.renderer.getPixelRatio();
      const oldQuality = this._renderQuality || "high";
      const oldAutoRotate = this.controls?.autoRotate;
      const oldCamera = { near:this.camera.near, far:this.camera.far, position: this.camera.position.clone(), quaternion: this.camera.quaternion.clone(), target: this.controls?.target.clone() };
      // Out of sight (another tab of the workspace, another view of the app) the viewer has no size and its canvas is one
      // pixel: a picture taken then was that pixel, stretched over the card of a result that took ten minutes to make.
      // The picture is drawn at a size of its own instead, and the canvas is put back as it was.
      const sized = this.renderer.getSize(new THREE.Vector2()), unseen = sized.x < 64 || sized.y < 64 ? { size: sized, aspect: this.camera.aspect } : null;
      try {
        if (unseen) {
          this.renderer.setSize(SNAPSHOT_SIZE[0], SNAPSHOT_SIZE[1], false); this.composer?.setSize(SNAPSHOT_SIZE[0], SNAPSHOT_SIZE[1]);
          this.camera.aspect = SNAPSHOT_SIZE[0] / SNAPSHOT_SIZE[1]; this.camera.updateProjectionMatrix();
        }
        if (quality !== "interactive") {
          this.setRenderQuality("ultra");
          this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2.5));
          if (this.controls) {
            this.controls.autoRotate = false;
            if(this.controls.enabled) this.controls.update();
          }
          if (!opts.preserveView && this._lastHeroMetrics) this._frameHeroObject(this._lastHeroMetrics);
        }
        if (this.scene) this.scene.background = this._activeSkyBackground();
        this._restoreViewerAtmosphere();
        const clearPreset = this._presets[this.currentTimeOfDay] || this._presets.day;
        if (this.renderer && clearPreset) this.renderer.setClearColor(clearPreset.skyMid ?? clearPreset.skyTop, 1);
        // A picture taken from somewhere the camera has not been shows everything that is big enough from there.
        this._detail?.update(this.camera, this.renderer.domElement.clientHeight || this.renderer.domElement.height, { all: true });
        // A picture is of the scene: the band that shows what was just built again is the editor's, and is left out.
        const sweeping = quality === "interactive" ? [] : (this._sweeps || []).filter(sweep => sweep.object.visible);
        for (const sweep of sweeping) sweep.object.visible = false;
        try { this._renderScene(); } finally { for (const sweep of sweeping) sweep.object.visible = true; }
        // A frame that drew nothing is not a picture of the scene: the caller takes it again.
        if (opts.rejectBlank && this._frameIsBlank()) return null;
        let dataUrl;
        if(opts.maxEdge) {
          const source=this.renderer.domElement, ratio=Math.min(1,opts.maxEdge/Math.max(source.width,source.height));
          const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(source.width*ratio));canvas.height=Math.max(1,Math.round(source.height*ratio));
          canvas.getContext('2d').drawImage(source,0,0,canvas.width,canvas.height);
          dataUrl=canvas.toDataURL('image/jpeg',.9);
        } else dataUrl = this.renderer.domElement.toDataURL("image/png");
        if (!dataUrl || dataUrl === "data:," || dataUrl.length < 128) return null;
        return {
          name: String(label || "preview").toLowerCase().replace(/\s+/g, "-"),
          label,
          dataUrl,
          capturedAt: Date.now(),
          quality,
        };
      } catch (e) {
        console.warn("[ThreeViewer] Snapshot capture failed:", e?.message || e);
        return null;
      } finally {
        if (quality !== "interactive") {
          this.setRenderQuality(oldQuality);
          this.renderer.setPixelRatio(oldPixelRatio);
          this.camera.near=oldCamera.near;this.camera.far=oldCamera.far;this.camera.updateProjectionMatrix();
          this.camera.position.copy(oldCamera.position);
          this.camera.quaternion.copy(oldCamera.quaternion);
          if (oldCamera.target) this.controls.target.copy(oldCamera.target);
          this.camera.updateMatrixWorld(true);
          if (this.controls && oldAutoRotate !== undefined) {
            this.controls.autoRotate = oldAutoRotate;
          }
        }
        if (unseen) {
          this.renderer.setSize(unseen.size.x, unseen.size.y, false); this.composer?.setSize(unseen.size.x, unseen.size.y);
          this.camera.aspect = unseen.aspect; this.camera.updateProjectionMatrix();
        }
      }
    },
    // True when the frame just drawn shows nothing: no pixel drawn, or every pixel the same.
    _frameIsBlank() {
      try {
        const side = 24, probe = this._blankProbe ||= Object.assign(document.createElement('canvas'), { width: side, height: side });
        const pen = probe.getContext('2d', { willReadFrequently: true });
        pen.clearRect(0, 0, side, side); pen.drawImage(this.renderer.domElement, 0, 0, side, side);
        const data = pen.getImageData(0, 0, side, side).data;
        let low = 255, high = 0, drawn = 0;
        for (let i = 0; i < data.length; i += 4) { const light = (data[i] * 3 + data[i + 1] * 6 + data[i + 2]) / 10; low = Math.min(low, light); high = Math.max(high, light); drawn = Math.max(drawn, data[i + 3]); }
        return drawn === 0 || high - low < 4;
      } catch { return false; }
    },
    captureQualityViews() {
      const root = this.scene?.getObjectByName('GeneratedObject');
      if (!root || !this.camera || !this.renderer) return [];
      const saved = { position:this.camera.position.clone(), quaternion:this.camera.quaternion.clone(),
        target:this.controls?.target.clone(), enabled:this.controls?.enabled, near:this.camera.near, far:this.camera.far,
        aspect:this.camera.aspect, size:this.renderer.getSize(new THREE.Vector2()) };
      try {
        if(this.controls)this.controls.enabled=false;
        // A wide application viewport used to shrink inspection to 768x279.
        // Render square views so joints stay legible without larger image tokens.
        this.renderer.setSize(768,768,false);this.composer?.setSize(768,768);
        this.camera.aspect=1;
        return qualityViews(root, this.camera.fov, 1).map(view => {
          this.camera.position.copy(view.position);
          this.camera.near = Math.max(.001, view.distance / 1000);
          this.camera.far = Math.max(saved.far, view.distance * 20);
          if (this.controls) this.controls.target.copy(view.target);
          this.camera.lookAt(view.target);
          this.camera.updateProjectionMatrix(); this.camera.updateMatrixWorld(true);
          return this.captureSnapshot(view.label, { quality:'ultra', preserveView:true, maxEdge:768 });
        }).filter(Boolean);
      } finally {
        this.camera.position.copy(saved.position);this.camera.quaternion.copy(saved.quaternion);
        this.camera.near=saved.near;this.camera.far=saved.far;this.camera.aspect=saved.aspect;
        this.renderer.setSize(saved.size.x,saved.size.y,false);this.composer?.setSize(saved.size.x,saved.size.y);
        if(saved.target){this.controls.target.copy(saved.target);this.controls.enabled=saved.enabled;}
        this.camera.updateProjectionMatrix();this.camera.updateMatrixWorld(true);
        this._renderScene();
      }
    },
    inspectConstruction() {
      const root = this.scene?.getObjectByName('GeneratedObject');
      return root ? inspectScene(root) : null;
    },
    clear() {
      if (!this.scene) return;
      resetShadowBudget(this.renderer);
      this._levelNavigation?.setEnabled(false);this._levelNavigation?.setTerrain(null);this._walkSurface=null;this._levelFrameTarget=null;
      this.isLevelScene=false;this.navigationMode='orbit';this._levelBounds=null;
      this._shadeFor = null; this._shadeDue = 0; this._shade?.clear(); this._blockWatch = null; this._wetGround = null; this._detail?.clear(); this._detailAge = 9; this._clearSweeps();
      this._clearLevelAtmosphere();
      for(const key of ['ground','groundTint','grid']) {const item=this._sceneObjects.get(key);if(item)item.visible=key==='ground';}
      this._activeEngine?.GAME?.dispose?.();
      this._activeEngine?.disposeSurfaces?.();
      this._activeEngine = null;
      this._updateCallbacks = [];
      // Reset post-FX that a previous scene might have enabled.
      if (this._dropletPass) this._dropletPass.uniforms.get("uDensity").value = 0;
      this._lensAuthored = false; this._lensOn = 0;
      if (this._grainPass) {
        this._grainPass.uniforms.get("uStrength").value = 0.04;
        this._grainPass.uniforms.get("uVignette").value = 0.25;
      }
      if (this._chromaPass) this._chromaPass.uniforms.get("uStrength").value = 0;
      if (this._dofEffect) {
        this._dofEffect.bokehScale = 0;
        this._dofFixedFocus = undefined;
      }
      if (this._gradePass) {
        const u = this._gradePass.uniforms;
        u.get("uHueShift").value = 0;
        u.get("uSaturation").value = 1;
        u.get("uContrast").value = 1;
        u.get("uLift").value.set(0x000000);
        u.get("uGain").value.set(0xffffff);
      }
      if (this._lensFlarePass) {
        this._lensFlarePass.uniforms.get("uStrength").value = 0;
        this._lensFlareSun = null;
        this._lensFlareOcclusion = false;
      }
      if (this._underwaterPass) {
        this._underwaterPass.uniforms.get("uActive").value = 0;
        this._waterPlaneY = undefined;
        this._underwaterAuto = false;
      }
      if (this._presentationStage) {
        this.scene.remove(this._presentationStage);
        disposeStage(this._presentationStage);
        this._presentationStage = null;
      }
      this._studioExposure = null;
      this._lastHeroMetrics = null;
      this._lightingMetrics = null;
      const toRemove = [];
      this.scene.traverse((obj) => {
        if (
          obj.name === "GeneratedObject" ||
          obj.name?.startsWith("Generated_")
        ) {
          toRemove.push(obj);
        }
      });
      for (const obj of toRemove) {
        // Deep-dispose including any BVH boundsTrees we built.
        obj.traverse?.((n) => {
          if (n.geometry) {
            n.geometry.disposeBoundsTree?.();
            n.geometry.dispose?.();
          }
          if (n.material) {
            if (Array.isArray(n.material)) n.material.forEach((m) => m.dispose?.());
            else n.material.dispose?.();
          }
        });
        this.scene.remove(obj);
      }
      this._restoreViewerAtmosphere();
      this.resetCamera();
    },
    _getHeroBounds(root) {
      const box = new THREE.Box3();
      box.makeEmpty();
      const tmpBox = new THREE.Box3();
      root?.updateMatrixWorld?.(true);
      root?.traverse?.((child) => {
        if (!child.visible) return;
        if (!child.isMesh && !child.isPoints && !child.isLine) return;
        if (child.userData?.excludeFromBBox) return;
        if (!child.geometry) return;
        try {
          tmpBox.setFromObject(child);
          if (!tmpBox.isEmpty()) box.union(tmpBox);
        } catch (_) {}
      });
      if (box.isEmpty() && root?.isObject3D) box.setFromObject(root);
      if (box.isEmpty()) return null;
      const center = box.getCenter(new THREE.Vector3());
      const size = box.getSize(new THREE.Vector3());
      const maxDim = Math.max(size.x, size.y, size.z);
      const radius = Math.max(size.length() * 0.5, maxDim * 0.5, 0.01);
      return { box, center, size, maxDim, radius };
    },
    _upgradeWeakMaterials(root, THREE) {
      const envMap = this._envMap;
      const convertMaterial = (mat) => {
        if (!mat || mat.isShaderMaterial || mat.isRawShaderMaterial) return mat;
        if (mat.isPointsMaterial || mat.isLineBasicMaterial || mat.isSpriteMaterial) return mat;
        if (mat.isMeshStandardMaterial || mat.isMeshPhysicalMaterial) return mat;
        const next = new THREE.MeshStandardMaterial({
          name: mat.name || "bonzai-standardized-material",
          color: mat.color ? mat.color.clone() : new THREE.Color(0xffffff),
          map: mat.map || null,
          normalMap: mat.normalMap || null,
          roughnessMap: mat.roughnessMap || null,
          metalnessMap: mat.metalnessMap || null,
          emissive: mat.emissive ? mat.emissive.clone() : new THREE.Color(0x000000),
          emissiveMap: mat.emissiveMap || null,
          emissiveIntensity: mat.emissiveIntensity || 0,
          transparent: mat.transparent || mat.opacity < 1,
          opacity: mat.opacity ?? 1,
          side: mat.side ?? THREE.FrontSide,
          alphaMap: mat.alphaMap || null,
          alphaTest: mat.alphaTest || 0,
          roughness: 0.48,
          metalness: 0.02,
          envMap,
          envMapIntensity: envMap ? 0.8 : 0,
        });
        next.userData = { ...(mat.userData || {}), bonzaiStandardized: true };
        return next;
      };

      root?.traverse?.((node) => {
        if (!node.isMesh || !node.material) return;
        const original = node.material;
        const materials = Array.isArray(original) ? original : [original];
        const upgraded = materials.map(convertMaterial);
        node.material = Array.isArray(original) ? upgraded : upgraded[0];
        const finalMaterials = Array.isArray(node.material) ? node.material : [node.material];
        for (const mat of finalMaterials) {
          if (!mat) continue;
          if (envMap && "envMap" in mat && !mat.envMap) mat.envMap = envMap;
          if ("envMapIntensity" in mat) {
            mat.envMapIntensity = Math.max(mat.envMapIntensity || 0, mat.metalness > 0.45 ? 1.05 : 0.7);
          }
          if ("roughness" in mat && Number.isFinite(mat.roughness)) {
            mat.roughness = THREE.MathUtils.clamp(mat.roughness, 0.18, 0.72);
          }
          if ("metalness" in mat && Number.isFinite(mat.metalness) && mat.metalness > 0) {
            mat.metalness = THREE.MathUtils.clamp(mat.metalness, 0.02, 1.0);
          }
          if ("clearcoat" in mat && mat.metalness > 0.35) {
            mat.clearcoat = Math.max(mat.clearcoat || 0, 0.18);
            mat.clearcoatRoughness = Math.min(mat.clearcoatRoughness ?? 0.35, 0.42);
          }
          mat.needsUpdate = true;
        }
      });
    },
    _normalizeGeneratedPresentation(root) {
      const first = this._getHeroBounds(root);
      if (!first || !Number.isFinite(first.maxDim) || first.maxDim <= 0) return first;
      if (!root.userData?.keepGeneratedScale) {
        const targetMax = 2.05;
        const scale = THREE.MathUtils.clamp(targetMax / first.maxDim, 0.35, 3.0);
        if (Number.isFinite(scale) && Math.abs(scale - 1) > 0.04) {
          root.scale.multiplyScalar(scale);
          root.updateMatrixWorld(true);
        }
      }
      const next = this._getHeroBounds(root) || first;
      if (!root.userData?.keepGeneratedPlacement) {
        root.position.x -= next.center.x;
        root.position.z -= next.center.z;
        root.position.y -= next.box.min.y;
        root.updateMatrixWorld(true);
      }
      const metrics = this._getHeroBounds(root) || next;
      this._lastHeroMetrics = metrics;
      return metrics;
    },
    _getContactShadowTexture() {
      if (this._contactShadowTexture) return this._contactShadowTexture;
      const canvas = document.createElement("canvas");
      canvas.width = 256;
      canvas.height = 256;
      const ctx = canvas.getContext("2d");
      const g = ctx.createRadialGradient(128, 128, 8, 128, 128, 124);
      g.addColorStop(0, "rgba(0,0,0,0.46)");
      g.addColorStop(0.45, "rgba(0,0,0,0.22)");
      g.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 256, 256);
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.needsUpdate = true;
      this._contactShadowTexture = tex;
      return tex;
    },
    _ensurePresentationStage(metrics) {
      if (!this.scene || !metrics) return;
      if (this._presentationStage) {
        this.scene.remove(this._presentationStage);
        disposeStage(this._presentationStage);
        this._presentationStage = null;
      }
      // The mirror image costs a second draw of the object, so the two lower tiers go without.
      const group = studioStage(metrics, { mirror: ['high', 'ultra'].includes(this._renderQuality), nodes: this.backend === 'webgpu', shadow: this._getContactShadowTexture(), resolution: this._renderQuality === 'ultra' ? 2048 : 1024 });
      this.scene.add(group);
      this._presentationStage = group;
    },
    _retargetLookdevRig(metrics) {
      if (!metrics || !this._lights?.main) return;
      const target = metrics.center.clone();
      target.y += metrics.size.y * 0.08;
      const radius = Math.max(metrics.radius, 1.2);
      const main = this._lights.main;
      const direction = this.presentation === 'studio' ? new THREE.Vector3(...STUDIO_PLACEMENT.main)
        : new THREE.Vector3(...(this._presets[this.currentTimeOfDay]?.main.position || [-3, 7, 4]));
      main.position.copy(target).addScaledVector(direction.normalize(), radius * 3);
      main.target.position.copy(target);
      main.target.updateMatrixWorld();
      fitDirectionalShadow(main, metrics.box);
      // Outdoors the side lights stand where the sky would light from; in the studio they are placed to draw the outline.
      const stand = this.presentation === 'studio' ? STUDIO_PLACEMENT : { fill: [2, 1.2, 1.8], fill2: [-1.9, .9, -1.8], rim: [0, 1.2, -2.5] };
      for (const name of ['fill', 'fill2', 'rim']) {
        const light = this._lights[name], [x, y, z] = stand[name];
        if (!light) continue;
        light.position.set(target.x + radius * x, target.y + radius * y, target.z + radius * z);
        // A directional light aims at its target, which has to follow an object that is not at the origin.
        if (light.target) { light.target.position.copy(target); light.target.updateMatrixWorld(); }
      }
      if (this._lights.bounce) this._lights.bounce.position.set(target.x, Math.max(0.25, target.y - radius * 0.25), target.z);
    },
    _frameHeroObject(metrics, { animate = false } = {}) {
      if (!metrics || !this.camera || !this.controls) return;
      const target = metrics.center.clone();
      const fov = THREE.MathUtils.degToRad(this.camera.getEffectiveFOV());
      const horizontalFov = 2 * Math.atan(Math.tan(fov / 2) * Math.max(this.camera.aspect || 1, 0.1));
      // Fit a bounding sphere at any orbit angle and viewport aspect. The
      // previous axis-only fit clipped tall assets when seen from above.
      const dist = metrics.radius / Math.sin(Math.min(fov, horizontalFov) / 2);
      const dir = new THREE.Vector3(0.78, 0.52, 0.92).normalize();
      const pos = target.clone().addScaledVector(dir, dist * 1.18);
      this.controls.target.copy(target);
      this.camera.position.copy(pos);
      this.camera.near = Math.max(0.03, dist / 120);
      // Keep the environment shells inside the frustum after hero framing.
      // The sky dome is radius 1200 and the cloud/weather shells sit at
      // ~690-900; shrinking far to 80-200 for small generated objects
      // clipped clouds/sky only after an object was loaded.
      this.camera.far = Math.max(2500, dist * 80);
      this.camera.updateProjectionMatrix();
      this.controls.minDistance = Math.max(0.35, metrics.radius * 0.55);
      this.controls.maxDistance = Math.max(12, metrics.radius * 12);
      this.controls.update();
    },
    _applyGeneratedLookdev(root) {
      if (this._activeEngine?.GAME?.active || root.userData?.worldScale) return null;
      const metrics = this._normalizeGeneratedPresentation(root);
      if (!metrics) return null;
      this._lightingMetrics = metrics;
      this._ensurePresentationStage(metrics);
      this._retargetLookdevRig(metrics);
      this._frameHeroObject(metrics);
      // Framing must not override the postprocessing choices made by the asset.
      return metrics;
    },
    autoEnhanceObject(obj, THREE) {
      const envMap = this._envMap;
      prepareGeneratedSurfaces(obj, this._maxAnisotropy());
      this._reliefDirty = true;

      // ── Auto-scale: fit object within 1.5 unit max dimension ──
      // Build the bbox from HERO meshes only — a large backdrop marked
      // `userData.excludeFromBBox` (dome nebula, starfield, mist) must not
      // squash the real scene. Without this filter a 7.5m dome would
      // shrink the hero down to 1.5/7.5 = 0.2× its intended size.
      const heroBox = new THREE.Box3();
      heroBox.makeEmpty();
      const tmpBox = new THREE.Box3();
      obj.traverse((c) => {
        if (!c.isMesh && !c.isPoints && !c.isLine) return;
        if (c.userData?.excludeFromBBox) return;
        if (!c.geometry) return;
        tmpBox.setFromObject(c);
        if (!tmpBox.isEmpty()) heroBox.union(tmpBox);
      });
      if (heroBox.isEmpty()) heroBox.setFromObject(obj);
      const tempSize = heroBox.getSize(new THREE.Vector3());
      const maxDim = Math.max(tempSize.x, tempSize.y, tempSize.z);
      if (maxDim > 1.5 && !this._activeEngine?.GAME?.active && !obj.userData?.worldScale) {
        const scale = 1.5 / maxDim;
        obj.scale.multiplyScalar(scale);
        // Recompute from hero-only descendants after scaling.
        const scaledBox = new THREE.Box3();
        scaledBox.makeEmpty();
        obj.traverse((c) => {
          if (!c.isMesh && !c.isPoints && !c.isLine) return;
          if (c.userData?.excludeFromBBox) return;
          if (!c.geometry) return;
          tmpBox.setFromObject(c);
          if (!tmpBox.isEmpty()) scaledBox.union(tmpBox);
        });
        if (scaledBox.isEmpty()) scaledBox.setFromObject(obj);
        const minY = scaledBox.min.y;
        if (minY < 0) obj.position.y -= minY;
      }

      // ── Material enhancement pass ──
      // `this` is rebound inside the non-arrow traverse callback, so
      // capture the component reference for _csm / _bloomPass access.
      const self = this;
      obj.traverse(function (n) {
        if (n.isMesh && n.material) {
          // Respect authored optical properties, including water transmission,
          // rough stone and multi-material meshes. Integration must not restyle assets.
          for (const material of (Array.isArray(n.material) ? n.material : [n.material])) {
            // Use scene.environment for default IBL so Studio can supply neutral
            // illumination. Explicit authored material.envMap remains untouched.
            material.needsUpdate = true;
            // Which faces go into a shadow map. The GLSL renderer draws the far side of a one-sided surface unless told
            // otherwise, which keeps a lit face from shadowing itself; the node renderer draws the near side unless told.
            // Saying it here has both draw the same faces.
            if (material.shadowSide == null && material.side !== THREE.DoubleSide) material.shadowSide = material.side === THREE.BackSide ? THREE.FrontSide : THREE.BackSide;
          }
          // three-mesh-bvh: build an accelerated BVH for any geometry
          // with >500 triangles. Below that the overhead of building
          // the BVH outweighs the raycast speedup. The BVH is used by
          // the patched Mesh.prototype.raycast (installed at module
          // load) and speeds up the lens-flare occlusion sweep plus
          // any physics/pick work the generator wires up.
          if (n.geometry && !n.geometry.boundsTree) {
            const tris = (n.geometry.index ? n.geometry.index.count : n.geometry.attributes.position?.count || 0) / 3;
            const bvhThresh = self._bvhTriThreshold ?? 500;
            if (tris > bvhThresh) {
              // The library's own name for the size of a leaf. Its former names still work but are answered with a
              // warning each time, once for every such mesh of every build.
              try { n.geometry.computeBoundsTree({ targetLeafSize: 10 }); } catch (_) {}
            }
          }
          for (const material of (Array.isArray(n.material) ? n.material : [n.material])) {
            // CSM: patch every receiving material so it samples from the
            // cascaded shadow maps instead of the legacy directional map.
            // Idempotent — setupMaterial tags the material and skips if
            // already patched.
            if (self._csm && material && !material.userData?.csmPatched) {
              try {
                self._csm.setupMaterial(material);
                material.userData = material.userData || {};
                material.userData.csmPatched = true;
              } catch (_) {}
            }
            // Sync wet-surface uniform with the active weather on every
            // generation — if rain is on and the generated scene has any
            // SHADER.wetSurface material, it wets immediately.
            if (material?.userData?.wetSurface && material.uniforms?.uRainFactor) {
              material.uniforms.uRainFactor.value = self._rainFactor || 0;
            }
            // Height fog: opt this material into the custom fog branch
            // (via USE_HEIGHT_FOG define) and wire its uniforms. Materials
            // without the define keep stock fog — this prevents Water's
            // internal reflector materials from failing to link.
            if (self._heightFog?.enabled && material && !material.userData?._heightFogPatched) {
              const fogUniforms = self._heightFog.uniforms;
              material.defines = material.defines || {};
              material.defines.USE_HEIGHT_FOG = "";
              material.userData = material.userData || {};
              material.userData._heightFogPatched = true;
              const prev = material.onBeforeCompile;
              material.onBeforeCompile = (shader, renderer) => {
                if (prev) prev(shader, renderer);
                Object.assign(shader.uniforms, fogUniforms);
              };
              material.needsUpdate = true;
            }
          }
        }
      });
      // Authored unlit and physical materials remain intact.

      // Keep HDR in scene.environment for reflections only; the visible sky
      // is the time-of-day skydome mesh.
      this.scene.background = this._activeSkyBackground();
    },
    // One scene is built at a time. A build asked for while another is under way (a scene loaded while a generated one
    // is still arriving, an export during a repair) waits its turn. Built together, each made the viewer again for the
    // renderer it wanted: two renderers then stood behind one viewer, and each destroyed shadow maps the other drew.
    applyModuleCode(code, mode = "replace", options = {}) {
      const turn = (this._buildQueue ?? this._started ?? Promise.resolve()).catch(() => {}).then(() => this._buildModule(code, mode, options));
      this._buildQueue = turn.catch(() => {});
      return turn;
    },
    async _buildModule(code, mode = "replace", options = {}) {
      this.isGenerating = true;
      let generationStarted = false, handedOver = false;
      try {
        if (!code || typeof code !== "string")
          throw new Error("Code must be a non-empty string");
        
        let fixedCode;
        // Parse real JavaScript: strings, comments and GLSL braces are data.
        // Never "balance" them by deleting or appending program statements.
        try { fixedCode = awaitSceneConstruction(code); parse(fixedCode, {ecmaVersion:'latest',sourceType:'module'}); }
        catch(error) { throw new Error(`Invalid generated module: ${error.message}`); }
        const blob = new Blob([fixedCode], { type: "text/javascript" });
        const url = URL.createObjectURL(blob);
        let mod;
        try {
          mod = await import(/* @vite-ignore */ url);
        } catch (err) {
          URL.revokeObjectURL(url);
          throw new Error("Module import failed: " + err.message);
        }
        URL.revokeObjectURL(url);
        const generate = mod?.default;
        if (typeof generate !== "function")
          throw new Error("Module must export default function");
        // CRITICAL: clear the previous generation BEFORE we run the new one.
        // The old flow ran `generate(ctx)` first and then called clear() in
        // replace mode — clear wipes `_updateCallbacks`, which meant every
        // animation / physics tick the module just registered got deleted.
        // Now clear runs first so the new module's callbacks survive.
        // Which renderer draws this scene: nodes where every shader in it has them, GLSL where the scene brings its own.
        if (mode === "replace") {
          const { GLSL_ONLY_HELPERS } = await import('./gen3d/engine.js');
          const chosen = chooseBackend({ preference: options.graphics ?? this.graphics, available: await gpuAvailable(), failure: gpuFailure(), needs: sourceNeedsWebGL(fixedCode, GLSL_ONLY_HELPERS) });
          this.backendWhy = chosen.why; this.backendReason = chosen.reason;
          if (chosen.backend !== this.backend) await this._useBackend(chosen.backend);
        }
        if (mode === "replace") this.clear();
        generationStarted = true;

        // Neutral reset before execution. Scene code may explicitly opt into effects.
        this.setFilmGrain(0, 0);
        this.setChromatic(0, 2.2);
        this.setColorGrade({ hue: 0, saturation: 1, contrast: 1, lift: 0x000000, gain: 0xffffff });
        this.setDoF({ aperture: 0.0, maxblur: 0.0 });
        this.setUnderwater(false, { auto: true, color: 0x1a3860, distort: 0.005, rays: 0.45 });
        this.setAO({ radius: options.kind === 'level' || options.kind === 'game' ? 1.2 : .18, intensity: 1.35, falloff: 0.65 });
        this.setBloom({ intensity: 0.2, threshold: 1.2, smoothing: 0.15, radius: 0.4 });
        this.setLensFlare({ strength: 0 });

        const addUpdateCallback = (cb) => {
          if (typeof cb === "function") this._updateCallbacks.push(cb);
        };
        const helpers = this.createHelpers(addUpdateCallback);

        // Engine library surface (MAT/TEX/SHADER/FLUID/P). Lazy import so
        // the module loader only pays for it when generation actually runs.
        const { makeLibs } = await import('./gen3d/engine.js');
        const _engine = makeLibs({
          THREE,
          addUpdateCallback,
          camera: this.camera,
          controls: this.controls,
          renderer: this.renderer,
        });
        this._activeEngine = _engine;
        // Grown trees for any object, level or game: H.tree(kind, options) and H.trees(kind, placements, options).
        const planter = treePlanter({ scanned: (id, scan) => _engine.MAT.scanned(id, scan) });
        helpers.tree = planter.tree; helpers.trees = planter.trees;
        // Boulders with broken faces and photographed stone, for a model that wants a rock and not a grey box.
        const mason = rockMaker({ scanned: (id, scan) => _engine.MAT.scanned(id, scan) });
        helpers.rock = mason.rock; helpers.rocks = mason.rocks;
        // A world of blocks drawn as the faces it shows: H.voxels({size, palette}) gives set, fill, get and heightAt.
        // What the scene sets is drawn when its code has run, and again whenever a block is changed afterwards.
        const blockWorlds = [];
        helpers.voxels = settings => { const world = createVoxels(settings); blockWorlds.push(world); return world; };
        addUpdateCallback(() => { for (const world of blockWorlds) world.build(); });
        // Made windows and doors for any wall: H.window({width, height}) and H.door({width, height}), wall behind at z = 0.
        // Every pane shows the room behind it, and rooms light up with the hour (gen3d/rooms.js).
        this._rooms ||= markRaw(createRooms());
        const joiner = architect({ scanned: (id, scan) => _engine.MAT.scanned(id, scan), rooms: this._rooms });
        helpers.window = joiner.window; helpers.door = joiner.door;
        // Lamps as fixtures: H.lamp({kind}) gives a street lamp, sconce, pendant, batten, lantern, bollard, floodlight or lit
        // sign with its body, its glowing lens and its light, thrown away from whatever it is fixed to.
        const lampwright = lampMaker({ addUpdateCallback });
        helpers.lamp = lampwright.lamp;
        // Objects of a level that were each built on their own: H.setPieces(root, [{title, targets, seed, build}]).
        helpers.setPieces = (root, pieces) => attachSetPieces(root, pieces, { addUpdateCallback });
        // Surfaces the person had painted again in the viewer's edit mode: H.repaint(root, [{kind, description, seed, match}]).
        // Kept as plain data; each waits for the painting of its seed once the engine has finished the scene.
        helpers.repaint = (root, entries) => { noteRepaints(root, entries); };
        // Surfaces and pictures painted on demand: MAT.generated(description, options) and TEX.picture(description, options).
        // Both return at once; the workspace has the image model paint what was asked for after the scene is shown.
        this._paintings ??= createPaintings({ scanned: (id, scan) => this._activeEngine?.MAT.scanned(id, scan) });
        const paintings = this._paintings;
        paintings.begin();
        _engine.MAT.generated = (description, wanted) => paintings.material(description, wanted);
        _engine.TEX.picture = (description, wanted) => paintings.picture(description, wanted);
        let objectInfo = null;

        const ctx = {
          sceneMath: seededLevelMath(sceneSourceSeed(fixedCode)),
          THREE: generatedThreeAPI(THREE),
          helpers,
          scene: this.scene,
          camera: this.camera,
          renderer: this.renderer,
          composer: this.composer,
          lights: this._lights,
          controls: this.controls,
          setObjectInfo: (info) => { objectInfo = info; console.log("Object info:", info); },
          addUpdateCallback,
          removeUpdateCallback: (cb) => {
            const i = this._updateCallbacks.indexOf(cb);
            if (i >= 0) this._updateCallbacks.splice(i, 1);
          },
          trackObject: (n, obj) => this._sceneObjects.set(n, obj),
          getObject: (n) => this._sceneObjects.get(n),
          // Lens-droplet post-effect: screen-space refractive raindrops
          // rendered over the final frame. density 0 = off, 1 = heavy.
          setScreenDroplets: (density, opts) => this.setScreenDroplets(density, opts),
          // Film grain + vignette post-process. strength 0 = off, ~0.06 heavy.
          setFilmGrain: (strength, vignette) => this.setFilmGrain(strength, vignette),
          // Cinematic post stack (Mancini toolkit):
          //   setChromatic(strength, falloff?)
          //   setDoF({ focus, aperture, maxblur })
          //   setColorGrade({ hue?, saturation?, contrast?, lift?, gain? })
          //   setLensFlare({ position: Vector3, strength, tint?, anamorphic?, occlusionTest? })
          //   setUnderwater(active|float, { color?, distort?, rays?, waterY?, auto? })
          setChromatic:   (strength, falloff) => this.setChromatic(strength, falloff),
          setDoF:          (opts) => this.setDoF(opts),
          setColorGrade:   (opts) => this.setColorGrade(opts),
          setLensFlare:    (opts) => this.setLensFlare(opts),
          setUnderwater:   (active, opts) => this.setUnderwater(active, opts),
          setEnvironment:  (url, opts) => this.setEnvironment(url, opts),
          // Scene-level post tuning the LLM can override per generation.
          // Weather (setHeightFog, setScreenDroplets density, lightning,
          // etc.) is intentionally NOT exposed — weather is user-driven
          // from the Viewer UI and inherits into every generation.
          setAO:           (opts) => this.setAO(opts),
          setBloom:        (opts) => this.setBloom(opts),
          _engine,
        };
        let generationTimer;
        let result;
        try {
          result = await Promise.race([
            generate(ctx),
            new Promise((_, reject) => {
              generationTimer = setTimeout(() => reject(new Error("Generation timeout (30s)")), 30000);
            }),
          ]);
        } finally { clearTimeout(generationTimer); }
        // (clear() already ran above — do NOT call it again here or the
        // update callbacks the generator just registered would be wiped.)
        // A world of blocks is drawn now that every block is set, before the scene is measured.
        for (const world of blockWorlds) world.build();
        if (result && result.isObject3D) {
          // What surrounds a level is not the level. It is set aside while the level is measured and finished, and
          // finished afterwards as a place of its own: a backdrop three hundred metres across must never decide what
          // the level's ground is, whether it lies under water, or where its grass, its animals and its paintings go.
          const backdrops = [];
          result.traverse(node => { if (node.userData?.background && node.parent) backdrops.push({ node, home: node.parent, sea: null }); });
          for (const { node, home } of backdrops) home.remove(node);
          let visibleGeometryCount = 0;
          const generatedBounds = new THREE.Box3();
          generatedBounds.makeEmpty();
          const childBounds = new THREE.Box3();
          result.updateMatrixWorld(true);
          result.traverse((child) => {
            if (
              child.visible === false ||
              (!child.isMesh && !child.isPoints && !child.isLine) ||
              !child.geometry
            ) {
              return;
            }
            childBounds.setFromObject(child);
            if (!childBounds.isEmpty()) {
              visibleGeometryCount += 1;
              generatedBounds.union(childBounds);
            }
          });
          const generatedSize = generatedBounds.getSize(new THREE.Vector3());
          const hasFiniteBounds = [generatedSize.x, generatedSize.y, generatedSize.z]
            .every(Number.isFinite);
          if (
            visibleGeometryCount === 0 ||
            generatedBounds.isEmpty() ||
            !hasFiniteBounds ||
            Math.max(generatedSize.x, generatedSize.y, generatedSize.z) < 0.0001
          ) {
            throw new Error("Generated scene contains no visible geometry");
          }
          if(options.kind === 'level' || options.kind === 'scene') result.userData.worldScale=true;
          // Groups the code left unnamed are addressed now, while the graph is still only what the code built.
          stampAddresses(result);
          // And every node is told where the code put it, so a click in edit mode names the part of the source it is.
          stampParts(result);
          const construction = inspectScene(result);
          if (construction.errors.length) throw new Error(construction.errors.join("; "));
          if (options.kind === 'game') {
            const gameplay = inspectGameSession(_engine.GAME?.active, result);
            if (gameplay.errors.length) throw new Error(gameplay.errors.join('; '));
          }
          // The same finish for a prop, a level and a game. `walked` is anything measured in metres and walked through.
          const walked = !!result.userData.worldScale || options.kind === 'game';
          // A flat blue sheet and balls on sticks become the engine's water and grown trees,
          // unless the brief asked for a drawn style or the scene says to keep what it modelled.
          // What was asked for decides, not what the model called its own work: a title that says "low-poly island"
          // under a brief that only said "an island" keeps nothing back.
          const authored = !!result.userData.asAuthored || keepsAuthoredScene({ brief: options.brief ?? this._sceneBrief, title: objectInfo?.title, description: objectInfo?.description });
          let scenery = 0;
          if (!authored) {
            scenery += upgradeWater(result, { strict: !walked, wet: aboutOpenWater({ brief: options.brief ?? this._sceneBrief, title: objectInfo?.title, description: objectInfo?.description }) });
            scenery += upgradeTrees(result, { plant: planter.trees, strict: !walked });
            // The sea a backdrop lays round the level is the level's own from here on: its land comes down to it as a
            // shore, and it runs to the horizon. Surroundings that are about the sea and came without one are given one.
            for (const backdrop of backdrops) {
              const { centre, radius } = levelFootprint(backdrop.home);
              backdrop.sea = layBackdropSea(backdrop.home, backdrop.node, { centre, radius, wanted: aboutOpenWater({ brief: backdrop.node.userData.title }) });
            }
          }
          // Nothing natural is a perfect square: ground and ponds drawn as rectangles get an outline of their own,
          // unless the brief asked for a square one. Before the seas are opened, so a shore is the land's to draw.
          if (!authored && !asksForSquare(options.brief ?? this._sceneBrief)) shapeNatural(result, { strict: !walked, landscape: scenery > 0, scale: walked ? 1 : Math.max(generatedSize.x, generatedSize.y, generatedSize.z) / 8 });
          // A sea goes on to the horizon instead of ending in a square, however it was made.
          if (walked) openSeas(result);
          // The sea round a level has no far shore, whatever stands in it.
          for (const { sea } of backdrops) if (sea && !sea.getObjectByName('water_horizon')) carryToHorizon(sea);
          // A pond drawn as a disc lying on the grass is given the depth it has none of.
          settlePonds(result);
          // The overview stays above an open sea: orbiting under it shows only the haze of deep water.
          this._openSeas = [];
          if (walked) result.traverse(node => {
            if (node.name !== 'water_horizon' || !node.parent?.geometry) return;
            const sea = node.parent;
            sea.geometry.computeBoundingBox();
            this._openSeas.push({ root: result, level: new THREE.Box3().copy(sea.geometry.boundingBox).applyMatrix4(sea.matrixWorld).max.y, clear: waterSwell(sea) * sea.matrixWorld.getMaxScaleOnAxis() + .4 });
          });
          // Ground painted one flat green or yellow takes the photographed grass or sand it stands for.
          // On a single object only where it is named ground, or the object has shown itself to be a small landscape.
          if (!authored) await upgradeGround(result, { scanned: (id, scan) => _engine.MAT.scanned(id, scan), strict: !walked, landscape: scenery > 0 });
          if (!authored) {
            // The size of a metre: a level is built in them; a single building shown as an object is taken to be about eight across.
            const metre = walked ? 1 : Math.max(generatedSize.x, generatedSize.y, generatedSize.z) / 8;
            // A grey box named a rock becomes a boulder of the same size, before the scans would make it a block of walling.
            upgradeRocks(result, { make: mason, strict: !walked, scale: metre });
            // A few boxes on four wheels become a car of the same length, on the same spot, in the same paint
            // (gen3d/vehicles.js): the boxes stay in their group, so whatever drives them drives the car.
            upgradeVehicles(result, { strict: !walked, scale: metre, brief: options.brief ?? this._sceneBrief });
            // Ground is land, not a table: every slab of it rolls, sinks into hollows, falls away in a bank or stands on
            // a rock face, and what stands on it goes with it. A game's floor and its solid ground are that land.
            // A grey block named a cliff, a mesa or a mountain is standing rock, and is made as the land is.
            upgradeLandforms(result, { make: mason, strict: !walked, scale: metre });
            const brief = options.brief ?? this._sceneBrief;
            if (shapeTerrain(result, { scale: metre, make: mason, paths: walked ? findPathStrips(result, { scale: metre }) : [], calm: landCalm(`${brief ?? ''} ${objectInfo?.title ?? ''}`), round: !asksForSquare(brief), vary: stone => varyGround(stone, { span: 9, depth: .24 }) }).land && options.kind === 'game' && _engine.GAME?.active) {
              for (const solid of _engine.GAME.active.solids.values()) { const land = terrainOf(solid.object); if (land) solid.surface = land.height; }
              _engine.GAME.active.terrain(terrainUnder(result));
            }
            // A level's footpaths are worn into its ground. Ground itself, in a level, a game or an object that has some, grows
            // what belongs on it: grass and stones, flowers, ferns, fallen leaves, reeds along a bank, shells on sand.
            if (walked) await layPaths(result, { scanned: (id, scan) => _engine.MAT.scanned(id, scan), make: mason, scale: metre });
            const lifeSeed = sceneSourceSeed(fixedCode);
            if (result.userData.groundCover !== false) scatterCover(result, { make: mason, scale: metre, seed: lifeSeed });
            // A street is a made road: cambered, laid on its ground, lined down its middle, its pavements ending in kerbstones.
            if (walked) await layRoads(result, { scanned: (id, scan) => _engine.MAT.scanned(id, scan), scale: metre });
            // And what lives there: fish in its water, animals on its ground, birds over it, each kept to where it belongs
            // (gen3d/wildlife.js). The air over a level's ground carries dust, pollen or a fine snow.
            const wildlife = result.userData.wildlife !== false ? bringWildlife(result, { scale: metre, seed: lifeSeed }) : null;
            if (wildlife) addUpdateCallback(wildlife.update);
            const dust = walked && result.userData.dust !== false ? raiseDust(result, { scale: metre, seed: lifeSeed, count: this._renderQuality === 'low' ? 160 : 420 }) : null;
            if (dust) addUpdateCallback(frame => dust.update(frame, this.camera));
            // Rectangles pasted on walls become made windows and doors, paper-thin roofs get their edge boards,
            // and parts painted one plain colour take the photographed surface of what they are built from.
            dressOpenings(result, { build: joiner, strict: !walked, scale: metre });
            trimRoofs(result, { build: joiner, scale: metre });
            // A light left in mid air gets the fixture its place calls for, and a drawn lamp that lights nothing its light.
            if (walked) settleLamps(result, { build: lampwright, scale: metre });
            // A sign, a poster or a rug left as a plain board is given a picture to wait for. Before the scans, which would make the sign a plank.
            paintings.dress(result, { scale: metre });
            await upgradeSurfaces(result, { scanned: (id, scan) => _engine.MAT.scanned(id, scan), strict: !walked, scale: metre });
            // The surfaces the scene shows most of are painted for it by the image model on this device, at 2048 px: its ground,
            // its rock, its road, its walls. They wear their photographs until the paintings arrive, and keep them without that model.
            paintings.surfaces(result, { limit: walked ? 3 : 2 });
          }
          // The level is finished. What surrounds it comes back and is finished as a place of its own: its water, its
          // trees, its ground, rock and landforms, its buildings. Nothing is scattered or painted there.
          for (const { node, home, sea } of backdrops) {
            home.add(node);
            if (authored) continue;
            const said = String(node.userData.title ?? ''), scan = (id, wanted) => _engine.MAT.scanned(id, wanted);
            upgradeWater(node, { wet: true });
            settleBackdrop(node, sea);
            upgradeTrees(node, { plant: planter.trees });
            if (!asksForSquare(said)) shapeNatural(node, { landscape: true, scale: 1 });
            await upgradeGround(node, { scanned: scan, landscape: true });
            upgradeRocks(node, { make: mason, scale: 1 });
            upgradeLandforms(node, { make: mason, scale: 1 });
            shapeTerrain(node, { scale: 1, make: mason, paths: [], calm: landCalm(said), round: !asksForSquare(said), vary: stone => varyGround(stone, { span: 9, depth: .24 }) });
            dressOpenings(node, { build: joiner, scale: 1 });
            trimRoofs(node, { build: joiner, scale: 1 });
            await upgradeSurfaces(node, { scanned: scan, scale: 1 });
          }
          // What surrounds the level is left out of its measure, and what the person had painted again waits for the painting of its seed.
          settleSceneEdits(result, paintings);
          await joiner.settled();
          // What this scene wants painted, kept with it as plain data.
          if (paintings.asked().length) result.userData.generatedAssets = paintings.asked();
          // Bark is a photograph; wait for it so the first frame and the thumbnail show finished trees.
          await planter.settled();
          await mason.settled();
          // Boxes of one size stacked on one grid are drawn as the shell they make: a thousand draw calls become one, and
          // the faces pressed between two blocks are not drawn at all. The boxes stay, hidden, and are shown again the
          // moment the scene moves one. Only where it changes nothing that is seen: a level in a drawn style, whose
          // blocks get no chamfer and no wear below. Elsewhere each box has edges of its own, which a shell has not.
          // Not in a game, whose rules may hold any block; a game of blocks calls H.voxels for its world.
          this._blockWatch = null;
          if (walked && authored && options.kind !== 'game' && !_engine.GAME?.active && result.userData.mergeBlocks !== false) {
            const merges = mergeBlocks(result);
            if (merges.length) this._blockWatch = markRaw({ check: watchBlocks(merges), merges, tick: 0 });
          }
          // A level's edges take a chamfer of a few centimetres, within a triangle budget that leaves room for the level itself.
          // A level drawn in a flat style keeps its hard edges, as it keeps its unworn faces below.
          if (!(walked && authored)) softenBoxEdges(result, walked ? { world: true, budget: 120000 } : {});
          // Scanned surfaces at their real size, with grain along each part. Terrain and modules mapped by the metre are left as laid.
          fitScanTexels(result, walked ? { limit: 2500 } : {});
          this.autoEnhanceObject(result, THREE);
          // An empty vessel is valid; only explicit fluid tags opt into normalization.

          // Convention-driven liquid normalization. Walks the scene once
          // and upgrades any mesh tagged with userData.fluid /
          // userData.fluidContainer to the proper transmissive water
          // shader. This is the SCALABLE path that lets the codegen
          // invent any liquid scenario without us pattern-matching
          // archetypes in the prompt — the engine guarantees the
          // material layer regardless of how the geometry was built.
          // Runs AFTER _autoFillVessels so explicit tags can override
          // the heuristic auto-fill if the codegen was specific.
          if (_engine?.FLUID?.normalize) {
            try {
              _engine.FLUID.normalize(result, { helpers });
            } catch (err) {
              console.warn("[ThreeViewer] FLUID.normalize failed:", err?.message);
            }
          }
          // Liquid re-snap — must run BEFORE fallback ambience because a
          // crash in ambience would otherwise leave any user-misplaced
          // liquid floating in world space (the "vertical green baton
          // inside a tilted flask" bug). Bullet-proof try/catch inside.
          this._snapLiquidsToContainers(result);
          // Preserve authored ambience without injecting stars, glow or flares.
          result.name = "GeneratedObject";
          this.scene.add(result);
          if (_engine.GAME?.active) {
            // A playable world supplies its own floor. The studio floor at y=0
            // otherwise covers the level, causing flicker or a dark play view.
            for (const key of ['ground', 'groundTint', 'grid']) {
              const item = this._sceneObjects.get(key);
              if (item) item.visible = false;
            }
            this._lightingMetrics = { box: generatedBounds.clone(), center: generatedBounds.getCenter(new THREE.Vector3()), size: generatedSize, radius: generatedSize.length()/2 };
            this._retargetLookdevRig(this._lightingMetrics);
            _engine.GAME.active.framePlayer();
          }
          if(result.userData.worldScale && !_engine.GAME?.active) this._configureLevel(result, this._getHeroBounds(result)?.box || generatedBounds);
          else this._applyGeneratedLookdev(result);
          // Everything is aged where it is shown: rubbed edges, dirt in creases and, on a prop, dust near the ground.
          // A level is aged more lightly and at the scale of what a player stands next to. The lowest tier keeps its shaders plain.
          if (this._renderQuality !== 'low' && !(walked && authored)) {
            result.updateMatrixWorld(true);
            weatherSurfaces(result, new THREE.Box3().setFromObject(result), walked ? { Vector4: THREE.Vector4, amount: .5, world: true } : { Vector4: THREE.Vector4 });
          }
          // A cut stone, a prism and a solid piece of glass split the light they let through: each is given the depth of
          // its own size and the fire of what it is made of. Water and other liquids are left as they were made.
          if (!authored && result.userData.optics !== false) finishOptics(result);
          // Sky light reaches a place as far as the place can see the sky: under a roof, at the foot of a cliff and between
          // two walls it is taken away, and the ground gives a little back in its own colour. A drawn style keeps its
          // even light, as does the lowest tier.
          this._shadeFor = { walked, off: authored || this._renderQuality === 'low' || result.userData.shade === false };
          this._measureShade(result);
          // A game played in a world-scale level brings its own ground: the object display
          // floor would z-fight a floor at y = 0 and slice through terrain below it.
          if (_engine.GAME?.active) {
            let world = false;
            result.traverse((node) => { if (node.userData?.worldScale) world = true; });
            if (world) for (const key of ['ground','groundTint','grid']) { const item = this._sceneObjects.get(key); if (item) item.visible = false; }
            if (world) this._applyLevelAtmosphere(result, this._getHeroBounds(result)?.box || generatedBounds);
          }
          // The scene is judged by what it built: a shader with no nodes beside it is drawn black by the node renderer,
          // so the scene is built once more for the one that draws it.
          if (this.backend === 'webgpu') {
            const needs = sceneNeedsWebGL(this.scene);
            // Asked for by name, nodes draw the scene whatever it holds, and what they cannot draw is listed.
            if ((options.graphics ?? this.graphics) === 'webgpu') this.backendWhy = needs;
            else if (needs.length) {
              handedOver = true;
              this.clear();
              return await this._buildModule(code, mode, { ...options, graphics: 'webgl' }).then(built => { this.backendWhy = needs; this.backendReason = 'scene'; return built; });
            }
          }
          // Validate animation and compile an actual frame before emitting success.
          // Three.js normally only logs shader failures, leaving a blank "success".
          for (const callback of this._updateCallbacks) callback({ time: 0, deltaTime: 0 });
          const animatedConstruction=inspectScene(result);
          if(animatedConstruction.errors.length)throw new Error(animatedConstruction.errors.join("; "));
          const previousShaderChecks = this.renderer.debug.checkShaderErrors;
          const previousShaderError = this.renderer.debug.onShaderError;
          try {
            this.renderer.debug.checkShaderErrors = true;
            this.renderer.debug.onShaderError = (gl, program, vertex, fragment) => {
              throw new Error(`Generated shader failed: ${[gl.getProgramInfoLog(program), gl.getShaderInfoLog(vertex), gl.getShaderInfoLog(fragment)].filter(Boolean).join(' ').slice(0, 2000)}`);
            };
            this._renderScene();
          } finally {
            this.renderer.debug.onShaderError = previousShaderError;
            this.renderer.debug.checkShaderErrors = previousShaderChecks;
          }
          // Metered only once the frame above has compiled: a broken shader must be reported by that check, not met here first.
          if (!result.userData.worldScale && !_engine.GAME?.active) await this._meterStudio();
        } else {
          throw new Error("Generator returned no Three.js object");
        }
        this.$emit?.("generation-success", { mode, hasResult: !!result });
        return result;
      } catch (err) {
        // A scene built again for the other renderer has already reported how that went.
        if (handedOver) throw err;
        if (generationStarted && mode === "replace") this.clear();
        console.error(err);
        this.$emit?.("generation-error", { error: err, message: err.message });
        throw err;
      } finally {
        this.isGenerating = false;
      }
    },
    cleanup() {
      this._levelNavigation?.dispose();
      this._activeEngine?.disposeSurfaces?.();
      this._studioEnvironment?.dispose?.();
      this._studioEnvironment = null;
      this._studioBackground?.dispose?.();
      this._studioBackground = null;
      this._activeEngine?.GAME?.dispose?.();
      this._activeEngine = null;
      window.removeEventListener("resize", this.onWindowResize);
      for (const event of ['fullscreenchange', 'webkitfullscreenchange']) document.removeEventListener(event, this.syncFullScreen);
      if (this._animationId) cancelAnimationFrame(this._animationId);
      if (this._ro) this._ro.disconnect?.();
      if (this._dragCleanup) this._dragCleanup();
      if (this.controls) this.controls.dispose?.();
      if (this.composer) this.composer.dispose?.();
      this._gpuPost?.dispose(); this._gpuPost = null;
      this._reflections?.dispose(); this._reflections = null;
      this._pointSprites?.dispose(); this._pointSprites = null;
      if (this._skyTexture) this._skyTexture.dispose?.();
      if (this._hdrSkyTexture) this._hdrSkyTexture.dispose?.();
      if (this._cloudTexture) this._cloudTexture.dispose?.();
      try {
        this.renderer?.dispose();
      } catch (_) {}
      this._updateCallbacks = [];
    },
    startAgenticPlay(companionId) {
      const session = this._activeEngine?.GAME?.active;
      if (!session) throw new Error("Load a playable game before starting agentic play");
      session.agent({ companionId });
      session.start();
      return session.agentic;
    },
    stopAgenticPlay() {
      return this._activeEngine?.GAME?.active?.stopAgent?.();
    },
  },
};
</script>
<style scoped>
:deep(.bonzai-game-hud) {
  position: absolute;
  inset: var(--bz-space-4) var(--bz-space-4) auto;
  z-index: 12;
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--bz-space-4);
  color: var(--bz-fg);
  pointer-events: none;
  font-family: "Fira Sans", sans-serif;
}

:deep(.bonzai-game-hud__status),
:deep(.bonzai-game-hud__metrics),
:deep(.bonzai-game-hud__message) {
  background: var(--bz-overlay);
  border: 1px solid var(--bz-border-strong);
  border-radius: 6px;
  box-shadow: var(--bz-elev-2);
}

:deep(.bonzai-game-hud__status) {
  display: grid;
  gap: var(--bz-space-1);
  padding: var(--bz-space-3) var(--bz-space-4);
}

:deep(.bonzai-game-hud__status strong) {
  font-family: "Fira Sans Condensed", sans-serif;
  font-size: 18px;
  font-style: italic;
  font-weight: 900;
}

:deep(.bonzai-game-hud__status span) {
  color: var(--bz-fg-mid);
  font-size: 12px;
}

:deep(.bonzai-game-hud__metrics) {
  display: flex;
  gap: var(--bz-space-4);
  padding: var(--bz-space-3) var(--bz-space-4);
  color: var(--bz-fg-mid);
  font-size: 11px;
  text-transform: uppercase;
}

:deep(.bonzai-game-hud__metrics b) {
  margin-left: var(--bz-space-1);
  color: var(--bz-fg);
  font-family: var(--bz-font-metric);
  font-size: 18px;
}

:deep(.bonzai-game-hud__sound) {
  pointer-events: auto;
  align-self: center;
  padding: var(--bz-space-1) var(--bz-space-2);
  border: 1px solid var(--bz-border-strong);
  border-radius: 4px;
  background: transparent;
  color: var(--bz-fg-mid);
  font: inherit;
  text-transform: uppercase;
  cursor: pointer;
}

:deep(.bonzai-game-hud__sound:hover),
:deep(.bonzai-game-hud__sound:focus-visible) {
  color: var(--bz-fg);
  border-color: var(--bz-fg-mid);
}

:deep(.bonzai-game-hud__sound[aria-pressed="false"]) {
  text-decoration: line-through;
}

:deep(.bonzai-game-hud__message) {
  position: absolute;
  top: 64px;
  left: 50%;
  max-width: min(520px, 80%);
  padding: var(--bz-space-3) var(--bz-space-5);
  transform: translateX(-50%);
  color: var(--bz-fg);
  font-size: 14px;
  text-align: center;
}

:deep(.bonzai-game-hud[data-phase="won"] .bonzai-game-hud__message) {
  border-color: var(--bz-emerald-500);
}

:deep(.bonzai-game-hud[data-phase="lost"] .bonzai-game-hud__message) {
  border-color: var(--bz-danger);
}

.material-symbols-outlined {
  font-variation-settings:
    "FILL" 0,
    "wght" 100,
    "GRAD" -25,
    "opsz" 48;
  border-radius: 100%;
  vertical-align: middle;
}
.three-container {
  position: relative;
  width: 100%;
  min-width: 0;
  overflow: hidden;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  background: linear-gradient(135deg, #080810 0%, #101020 50%, #0a1428 100%);
  cursor: grab;
}
.three-container:active {
  cursor: grabbing;
}
.three-container canvas {
  display: block;
  max-width: 100%;
  max-height: 100%;
  width: 100% !important;
  height: 100% !important;
}
.loading-overlay {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  background: rgba(5, 5, 10, 0.95);
  z-index: 100;
}
.loading-overlay p {
  margin-top: 20px;
  color: var(--bz-fg);
  font-size: 18px;
  letter-spacing: 0.1em;
  text-transform: uppercase;
}
.perf-stats {
  position: absolute;
  bottom: 20px;
  left: 20px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.stat-notification {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 0.75em 1.25em;
  margin: 0 !important;
  border: 1px solid var(--bz-border);
  background: var(--bz-panel);
  color: var(--bz-fg);
  font-size: 14px;
  border-radius: 8px;
}
.stat-notification .material-symbols-outlined {
  font-size: 20px;
}
/* The renderer's name; why the scene is on it is in its tooltip. */
.stat-renderer {
  cursor: help;
}
.controls-hint {
  position: absolute;
  bottom: 20px;
  right: 20px;
  max-width: calc(100% - 40px);
  box-sizing: border-box;
  background: var(--bz-scrim-deep);
  padding: 10px 16px;
  border-radius: 4px;
  border: 1px solid rgba(255, 255, 255, 0.1);
}
.controls-hint span {
  color: rgba(255, 255, 255, 0.6);
  font-family: "Fira Sans", sans-serif;
  font-size: 12px;
  letter-spacing: 0.02em;
}
</style>

<style>
.viewer-fullscreen {position:absolute;top:16px;right:16px;z-index:5;display:flex;align-items:center;justify-content:center;width:36px;height:36px;padding:0;background:var(--bz-panel);border:1px solid var(--bz-border-strong);border-radius:var(--bz-r-sm);color:var(--bz-fg);cursor:pointer;}
.viewer-fullscreen:hover,.viewer-fullscreen[aria-pressed=true] {background:var(--bz-raised);}
.viewer-fullscreen:focus-visible {outline:1px solid var(--bz-accent);outline-offset:1px;}
.viewer-fullscreen .material-symbols-outlined {font-size:20px;}
.three-container:fullscreen {width:100vw;height:100vh;background:#000;}
.three-container:has(.viewer-fullscreen) .bonzai-game-hud {right:calc(var(--bz-space-4) + 48px);}
.level-navigation {position:absolute;top:16px;left:16px;right:64px;z-index:5;display:flex;flex-wrap:wrap;gap:8px;pointer-events:none;color:var(--bz-fg);font-family:var(--bz-font-body);}
.level-navigation__modes,.level-navigation > label {display:flex;align-items:center;gap:4px;padding:4px;background:var(--bz-panel);border:1px solid var(--bz-border-strong);border-radius:var(--bz-r);pointer-events:auto;}
.level-navigation button {display:flex;align-items:center;gap:6px;padding:8px 10px;background:transparent;border:1px solid transparent;border-radius:var(--bz-r-sm);color:var(--bz-fg);font:inherit;font-size:13px;cursor:pointer;}
.level-navigation button[aria-pressed=true] {background:var(--bz-accent-soft);border-color:var(--bz-accent);}
.level-navigation button:hover {background:var(--bz-raised);}
.level-navigation button .material-symbols-outlined {font-size:18px;}
.level-navigation > label {padding:6px 12px;gap:10px;font-size:12px;}
.level-navigation input {width:90px;accent-color:var(--bz-accent);}
.level-navigation > label span {min-width:42px;font-variant-numeric:tabular-nums;}
/* The centre of the view while the mouse is held for looking around. */
.level-reticle {position:absolute;top:50%;left:50%;z-index:4;width:6px;height:6px;margin:-3px 0 0 -3px;border-radius:50%;background:rgba(255,255,255,.92);box-shadow:0 0 0 1.5px rgba(0,0,0,.55);pointer-events:none;}
.three-container canvas:focus-visible {outline:1px solid var(--bz-accent);outline-offset:-1px;}
/* Where the picture is narrow the hint takes its whole width: the frame rate, the object count and the renderer stand in a row above it. The row is only as wide as what it holds, so that a drag beside it still turns the scene. */
@media(max-width:1100px){.three-container.is-level .perf-stats{bottom:90px;flex-direction:row;flex-wrap:wrap;left:12px;max-width:calc(100% - 24px);gap:6px;}.three-container.is-level .stat-notification{font-size:12px;padding:8px;}}
@media(max-width:600px){.three-container .controls-hint {left:12px;right:12px;bottom:12px;max-width:calc(100% - 24px);white-space:normal;font-size:11px;}.three-container:not(.is-level) .perf-stats{bottom:64px;flex-direction:row;flex-wrap:wrap;left:12px;max-width:calc(100% - 24px);gap:6px;}.three-container:not(.is-level) .stat-notification{font-size:12px;padding:8px;}.level-navigation{top:12px;left:12px;right:56px;}.viewer-fullscreen{top:12px;right:12px;}.three-container .bonzai-game-hud{flex-wrap:wrap;gap:8px;top:12px;left:12px;right:56px;}}
</style>
