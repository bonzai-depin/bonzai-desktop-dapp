import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createGameCollisions } from '../src/components/gen3d/gameCollision.js';
const box=(x,y,z,w=1,h=1,d=1)=>{const mesh=new THREE.Mesh(new THREE.BoxGeometry(w,h,d));mesh.position.set(x,y,z);return mesh;};
test('fast movement cannot tunnel through a thin wall and can slide along it',()=>{
  const collision=createGameCollisions(THREE), player=box(0,.5,0);
  collision.add('wall',box(2,1,0,.1,2,10));
  collision.move(player,new THREE.Vector3(20,0,2));
  assert.ok(player.position.x<1.451);assert.ok(player.position.x>1.44);assert.equal(player.position.z,2);
});
test('registered door jambs preserve their opening and floors do not block walking',()=>{
  const collision=createGameCollisions(THREE),player=box(0,.5,0);
  collision.add('left',box(-2,1,-2,2,2,.2));collision.add('right',box(2,1,-2,2,2,.2));
  collision.add('floor',box(0,-.1,0,20,.2,20));
  collision.move(player,new THREE.Vector3(0,0,-5));assert.equal(player.position.z,-5);
});
test('world-space movement respects transformed parents and inactive levels',()=>{
  const collision=createGameCollisions(THREE),parent=new THREE.Group(),player=box(0,.5,0);
  parent.position.set(10,0,0);parent.add(player);
  collision.add('wall',box(12,1,0,.1,2,10),{levelId:'room-two'});
  collision.move(player,new THREE.Vector3(3,0,0),{levelId:'room-one'});assert.equal(player.position.x,3);
  player.position.x=0;
  collision.move(player,new THREE.Vector3(3,0,0),{levelId:'room-two'});assert.ok(player.position.x<1.451);
});
test('hidden solids do not block and invalid geometry is rejected',()=>{
  const collision=createGameCollisions(THREE),wall=box(2,1,0,.1,2,10),player=box(0,.5,0);
  collision.add('wall',wall);wall.visible=false;
  collision.move(player,new THREE.Vector3(4,0,0));assert.equal(player.position.x,4);
  assert.throws(()=>collision.add('empty',new THREE.Group()),/geometry/);
});

// ── What used to go wrong at a wall ──────────────────────────────────────────
const step=(x,y,z)=>new THREE.Vector3(x,y,z);
test('turning beside a wall does not put a long body into it: the wall still stops the next step',()=>{
  // The body was measured as it stood each frame, so a model longer than it is wide grew into the wall it had
  // just walked along the moment it turned, and a wall that already overlaps a body stopped nothing.
  const collision=createGameCollisions(THREE),player=box(0,.8,0,.4,1.6,1.4);
  collision.add('wall',box(3,1.5,0,.2,3,200));
  // Along the wall and into it until it rubs, a step away, and straight back: turning to face each step as a game does.
  const walk=(x,z,frames)=>{for(let i=0;i<frames;i++){const made=collision.move(player,step(x,0,z));if(made.lengthSq()>1e-10)player.rotation.y=Math.atan2(made.x,made.z);}};
  walk(.01,.1,300);walk(-.05,0,1);walk(.1,0,80);
  assert.ok(player.position.x<2.9,`the body is at ${player.position.x.toFixed(3)}, through a wall whose face is at 2.9`);
  // And it keeps one width however it is turned: it is no closer to the wall facing it than walking along it.
  const facing=player.position.x;walk(0,.1,5);walk(.1,.001,40);
  assert.ok(Math.abs(player.position.x-facing)<1e-3,`it stood at ${facing.toFixed(3)} facing the wall and at ${player.position.x.toFixed(3)} along it`);
});
test('a body that starts a little inside a wall is put back out of it, never let through',()=>{
  // A spawn point a hand too close, a door that closed, a level entry beside a pillar: the body overlaps the
  // solid by a few centimetres. It used to be free to walk on through to the far side.
  const collision=createGameCollisions(THREE),player=box(1.5,.5,0);
  collision.add('wall',box(2,1,0,.2,2,10));
  collision.move(player,step(3,0,0));
  assert.ok(player.position.x<=1.4+1e-6,`ended at ${player.position.x.toFixed(3)}, beyond a wall whose face is at 1.9`);
  // Standing in the middle of a thin wall is the same mistake, and has the same answer.
  const inside=box(2.02,.5,0);collision.move(inside,step(0,0,1));
  assert.ok(inside.position.x>=2.6-1e-6||inside.position.x<=1.4+1e-6,`left standing in the wall at ${inside.position.x.toFixed(3)}`);
  // An envelope registered round a whole building still stops nothing begun well inside it: rooms stay walkable.
  const hall=createGameCollisions(THREE),guest=box(0,.5,0);
  hall.add('building',box(0,2,0,20,4,20));hall.move(guest,step(3,0,0));assert.equal(guest.position.x,3);
});
test('what lies on the floor is walked over by whoever can climb, and a crate still stops them',()=>{
  // A kerb, a stair or a doorstep was a wall to the feet: only land could be stepped onto.
  const collision=createGameCollisions(THREE),player=box(0,.5,0);
  collision.add('kerb',box(2,.1,0,1,.2,10));collision.add('crate',box(6,.5,0,1,1,10));
  collision.move(player,step(3,0,0),{climb:true});
  assert.equal(player.position.x,3,'a kerb twenty centimetres high stopped a walk');
  assert.ok(Math.abs(collision.support(2,0,0,{radius:.3})-.2)<1e-6,'and its top is where the feet go');
  collision.move(player,step(5,0,0),{climb:true});
  assert.ok(player.position.x<5.001,'a crate a metre high was walked into');
  // Whoever has no height of their own to change keeps to the floor: only a rug or a plate is nothing to them.
  const flat=createGameCollisions(THREE),walker=box(0,.5,0);
  flat.add('kerb',box(2,.1,0,1,.2,10));flat.add('rug',box(-2,.02,0,1,.04,10));
  flat.move(walker,step(3,0,0));assert.ok(walker.position.x<1.001);
  flat.move(walker,step(-6,0,0));assert.ok(walker.position.x<-4.9,'a rug stopped a walk');
});
test('the underside of what is overhead is found, so a jump can stop at it',()=>{
  const collision=createGameCollisions(THREE);
  collision.add('slab',box(0,2.1,0,4,.2,4));collision.add('far',box(10,1,0,1,.2,1));
  assert.ok(Math.abs(collision.ceiling(0,0,1.6,{radius:.3})-2)<1e-6);
  assert.equal(collision.ceiling(5,0,1.6,{radius:.3}),Infinity,'nothing is overhead beside the slab');
  assert.equal(collision.ceiling(0,0,2.5,{radius:.3}),Infinity,'what is already below the head is no ceiling');
});
