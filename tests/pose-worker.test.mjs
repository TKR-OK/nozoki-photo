import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Worker as Thread} from 'node:worker_threads';
const html=readFileSync(new URL('../legacy.html',import.meta.url),'utf8');
const block=(a,b)=>{const i=html.indexOf(a),j=html.indexOf(b,i+1);assert.ok(i>=0&&j>i);return html.slice(i,j);};
const init=new Function(block('function createPoseWorkerClient(','let poseJob=null;')+'return createPoseWorkerClient;')();
const input=()=>({width:10,height:10,pixels:new ArrayBuffer(400)});
function fake() {
  const workers=[];
  const c=init(()=>{const w={postMessage(msg,list){this.msg=msg;this.list=list;},terminate(){this.ended=true;}};workers.push(w);return w;});
  return {c,workers};
}
test('progress, transferable-only data, landmark mapping and no duplicate starts',async()=>{
  const {c,workers}=fake(),p=input(),notes=[];
  const pending=c.start(p,(s)=>notes.push(s));
  assert.equal(workers[0].list[0],p.pixels);
  await assert.rejects(c.start(input(),()=>{}),e=>e.code==='busy');
  const msg=data=>workers[0].onmessage({data});
  msg({type:'stage',text:'推定中'});msg({type:'result',points:[{x:.4,y:.6}],world:[{z:.5}]});
  assert.deepEqual(notes,['推定中']);assert.deepEqual(await pending,{landmarks:[[{x:.4,y:.6}]],worldLandmarks:[[{z:.5}]]});
  assert.equal(workers[0].ended,true);
});
test('cancel and late result cannot overwrite the next job',async()=>{
  const {c,workers}=fake();
  const old=c.start(input(),()=>{});const late=workers[0].onmessage;
  c.cancel();await assert.rejects(old,e=>e.code==='cancel');
  assert.equal(workers[0].ended,true);
  const next=c.start(input(),()=>{});late({data:{type:'result',points:[1],world:null}});
  workers[1].onmessage({data:{type:'result',points:[2],world:null}});
  assert.deepEqual((await next).landmarks,[[2]]);
});
test('worker constructor and unsupported platform return errors without a retry/fallback',async()=>{
  const err=init(()=>{throw new Error('worker disabled')});
  await assert.rejects(err.start(input(),()=>{}),e=>e.code==='worker');
  const {c,workers}=fake(),p=c.start(input(),()=>{});
  workers[0].onmessage({data:{type:'error',text:'このSafariでは使えません'}});
  await assert.rejects(p,/このSafari/);assert.equal(workers.length,1);assert.equal(workers[0].ended,true);
});
test('the timers continue and can terminate a genuinely blocked separate thread',async()=>{
  let ended,beat=0,start=false;
  const api=init(()=>{
    const thread=new Thread("const {parentPort}=require('node:worker_threads');parentPort.on('message',()=>{parentPort.postMessage({type:'stage',text:'blocked'});Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0);});",{eval:true});
    const w={postMessage:(data,list)=>thread.postMessage(data,list),terminate:()=>{ended=thread.terminate()}};
    thread.on('message',data=>w.onmessage?.({data}));thread.on('error',e=>w.onerror?.(e));return w;
  },setTimeout,clearTimeout,425);
  const clock=setInterval(()=>beat++,10);
  try{await assert.rejects(api.start(input(),()=>{start=true}),e=>e.code==='timeout')}
  finally{clearInterval(clock);api.cancel();}
  await ended;assert.ok(start&&beat>5);
});
function ui(){
 const stub=`
 let img={src:{id:'a'},srcW:1800,srcH:1200},rig={j:[.2,.4]},armRestBusy=false,poseJob=null,rigEdit=true,editMode='bone',dirty=false;
 let applied=0,legacyUses=0,toasts=[],result,failed,pixels;
 const ptrs=new Map(),els=new Map();
 function $(id){if(!els.has(id))els.set(id,{});return els.get(id)}
 const MP_URL='pinned-sdk',POSE_MODEL='pinned-model';
 const poseClient={start(d){pixels=d;return new Promise((a,b)=>{result=a;failed=b})},cancel(){failed?.(Object.assign(Error('cancel'),{code:'cancel'}))}};
 const document={createElement:()=>({getContext:()=>({drawImage(){},getImageData:()=>({data:{buffer:new ArrayBuffer(4)}})})})};
 function syncArmControls(){}function toast(m){toasts.push(m)}function busy(){}function unbusy(){}
 async function getPoser(){legacyUses++;return {detect:()=>({landmarks:[[{x:.2,y:.5}] ]})}}
 function detectArmRest(){return {A:[0,.15,.23]}}function detectExtremities(){return {footA:[[.3,.7]]}}
 function rigFromLandmarks({nose}){return nose?{j:nose}:null}
 function keepSoft(r){return r}function templateRig(){return {j:['template']}}
 function saveRig(){applied++}function updateRigBar(){}function resetPhys(){}function buildWeights(){}function updateUI(){}
 const console={error(){}};
 `;
 const src=block('function setPoseStatus(', 'let poser = null;')+block('async function autoRig(', '// 骨格JSON：');
 return new Function(stub+src+`return {run:autoRig,cancel:cancelPoseInference,els,toasts,opts:()=>pixels,result:()=>result,fail:()=>failed,uses:()=>legacyUses,applied:()=>applied,rig:()=>rig,busy:()=>armRestBusy,changeImage(){img={...img,src:{id:'b'}}},clearRig(){rig=null}};`)();
}
const ready=()=>new Promise(r=>setTimeout(r,12));
const success=()=>({landmarks:[[{x:.2,y:.5}]],worldLandmarks:[[]]});
test('app entry applies worker result to the original work and retains hand/foot refinement',async()=>{
  const u=ui(),p=u.run(true,false);await ready();
  assert.equal(u.opts().width,768);assert.equal(u.opts().height,512);assert.equal(u.els.get('#poseStatus').hidden,false);
  u.result()(success());await p;
  assert.deepEqual(u.rig().j,[.2,.4]);assert.deepEqual(u.rig().armRest.A,[0,.15,.23]);
  assert.equal(u.applied(),1);assert.equal(u.uses(),0);assert.equal(u.els.get('#poseStatus').hidden,true);
});
test('app entry discards changed photo and in-place rig edits, and supports cancellation and error recovery',async()=>{
  const a=ui(),b=ui(),c=ui(),d=ui();
  let pa=a.run(false,false),pb=b.run(false,false),pc=c.run(false,false),pd=d.run(false,false);
  await ready();
  a.changeImage();a.result()(success());b.rig().j.push(.5);b.result()(success());
  c.cancel(true);d.fail()(Error('unsupported'));
  await Promise.all([pa,pb,pc,pd]);
  for(const x of [a,b,c,d]){assert.equal(x.applied(),0);assert.equal(x.busy(),false);assert.equal(x.uses(),0)}
  assert.ok(d.toasts.some(t=>t.includes('ひな形')));
});
test('legacy entry still exists and uses the previous mechanism explicitly',async()=>{
  const u=ui();await u.run();assert.equal(u.applied(),1);assert.equal(u.uses(),1);
});

test('no detection keeps existing joints; only a new rig gets a template',async()=>{
  const old=ui(),fresh=ui();fresh.clearRig();
  const a=old.run(false,false),b=fresh.run(false,false);await ready();
  old.result()({landmarks:[],worldLandmarks:[]});fresh.result()({landmarks:[],worldLandmarks:[]});
  await Promise.all([a,b]);assert.deepEqual(old.rig().j,[.2,.4]);assert.equal(old.applied(),0);
  assert.deepEqual(fresh.rig().j,['template']);assert.equal(fresh.applied(),1);
});
