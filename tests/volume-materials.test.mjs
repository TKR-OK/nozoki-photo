import test from 'node:test';
import assert from 'node:assert/strict';
import {mapMaterials,materials} from '../studio/materials.mjs';
const dims=(n=23)=>({w:n,h:n,mask:new Uint8Array(n*n).fill(255),soft:new Float32Array(n*n).fill(.47),labels:new Uint8Array(n*n),partConfidence:new Float32Array(n*n).fill(1)});
test('unknowns and doubtful predictions use original shape and mechanics',()=>{
  const a=dims(),i=a.w*11+11;
  a.labels.fill(1);a.partConfidence.fill(.2);
  const m=mapMaterials(a);assert.equal(m.soft[i],a.soft[i]);
  assert.equal(m.anchor[i],1);assert.equal(m.coupling[i],1);assert.equal(m.damping[i],1);
});
test('strong visible assignments produce class profiles and smooth material transitions',()=>{
  const a=dims(),{w,labels}=a;
  for(let i=0;i<labels.length;i++)labels[i]=i%w<11?1:4;
  const m=mapMaterials(a),row=11*w;
  assert(Math.abs(m.anchor[row+4]-materials[1].anchor)<.0001);
  assert(Math.abs(m.coupling[row+18]-materials[4].coupling)<.0001);
  assert(m.damping[row+10]>materials[1].damping&&m.damping[row+10]<materials[4].damping);
  assert(m.soft[row+10]<m.soft[row+4]&&m.soft[row+10]>m.soft[row+18]);
  assert(m.diagnostic[(row+10)*4+3]>200);
});

