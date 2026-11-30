import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {levelEditingHelpers as H,compileLevelPreview,indexLevelParts,describePart,setLevelPartEdit,readTransform,findLevelPart} from '../src/components/gen3d/levelEditing.js';
import {reachMarks,REACH_SIGHT,REACH_ATTACK} from '../src/components/gen3d/levelEditControls.js';
import {createGameProject,addLevel,addObjectAsset,placeObject,importLevelSnapshot,compileGameProject} from '../src/components/gen3d/gameProject.js';
const AsyncFunction=Object.getPrototypeOf(async function(){}).constructor;
const fixture=()=>{
 const project=createGameProject();const level=addLevel(project,{title:'Courtyard',code:`
 const floor=new THREE.Mesh(new THREE.BoxGeometry(20,.4,20),new THREE.MeshStandardMaterial());floor.name='Floor';floor.position.y=-.2;root.add(floor);
 for(let i=0;i<3;i++){const tower=new THREE.Group();tower.name='Tower '+i;tower.position.set(i*4,0,Math.random());
 const shaft=new THREE.Mesh(new THREE.BoxGeometry(1,4,1),new THREE.MeshStandardMaterial());shaft.name='Shaft';shaft.position.y=2;tower.add(shaft);root.add(tower);}
 const trees=new THREE.InstancedMesh(new THREE.BoxGeometry(1,2,1),new THREE.MeshStandardMaterial(),3);trees.name='Trees';
 for(let i=0;i<3;i++)trees.setMatrixAt(i,new THREE.Matrix4().makeTranslation(i*3,1,-5));root.add(trees);`});
 return {project,level};
};
async function render(project,level){const root=new THREE.Group();await new AsyncFunction('THREE','H','root','addUpdateCallback','setObjectInfo',compileLevelPreview(project,level.id))(THREE,H,root,()=>{},()=>{});root.updateMatrixWorld(true);return root.children[0];}

test('a level edits without a game, object library, player or win condition',async()=>{
 const {project,level}=fixture();assert.doesNotMatch(compileLevelPreview(project,level.id),/GAME.create/);
 const root=await render(project,level);assert.equal(root.children.length,5);
});
test('moving a nested part persists without changing siblings or procedural layout',async()=>{
 const {project,level}=fixture(),before=await render(project,level),selected=describePart(before.children[2].children[0]);
 const transform=selected.transform;transform.position.y=5;setLevelPartEdit(level,{target:selected.target,transform});
 const saved=JSON.parse(JSON.stringify(project)),after=await render(saved,saved.levels[0]);
 assert.equal(after.children[2].children[0].position.y,5);
 for(const index of [1,2,3])assert.deepEqual(after.children[index].position.toArray(),before.children[index].position.toArray());
 assert.equal(after.children[1].children[0].position.y,2);
});
test('regenerating one assembly retains its transform and does not rewrite the level or other copies',async()=>{
 const {project,level}=fixture(),before=await render(project,level),source=level.code,selected=describePart(before.children[2]);
 setLevelPartEdit(level,{target:selected.target,transform:selected.transform,replacement:{title:'New tower',code:'root.add(new THREE.Mesh(new THREE.CylinderGeometry(.5,.8,2),new THREE.MeshStandardMaterial()));'}});
 const root=await render(project,level),replacement=root.getObjectByName('New tower');
 assert.equal(level.code,source);assert.deepEqual(readTransform(replacement),selected.transform);
 assert.equal(root.getObjectByName('Tower 0').children[0].geometry.type,'BoxGeometry');
 assert.equal(replacement.children[0].children[0].geometry.type,'CylinderGeometry');
 assert.equal(new THREE.Box3().setFromObject(replacement).min.y,0);
});
test('two instance edits survive reload without changing the remaining instance or base mesh',async()=>{
 const {project,level}=fixture(),before=await render(project,level),trees=before.getObjectByName('Trees');
 const first=describePart(trees,{...trees.userData.bonzaiPart,instanceId:0});first.transform.position.x=9;
 setLevelPartEdit(level,{target:first.target,transform:first.transform,replacement:{title:'Replacement tree',code:'root.add(new THREE.Mesh(new THREE.ConeGeometry(.4,2),new THREE.MeshStandardMaterial()));'}});
 const second=describePart(trees,{...trees.userData.bonzaiPart,instanceId:1});second.transform.position.z=8;
 setLevelPartEdit(level,{target:second.target,transform:second.transform});
 const root=await render(project,level),result=root.getObjectByName('Trees'),matrix=new THREE.Matrix4();
 result.getMatrixAt(1,matrix);assert.deepEqual(new THREE.Vector3().setFromMatrixPosition(matrix).toArray(),[3,1,8]);
 result.getMatrixAt(2,matrix);assert.deepEqual(new THREE.Vector3().setFromMatrixPosition(matrix).toArray(),[6,1,-5]);
 assert.equal(root.getObjectByName('Replacement tree').position.x,9);
});
test('asset insertion is isolated from scene postprocessing and saved snapshot retains edits',async()=>{
 const {project,level}=fixture(),before=await render(project,level),selection=describePart(before.children[1]);
 selection.transform.position.x=7;setLevelPartEdit(level,{target:selection.target,transform:selection.transform});
 const asset=addObjectAsset(project,{title:'Crate',code:"setAO({radius:200});setObjectInfo({title:'Do not rename level'});const box=new THREE.Mesh(new THREE.BoxGeometry(),new THREE.MeshStandardMaterial());box.position.x=Math.random();root.add(box);"});
 placeObject(project,level.id,asset.id,{position:{x:4,y:2,z:6}});
 const root=await render(project,level);assert.equal(root.getObjectByName('Crate').position.y,2);
 const restored=createGameProject();const copy=importLevelSnapshot(restored,JSON.parse(JSON.stringify({level,objects:project.objects})));
 const result=await render(restored,copy);
 assert.notEqual(copy.id,level.id);assert.equal(result.getObjectByName('Tower 0').position.x,7);
 assert.equal(result.getObjectByName('Crate').children[0].position.x,root.getObjectByName('Crate').children[0].position.x);
 assert.match(compileGameProject(project),/H.applyLevelPartEdit/);
});
test('structural changes and invalid transforms fail rather than editing another object',async()=>{
 const {project,level}=fixture(),root=await render(project,level),selected=describePart(root.children[1]);
 setLevelPartEdit(level,{target:selected.target,transform:selected.transform});
 level.code=level.code.replace("tower.name='Tower '+i","tower.name='Other '+i");
 await assert.rejects(render(project,level),/structure changed/);
 assert.throws(()=>setLevelPartEdit(level,{target:selected.target,transform:{...selected.transform,scale:{x:NaN,y:1,z:1}}}),/Invalid/);
});
test('invalid saved levels do not partially import assets into the current project',()=>{
 const {project,level}=fixture(),snapshot={level:structuredClone(level),objects:[{id:'ok',code:'root.add(new THREE.Group())'},{id:'broken',code:''}]};
 const before=JSON.stringify(project);
 assert.throws(()=>importLevelSnapshot(project,snapshot),/code is required/);
 assert.equal(JSON.stringify(project),before);
});
test('mirrored objects remain editable without silently reversing their geometry',async()=>{
 const {project,level}=fixture(),root=await render(project,level),selection=describePart(root.children[1]);
 selection.transform.scale.x=-1;setLevelPartEdit(level,{target:selection.target,transform:selection.transform});
 const result=await render(project,level);assert.equal(result.getObjectByName('Tower 0').scale.x,-1);
});
test('what was built in place of a part is found again by what was selected',async()=>{
 // The editor runs a band of light up the thing an edit has just built. It has only the selection the edit was made
 // from to find it by, in a level that has been built again since.
 const {project,level}=fixture(),before=await render(project,level),tower=describePart(before.children[2]),trees=before.getObjectByName('Trees');
 const tree=describePart(trees,{...trees.userData.bonzaiPart,instanceId:1});
 setLevelPartEdit(level,{target:tower.target,transform:tower.transform,replacement:{title:'New tower',code:'root.add(new THREE.Mesh(new THREE.CylinderGeometry(.5,.8,2),new THREE.MeshStandardMaterial()));'}});
 setLevelPartEdit(level,{target:tree.target,transform:tree.transform,replacement:{title:'New tree',code:'root.add(new THREE.Mesh(new THREE.ConeGeometry(.4,2),new THREE.MeshStandardMaterial()));'}});
 const asset=addObjectAsset(project,{title:'Crate',code:'root.add(new THREE.Mesh(new THREE.BoxGeometry(),new THREE.MeshStandardMaterial()));'});
 const crate=placeObject(project,level.id,asset.id,{position:{x:4,y:0,z:6}});
 const root=await render(project,level);
 assert.equal(findLevelPart(root,tower.target),root.getObjectByName('New tower'));
 // One tree of three was replaced: it is that one, not the mesh that draws the other two.
 assert.equal(findLevelPart(root,tree.target),root.getObjectByName('New tree'));
 assert.equal(findLevelPart(root,{...trees.userData.bonzaiPart}),root.getObjectByName('Trees'));
 assert.equal(findLevelPart(root,{placementId:crate.id}),root.getObjectByName('Crate'));
 assert.equal(findLevelPart(root,{placementId:'gone'}),null);
 assert.equal(findLevelPart(root,{path:'9/9'}),null);
 assert.equal(findLevelPart(null,tower.target),null);
 assert.equal(findLevelPart(root,null),null);
});
test("an enemy's reach is drawn on the ground at its true size, about the way it faces",()=>{
 // A level is laid out by what these marks show: whether a path passes outside the circle, whether a doorway is
 // inside the fan. A mark a metre out, or a fan turned the wrong way, is a level that plays unlike it was planned.
 const marks=reachMarks({sight:9,attacks:[{id:'strike',range:[.5,2.4],arc:90}]});
 marks.updateMatrixWorld(true);
 assert.deepEqual(marks.children.map(node=>node.name),['reach_area','reach_sight','reach_attack']);
 const points=node=>{const position=node.geometry.getAttribute('position'),list=[];for(let i=0;i<position.count;i++)list.push(new THREE.Vector3().fromBufferAttribute(position,i));return list;};
 const sight=points(marks.getObjectByName('reach_sight')),fan=points(marks.getObjectByName('reach_attack'));
 assert.ok(sight.length>=96,'a circle of a few corners reads as a polygon');
 // The outer edge of the band is as far as it sees; the band lies inside it, wide enough to find on pale ground
 // from across a level and no wider than a kerb.
 const seen=sight.map(point=>Math.hypot(point.x,point.z));
 assert.ok(Math.abs(Math.max(...seen)-9)<1e-5,`the band ends ${Math.max(...seen).toFixed(3)} m out`);
 assert.ok(9-Math.min(...seen)>=.08&&9-Math.min(...seen)<=.22);
 for(const point of sight)assert.ok(Math.abs(point.y)<1e-6);
 const area=points(marks.getObjectByName('reach_area')).map(point=>Math.hypot(point.x,point.z));
 assert.ok(Math.max(...area)<=Math.min(...seen)+1e-5,'the fill runs past the band');
 assert.ok(marks.getObjectByName('reach_area').material.opacity<marks.getObjectByName('reach_sight').material.opacity/4,'the fill hides the ground it lies on');
 for(const point of fan){
  const far=Math.hypot(point.x,point.z);
  assert.ok(Math.abs(point.y)<1e-6,'the fan stands off the ground');
  assert.ok(far>.5-1e-5&&far<2.4+1e-5,`a corner of the fan lies ${far.toFixed(2)} m out`);
  // An actor at rest looks along +Z: within 45 degrees either side of it, and never behind.
  assert.ok(Math.abs(Math.atan2(point.x,point.z))<=Math.PI/4+1e-5,`a corner of the fan lies ${(Math.atan2(point.x,point.z)*180/Math.PI).toFixed(1)} degrees off its facing`);
 }
 const angles=fan.map(point=>Math.atan2(point.x,point.z)),reaches=fan.map(point=>Math.hypot(point.x,point.z));
 assert.ok(Math.abs(Math.max(...angles)-Math.PI/4)<1e-5&&Math.abs(Math.min(...angles)+Math.PI/4)<1e-5,'the fan is as wide as the arc');
 assert.ok(Math.abs(Math.max(...reaches)-2.4)<1e-5&&Math.abs(Math.min(...reaches)-.5)<1e-5,'and as deep as the range');
 assert.equal(marks.getObjectByName('reach_sight').material.color.getHex(),REACH_SIGHT);
 assert.equal(marks.getObjectByName('reach_attack').material.color.getHex(),REACH_ATTACK);
 // The marks are the editor's: never framed with the level, never picked instead of what lies under them, and
 // seen through whatever stands in the way.
 const ray=new THREE.Raycaster(new THREE.Vector3(0,5,1.5),new THREE.Vector3(0,-1,0));
 assert.equal(ray.intersectObject(marks,true).length,0);
 marks.traverse(node=>{assert.equal(node.userData.excludeFromBBox,true);if(node.material){assert.equal(node.material.depthTest,false);assert.equal(node.material.depthWrite,false);assert.ok(node.material.opacity>0&&node.material.opacity<1);}});
 // An enemy that only chases has a circle and no fan; nothing at all asks for nothing.
 assert.deepEqual(reachMarks({sight:11,attacks:[]}).children.map(node=>node.name),['reach_area','reach_sight']);
 assert.deepEqual(reachMarks({sight:0,attacks:[{id:'none',range:[2,2],arc:90}]}).children,[]);
 // All the way round is a ring, not a fan with a seam missing.
 const round=points(reachMarks({sight:5,attacks:[{id:'spin',range:[0,3],arc:360}]}).getObjectByName('reach_attack')).map(point=>Math.atan2(point.x,point.z));
 assert.ok(Math.max(...round)>3.1&&Math.min(...round)<-3.1);
});

