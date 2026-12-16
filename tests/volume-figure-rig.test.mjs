import {test} from 'node:test';
import assert from 'node:assert/strict';
import {placementRig,RIG_LINKS,RIG_ROOT,RIG_PRESETS,translateRigJoint} from '../studio/figure-rig.mjs';
const w=160,h=200,mask=new Uint8Array(w*h);
for(let y=16;y<=182;y++)for(let x=42;x<=118;x++)mask[y*w+x]=255;
const make=(placement={},preset='balanced')=>placementRig({w,h,mask,preset,placement});
test('staging uses silhouette placement, scale and subject laterality',()=>{
  const a=make(),b=make({x:10,y:-8}),c=make({scale:.65});
  assert.equal(a.length,33);
  assert.equal(a[0].x,80);
  assert.ok(a[11].x>a[12].x);
  for(let i=0;i<33;i++){
    assert.ok(Math.abs(b[i].x-a[i].x-10)<1e-8);
    assert.ok(Math.abs(b[i].y-a[i].y+8)<1e-8);
  }
  assert.ok(Math.abs((c[11].x-c[12].x)/(a[11].x-a[12].x)-.65)<1e-8);
});
test('yaw gives depth separation, pitch moves z and clockwise roll tilts shoulder line',()=>{
  const a=make(), yaw=make({yaw:45}),pitch=make({pitch:22}), roll=make({roll:20});
  assert.ok(yaw[11].x-yaw[12].x<a[11].x-a[12].x);
  assert.ok(yaw[11].z<yaw[12].z);
  assert.ok(Math.abs(pitch[0].z-a[0].z)>10);
  assert.ok(roll[11].y>roll[12].y);
  assert.deepEqual(make({yaw:55,pitch:-40,roll:45}),make({yaw:50,pitch:-30,roll:35}));
});
test('adult guide presets change proportions and fallback remains neutral',()=>{
  assert.equal(Object.keys(RIG_PRESETS).length,4);
  const a=make({},'athletic'), b=make({},'balanced'), c=make({},'feminine'), d=make({},'stylized');
  assert.ok(a[11].x>b[11].x&&c[23].x>b[23].x);
  assert.ok(d[7].x>b[7].x);
  assert.deepEqual(make({},'invalid'),b);
  assert.ok(placementRig({w,h}).every(p=>Number.isFinite(p.x)&&Number.isFinite(p.z)));
});
test('tree has one parent per joint; subtree drag changes only that branch',()=>{
  const parents=new Map(RIG_LINKS.map(([a,b])=>[b,a]));
  assert.equal(parents.size,32);
  for(let i=0;i<33;i++){
    let root=i,visited=new Set();
    while(parents.has(root)){
      assert.ok(!visited.has(root)); visited.add(root);
      root=parents.get(root);
    }
    assert.equal(root,RIG_ROOT);
  }
  const a=make(),b=translateRigJoint(a,13,7,-4,true),c=translateRigJoint(a,13,7,-4);
  for(let i=0;i<33;i++){
    assert.equal(b[i].x,a[i].x+([13,15,17,19,21].includes(i)?7:0));
    assert.equal(b[i].y,a[i].y-([13,15,17,19,21].includes(i)?4:0));
    assert.equal(c[i].x,a[i].x+(i===13?7:0));
  }
});
