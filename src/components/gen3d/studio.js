// The studio a generated object is shown in. An object judged on a flat grey
// card under one soft light looks like a preview, however well it is built:
// nothing separates it from the backdrop, metal has nothing to mirror and the
// floor it stands on ends in a visible disc. A product shot is lit to describe
// form. A bright key from the front, a weak fill on the camera side, and two
// lights from behind that draw the outline; softboxes with dark gaps between
// them, so polished surfaces show bands instead of an even grey; a backdrop
// that is brightest behind the subject; and a floor without an edge that
// carries the shadow and a soft mirror image of whatever stands on it.
//
// The lights stay white. The studio describes what was authored and must not
// tint it. Nothing here is part of the object: saving and export never see it.

import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { Fn, cameraPosition, dot, float, length, max, mix, normalize, positionLocal, positionWorld, reflector, smoothstep, vec2, vec3, vec4 } from 'three/tsl';

/** Strength of each light of the viewer's rig while an object is in the studio. */
export const STUDIO_LIGHTS = Object.freeze({ ambient: .04, hemi: .12, main: 2.85, fill: .5, fill2: 1.5, rim: 2.3, bounce: .06 });

/** How strongly the softboxes light the object, the exposure it is shown at, and the brightness that exposure suits. */
export const STUDIO_LOOK = Object.freeze({ environment: 1.05, exposure: 1.2, middle: .16 });

/** Where each light stands, in bounding radii from the object's centre. Positive x and z face the camera. */
export const STUDIO_PLACEMENT = Object.freeze({
  main: [-1.4, 2.2, 1.55], fill: [2, 1.1, 1.8], fill2: [2.3, 1.15, -1.7], rim: [-.5, 1.5, -2.5],
});

/** The room the softboxes hang in: dim, so the gaps between them stay dark. */
export const STUDIO_ROOM = Object.freeze({ top: 0x6d727b, bottom: 0x2b2f36 });

/**
 * Softboxes of the studio's environment: position, width and height, and
 * brightness. Each one faces the object. A large key, a dim fill, two tall
 * strips behind for the outline and a top light.
 */
export const STUDIO_PANELS = Object.freeze([
  { at: [-2.6, 2.4, 1.9], size: [2.6, 3], strength: 6.5 },
  { at: [3, 1.2, 1.6], size: [2.2, 2.6], strength: 1.4 },
  { at: [2.5, 1.7, -2.4], size: [.7, 3.4], strength: 9 },
  { at: [-2.9, 1.5, -1.9], size: [.6, 3.2], strength: 6 },
  { at: [.2, 3.6, -.4], size: [2.6, 1.6], strength: 3.2 },
]);

/**
 * Mean brightness of what a metering frame shows of the object: `pixels` is
 * RGBA in linear light, and only covered pixels count. Returns 0 for an empty frame.
 */
export function meterLuminance(pixels) {
  let sum = 0, count = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 3] < 128) continue;
    sum += (pixels[i] * .2126 + pixels[i + 1] * .7152 + pixels[i + 2] * .0722) / 255; count++;
  }
  return count ? sum / count : 0;
}

/**
 * Exposure for an object that meters at `luminance`. It goes part of the way
 * towards a middle value and no further: a dark object is opened up and a pale
 * one held back, but ebony still ends up darker than ivory.
 */
export function studioExposure(luminance) {
  if (!(luminance > 0)) return STUDIO_LOOK.exposure;
  return STUDIO_LOOK.exposure * Math.min(1.25, Math.max(.75, Math.pow(STUDIO_LOOK.middle / luminance, .5)));
}

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const grain = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };

/**
 * The backdrop: a pool of light behind and below the subject that falls away
 * to near black at the corners. It fills the view whatever the camera does,
 * like the paper sweep of a photo studio. A little grain keeps the falloff
 * from banding.
 */
export function studioBackdrop(size = 256) {
  const data = new Uint8Array(size * size * 4), inner = [104, 112, 130], outer = [17, 19, 24];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = (x + .5) / size - .5, v = (y + .5) / size - .5;
    const fall = smooth(.02, .8, Math.hypot(u * 1.05, v * 1.35)), i = (y * size + x) * 4, dither = grain(x, y) * 2 - 1;
    for (let c = 0; c < 3; c++) data[i + c] = Math.round(Math.min(255, Math.max(0, inner[c] + (outer[c] - inner[c]) * fall + dither)));
    data[i + 3] = 255;
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

/** The floor reaches this far from the object's centre, and is whole up to `solid` of that. */
export function stageReach(metrics) {
  const reach = Math.min(18, Math.max(4, (metrics?.maxDim || 1.5) * 3.4));
  return { reach, solid: reach * .34 };
}

const FLOOR = { color: 0x1b1e24, room: .3 };

/**
 * Keeps the stage as it is when the exposure moves for the object: `gain` is
 * the metered exposure over the usual one, and the floor is dimmed by as much.
 * The backdrop is held the same way by the caller, through the scene.
 */
export function steadyStage(group, gain = 1) {
  const floor = group?.getObjectByName('BonzAI_LookdevFloor');
  if (!floor || !(gain > 0)) return;
  floor.material.color.setHex(FLOOR.color).multiplyScalar(1 / gain);
  floor.material.envMapIntensity = FLOOR.room / gain;
}

const MIRROR = {
  name: 'StudioFloorMirror',
  uniforms: {
    color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null },
    uMirror: { value: new THREE.Vector4(.16, 3, .009, 1) }, // strength, blur level, blur spread, reach
  },
  vertexShader: `
uniform mat4 textureMatrix;
varying vec4 vMirrorUv;
varying vec3 vMirrorAt;
varying vec3 vMirrorWorld;
void main() {
  vMirrorUv = textureMatrix * vec4( position, 1.0 );
  vMirrorAt = position;
  vec4 world = modelMatrix * vec4( position, 1.0 );
  vMirrorWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}`,
  fragmentShader: `
uniform sampler2D tDiffuse;
uniform vec4 uMirror;
varying vec4 vMirrorUv;
varying vec3 vMirrorAt;
varying vec3 vMirrorWorld;
void main() {
  vec2 uv = vMirrorUv.xy / vMirrorUv.w;
  // A satin floor: the image is softened, never a hard mirror.
  vec3 image = vec3( 0.0 );
  for ( int i = 0; i < 9; i ++ ) {
    float turn = float( i ) * 2.39996, far = sqrt( ( float( i ) + 0.5 ) / 9.0 );
    image += textureLod( tDiffuse, uv + vec2( cos( turn ), sin( turn ) ) * far * uMirror.z, uMirror.y ).rgb;
  }
  image /= 9.0;
  // Floors mirror more at a glancing angle, and the image dies away from the subject.
  float glance = 1.0 - max( dot( normalize( cameraPosition - vMirrorWorld ), vec3( 0.0, 1.0, 0.0 ) ), 0.0 );
  float away = 1.0 - smoothstep( 0.2, 1.0, length( vMirrorAt.xy ) / uMirror.w );
  gl_FragColor = vec4( image * uMirror.x * mix( 0.45, 1.0, glance * glance ) * away, 1.0 );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
};

// The mirror image for the node renderer: the same satin reflection of the subject alone, from the same four numbers.
function nodeMirror(reach) {
  const [strength, blur, spread] = MIRROR.uniforms.uMirror.value.toArray(), seen = reflector({ generateMipmaps: true, bounces: false });
  const image = new THREE.Mesh(new THREE.CircleGeometry(reach, 64), new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  image.name = 'BonzAI_FloorMirror';
  image.rotation.x = -Math.PI / 2; image.position.y = .004;
  image.renderOrder = 2;
  // The reflector mirrors about the plane its target lies in, which is the mesh's own.
  image.add(seen.target);
  image.material.colorNode = Fn(() => {
    // A satin floor: the image is softened, never a hard mirror.
    const sum = vec3(0).toVar();
    for (let i = 0; i < 9; i++) {
      const turn = i * 2.39996, far = Math.sqrt((i + .5) / 9);
      sum.addAssign(seen.sample(seen.uvNode.add(vec2(Math.cos(turn), Math.sin(turn)).mul(far * spread))).level(blur).rgb);
    }
    // Floors mirror more at a glancing angle, and the image dies away from the subject.
    const glance = float(1).sub(max(dot(normalize(cameraPosition.sub(positionWorld)), vec3(0, 1, 0)), 0));
    const away = smoothstep(.2, 1, length(positionLocal.xy).div(reach)).oneMinus();
    return vec4(sum.div(9).mul(strength).mul(mix(.45, 1, glance.mul(glance))).mul(away), 1);
  })();
  // Only the subject is mirrored: the backdrop is left out and leaves the floor its own colour.
  const base = seen.reflector, draw = base.updateBefore.bind(base), clear = new THREE.Color();
  base.updateBefore = frame => {
    const { scene, renderer } = frame, background = scene.background, alpha = renderer.getClearAlpha();
    renderer.getClearColor(clear);
    scene.background = null; renderer.setClearColor(0x000000, 0);
    try { return draw(frame); } finally { scene.background = background; renderer.setClearColor(clear, alpha); }
  };
  // Not in userData, which has to stay plain data.
  Object.defineProperty(image, 'release', { value: () => base.dispose() });
  return image;
}

/**
 * The stage under an object: a floor with no edge, a contact shadow and, when
 * `mirror` is set, a soft mirror image. `metrics` is the object's bounds
 * ({ maxDim, size, center }); `shadow` an optional soft blob texture.
 * `group.studioOnly` lists what belongs to the studio alone, so the
 * viewer can leave it out of an outdoor presentation.
 */
export function studioStage(metrics, { mirror = false, shadow = null, resolution = 1024, nodes = false } = {}) {
  const { reach, solid } = stageReach(metrics), group = new THREE.Group();
  group.name = 'BonzAI_PresentationStage';
  group.userData.excludeFromBBox = true;

  // Rings of vertices carry the fade, so the floor dissolves into the backdrop instead of ending.
  const geometry = new THREE.RingGeometry(0, reach, 96, 14), at = geometry.attributes.position, fade = new Float32Array(at.count * 4);
  for (let i = 0; i < at.count; i++) fade.set([1, 1, 1, 1 - smooth(solid, reach, Math.hypot(at.getX(i), at.getY(i)))], i * 4);
  geometry.setAttribute('color', new THREE.BufferAttribute(fade, 4));
  const floor = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: FLOOR.color, roughness: .92, metalness: 0, envMapIntensity: FLOOR.room, transparent: true, vertexColors: true }));
  floor.name = 'BonzAI_LookdevFloor';
  floor.rotation.x = -Math.PI / 2; floor.position.y = -.012;
  floor.receiveShadow = true;

  const size = metrics?.size, wide = Math.max(.3, size?.x ?? 1), deep = Math.max(.3, size?.z ?? 1);
  const contact = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: shadow, color: shadow ? 0xffffff : 0x000000, transparent: true, opacity: shadow ? .62 : 0, depthWrite: false }));
  contact.name = 'BonzAI_ContactShadow';
  contact.rotation.x = -Math.PI / 2; contact.position.set(metrics?.center?.x ?? 0, .002, metrics?.center?.z ?? 0);
  contact.scale.set(wide * 1.7, deep * 1.7, 1);
  contact.renderOrder = 1;

  const studioOnly = [floor];
  if (mirror && nodes) {
    const image = nodeMirror(reach * .7);
    studioOnly.push(image);
    group.add(image);
  } else if (mirror) {
    const image = new Reflector(new THREE.CircleGeometry(reach * .7, 64), { textureWidth: resolution, textureHeight: resolution, clipBias: .003, multisample: 0, shader: MIRROR });
    image.name = 'BonzAI_FloorMirror';
    image.rotation.x = -Math.PI / 2; image.position.y = .004;
    image.renderOrder = 2;
    Object.assign(image.material, { transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
    image.material.uniforms.uMirror.value.w = reach * .7;
    const target = image.getRenderTarget();
    target.texture.generateMipmaps = true; target.texture.minFilter = THREE.LinearMipmapLinearFilter;
    // Only the subject is mirrored: the backdrop is left out and leaves the floor its own colour.
    const draw = image.onBeforeRender, clear = new THREE.Color();
    image.onBeforeRender = function (renderer, scene, camera) {
      const background = scene.background, alpha = renderer.getClearAlpha();
      renderer.getClearColor(clear);
      scene.background = null; renderer.setClearColor(0x000000, 0);
      try { draw.call(this, renderer, scene, camera); } finally { scene.background = background; renderer.setClearColor(clear, alpha); }
    };
    studioOnly.push(image);
    group.add(image);
  }
  for (const node of [floor, contact]) group.add(node);
  group.traverse(node => { node.userData.excludeFromBBox = true; });
  // Not in userData, which has to stay plain data.
  Object.defineProperty(group, 'studioOnly', { value: studioOnly });
  return group;
}

/** Releases what a stage holds, including the mirror's frame. The shared shadow texture is left to its owner. */
export function disposeStage(group) {
  group?.traverse(node => {
    node.geometry?.dispose?.();
    if (node.isReflector) node.dispose(); else node.material?.dispose?.();
    node.release?.();
  });
}
