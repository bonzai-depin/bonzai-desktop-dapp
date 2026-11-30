import * as THREE from 'three';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import { describePart, partKey, readTransform, writeTransform } from './levelEditing.js';

/** The colours of what an enemy does from where it stands: amber for how far it notices, red for where it hits. */
export const REACH_SIGHT=0xff9f1c, REACH_ATTACK=0xff3b30;
const REACH_FAINT=.3;

/**
 * What an enemy can do from where it stands, drawn flat on the ground in metres: the ground it notices the player
 * on (`reach_area`, a faint fill) out to a band whose outer edge is as far as it sees (`reach_sight`), and for
 * each attack a fan from its near edge to its far one across its arc (`reach_attack`), about the way it faces,
 * which is +Z as for every actor. `reach` is what `placementReach` gives. The marks belong to the editor: they
 * are never measured, picked or saved. A band, not a line: a line a pixel wide is lost on pale ground.
 */
export function reachMarks(reach) {
  const marks=new THREE.Group();marks.name='reach';
  const flat={transparent:true,depthTest:false,depthWrite:false,toneMapped:false,fog:false,side:THREE.DoubleSide};
  const add=(name,geometry,color,strength,order)=>{
    const mark=new THREE.Mesh(geometry.rotateX(-Math.PI/2),new THREE.MeshBasicMaterial({...flat,color}));
    mark.name=name;mark.userData.strength=strength;mark.renderOrder=order;marks.add(mark);return mark;
  };
  const sight=Number(reach?.sight);
  if(sight>0){
    const band=Math.min(sight/2,Math.min(.22,Math.max(.08,sight*.016)));
    add('reach_area',new THREE.CircleGeometry(sight-band,96),REACH_SIGHT,.1,988);
    add('reach_sight',new THREE.RingGeometry(sight-band,sight,96,1),REACH_SIGHT,.9,989);
  }
  for(const attack of reach?.attacks||[]){
    const [near,far]=attack.range,arc=Math.min(360,Math.max(1,attack.arc))*Math.PI/180;
    if(!(far>near))continue;
    // A ring is drawn standing up, its angles turning from +X towards +Y. Laid down, +Y falls along -Z, so the fan is
    // opened about -Y to lie about +Z.
    add('reach_attack',new THREE.RingGeometry(near,far,Math.max(8,Math.ceil(arc*10)),1,-Math.PI/2-arc/2,arc),REACH_ATTACK,.4,990).userData.attack=attack.id;
  }
  marks.traverse(node=>{node.userData.excludeFromBBox=true;node.frustumCulled=false;node.raycast=()=>{};});
  strengthen(marks,false);
  return marks;
}
// The enemy in hand is drawn at full strength, the others faintly: every reach in the level is seen at once, and
// one of them is being worked on.
function strengthen(marks,chosen){marks.traverse(node=>{if(node.material)node.material.opacity=node.userData.strength*(chosen?1:REACH_FAINT);});}

export class LevelEditControls {
  constructor({viewer,root,onSelect,onTransform,onPlace,reachOf=null}) {
    Object.assign(this,{viewer,root,onSelect,onTransform,onPlace,reachOf});
    this.reaches=new Map();
    this.element=viewer.renderer.domElement;
    this.gizmo=new TransformControls(viewer.camera,this.element);
    this.gizmo.setSize(.8);this.gizmo.setSpace('local');
    this.helper=this.gizmo.getHelper();this.helper.userData.excludeFromBBox=true;
    viewer.scene.add(this.helper);
    this.outline=new THREE.Box3Helper(new THREE.Box3(),0x82aaff);
    this.outline.visible=false;this.outline.material.depthTest=false;this.outline.renderOrder=1000;
    viewer.scene.add(this.outline);
    this.gizmo.addEventListener('dragging-changed',event=>{
      viewer.controls.enabled=!event.value;
      if(!event.value&&this.selection){this.commit();this.suppressClick=true;}
    });
    this.gizmo.addEventListener('objectChange',()=>this.updateInstance());
    this.down=event=>{this.pointer={x:event.clientX,y:event.clientY,button:event.button};this.suppressClick=false;};
    this.up=event=>{
      if(this.disabled||!this.pointer||this.pointer.button!==0||this.suppressClick||this.gizmo.axis||Math.hypot(event.clientX-this.pointer.x,event.clientY-this.pointer.y)>4)return;
      if(this.pendingAsset){this.onPlace(this.pendingAsset,this.dropPosition(event.clientX,event.clientY));this.pendingAsset=null;return;}
      const hit=this.hits(event.clientX,event.clientY)[0];
      if(!hit){this.select(null);return;}
      let node=hit.object;
      // Click an assembly as a unit. The object list exposes nested parts too.
      while(node.parent&&node.parent!==this.root&&!node.userData.bonzaiPart?.placementId){
        if(node.parent.userData.bonzaiPart)node=node.parent;else break;
      }
      const target={...node.userData.bonzaiPart};
      if(node===hit.object&&node.isInstancedMesh)target.instanceId=hit.instanceId;
      this.select(node,target);
    };
    this.element.addEventListener('pointerdown',this.down,true);
    this.element.addEventListener('pointerup',this.up);
    this.showReach();
    viewer._isEditingLevel=true;
    viewer.setNavigationMode('orbit');
    this.autoRotate=viewer.controls.autoRotate;
    viewer.controls.autoRotate=false;
  }
  // Every enemy placed in the level shows how far it sees and where it hits. `reachOf` is asked again whenever the
  // level's settings change.
  showReach(reachOf=this.reachOf){
    this.reachOf=reachOf;this.clearReach();
    if(!reachOf)return;
    for(const node of this.root.children){
      const id=node.userData.bonzaiPart?.placementId,reach=id?reachOf(id):null;
      if(!reach)continue;
      const marks=reachMarks(reach);
      this.viewer.scene.add(marks);this.reaches.set(id,{marks,node});
      this.placeReach(id);
    }
    this.markReach();
  }
  // The marks lie on the ground the enemy stands on, turned the way it looks, at the level's own scale.
  placeReach(id){
    const entry=this.reaches.get(id);if(!entry)return;
    const {marks,node}=entry;node.updateWorldMatrix(true,true);
    const box=new THREE.Box3().setFromObject(node),at=node.getWorldPosition(new THREE.Vector3()),way=node.getWorldDirection(new THREE.Vector3());
    marks.position.set(at.x,(box.isEmpty()?at.y:box.min.y)+.04,at.z);
    marks.rotation.set(0,Math.atan2(way.x,way.z),0);
    marks.scale.setScalar(this.root.getWorldScale(new THREE.Vector3()).x);
    marks.updateMatrixWorld(true);
  }
  markReach(){const chosen=this.selection?.target.placementId;for(const [id,{marks}] of this.reaches)strengthen(marks,id===chosen);}
  clearReach(){
    for(const {marks} of this.reaches.values()){marks.removeFromParent();marks.traverse(node=>{node.geometry?.dispose();node.material?.dispose();});}
    this.reaches.clear();
  }
  hits(x,y){
    const rect=this.element.getBoundingClientRect(),ray=new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2((x-rect.left)/rect.width*2-1,-(y-rect.top)/rect.height*2+1),this.viewer.camera);
    return ray.intersectObject(this.root,true).filter(hit=>{
      let n=hit.object;while(n&&n!==this.root){if(!n.visible)return false;n=n.parent;}return n===this.root;
    });
  }
  dropPosition(x,y){
    const hit=this.hits(x,y)[0];
    const world=hit?.point.clone() || new THREE.Vector3(...Object.values(this.viewer.screenToGroundPosition(x,y)));
    this.root.worldToLocal(world);return {x:world.x,y:world.y,z:world.z};
  }
  entries(){
    const entries=[];
    const walk=(node,depth)=>{
      const target=node.userData.bonzaiPart;
      if(target&&(node.isMesh||node.children.length)) entries.push({key:partKey(target),target:{...target},title:node.name||node.geometry?.type?.replace('Geometry','')||node.type,depth,node,instanceCount:node.isInstancedMesh?node.count:0});
      if(target?.placementId || target?.instanceId!=null)return;
      for(const child of node.children)if(child.userData.bonzaiPart)walk(child,depth+1);
    };
    for(const child of this.root.children)walk(child,0);
    return entries;
  }
  selectByKey(key){
    const entry=this.entries().find(item=>item.key===key);
    if(entry)this.select(entry.node,entry.target);else this.select(null);
  }
  selectTarget(target){
    const candidates=this.entries().filter(item=>target.placementId ? item.target.placementId===target.placementId : item.target.path===target.path);
    const entry=candidates.find(item=>item.target.instanceId===target.instanceId) || candidates.find(item=>item.node.isInstancedMesh);
    if(entry)this.select(entry.node,target);else this.select(null);
  }
  select(node,target=node?.userData.bonzaiPart){
    this.gizmo.detach();this.proxy?.removeFromParent();this.proxy=null;
    this.selection=node&&target ? {node,target:{...target}} : null;
    this.outline.visible=!!this.selection;this.markReach();
    if(!this.selection){this.onSelect(null);return;}
    if(node.isInstancedMesh&&target.instanceId!=null){
      this.proxy=new THREE.Object3D();node.add(this.proxy);
      const matrix=new THREE.Matrix4();node.getMatrixAt(target.instanceId,matrix);
      matrix.decompose(this.proxy.position,this.proxy.quaternion,this.proxy.scale);
      this.gizmo.attach(this.proxy);
    }else this.gizmo.attach(node);
    this.updateOutline();this.onSelect({...describePart(node,target),instanceCount:node.isInstancedMesh?node.count:0});
  }
  updateInstance(){
    if(this.proxy&&this.selection){
      this.proxy.updateMatrix();const {node,target}=this.selection;
      node.setMatrixAt(target.instanceId,this.proxy.matrix);node.instanceMatrix.needsUpdate=true;
      node.computeBoundingSphere();node.computeBoundingBox();
    }
    this.updateOutline();
  }
  updateOutline(){
    if(!this.selection)return;
    const {node,target}=this.selection;node.updateWorldMatrix(true,true);
    if(node.isInstancedMesh&&target.instanceId!=null){
      node.geometry.computeBoundingBox();const matrix=new THREE.Matrix4();node.getMatrixAt(target.instanceId,matrix);
      this.outline.box.copy(node.geometry.boundingBox).applyMatrix4(matrix.premultiply(node.matrixWorld));
    }else this.outline.box.setFromObject(node);
    if(target.placementId)this.placeReach(target.placementId);
  }
  transform(value){if(!this.selection)return;writeTransform(this.proxy||this.selection.node,value);this.updateInstance();this.commit();}
  commit(){if(!this.selection)return;const {node,target}=this.selection;this.viewer.shadeChanged?.();this.onTransform({...describePart(node,target),instanceCount:node.isInstancedMesh?node.count:0,transform:readTransform(this.proxy||node)});}
  markerPosition(){if(!this.selection)return null;const point=(this.proxy||this.selection.node).getWorldPosition(new THREE.Vector3());this.root.worldToLocal(point);return {x:point.x,y:point.y,z:point.z};}
  setMode(mode){this.gizmo.setMode(mode);}
  setSnap(enabled){this.gizmo.setTranslationSnap(enabled ? .25 : null);this.gizmo.setRotationSnap(enabled ? Math.PI/12 : null);this.gizmo.setScaleSnap(enabled ? .1 : null);}
  setDisabled(value){this.disabled=value;this.gizmo.enabled=!value;}
  dispose(){
    this.gizmo.detach();this.proxy?.removeFromParent();this.gizmo.dispose();this.helper.removeFromParent();
    this.outline.removeFromParent();this.outline.geometry.dispose();this.outline.material.dispose();this.clearReach();
    this.element.removeEventListener('pointerdown',this.down,true);this.element.removeEventListener('pointerup',this.up);
    this.viewer._isEditingLevel=false;
    this.viewer.controls.autoRotate=this.autoRotate;
    this.viewer.controls.enabled=this.viewer.navigationMode!=='fly';
  }
}
