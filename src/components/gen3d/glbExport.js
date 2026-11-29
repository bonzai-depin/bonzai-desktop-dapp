import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';

export const GLB_MIME = 'model/gltf-binary';

export function validateGLB(value) {
  const bytes = value instanceof ArrayBuffer ? new Uint8Array(value) : value;
  if (!(bytes instanceof Uint8Array) || bytes.byteLength < 20) throw new Error('GLB export is empty or invalid.');
  const header = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (header.getUint32(0, true) !== 0x46546c67 || header.getUint32(4, true) !== 2 || header.getUint32(8, true) !== bytes.byteLength) {
    throw new Error('GLB export has an invalid glTF 2.0 header.');
  }
  return bytes;
}

/** The longer side a texture keeps inside a model made to travel: the app's own scans are this size. */
export const GLB_TEXTURE_SIZE = 2048;
const MAPS = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap'];

// glTF allows PNG and JPEG. A texture nothing sees through is written as JPEG:
// a level of photographed surfaces is then a tenth of the size and opens everywhere.
function writeOpaqueAsJpeg(root) {
  const marked = [];
  root.traverse(node => {
    for (const material of [].concat(node.material ?? [])) {
      const seeThrough = material.transparent || material.alphaTest > 0 || material.alphaMap;
      for (const slot of MAPS) {
        const texture = material[slot];
        if (!texture?.isTexture || texture.userData?.mimeType || (slot === 'map' && seeThrough)) continue;
        texture.userData = { ...texture.userData, mimeType: 'image/jpeg' };
        marked.push(texture);
      }
    }
  });
  return () => { for (const texture of marked) delete texture.userData.mimeType; };
}

/** What a model holds, read from its own JSON: the facts a token states about its file. */
export function glbFacts(value) {
  const bytes = validateGLB(value), view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const length = view.getUint32(12, true);
  if (view.getUint32(16, true) !== 0x4e4f534a) throw new Error('GLB export has no scene description.');
  const json = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + length)));
  const outside = [...(json.images ?? []), ...(json.buffers ?? [])].filter(item => item.uri && !/^data:/.test(item.uri)).length;
  return { bytes: bytes.byteLength, meshes: json.meshes?.length ?? 0, nodes: json.nodes?.length ?? 0, materials: json.materials?.length ?? 0,
    textures: json.images?.length ?? 0, animations: json.animations?.length ?? 0, extensions: json.extensionsUsed ?? [], selfContained: outside === 0 };
}

// Export only authored geometry, never the viewer's floor, lights or helpers.
// Runtime JavaScript, physics and postprocessing remain in the source and in the playable page.
export async function exportObjectGLB(root, { maxTextureSize = GLB_TEXTURE_SIZE } = {}) {
  if (!root?.isObject3D) throw new Error('Load a 3D asset before exporting.');
  let meshes = 0;
  root.traverse(node => { if (node.isMesh) meshes++; });
  if (!meshes) throw new Error('This asset has no exportable meshes.');
  root.updateMatrixWorld(true);
  const restore = writeOpaqueAsJpeg(root);
  // Dust in the air is an effect that runs as code, not a shape: a model that kept it
  // would show motes frozen where they hung. Plants and animals are shapes, and stay.
  const motes = [];
  root.traverse(node => { if (node.userData?.generatedBy === 'dust' && node.visible) { node.visible = false; motes.push(node); } });
  // What the viewer does not draw is not in the model either. A thing a built piece replaced keeps its place in
  // the graph, because the piece hangs beneath it, and is drawn with a material that is switched off: the exporter
  // would write its sketch out beside the piece. For the length of the export it is a plain node that holds its children.
  const undrawn = [];
  root.traverse(node => {
    const kind = node.isMesh ? 'isMesh' : node.isLine ? 'isLine' : node.isPoints ? 'isPoints' : null, materials = [].concat(node.material ?? []);
    if (kind && materials.length && materials.every(material => material?.visible === false)) { node[kind] = false; undrawn.push([node, kind]); }
  });
  try {
    const result = await new GLTFExporter().parseAsync(root, {
      binary: true, onlyVisible: true, animations: root.animations || [], maxTextureSize,
    });
    return validateGLB(result);
  } finally {
    restore();
    for (const node of motes) node.visible = true;
    for (const [node, kind] of undrawn) node[kind] = true;
  }
}

// Rebuild the selected history record in isolation; exporting an older item must
// never silently export the currently displayed scene or replace the user's work.
// `use(viewer, root)` is given the record built off screen, with what was painted
// and composed for it on this device laid on, and nothing new asked of any model.
export async function withSceneViewer(code, { kind = 'object', brief = '' } = {}, use) {
  if (!code?.trim()) throw new Error('The 3D source is missing.');
  const [{ createApp }, { default: Viewer }, assets] = await Promise.all([
    import('vue'), import('../ThreeViewer.vue'), import('../../services/sceneAssets.service.js'),
  ]);
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;left:-10000px;top:0;width:640px;height:640px;pointer-events:none';
  host.setAttribute('aria-hidden', 'true');
  document.body.appendChild(host);
  // The GLSL renderer: its materials are the ones glTF describes, and it is the one the web player runs on.
  const app = createApp(Viewer, { enablePhysics: false, hideUI: true, graphics: 'webgl', presentation: kind === 'object' ? 'studio' : 'environment' });
  try {
    const viewer = app.mount(host);
    const deadline = Date.now() + 60000;
    while (!viewer.isReady) {
      if (Date.now() > deadline) throw new Error('The 3D export renderer did not start.');
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    const root = await viewer.applyModuleCode(code, 'replace', { kind, brief });
    await assets.paintScene(viewer, { reuseOnly: true }).catch(() => null);
    if (kind === 'game') await assets.scoreGame(viewer, { reuseOnly: true }).catch(() => null);
    return await use(viewer, root);
  } finally {
    app.unmount();
    host.remove();
  }
}

export const exportCodeGLB = (code, options = {}) => withSceneViewer(code, options, (viewer, root) => exportObjectGLB(root, options));

export async function uploadGLBArtifact({ bytes, uploadContent, generation, attribution }) {
  const data = validateGLB(bytes);
  const receipt = await uploadContent({ data, contentType: GLB_MIME,
    generation: { type: '3d-model', model: generation.model, timestamp: generation.timestamp || Date.now() }, attribution });
  if (!receipt?.url?.startsWith('ipfs://')) throw new Error('GLB upload did not return a decentralized content URI.');
  return { uri: receipt.url, type: GLB_MIME, name: 'asset.glb', size: data.byteLength, role: 'model' };
}
