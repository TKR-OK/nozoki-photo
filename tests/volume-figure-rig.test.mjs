import {test} from 'node:test';
import assert from 'node:assert/strict';
import {placementRig,RIG_LINKS,RIG_ROOT,RIG_PRESETS,translateRigJoint,validateRigPlacement} from '../studio/figure-rig.mjs';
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
test('explicit full framing preserves existing guide; auto respects a tall silhouette',()=>{
  assert.deepEqual(make(),placementRig({w,h,mask,framing:'full'}));
  assert.deepEqual(make(),placementRig({w,h,mask,framing:'auto'}));
});
test('close shoulder crop never invents hip or limb joints and keeps angles',()=>{
  const m=new Uint8Array(w*h);
  for(let y=34;y<=144;y++)for(let x=20;x<=140;x++)m[y*w+x]=255;
  const args={w,h,mask:m,framing:'upper',upperVariant:'bust'};
  const a=placementRig(args), b=placementRig({...args,placement:{yaw:30,roll:15}});
  assert.deepEqual(a,placementRig({w,h,mask:m,framing:'auto'}));
  assert.ok(a[0].visibility&&a[11].presence&&a[12].presence);
  assert.ok(a.slice(13).every(p=>p.visibility===0&&p.presence===0));
  assert.ok(a[11].y-a[0].y>24,'uses much more vertical space than full-body pose');
  assert.ok(b[11].y>b[12].y&&b[11].z<b[12].z);
});
test('torso crop has mask-gated hips but never guesses legs, even when shrunk',()=>{
  const m=new Uint8Array(w*h);
  for(let y=27;y<=165;y++)for(let x=20;x<=140;x++)m[y*w+x]=255;
  const args={w,h,mask:m,framing:'upper',upperVariant:'torso',placement:{scale:.9,x:5,y:-3}};
  const a=placementRig(args);
  assert.ok(a[23].presence&&a[24].presence);
  assert.ok(a.slice(25).every(p=>p.visibility===0&&p.presence===0));
  m[Math.round(a[24].y)*w+Math.round(a[24].x)]=0;
  assert.equal(placementRig(args)[24].presence,0);
  assert.equal(placementRig({...args,mask:undefined})[0].presence,0);
});
test('validation after dragging can restore mask-gated shoulder, not a fabricated leg',()=>{
  const args={w,h,mask,framing:'upper',upperVariant:'bust'};
  const orig=placementRig(args),p=orig.map(v=>({...v}));
  p[12].x=-1;p[12].y=75;
  const outside=validateRigPlacement(p,args);
  assert.equal(outside[12].presence,0);
  p[12].x=50;p[25].x=70;p[25].y=75;
  const inside=validateRigPlacement(p,args);
  assert.equal(inside[12].presence,1);
  assert.equal(inside[25].presence,0);
});
test('cropped silhouette anchors offset head and both shoulders to supported rows',()=>{
  const m=new Uint8Array(w*h);
  for(let y=30;y<=153;y++){
    const a=y<95?79:54, b=y<95?117:157;
    for(let x=a;x<=b;x++)m[y*w+x]=255;
  }
  const a=placementRig({w,h,mask:m,framing:'upper',upperVariant:'bust'});
  assert.equal(a[0].x,98);
  assert.ok([0,11,12].every(i=>a[i].presence===1));
  assert.ok(a[11].y>99&&a[11].y<114);
  assert.ok(a[11].x>135&&a[12].x<76);
});
