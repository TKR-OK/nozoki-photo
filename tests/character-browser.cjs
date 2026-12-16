// Optional iPad-viewport Chromium E2E. Install playwright/pngjs, serve the repository.
// TEST_URL defaults to http://127.0.0.1:8722/. CHROME_BIN and SHOTS are optional.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {chromium,devices}=require('playwright'),{PNG}=require('pngjs');
const url=process.env.TEST_URL||'http://127.0.0.1:8722/';
// Portable binary fixture with indexed triangles and an independent POSITION morph.
function makeGlb(){
 const p=[-.5,-1.3,-.31,.5,-1.3,-.31,.5,1.3,-.31,-.5,1.3,-.31,-.5,-1.3,.31,.5,-1.3,.31,.5,1.3,.31,-.5,1.3,.31];
 const n=p.map((v,i)=>v/Math.hypot(...p.slice(i-i%3,i-i%3+3)));
 const indices=[0,2,1,0,3,2,4,5,6,4,6,7,0,4,7,0,7,3,1,2,6,1,6,5,0,1,5,0,5,4,3,7,6,3,6,2];
 const d=p.map((x,i)=>i%3===0?x*.8:0), buffer=Buffer.alloc(360);
 [p,n,d].forEach((v,j)=>v.forEach((x,i)=>buffer.writeFloatLE(x,j*96+i*4)));
 indices.forEach((i,j)=>buffer.writeUInt16LE(i,288+j*2));
 const data={
  asset:{version:'2.0',generator:'Nozomi-photo test fixture'},scene:0,scenes:[{nodes:[0]}],
  nodes:[{mesh:0}],
  meshes:[{name:'QA box',weights:[0],extras:{targetNames:['ShoulderWidth']},primitives:[{attributes:{POSITION:0,NORMAL:1},indices:3,material:0,targets:[{POSITION:2}]}]}],
  materials:[{pbrMetallicRoughness:{baseColorFactor:[.25,.82,.7,1],metallicFactor:0,roughnessFactor:.8}}],
  buffers:[{byteLength:360}],
  bufferViews:[
   {buffer:0,byteOffset:0,byteLength:96,target:34962},{buffer:0,byteOffset:96,byteLength:96,target:34962},
   {buffer:0,byteOffset:192,byteLength:96,target:34962},{buffer:0,byteOffset:288,byteLength:72,target:34963},
  ],
  accessors:[
   {bufferView:0,componentType:5126,count:8,type:'VEC3',min:[-.5,-1.3,-.31],max:[.5,1.3,.31]},
   {bufferView:1,componentType:5126,count:8,type:'VEC3'},
   {bufferView:2,componentType:5126,count:8,type:'VEC3',min:[-.4,0,0],max:[.4,0,0]},
   {bufferView:3,componentType:5123,count:36,type:'SCALAR',min:[0],max:[7]},
  ],
 };
 const s=JSON.stringify(data),size=(Buffer.byteLength(s)+3)&~3;
 const out=Buffer.alloc(28+size+buffer.length);
 out.writeUInt32LE(0x46546c67,0);out.writeUInt32LE(2,4);out.writeUInt32LE(out.length,8);
 out.writeUInt32LE(size,12);out.writeUInt32LE(0x4e4f534a,16);
 out.fill(32,20,20+size);out.write(s,20);
 out.writeUInt32LE(buffer.length,20+size);out.writeUInt32LE(0x004e4942,24+size);
 buffer.copy(out,28+size);
 return out;
}
function delta(a,b){
 assert.equal(a.width,b.width);assert.equal(a.height,b.height);
 let n=0;
 for(let i=92*a.width*4;i<a.data.length;i+=4){
  if(Math.abs(a.data[i]-b.data[i])+Math.abs(a.data[i+1]-b.data[i+1])+Math.abs(a.data[i+2]-b.data[i+2])>18)n++;
 }
 return n;
}
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_BIN,
  args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 try{
  const picture=await browser.newPage({...devices['iPad Mini'],defaultBrowserType:undefined});
  let p=picture;
  const errors=[],externalRequests=[];
  p.setDefaultTimeout(15000);
  p.on('pageerror',e=>errors.push(e.message));
  p.context().on('request',r=>{if(/^https?:/.test(r.url())&&new URL(r.url()).origin!==new URL(url).origin)externalRequests.push(r.url());});
  await p.goto(url);
  const el=s=>p.locator(s),tap=s=>el(s).tap();
  const shot=async(s,name)=>{
   await p.waitForTimeout(200);
   const a=await el(s).screenshot({scale:'css'});
   if(process.env.SHOTS)fs.writeFileSync(path.join(process.env.SHOTS,name+'.png'),a);
   return PNG.sync.read(a);
  };
  await tap('#figureSample');
  const oldLabel=await el('#label').textContent();
  assert.match(oldLabel,/AOI/);
  const oldFigure=await shot('#scene','preserved-aoifull');
  const popup=picture.waitForEvent('popup');
  await tap('#characterOpen');
  p=await popup;
  p.setDefaultTimeout(15000);
  p.on('pageerror',e=>errors.push(e.message));
  await p.waitForURL(/\/characters\//);
  const stage='#characterCanvas';
  await el(stage).waitFor();
  if(await el('#characterSample').isVisible())await tap('#characterSample');
  const morph=el('[data-morph]').first();
  await morph.waitFor();
  const initial=await shot(stage,'sample');
  const original=+(await morph.inputValue()),max=+(await morph.getAttribute('max')), min=+(await morph.getAttribute('min'));
  await morph.fill(String(Math.abs(max-original)>Math.abs(min-original)?max:min));
  const modified=await shot(stage,'sample-morph');
  const morphDelta=delta(initial,modified);
  console.log('sample morph pixel delta',morphDelta);assert(morphDelta>100);
  await tap('#characterReset');
  await p.waitForTimeout(400);
  const cdp=await p.context().newCDPSession(p);
  const box=await el(stage).boundingBox(),x=box.x+box.width*.50,y=box.y+box.height*.46;
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x+82,y:y+5}]});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  const orbit=await shot(stage,'sample-orbit');
  const orbitDelta=delta(initial,orbit);
  console.log('sample orbit pixel delta',orbitDelta);assert(orbitDelta>180);
  await tap('#characterReset');
  if(await el('#characterBack').isVisible()){
   await tap('#characterBack');
   assert(delta(initial,await shot(stage,'sample-back'))>150);
   await tap('#characterFront');
   await tap('#characterReset');
  }
  const reset=await shot(stage,'sample-reset');
  assert(delta(initial,reset)<120,'reset returns model shape and orientation');

  const fixture=makeGlb();
  await el('#characterFile').setInputFiles({name:'independent.glb',mimeType:'model/gltf-binary',buffer:fixture});
  await p.waitForFunction(()=>document.querySelector('#characterTitle').textContent==='independent');
  const independent=await shot(stage,'imported');
  assert(delta(initial,independent)>500);
  const imported=el('[data-morph]').first();await imported.waitFor();
  const importedValue=await imported.inputValue();
  await imported.fill(await imported.getAttribute('max'));
  assert.notEqual(await imported.inputValue(),importedValue);
  const importedMorph=await shot(stage,'imported-morph');
  assert(delta(independent,importedMorph)>100);
  await el('#characterFile').setInputFiles({name:'malformed.glb',mimeType:'model/gltf-binary',buffer:Buffer.from('not a binary glTF')});
  await p.waitForFunction(()=>document.querySelector('#characterStatus').textContent.includes('前のモデルを保っています'));
  assert(await imported.isVisible());
  assert(delta(importedMorph,await shot(stage,'after-bad-import'))<120);

  const downloaded=p.waitForEvent('download');
  await tap('#characterSave');
  const file=await downloaded;
  assert.match(file.suggestedFilename(),/\.glb$/i);
  const exported=fs.readFileSync(await file.path());
  assert.equal(exported.readUInt32LE(0),0x46546c67);
  const jsonLength=exported.readUInt32LE(12);
  const exportedJSON=JSON.parse(exported.subarray(20,20+jsonLength).toString());
  const weight=exportedJSON.nodes[0].weights?.[0]??exportedJSON.meshes[0].weights?.[0];
  assert.equal(weight,+await imported.inputValue());
  const originalBinary=fixture.subarray(28+fixture.readUInt32LE(12));
  assert.deepEqual(exported.subarray(28+jsonLength),originalBinary,'only the JSON morph weights are changed');
  await el('#characterFile').setInputFiles({name:'roundtrip.glb',mimeType:'model/gltf-binary',buffer:exported});
  await p.waitForFunction(()=>document.querySelector('#characterTitle').textContent==='roundtrip');
  assert.equal(+await imported.inputValue(),weight);
  assert(delta(importedMorph,await shot(stage,'roundtrip'))<120);
  console.log('saved and reimported GLB weight',weight);
  for(const [width,height] of [[744,1133],[1133,744]]){
   await p.setViewportSize({width,height});
   const dims=await p.evaluate(sel=>[document.body.scrollWidth,document.documentElement.clientWidth,document.querySelector(sel).clientHeight],stage);
   assert.equal(dims[0],dims[1]);assert(dims[2]>170);
  }
  await p.close();
  p=picture;
  await el('#scene').waitFor();
  assert.equal(await el('#label').textContent(),oldLabel);
  assert.equal(await el('#fromFigure').getAttribute('aria-pressed'),'true');
  assert(delta(oldFigure,await shot('#scene','returned-aoifull'))<140,'existing figure survives character mode');
  assert.deepEqual(errors,[]);
  assert.deepEqual(externalRequests,[],'standalone viewer needs no external network and never uploads models');
  console.log('character browser checks passed');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
