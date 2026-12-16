import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {inspectGLB} from '../studio/character-glb.mjs';
import {writeGLBWeights} from '../characters/weights.mjs';
const f=readFileSync(new URL('../characters/field-suit.glb',import.meta.url));
const glb=f.buffer.slice(f.byteOffset,f.byteOffset+f.byteLength);
const body=b=>new Uint8Array(b,20+new DataView(b).getUint32(12,true));
test('reference is a triangle mesh with real shape key deltas, a 19-joint skin, and no external resources',()=>{
 const info=inspectGLB(glb),{json}=info, m=json.meshes[0], primitive=m.primitives[0];
 assert.equal(info.triangles,4672);assert.equal(info.skins,1);assert.equal(json.skins[0].joints.length,19);
 assert.equal(info.targets,5);assert.equal(primitive.targets.length,5);
 const names=m.extras.targetNames;assert.deepEqual(names,['ShoulderWidth','ArmMass','LegMass','WaistWidth','HeadSize']);
 const binary=new DataView(glb,20+new DataView(glb).getUint32(12,true)+8);
 for(const t of primitive.targets){
   const a=json.accessors[t.POSITION],view=json.bufferViews[a.bufferView],start=(view.byteOffset??0)+(a.byteOffset??0);
   let changed=false;
   for(let i=0;i<a.count*3;i++)if(Math.abs(binary.getFloat32(start+i*4,true))>1e-6){changed=true;break;}
   assert(changed);
 }
});
test('saved GLB preserves the entire BIN and re-opens with the adjusted values',()=>{
 const {json}=inspectGLB(glb),index=json.nodes.findIndex(n=>n.mesh===0);
 assert(index>=0);
 const weights=[.15,.67,0,.23,.14];
 const out=writeGLBWeights(glb,json,[[index,weights],[999,weights]]);
 assert.deepEqual(inspectGLB(out).json.nodes[index].weights,weights);
 assert.deepEqual(body(out),body(glb));
 assert.notDeepEqual(json.nodes[index].weights,weights);
});

