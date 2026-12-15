import test from 'node:test';
import assert from 'node:assert/strict';
import {refineRelief} from '../studio/relief.mjs';
const w=161,h=151,n=w*h,m=w>>1;
const index=(x,y)=>y*w+x;
function shell(){
  const mask=new Uint8Array(n),z=new Float32Array(n);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const d=Math.hypot(x-m,y-(h>>1)),i=index(x,y);
    if(d<=65){mask[i]=255;z[i]=Math.sqrt(65**2-d*d);}
  }
  return {w,h,z,mask};
}

test('confident crease creates shallow depression, preserving contour and cutout gaps',()=>{
  const s=shell();
  const depth=Float32Array.from({length:n},(_,i)=>.8-.39*Math.exp(-((i%w-m)**2)/27));
  const gap=index(m,95);
  s.mask[gap]=0;
  const out=refineRelief({...s,depth});
  assert.ok(out[index(m,75)]<s.z[index(m,75)]-2);
  assert.equal(out[gap],0);
  assert.equal(out[index(15,75)],0);
  assert.ok(out[index(m,75)]>45);
  const d=x=>out[index(x,75)]-s.z[index(x,75)];
  for(let x=45;x<115;x++) assert.ok(Math.abs(d(x+1)-d(x))<1.6);
});

test('constant depth cannot create a contour at a confidence boundary',()=>{
  const s=shell();
  const depth=new Float32Array(n).fill(.75),confidence=Float32Array.from({length:n},(_,i)=>i%w<m?0:1);
  const out=refineRelief({...s,depth,confidence});
  assert.ok(out.every((v,i)=>Math.abs(v-s.z[i])<1e-4));
});

test('dark clothing next to skin and sharp printed stripe do not become false depth',()=>{
  const s=shell(), labels=new Uint8Array(n), rgba=new Uint8ClampedArray(n*4);
  for(let i=0;i<n;i++){
    const x=i%w;
    labels[i]=x<m?1:2;
    const colour=x<m?[19,23,35]:x===m+10?[28,35,42]:[225,155,125];
    rgba.set([...colour,255],i*4);
  }
  const out=refineRelief({...s,rgba,labels,shadow:1});
  assert.ok(out.every((v,i)=>Math.abs(v-s.z[i])<.12));
});

test('optional same-material illumination is a weak, bounded hint',()=>{
  const s=shell(),labels=new Uint8Array(n).fill(1),rgba=new Uint8ClampedArray(n*4);
  for(let i=0;i<n;i++){
    const v=195-43*Math.exp(-((i%w-m)**2)/21);
    rgba.set([v,v,v,255],i*4);
  }
  const out=refineRelief({...s,rgba,labels,shadow:1});
  const delta=s.z[index(m,75)]-out[index(m,75)];
  assert.ok(delta>.05&&delta<1);
  assert.ok(out.every((v,i)=>Math.abs(v-s.z[i])<1));
});
