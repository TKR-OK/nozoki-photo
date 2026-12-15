import test from 'node:test';
import assert from 'node:assert/strict';
import {classifyParts,decodeParts,PARTS} from '../studio/parts.mjs';

test('documented category order and known winning classes',()=>{
 const w=6,h=2,pixels=new Uint8ClampedArray(w*h*4).fill(255),mask=new Uint8Array(w*h).fill(255);
 const channels=Array.from({length:6},(_,c)=>Float32Array.from({length:w*h},(_,i)=>i%w===c?.96:.008));
 const result=decodeParts({w,h,pixels,mask,channels,sw:w,sh:h});
 assert.deepEqual(PARTS,['unknown','hair','body-skin','face-skin','clothes','accessories']);
 assert.deepEqual(Array.from(result.labels.slice(0,6)),[0,1,2,3,4,5]);
 assert.equal(result.confidence[0],0);assert.ok(result.confidence[5]>.95);
});
test('padded portrait remap leaves transparent and user-cut pixels unknown',()=>{
 const w=2,h=4,pixels=new Uint8ClampedArray(w*h*4).fill(255),mask=new Uint8Array(w*h).fill(255);
 pixels[3]=0;mask[1]=0;
 const channels=Array.from({length:6},(_,c)=>Float32Array.from({length:16},(_,i)=>c===i%4?.99:.002));
 const {labels,confidence}=decodeParts({w,h,pixels,mask,channels,sw:4,sh:4,sideW:4,sideH:4,offsetX:1});
 assert.deepEqual(Array.from(labels),[0,0,1,2,1,2,1,2]);
 assert.equal(confidence[0]+confidence[1],0);
});
test('uncertain boundary stays neutral',()=>{
 const p={w:1,h:1,pixels:new Uint8ClampedArray(4).fill(255),mask:new Uint8Array([255]),sw:1,sh:1};
 const channels=[0,.52,.47,0,0,0].map(v=>new Float32Array([v]));
 assert.equal(decodeParts({...p,channels}).labels[0],0);
});
test('active cancellation terminates and never detaches image or outline',async()=>{
 let worker;
 const previous=globalThis.Worker;
 globalThis.Worker=class{
  constructor(){worker=this;}
  postMessage(value,transfer){this.sent=structuredClone(value,{transfer});}
  terminate(){this.terminated=true;}
 };
 try{
   const rgba=new Uint8ClampedArray(16).fill(255),mask=new Uint8Array([255,0,255,255]),abort=new AbortController();
   const pending=classifyParts({w:2,h:2,rgba,mask,signal:abort.signal});
   assert.deepEqual(worker.sent.mask,mask);
   abort.abort();await assert.rejects(pending,{name:'AbortError'});
   assert.ok(worker.terminated);assert.equal(rgba.byteLength,16);assert.equal(mask.byteLength,4);
 } finally {
   if(previous)globalThis.Worker=previous;else delete globalThis.Worker;
 }
});
