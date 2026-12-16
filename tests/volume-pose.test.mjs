import test from 'node:test';
import assert from 'node:assert/strict';
import {mapPose,pose} from '../studio/pose.mjs';
test('maps normalized squares back to grid coordinates, retaining index and raw z',()=>{
 const landmarks=Array.from({length:33},(_,i)=>({x:.5,y:.6,z:-.1*i,visibility:.8,presence:.9}));
 landmarks[0].x=0;
 const r=mapPose({landmarks,w:120,h:200,side:200,offsetX:40});
 assert.equal(r.points.length,33);assert.equal(r.points[3].x,59.5);assert.equal(r.points[3].y,119.5);
 assert.ok(Math.abs(r.points[3].z+.3)<1e-6);
 assert.equal(r.points[0].visibility,0);assert.equal(r.points[0].presence,0);
 assert.equal(r.confidence,.8);
});
test('missing or invisible landmarks stay neutral; JS visibility is the presence proxy',()=>{
 assert.deepEqual(mapPose({w:8,h:8}),{points:[],confidence:0});
 const landmarks=Array.from({length:33},()=>({x:.5,y:.5,visibility:.24}));
 assert.equal(mapPose({w:8,h:8,landmarks}).confidence,.24);
});
test('active cancellation terminates worker without detaching photo or mask',async()=>{
 let worker; const original=globalThis.Worker;
 globalThis.Worker=class{
   constructor(){worker=this;}
   postMessage(message,transfers){this.data=structuredClone(message,{transfer:transfers});}
   terminate(){this.closed=true;}
 };
 try{
  const rgba=new Uint8ClampedArray(16).fill(255),mask=new Uint8Array([255,255,0,255]),abort=new AbortController();
  const p=pose({w:2,h:2,rgba,mask,signal:abort.signal});
  assert.deepEqual(worker.data.outline,mask);abort.abort();await assert.rejects(p,{name:'AbortError'});
  assert.ok(worker.closed);assert.equal(rgba.byteLength,16);assert.equal(mask.byteLength,4);
 } finally{if(original)globalThis.Worker=original;else delete globalThis.Worker;}
});
