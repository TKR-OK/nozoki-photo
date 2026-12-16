// Write only glTF JSON default morph weights. Geometry, shape deltas,
// joint data, animations and material/texture data stay byte-for-byte.
export function writeGLBWeights(src,json,weights){
 const binView=new DataView(src),jsonLength=binView.getUint32(12,true),binaryOffset=20+jsonLength;
 const model=JSON.parse(JSON.stringify(json));
 for(const [id,val] of weights){
   if(!Number.isInteger(id)||!model.nodes?.[id]||!Array.isArray(val)||!val.length||val.some(v=>!Number.isFinite(v)))continue;
   const target=model.meshes?.[model.nodes[id].mesh]?.primitives?.[0]?.targets?.length??0;
   if(target===val.length)model.nodes[id].weights=val;
 }
 const jsonBytes=new TextEncoder().encode(JSON.stringify(model));
 const padded=(jsonBytes.length+3)&~3;
 const full=new Uint8Array(20+padded+src.byteLength-binaryOffset),header=new DataView(full.buffer);
 header.setUint32(0,0x46546c67,true);header.setUint32(4,2,true);header.setUint32(8,full.length,true);
 header.setUint32(12,padded,true);header.setUint32(16,0x4e4f534a,true);
 full.fill(32,20,20+padded);full.set(jsonBytes,20);
 full.set(new Uint8Array(src,binaryOffset),20+padded);
 return full.buffer;
}

