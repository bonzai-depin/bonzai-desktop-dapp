/**
 * RainLines: rain and snow as one field of instanced quads, after Bruno Simon's line rain.
 *
 * Each quad is one drop. Its place is worked out in the vertex shader: the field repeats around the camera, so the
 * rain follows whoever walks through it with no respawning, and it turns from rain (long fast streaks) into snow
 * (slow round flakes that drift) by one number.
 *
 * What makes it read as rain and not as scratches on the picture:
 *   - a drop stops where it lands. `settle` tells each one the height of the highest thing under it (the survey of
 *     the scene from above, gen3d/wetness.js), so nothing falls through a roof, into a room or under the ground;
 *   - a streak is never thinner than a pixel and a half. Thinner than that it flickers from frame to frame; it is
 *     drawn at that width and fainter instead;
 *   - a streak is the blur of a falling drop: soft across, thinning to nothing at both ends, and no two alike in
 *     weight, length and speed;
 *   - it takes the light of the place (`light`): rain at night is not white;
 *   - where a drop lands it throws up a small crown and leaves a ring (`RainSplashes`, below), on the surface it
 *     landed on, which is the same height the streak stopped at.
 *
 * The node renderer draws the same from `rainNodes` and `splashNodes` (gen3d/viewerNodes.js): every change here is
 * made there too.
 *
 * See /src/skills/threejs/recipes/rain.md (Technique A) and /src/skills/threejs/recipes/_AUTHORS.md for citations.
 *
 * Usage:
 *   const rain = new RainLines({ count: 9000, tileSize: 40 });
 *   scene.add(rain.mesh, rain.splashes.mesh);
 *   rain.land((x, z) => heightOfTheHighestThingThere, floorY);
 *   // each frame:
 *   rain.update(dt, time, camera, weather, { height: canvasHeightInPixels, light: colour });
 */
import * as THREE from "three";

// Where a drop goes when it is not drawn: outside the picture.
const NOWHERE = -1e5;
// A splash lasts this long (seconds), and stands this far off the surface so that it is not cut by it.
export const SPLASH_SECONDS = .24, SPLASH_LIFT = .012;
// How far the field reaches down from the camera's height, as a share of its width, and how fast a drop goes through
// it: together with the weather they give the fall speed, about 9 m/s for rain.
export const FALL_SHARE = .6, FALL_RATE = .3;

/** Where the field puts a value that repeats every `tile` around `centre`: what the shaders do, for `settle`. */
export const wrapAround = (value, centre, tile) => { const shifted = value - centre + tile / 2; return shifted - tile * Math.floor(shifted / tile) - tile / 2 + centre; };

/**
 * When a drop that lands at `ground` does so, as a share of its fall (0 at the top of the field, 1 at its foot) for
 * a camera at height `eye`. Under 0 it never comes into the field (a ceiling above it); over 1 it leaves the field
 * before it lands.
 */
export const landingShare = (ground, eye, tile) => (eye + tile * FALL_SHARE / 2 - ground) / (tile * FALL_SHARE);

const SHARED = /* glsl */ `
  attribute float aSeed;
  attribute float aRandom;
  attribute float aGround;
  attribute vec3  aBasePos;

  uniform float uTime;
  uniform vec3  uCameraPos;
  uniform float uTileSize;
  uniform float uLineSpeed;
  uniform float uVisibleRatio;
  uniform float uSnowRatio;
  uniform vec3  uWindVec;
  uniform float uIncline;

  // The field repeats around the camera, so it is never walked out of.
  float around(float value, float centre) { return mod(value - centre + uTileSize * 0.5, uTileSize) - uTileSize * 0.5 + centre; }
  // No two drops weigh the same: a heavy one falls faster, draws a longer streak and makes a bigger splash.
  float weight() { return fract(aRandom * 7.31); }
  float fallRate() { return uLineSpeed * ${FALL_RATE} * mix(0.8, 1.25, weight()); }
`;

export class RainLines {
  constructor({
    count     = 9000,
    tileSize  = 40,
    maxLength = 0.42,
    minLength = 0.035,
    maxSpeed  = 1.2,
    minSpeed  = 0.1,
    thickness = 0.0026,
    color     = 0xdbebff,
  } = {}) {
    this.count    = count;
    this.tileSize = tileSize;
    this.maxLength = maxLength;
    this.minLength = minLength;
    this.maxSpeed  = maxSpeed;
    this.minSpeed  = minSpeed;
    this.heightAt = null;
    this.floor = null;
    this._settled = null;

    // One quad: x across (-0.5..0.5), y along (0 at the head of the drop, 1 at its tail).
    const geom = new THREE.InstancedBufferGeometry();
    geom.setAttribute("position", new THREE.BufferAttribute(new Float32Array([-0.5, 0, 0, 0.5, 0, 0, -0.5, 1, 0, 0.5, 1, 0]), 3));
    geom.setIndex(new THREE.BufferAttribute(new Uint16Array([0, 1, 2, 1, 3, 2]), 1));

    // Per drop: where it stands in the field, two random numbers, and the height it lands at.
    const seeds = new Float32Array(count), randoms = new Float32Array(count), basePos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      seeds[i]   = Math.random();
      randoms[i] = Math.random();
      basePos[i * 3]     = (Math.random() - 0.5) * tileSize;
      basePos[i * 3 + 2] = (Math.random() - 0.5) * tileSize;
    }
    this.seeds = new THREE.InstancedBufferAttribute(seeds, 1);
    this.randoms = new THREE.InstancedBufferAttribute(randoms, 1);
    this.basePos = new THREE.InstancedBufferAttribute(basePos, 3);
    this.ground = new THREE.InstancedBufferAttribute(new Float32Array(count).fill(NOWHERE), 1);
    this.ground.setUsage(THREE.DynamicDrawUsage);
    geom.setAttribute("aSeed",    this.seeds);
    geom.setAttribute("aRandom",  this.randoms);
    geom.setAttribute("aBasePos", this.basePos);
    geom.setAttribute("aGround",  this.ground);
    geom.instanceCount = count;

    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uTime:          { value: 0 },
        uCameraPos:     { value: new THREE.Vector3() },
        uTileSize:      { value: tileSize },
        uLineLength:    { value: maxLength },
        uLineThickness: { value: thickness },
        uMotionBlur:    { value: 0.6 },
        uLineSpeed:     { value: maxSpeed },
        uVisibleRatio:  { value: 0 },   // (rain + snow) squared: how many of the drops fall
        uColor:         { value: new THREE.Color(color) },
        uOpacity:       { value: 0.5 },
        uSnowRatio:     { value: 0 },   // 0 = rain, 1 = snow
        uWindVec:       { value: new THREE.Vector3(0.2, 0, 0.15) },
        uIncline:       { value: 0.25 },
        // The size of one pixel on a thing a metre away.
        uPixel:         { value: 0.001 },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        ${SHARED}
        uniform float uLineLength;
        uniform float uLineThickness;
        uniform float uMotionBlur;
        uniform float uPixel;

        varying vec2 vAt;
        varying float vFade;

        void main() {
          vAt = vec2(position.x * 2.0, position.y);
          vFade = 0.0;
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          // How hard it rains is how many of the drops fall.
          if (fract(aSeed * 99.17) > uVisibleRatio) return;

          float heavy = weight();
          float span = uTileSize * ${FALL_SHARE};
          float top = uCameraPos.y + span * 0.5;
          float t = fract(uTime * fallRate() + aSeed);
          float head = top - t * span;
          // It has landed: nothing falls through a roof or under the ground.
          if (head < aGround) return;

          // The streak is the blur of the drop over the time the eye holds it.
          float streak = mix(uLineLength * clamp(0.8 + uLineSpeed * 0.3 * uMotionBlur, 0.8, 2.0) * mix(0.55, 1.15, heavy), uLineLength, uSnowRatio);
          vec3 p = vec3(around(aBasePos.x, uCameraPos.x), head + position.y * streak, around(aBasePos.z, uCameraPos.z));
          // Wind carries it sideways as it falls, and a flake wanders on its way down.
          vec2 lean = uWindVec.xz * uIncline;
          p.xz += lean * (top - p.y);
          p.xz += uSnowRatio * 0.3 * vec2(sin(uTime * (0.6 + aRandom) + aSeed * 40.0), cos(uTime * (0.5 + aRandom * 0.7) + aSeed * 23.0));
          p.x += (aRandom - 0.5) * 0.04;
          p.z += (fract(aRandom * 17.3) - 0.5) * 0.04;

          // Turned to face the camera about its own line. Never thinner than a pixel and a half: thinner is flicker,
          // so it is drawn that wide and fainter.
          float away = distance(uCameraPos, p);
          float wide = mix(uLineThickness * mix(0.7, 1.4, heavy), streak, uSnowRatio);
          float drawn = max(wide, 1.5 * uPixel * away);
          vec3 along = normalize(vec3(-lean.x, 1.0, -lean.y));
          p += normalize(cross(along, normalize(uCameraPos - p))) * position.x * drawn;

          // It comes out of nothing at the top of its fall, is not drawn against the lens, and thins out with
          // distance before the field ends.
          float beside = distance(uCameraPos.xz, p.xz);
          vFade = smoothstep(0.0, 0.08, t) * smoothstep(0.8, 3.5, away) * (1.0 - smoothstep(uTileSize * 0.34, uTileSize * 0.5, beside))
            * pow(wide / drawn, 0.6) * mix(0.55, 1.0, fract(aRandom * 3.7));
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform float uOpacity;
        uniform float uSnowRatio;
        varying vec2 vAt;
        varying float vFade;
        void main() {
          // Soft across; along, full through the middle and thinning to nothing at both ends, the head the heavier.
          float streak = (1.0 - vAt.x * vAt.x) * smoothstep(0.0, 0.18, vAt.y) * (1.0 - smoothstep(0.45, 1.0, vAt.y));
          // A flake is round.
          float flake = 1.0 - smoothstep(0.3, 1.0, length(vec2(vAt.x, vAt.y * 2.0 - 1.0)));
          gl_FragColor = vec4(uColor, mix(streak, flake, uSnowRatio) * vFade * uOpacity);
        }
      `,
    });

    this.material = mat;
    this.mesh = new THREE.Mesh(geom, mat);
    this.mesh.name = "rain";
    this.mesh.frustumCulled = false;    // the field follows the camera by itself
    this.mesh.visible = false;
    this.mesh.userData.excludeFromBBox = true;
    // Rain is not part of the picture a level is lit and mirrored by: that is taken of the place, not of the weather.
    this.mesh.userData.probeHidden = true;
    this.splashes = new RainSplashes(this);
  }

  /**
   * Says where the rain lands: `heightAt(x, z)` gives the height of the highest thing there, or null where nothing
   * was seen, and `floor` the height it lands at there (null: nowhere, the drop falls out of sight).
   */
  land(heightAt, floor = null) {
    this.heightAt = heightAt || null;
    this.floor = Number.isFinite(floor) ? floor : null;
    this._settled = null;
  }

  /**
   * Tells every drop the height it lands at, for where the field stands now. The shaders stop the streak there and
   * put its splash there. Returns how many drops land on something.
   */
  settle(camera) {
    const ground = this.ground.array, drops = this.mesh.geometry.instanceCount, nowhere = this.floor ?? NOWHERE;
    if (!this.heightAt) {
      // Nothing to land on but the floor: said once, not every frame.
      const key = `${nowhere}:${drops}`;
      if (this._settled === key) return this.floor === null ? 0 : drops;
      ground.fill(nowhere, 0, drops);
      this._settled = key; this.ground.needsUpdate = true;
      return this.floor === null ? 0 : drops;
    }
    this._settled = null;
    const base = this.basePos.array, tile = this.tileSize, u = this.material.uniforms, eye = camera.position;
    const top = eye.y + tile * FALL_SHARE / 2, leanX = u.uWindVec.value.x * u.uIncline.value, leanZ = u.uWindVec.value.z * u.uIncline.value;
    let landed = 0;
    for (let i = 0; i < drops; i++) {
      const x = wrapAround(base[i * 3], eye.x, tile), z = wrapAround(base[i * 3 + 2], eye.z, tile);
      // Wind carries a drop sideways as it falls, so where it lands depends on how far it fell: two rounds settle it.
      let y = this.heightAt(x, z) ?? nowhere;
      if (leanX || leanZ) { const fell = top - Math.max(y, top - tile * FALL_SHARE); y = this.heightAt(x + leanX * fell, z + leanZ * fell) ?? nowhere; }
      if (y > NOWHERE) landed++;
      ground[i] = y;
    }
    this.ground.needsUpdate = true;
    return landed;
  }

  /**
   * Call each frame with the weather. `view.height` is the height of the picture in pixels, `view.light` the colour
   * the rain is lit by (the sky's, dimmed at night).
   */
  update(dt, time, camera, weather, view = {}) {
    const u = this.material.uniforms;
    const rain = weather?.rain ?? 0;
    const snow = weather?.snow ?? 0;
    const total = rain + snow;
    // How many drops fall grows as the square of how hard it rains or snows.
    const falling = Math.min(1, total * total);
    u.uVisibleRatio.value = falling;
    this.mesh.visible = falling > .0005;
    this.splashes.mesh.visible = this.mesh.visible && this.splashes.shown && rain > .02;
    if (!this.mesh.visible) return;

    u.uTime.value = time;
    u.uCameraPos.value.copy(camera.position);
    const snowRatio = total > 0.001 ? snow / total : 0;
    u.uSnowRatio.value = snowRatio;
    u.uLineLength.value = this.maxLength * (1 - snowRatio) + this.minLength * snowRatio;
    u.uLineSpeed.value  = this.maxSpeed  * (1 - snowRatio) + this.minSpeed  * snowRatio;
    u.uIncline.value = Math.min(0.6, (weather?.windStrength ?? 0.2) * 0.15);
    u.uWindVec.value.set(0.2, 0, 0.15).multiplyScalar(weather?.windStrength ?? 0.2);
    if (view.height > 0) u.uPixel.value = 2 * Math.tan((camera.fov ?? 50) * Math.PI / 360) / (view.height * (camera.zoom || 1));
    if (view.light) u.uColor.value.copy(view.light);
    this.settle(camera);
    this.splashes.update(rain * (1 - snowRatio));
  }

  /** Fewer drops and a shorter blur on a slower machine; the lowest tier draws no splashes. */
  setQuality(level) {
    const tiers = {
      low:    { fraction: 0.25, motionBlur: 0.3, splashes: 0 },
      medium: { fraction: 0.5,  motionBlur: 0.5, splashes: 0.5 },
      high:   { fraction: 1.0,  motionBlur: 0.6, splashes: 1 },
      ultra:  { fraction: 1.0,  motionBlur: 0.8, splashes: 1 },
    };
    const t = tiers[level] || tiers.high;
    this.mesh.geometry.instanceCount = Math.floor(this.count * t.fraction);
    this.material.uniforms.uMotionBlur.value = t.motionBlur;
    this.splashes.mesh.geometry.instanceCount = Math.floor(this.count * t.fraction * t.splashes);
    this.splashes.shown = t.splashes > 0;
    this._settled = null;
  }

  dispose() {
    this.splashes.dispose();
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}

/**
 * What a drop does where it lands: a ring that spreads on the surface and a small crown thrown up from it, for a
 * quarter of a second. It is drawn from the drops of a `RainLines` (the same instances and the same arithmetic), so a
 * splash is where and when its streak ends, with nothing respawned and nothing worked out per frame.
 */
export class RainSplashes {
  constructor(rain) {
    this.rain = rain;
    this.shown = true;
    const geom = new THREE.InstancedBufferGeometry();
    // Two quads: the ring lying on the surface (z = 0; x and y across it) and the crown standing on it, facing the
    // camera (z = 1; x across, y up from the surface).
    geom.setAttribute("position", new THREE.BufferAttribute(new Float32Array([
      -1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0,
      -1, 0, 1, 1, 0, 1, -1, 1, 1, 1, 1, 1,
    ]), 3));
    geom.setIndex(new THREE.BufferAttribute(new Uint16Array([0, 2, 1, 1, 2, 3, 4, 5, 6, 5, 7, 6]), 1));
    geom.setAttribute("aSeed",    rain.seeds);
    geom.setAttribute("aRandom",  rain.randoms);
    geom.setAttribute("aBasePos", rain.basePos);
    geom.setAttribute("aGround",  rain.ground);
    geom.instanceCount = rain.count;
    const from = rain.material.uniforms;
    this.material = new THREE.ShaderMaterial({
      // The rain's own uniforms, by reference: one clock, one camera, one wind.
      uniforms: {
        uTime: from.uTime, uCameraPos: from.uCameraPos, uTileSize: from.uTileSize, uLineSpeed: from.uLineSpeed, uVisibleRatio: from.uVisibleRatio,
        uSnowRatio: from.uSnowRatio, uWindVec: from.uWindVec, uIncline: from.uIncline, uColor: from.uColor,
        uOpacity: { value: 0 },
        uLife:    { value: SPLASH_SECONDS },
        uLift:    { value: SPLASH_LIFT },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        ${SHARED}
        uniform float uLife;
        uniform float uLift;

        varying vec3 vAt;
        varying float vAge;

        void main() {
          vAt = position;
          vAge = 0.0;
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          if (fract(aSeed * 99.17) > uVisibleRatio) return;

          float heavy = weight();
          float span = uTileSize * ${FALL_SHARE};
          float top = uCameraPos.y + span * 0.5;
          float rate = fallRate();
          float t = fract(uTime * rate + aSeed);
          // When its drop lands, as a share of the fall. Under a ceiling above the field, or too far below it, the
          // drop never lands in sight.
          float lands = (top - aGround) / span;
          if (lands <= 0.02 || lands >= 1.0) return;
          // How old the splash is, of its life.
          float age = (t - lands) / (rate * uLife);
          if (age <= 0.0 || age >= 1.0) return;
          vAge = age;

          vec3 p = vec3(around(aBasePos.x, uCameraPos.x), aGround + uLift, around(aBasePos.z, uCameraPos.z));
          p.xz += uWindVec.xz * uIncline * (top - aGround);
          p.x += (aRandom - 0.5) * 0.04;
          p.z += (fract(aRandom * 17.3) - 0.5) * 0.04;
          float size = mix(0.7, 1.3, heavy);
          if (position.z < 0.5) {
            // The ring spreads fast at first and then slows.
            p.xz += position.xy * mix(0.01, 0.055, sqrt(age)) * size;
          } else {
            // The crown is thrown up, widens and falls back.
            vec3 across = normalize(cross(vec3(0.0, 1.0, 0.0), normalize(uCameraPos - p)));
            p += across * position.x * mix(0.014, 0.034, age) * size;
            p.y += position.y * 0.05 * size;
          }
          // Not drawn against the lens, and gone before the field ends.
          vAge *= step(0.6, distance(uCameraPos, p));
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform float uOpacity;
        varying vec3 vAt;
        varying float vAge;
        void main() {
          float gone = 1.0 - vAge;
          // The ring: a thin edge that fades as it spreads.
          float d = length(vAt.xy);
          float ring = smoothstep(0.6, 0.84, d) * (1.0 - smoothstep(0.88, 1.0, d)) * gone * gone * 0.45;
          // The crown: spray thrown up and falling back, soft all round. Nothing in it is drawn as a line: at the
          // size it is seen, a line reads as a sign painted on the ground.
          float rise = sin(vAge * 3.14159);
          vec2 from = vec2(vAt.x, (vAt.y - rise * 0.5) * 1.5);
          float crown = exp(-dot(from, from) * 5.0) * (1.0 - smoothstep(0.75, 1.0, abs(vAt.x))) * smoothstep(0.0, 0.1, vAt.y) * gone * 0.8;
          gl_FragColor = vec4(uColor, mix(ring, crown, step(0.5, vAt.z)) * step(0.0001, vAge) * uOpacity);
        }
      `,
    });
    this.mesh = new THREE.Mesh(geom, this.material);
    this.mesh.name = "rain_splashes";
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.userData.excludeFromBBox = true;
    this.mesh.userData.probeHidden = true;
  }

  /** How hard it rains is how bright the splashes are: a drizzle leaves hardly a mark. */
  update(rain) { this.material.uniforms.uOpacity.value = Math.min(.5, .2 + .32 * rain); }

  dispose() {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
