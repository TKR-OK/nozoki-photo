import test from 'node:test';
import assert from 'node:assert/strict';
import {fitTexture} from '../studio/figure-projection.mjs';
const w=16,h=16;
function band(left,right){
 return Uint8Array.from({length:w*h},(_,i)=>i%w>=left&&i%w<=right?255:0);
}
const uv=new Float32Array([4,6,8,6,8,9]),indices=new Uint16Array([0,1,2]);
test('keep all source coordinates already matched to foreground',()=>{
 const r=fitTexture({w,h,mask:band(3,10),uv,indices});
 assert.deepEqual(r.uv,uv);assert.ok(r.quality.every(q=>q===1));assert.equal(r.rewritten,0);
});
test('small and shape-safe UV correction to adjacent foreground',()=>{
 const r=fitTexture({w,h,mask:band(5,10),uv,indices});
 assert.equal(r.uv[0],5);assert.equal(r.uv[1],6);assert.ok(r.quality[0]>0);assert.equal(r.rewritten,1);
 assert.equal(uv[0],4);
});
test('do not chase distant foreground or bridge comparably close separated regions',()=>{
 assert.equal(fitTexture({w,h,mask:band(7,10),uv,indices}).quality[0],0);
 const mask=band(5,10);
 for(let y=0;y<h;y++)mask[y*w+3]=255;
 const r=fitTexture({w,h,mask,uv,indices});
 assert.equal(r.uv[0],4);assert.equal(r.quality[0],0);
});
test('reject collapsing triangles, invalid UVs, and neighboring semantic ambiguity',()=>{
 const a=new Float32Array([4,6,5,6,5,9]);
 assert.equal(fitTexture({w,h,mask:band(5,10),uv:a,indices}).rewritten,0);
 const labels=new Uint8Array(w*h);labels[6*w+8]=3;labels[9*w+8]=4;
 assert.equal(fitTexture({w,h,mask:band(5,10),uv,indices,labels}).rewritten,0);
 assert.equal(fitTexture({w,h,mask:band(0,15),uv:[-1,6,8,6,8,9],indices}).quality[0],0);
});
