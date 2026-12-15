import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const html=readFileSync(new URL('../legacy.html',import.meta.url),'utf8');
function between(a,b){const start=html.indexOf(a),end=html.indexOf(b,start+1);assert.ok(start>=0&&end>start,a);return html.slice(start,end);}
const lib=between('const surfaceNames=', 'function syncArmControls(');
const arms=between('function solveArmMesh(', 'function drawBonePieces(');
const draw=between('function drawBonePieces(', '// 支点自身のピンは回転可能。');
const saves=between('function saveRig() {','function imageKey(');
function setup(){
 const model=`
  const SEGMENTED_PUPPET_ENABLED=true;
  const JN=['pelvis','chest','neck','head','shoA','elbA','handA','shoB','elbB','handB','hipA','kneeA','footA','hipB','kneeB','footB'];
  const BONES=[['pelvis','chest'],['neck','head'],['shoA','elbA'],['elbA','handA'],['shoB','elbB'],['elbB','handB'],['hipA','kneeA'],['kneeA','footA'],['hipB','kneeB'],['kneeB','footB']].map(([a,b])=>({a,b}));
  const NB=BONES.length,P={pelvis:[.5,.65],chest:[.5,.43],neck:[.5,.32],head:[.5,.22],shoA:[.38,.38],elbA:[.31,.51],handA:[.27,.68],shoB:[.62,.38],elbB:[.71,.53],handB:[.73,.67],hipA:[.44,.64],kneeA:[.43,.81],footA:[.4,.95],hipB:[.57,.64],kneeB:[.57,.81],footB:[.6,.95]};
  let rig={j:P,parts:{body:true,head:true,arms:true,legs:true}},imgKey='sample-char',rigEdit=false,pull=null,mode=0,dirty=false;
  const S={rigOn:true},phys={active:true},ptrs=new Map(),store={},localStorage={getItem:k=>store[k],setItem:(k,v)=>store[k]=v};
  const RKEY='rig.',validRig=r=>!!r?.j,validEyes=x=>Array.isArray(x),cleanArrows=a=>a,warnUnsaved=()=>{};
  const clamp=(x,l,h)=>Math.min(h,Math.max(l,x)),smoothstep=(a,b,x)=>{const t=clamp((x-a)/(b-a),0,1);return t*t*(3-2*t)};
  const boneOn=()=>true,pairReady=()=>true,layersOn=()=>true,restArmDepth=(W,b)=>b===4?[0,-.09,-.15]:[0,0,0];
  const dist2=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]),bonePoint=(W,i,p)=>[...p],armConfig=()=>({length:1,width:1}),limbSide=b=>b;
  const A=new Float64Array(60);for(let i=0;i<60;i+=6)A.set([1,0,0,1,0,0],i);
  const r={x:new Float32Array(30),y:new Float32Array(30),axis:new Float32Array(40),meshDepth:new Float32Array(40),restX:new Float32Array(30),restY:new Float32Array(30),base:new Float64Array(60),pins:[],torsoPatch:null,count:30,encoding:[0,1]};
  const W={g:{P,T:.26},asp:1,A,idx:true,pieces:r,comps:[]};const rigW=W;
  const nodes={};function $(id){return nodes[id]??={classList:{toggle(){}},setAttribute(){}}}
  function naturalView(){return false}function stopTiltPreview(){}function makePull(){return {arm:null}}function toast(){}
  const vao={},cut={w:32,h:32},layer={tex:{}},warpTex={},pieceProg={p:{},u:new Proxy({},{get:(_,k)=>k})};
  function makeClothesPatch(){return null}function restoreClothesPatch(){}
  function boneAffines(){}function updatePinUniforms(){}
  let part=-1,bias=0,queue=[];
  const gl=new Proxy({isEnabled:()=>false,drawElements:()=>queue.push({part,bias}),uniform1i:(k,v)=>{if(k==='uSurfacePart')part=v},uniform1f:(k,v)=>{if(k==='uSurfaceBias')bias=v},enable:k=>queue.push(k),disable:()=>{}},{get:(t,k)=>k in t?t[k]:typeof k==='string'&&k.toUpperCase()===k?k:(()=>({}))});
  `;
  return new Function(model+lib+arms+draw+saves+`
  return {surfaceOwnership,surfaceCollars,surfaceFaces,initSurfaceDepth,solveArmMesh,layerDemoPose,startLayerDemo,endLayerDemo,moveLayerDemo,layerProfile,surfaceBias,drawBonePieces,
    P,W,r,get rig(){return rig},clear(){queue=[]},get queue(){return queue},
    saveRig,loadRig,get demo(){return layerDemo},get pull(){return pull}};
  `)();
}
test('left and right hands get their own atlas owners; thin shared cells supply all visible parts',()=>{
  const x=setup(),w=10,h=10,ids=new Int16Array(100).fill(-1);
  ids[54]=3;ids[56]=5;ids[72]=3;ids[77]=5;ids[75]=8;ids[55]=0;
  const parts=x.surfaceOwnership(ids,w,h,x.W);
  assert.equal(parts[72],10);assert.equal(parts[77],11);assert.equal(parts[54],3);
  assert.equal(parts[75],8);assert.equal(parts[55],0);assert.equal(parts[0],-1);
  const faces=x.surfaceFaces(parts,w,h,6,6);
  for(const p of [0,3,8,10,11])assert.ok(faces.ranges.some(r=>r.part===p&&r.count>=6));
  assert.ok(faces.indices.every(i=>i<36));
});
test('whole-person profiles remain independent, and layered draws run depth test even without a drag',()=>{
  const x=setup(),{r,W}=x;
  x.rig.layered=x.layerProfile({on:true,z:[0,0,0,60]});
  r.surface={ranges:[{part:0,count:6,offset:0},{part:3,count:6,offset:12},{part:5,count:6,offset:24}],buffer:{},atlas:{}};
  x.initSurfaceDepth(W,r);
  assert.ok(r.meshDepth[4]>r.meshDepth[0]);
  assert.ok(r.meshDepth[5*4+1]<r.meshDepth[3*4+1]);
  x.drawBonePieces(W);
  assert.ok(x.queue.includes('DEPTH_TEST'));
  assert.deepEqual(x.queue.filter(v=>v.part!==undefined).map(v=>v.part),[0,3,5]);
  assert.ok(x.queue.some(v=>v.part===3&&v.bias>.2));
  x.clear();x.rig.layered.on=false;
  x.drawBonePieces(W);
  assert.ok(!x.queue.includes('DEPTH_TEST'));
  assert.deepEqual(x.queue.filter(v=>v.part!==undefined).map(v=>v.part),[-1]);
});
test('sample sends the same pose to the front and back, raises the arm, and stops without saving',()=>{
  const x=setup();
  const front=x.layerDemoPose(1.55),back=x.layerDemoPose(3.1),raised=x.layerDemoPose(4.42);
  assert.equal(front.x,back.x);assert.equal(front.y,back.y);assert.ok(front.z>0&&back.z<0);assert.ok(raised.y<back.y-.5);
  x.startLayerDemo();assert.ok(x.demo&&x.pull?.arm);
  for(let i=0;i<30;i++)x.moveLayerDemo(x.W,1/30);
  assert.ok(x.pull.arm.offset[2]>.05);assert.ok(!x.rig.layered);
  for(let i=0;i<173;i++)x.moveLayerDemo(x.W,1/30);
  assert.equal(x.demo,null);assert.equal(x.pull,null);
});
test('old saved rigs stay unchanged and per-work front/back choices survive save/load',()=>{
  const x=setup();x.saveRig();assert.equal(x.loadRig('sample-char').layered,undefined);
  x.rig.layered=x.layerProfile({on:true,z:[98,-108,0,NaN,40]});x.saveRig();
  const w=x.loadRig('sample-char');
  assert.equal(w.layered.on,true);assert.equal(w.layered.z.length,12);
  assert.deepEqual(w.layered.z.slice(0,5),[98,-100,0,0,40]);
  assert.deepEqual(w.j,x.rig.j);
});

test('elbow, wrist and knee boundaries have coincident canonical vertices with a local overlap only',()=>{
  const x=setup(),w=100,h=100,cols=51,rows=51;
  for(const [a,b,j] of [[2,3,'elbA'],[3,10,'handA'],[6,7,'kneeA']]){
    const uv=x.P[j],ids=new Int16Array(w*h).fill(-1),centerY=j==='handA'?x.P.elbA[1]+(uv[1]-x.P.elbA[1])*.86:uv[1];
    for(let y=0;y<h;y++)for(let c=0;c<w;c++)if(Math.abs((c+.5)/w-uv[0])<.045&&Math.abs((y+.5)/h-centerY)<.035)ids[y*w+c]=((y+.5)/h<centerY?a:b);
    const collar=x.surfaceCollars(ids,w,h,x.W),mesh=x.surfaceFaces(ids,w,h,cols,rows,collar);
    assert.ok(collar.secondary.some(v=>v===a)&&collar.secondary.some(v=>v===b));
    assert.ok(collar.secondary.every((v,i)=>v<0 || ids[i]>=0),'never grows into the transparent background');
    const vertices=[];
    for(let i=0;i<mesh.jointVertices.length;i+=4)if(mesh.jointVertices[i])vertices.push([...mesh.jointVertices.slice(i,i+4)]);
    assert.ok(vertices.length>=4);
    assert.ok(vertices.every(v=>v[0]===a+1&&v[1]===b+1&&v[2]===.5&&v[3]===1));
  }
});
test('crossing unrelated arms are not stitched together',()=>{
  const x=setup(),ids=new Int16Array(64).fill(2);ids.fill(5,32);
  const c=x.surfaceCollars(ids,8,8,x.W);
  assert.ok(c.secondary.every(p=>p===-1));assert.ok(c.contacts.every(p=>p===-1));
});
