// Builds what a 3D token carries, from the selected history record alone: the
// model as glTF and the scene as one page that plays in a browser. Both are made
// on this device, before anything is uploaded and before any wallet is asked.

import { REVISION } from 'three';
import { exportObjectGLB, glbFacts, withSceneViewer } from '../components/gen3d/glbExport.js';
import { exportGame } from './gameExport.service.js';
import { portableKind } from './portableAsset.js';

export const PORTABLE_ENGINE = `three.js r${REVISION}`;

/**
 * `{ glb, facts, page, pageName, parts, kind, engine }` for a scene's module code.
 *   glb: Uint8Array (glTF 2.0 binary, textures inside), facts: what it holds
 *   page: Uint8Array (the standalone page), parts: { scans, paintings, track }
 */
export async function buildPortableAsset({ code, title = '', kind, brief = '', time = 'day', weather = 'sunny', onProgress = () => {} }) {
  const what = portableKind(kind);
  return withSceneViewer(code, { kind: what, brief }, async (viewer, root) => {
    onProgress('Preparing the 3D model…');
    const glb = await exportObjectGLB(root);
    const facts = glbFacts(glb);
    if (!facts.selfContained) throw new Error('The 3D model points at files outside itself.');
    const named = viewer.describeExport?.()?.title || title || 'BonzAI 3D';
    const exported = await exportGame(viewer, { title: String(named).replace(/\s+/g, ' ').slice(0, 80), kind: what, code, brief, time, weather }, { onProgress });
    return { glb, facts, page: new Uint8Array(await exported.blob.arrayBuffer()), pageName: exported.name, parts: exported.parts, kind: what, engine: PORTABLE_ENGINE };
  });
}
