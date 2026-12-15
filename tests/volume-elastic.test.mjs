import test from 'node:test';
import assert from 'node:assert/strict';
import { makeElastic } from '../studio/elastic.mjs';
const w=129,h=129,n=w*h,mid=64;
const i=(x,y)=>y*w+x;
function fixture(stroke=1){
  const z=new Float32Array(n),mask=new Uint8Array(n),soft=new Float32Array(n);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const d=mid*mid-((x-mid)**2+(y-mid)**2);
    if(d>0){mask[i(x,y)]=255; z[i(x,y)]=Math.sqrt(d);soft[i(x,y)]=stroke;}
  }
  return {w,h,mask,z,soft};
}
const touch={x:mid,y:mid,radius:22,dx:8,dy:3,dz:10};
const drive=(e,o,k=90)=>{for(let t=0;t<k;t++)e.step(1/60,o);};
const zAt=(e,x=mid,y=mid)=>e.offset[3*i(x,y)+2];
test('soft volume deforms smoothly and returns to rest',()=>{
  const e=makeElastic(fixture());
  drive(e,{amount:1,touch});
  assert(zAt(e)>2.5);
  assert(zAt(e,mid+6)>1.5);
  assert(zAt(e,mid+22)>0.001,'neighbor coupling carries motion beyond touch radius');
  assert(zAt(e,mid+40)<0.12*zAt(e));
  for(let x=32;x<95;x++) assert(Math.abs(zAt(e,x+1)-zAt(e,x))<0.6);
  drive(e,{amount:1},300);
  assert(e.offset.every(v=>Math.abs(v)<1e-3));
});
test('hard paint and global strength are honored live',()=>{
  const f=fixture(), e=makeElastic(f);
  drive(e,{amount:1,touch});
  assert(zAt(e)>2.5);
  f.soft.fill(0.05);
  drive(e,{amount:1,touch});
  assert(Math.abs(zAt(e))<0.1);
  f.soft.fill(1);
  drive(e,{amount:0.3,touch});
  assert(zAt(e)>0.3 && zAt(e)<2.5);
  e.reset();
  assert(e.offset.every(v=>v===0));
});
test('large frame delays and excessive touch stay bounded',()=>{
  const e=makeElastic(fixture());
  for(let j=0;j<100;j++) e.step(1.0,{amount:1,gx:3,touch:{...touch,dz:1e6}});
  assert(e.offset.every(v=>Number.isFinite(v)&&Math.abs(v)<=w*0.09+1e-5));
  assert(zAt(e,0,0)===0);
});
test('nearby disconnected shapes do not share displacement',()=>{
  const f=fixture();
  for(let y=0;y<h;y++) f.mask[i(mid,y)]=0;
  const e=makeElastic(f);
  drive(e,{amount:1,touch:{...touch,x:mid-8,radius:7}});
  assert(zAt(e,mid-8)>0.5);
  assert(zAt(e,mid+8)===0);
});
test('at front angle lateral touch, rebound and gravity are visible',()=>{
  const w=220,h=w,n=w*h, center=110*w+110, z=new Float32Array(n).fill(65);
  const mask=new Uint8Array(n).fill(255),soft=new Float32Array(n).fill(.83);
  const e=makeElastic({w,h,mask,z,soft}), opts={amount:.75,
    touch:{x:110,y:110,dx:22,dy:0,dz:0,radius:25}};
  let max=0;
  for(let j=0;j<120;j++){
    e.step(1/60,opts); max=Math.max(max,e.offset[3*center]);
  }
  const rest=e.offset[3*center];
  assert(rest>=4&&rest<=7, `steady drag = ${rest}`);
  assert(max-rest>.5, `overshoot = ${max-rest}`);
  assert(e.offset[3*(center+45)]<0.66,'displacement stays local');
  for(let x=80;x<140;x++) {
    const c=3*(110*w+x);
    assert(Math.abs(e.offset[c+3]-e.offset[c])<1,'no adjacent x positions cross');
  }
  e.reset();
  drive(e,{amount:.75,gx:1});
  const gravity=e.offset[3*center];
  assert(gravity>1.2&&gravity<1.8, `gravity = ${gravity}`);
});
