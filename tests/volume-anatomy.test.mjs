import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ANATOMY,segmentAnatomy} from '../studio/anatomy.mjs';
const w=140,h=176,idx=(x,y)=>y*w+x;
const at=(r,x,y)=>r.anatomy[idx(x,y)];
function fixture(){
  const points=Array.from({length:33},()=>null),mask=new Uint8Array(w*h);
  const set=(i,x,y)=>points[i]={x,y,visibility:.98,presence:.98};
  const form=(ax,ay,bx,by,r)=>{
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const dx=bx-ax,dy=by-ay,t=Math.min(1,Math.max(0,((x-ax)*dx+(y-ay)*dy)/(dx*dx+dy*dy||1)));
      if(Math.hypot(x-(ax+dx*t),y-(ay+dy*t))<=r)mask[idx(x,y)]=255;
    }
  };
  const s=[
    [0,70,27],[2,76,24],[5,64,24],[7,81,27],[8,59,27],[9,73,32],[10,67,32],
    [11,91,49],[12,49,49],[13,110,68],[14,30,68],[15,126,83],[16,14,83],
    [17,131,88],[18,9,88],[19,131,87],[20,9,87],[21,130,86],[22,10,86],
    [23,83,98],[24,57,98],[25,93,126],[26,47,126],[27,97,153],[28,43,153],
    [29,95,156],[30,45,156],[31,102,160],[32,38,160]
  ];
  for(const p of s)set(...p);
  form(70,24,70,32,14); form(70,35,70,49,7); form(70,49,70,98,20);
  for(const side of [0,1])for(const [a,b,r] of [[11,13,7],[13,15,6],[15,17,5],[23,25,9],[25,27,7],[27,31,5]]){
    const p=points[a+side],q=points[b+side];form(p.x,p.y,q.x,q.y,r);
  }
  return {w,h,mask,points};
}
test('reliable subject-left and subject-right major regions align to visible joints',()=>{
  const f=fixture(),r=segmentAnatomy(f);
  for(const [id,x,y] of [[1,70,28],[2,70,41],[3,70,72],[4,102,60],[5,118,76],
    [6,130,87],[7,38,60],[8,22,76],[9,10,87],[10,88,112],[11,95,140],[12,100,158],
    [13,52,112],[14,45,140],[15,40,158]]) assert.equal(at(r,x,y),id,`bad region at ${x},${y}`);
  assert.equal(ANATOMY.length,16);
  assert.ok(r.anatomyConfidence[idx(70,28)]>.75);
  assert.ok(r.anatomy.every((v,i)=>!v||f.mask[i]===255));
});
test('low-confidence, out-of-grid or masked landmarks do not invent missing limbs',()=>{
  const f=fixture();
  f.points[13].visibility=.22; f.points[11].x=w+1; f.mask[idx(126,83)]=0;
  const r=segmentAnatomy(f);
  assert.equal(at(r,102,60),0);
  assert.equal(at(r,118,76),0);
  assert.equal(at(r,130,87),0);
  assert.equal(at(r,38,60),7);
});
test('no reliable pose leaves even high-confidence material labels unclassified',()=>{
  const f=fixture(), labels=new Uint8Array(w*h).fill(4),partConfidence=new Float32Array(w*h).fill(.99);
  const r=segmentAnatomy({...f,points:[],labels,partConfidence});
  assert.ok(r.anatomy.every(v=>v===0));
  assert.ok(r.anatomyConfidence.every(v=>v===0));
});
test('clothes never split an otherwise reliable joint span',()=>{
  const f=fixture(),labels=new Uint8Array(w*h).fill(4),partConfidence=new Float32Array(w*h).fill(.99);
  for(let y=0;y<h;y++)for(let x=113;x<w;x++)labels[idx(x,y)]=2;
  const r=segmentAnatomy({...f,labels,partConfidence});
  assert.equal(at(r,112,70),5);
  assert.equal(at(r,117,75),5);
});
test('a missing span across a cutout gap cannot propagate a limb assignment',()=>{
  const f=fixture();
  // Both pose joints remain on the mask, but a long gap interrupts the limb axis.
  for(let y=55;y<=64;y++)for(let x=93;x<=108;x++)f.mask[idx(x,y)]=0;
  const r=segmentAnatomy(f);
  assert.notEqual(at(r,92,53),4);
  assert.notEqual(at(r,109,66),4);
  assert.equal(at(r,118,76),5);
});
