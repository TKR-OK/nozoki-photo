import test from 'node:test';
import assert from 'node:assert/strict';
import {estimateMask,analyze} from '../studio/analyze.mjs';
import {makeInput,interpret} from '../studio/analyze-math.mjs';
const solid=(w,h)=>new Uint8ClampedArray(w*h*4).fill(255);
test('transparent foreground mask preserves original buffers and cutout holes',()=>{
  const rgba=solid(8,8);rgba[3]=0;rgba[4*18+3]=80;
  const saved=rgba.slice(); const mask=estimateMask({w:8,h:8,rgba});
  assert.equal(mask[0],0);assert.equal(mask[18],80);assert.equal(mask[19],255);assert.deepEqual(rgba,saved);
});
test('edge-connected flat background removes the exterior but preserves attached foreground',()=>{
  const w=22,h=20,rgba=solid(w,h);
  for(let y=4;y<17;y++)for(let x=7;x<14;x++)rgba[(y*w+x)*4]=0;
  const mask=estimateMask({w,h,rgba});
  assert.equal(mask[8*w+10],255);
  assert.equal(mask[8*w+6],0);
  assert.equal(mask[0],0);
});
test('AI mapping preserves orientation and near/far sign',()=>{
  const w=24,h=16,size=32,rgba=solid(w,h),mask=new Uint8Array(w*h).fill(255);
  const {fit}=makeInput({w,h,rgba,mask,size});
  const n=size*size,normals=new Float32Array(n*3),points=new Float32Array(n*3),valid=new Float32Array(n).fill(1);
  for(let i=0;i<n;i++){normals[i*3+2]=1;points[i*3+2]=1+(i%size)*.1;}
  const p=interpret({w,h,mask,size,fit,buffers:[normals,valid,points]});
  assert.ok(p.depth[1]>.85 && p.depth[22]<.15);
  assert.equal(p.confidence[0],1);assert.equal(p.normals[2],1);
});
test('aborted AI never starts a worker',async()=>{
  const a=new AbortController();a.abort();
  await assert.rejects(analyze({w:2,h:2,rgba:solid(2,2),signal:a.signal}),{name:'AbortError'});
});
test('cancellation terminates worker without detaching source pixels or manual mask',async()=>{
  let worker;
  globalThis.Worker=class {
    constructor(){worker=this;}
    postMessage(value,transfer){this.sent=structuredClone(value,{transfer});}
    terminate(){this.terminated=true;}
  };
  try{
    const abort=new AbortController(),rgba=solid(2,2),mask=new Uint8Array([255,0,255,255]);
    const pending=analyze({w:2,h:2,rgba,mask,signal:abort.signal});
    assert.deepEqual(worker.sent.mask,mask);
    assert.equal(rgba.byteLength,16);assert.equal(mask.byteLength,4);
    abort.abort();await assert.rejects(pending,{name:'AbortError'});
    assert.equal(worker.terminated,true);
  }finally{delete globalThis.Worker;}
});
