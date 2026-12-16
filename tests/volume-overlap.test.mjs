import test from 'node:test';
import assert from 'node:assert/strict';
import {buildOverlap} from '../studio/overlap.mjs';
const w=80,h=60,n=w*h;
const at=(x,y)=>y*w+x;
function scene(left=1,right=3){
  const mask=new Uint8Array(n),labels=new Uint8Array(n),z=new Float32Array(n),depth=new Float32Array(n);
  for(let y=4;y<h-4;y++)for(let x=4;x<w-4;x++){
    const i=at(x,y);mask[i]=255;labels[i]=x<40?left:right;z[i]=30;depth[i]=x<40?.78:.53;
  }
  return {w,h,mask,labels,z,depth};
}
test('near hair creates an actual bounded patch welded back into the shell',()=>{
  const s=scene(),r=buildOverlap(s);
  assert.ok(r.count>50 && r.indices instanceof Uint32Array && r.indices.length>r.count);
  assert.ok(r.lift[at(36,30)]>1);
  assert.equal(r.lift[at(39,30)],0);
  assert.equal(r.lift[at(40,30)],0);
  assert.equal(r.lift[at(4,30)],0);
  assert.equal(r.lift[at(34,4)],0);
  assert.ok(r.lift.every(v=>v>=0&&v<3));
  const edges=new Map();
  for(let t=0;t<r.indices.length;t+=3){
    const points=Array.from(r.indices.subarray(t,t+3));
    assert.ok(points.every(i=>s.mask[i]>=128));
    for(let u=0;u<3;u++){
      const a=points[u],b=points[(u+1)%3],key=[Math.min(a,b),Math.max(a,b)].join(',');
      edges.set(key,(edges.get(key)??0)+1);
    }
  }
  for(const [key,count] of edges)if(count===1)
    assert.ok(key.split(',').every(i=>r.lift[Number(i)]===0));
});
test('reversed ordering, absent depth, uncertain part, and disabled overlap produce no patch',()=>{
  const s=scene();
  for(const args of [{...s,depth:Float32Array.from(s.depth,v=>1-v)},{...s,depth:undefined},
    {...s,partConfidence:new Float32Array(n).fill(.55)},{...s,enabled:false}]){
    const r=buildOverlap(args);
    assert.equal(r.indices.length,0);assert.equal(r.count,0);
  }
});
test('skin stays welded unless confident visible arm crosses the torso',()=>{
  const s=scene(2,2);
  const anatomy=Uint8Array.from({length:n},(_,i)=>i%w<40?5:3);
  assert.equal(buildOverlap({...s,anatomy}).indices.length,0);
  const r=buildOverlap({...s,anatomy,anatomyConfidence:new Float32Array(n).fill(.98)});
  assert.ok(r.lift[at(36,30)]>1);
  assert.equal(r.lift[at(40,30)],0);
});
test('never bridges a silhouette hole or changes provided base triangle order',()=>{
  const s=scene();
  const cut=at(34,30);s.mask[cut]=0;
  const base=Uint32Array.of(at(35,31),at(36,31),at(36,32),at(4,5),at(5,5),at(5,6));
  const r=buildOverlap({...s,indices:base});
  assert.deepEqual(r.indices,base.slice(0,3));
  assert.equal(r.lift[cut],0);
  assert.equal(r.lift[cut+1],0);
});
