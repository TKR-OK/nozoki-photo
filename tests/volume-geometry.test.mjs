import test from 'node:test';
import assert from 'node:assert/strict';
import {sculpt} from '../studio/geometry.mjs';

const w=181,h=161,n=w*h;
const disk=(x,y,cx,cy,R)=>Math.hypot(x-cx,y-cy)<=R;
function maskFor(predicate){
  return Uint8Array.from({length:n},(_,i)=>predicate(i%w,i/w|0)?255:0);
}
const index=(x,y)=>y*w+x;
const circle=maskFor((x,y)=>disk(x,y,90,80,53));

test('silhouette disk reconstructs a true positive front hemisphere',()=>{
  const {z,soft}=sculpt({w,h,mask:circle});
  assert.ok(z[index(90,80)]>51 && z[index(90,80)]<=53);
  let squared=0, points=0;
  for(let y=0;y<h;y++) for(let x=0;x<w;x++){
    const rr=(x-90)**2+(y-80)**2, i=index(x,y);
    if(!circle[i]) assert.equal(z[i],0);
    else if(rr<50**2){squared+=(z[i]-Math.sqrt(53**2-rr))**2;points++;}
  }
  assert.ok(Math.sqrt(squared/points)<2.2, 'mean radial interior error less than 4.2% of radius');
  assert.equal(z[index(143,80)],0);
  assert.ok(soft[index(90,80)]>soft[index(143,80)]);
});

test('overlapping lobes retain separate volumes with continuous bridges',()=>{
  const mask=maskFor((x,y)=>disk(x,y,55,80,40)||disk(x,y,117,78,30)||disk(x,y,84,79,18));
  const {z}=sculpt({w,h,mask});
  assert.ok(z[index(55,80)]>37);
  assert.ok(z[index(117,78)]>27);
  assert.ok(z[index(85,79)]>16);
  assert.ok(z[index(89,79)]<z[index(55,80)]);
  for(let x=55;x<117;x++) assert.ok(Math.abs(z[index(x,79)]-z[index(x+1,79)])<3.5);
});

test('AI relief is continuous across abrupt confidence changes', ()=>{
  const depth=Float32Array.from({length:n},()=>.98);
  const confidence=Float32Array.from({length:n},(_,i)=>i%w>=90?1:0);
  const original=sculpt({w,h,mask:circle}).z;
  const inferred=sculpt({w,h,mask:circle,depth,confidence}).z;
  const diff=x=>inferred[index(x,80)]-original[index(x,80)];
  assert.equal(diff(70),0);
  assert.ok(diff(110)>9);
  const straddle=diff(90)-diff(89);
  assert.ok(straddle>0&&straddle<4);
});

test('empty, cropped and tiny masks remain finite',()=>{
  for(const [w,h] of [[1,1],[2,9],[220,200]]) for(const fill of [0,255]){
    const [mask,depth,confidence]=[new Uint8Array(w*h).fill(fill),new Float32Array(w*h).fill(NaN),new Float32Array(w*h).fill(Infinity)];
    const {z,soft}=sculpt({w,h,mask,depth,confidence});
    assert.ok(z.every(v=>Number.isFinite(v)&&v>=0));
    assert.ok(soft.every(v=>Number.isFinite(v)&&v>=0&&v<=1));
    assert.equal(z[0],0);
    if(fill===0) assert.ok(z.every(v=>v===0));
  }
});
