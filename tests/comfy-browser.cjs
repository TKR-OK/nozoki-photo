// QA ONLY: uses a mock API and returns the existing field-suit GLB. No GPU/inference tested.
// Shell A: python pc/mock_comfy.py --port 18188
// Shell B: python pc/run-studio.py --port 7886 --comfy-port 18188 --mock-label --no-browser
// Install playwright and run this script. TEST_URL, MOCK_URL, CHROME_BIN, SHOTS optional.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright');
const url=process.env.TEST_URL||'http://127.0.0.1:7886/';
const mock=process.env.MOCK_URL||'http://127.0.0.1:18188/';
const fixture=fs.readFileSync(path.join(__dirname,'../characters/field-suit.glb'));
async function fetchMock(route,mode){
 const res=await fetch(new URL(route,mock),mode?{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({mode})}:{});
 assert(res.ok,'Run pc/mock_comfy.py before starting this browser test');
 return res.json();
}
(async()=>{
 const seen=[],errors=[],remote=[];
 const browser=await chromium.launch({executablePath:process.env.CHROME_BIN,
  args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 try{
  const p=await browser.newPage({viewport:{width:1280,height:850}});
  p.setDefaultTimeout(10000);
  // Exercise the fallback that Safari/iPad uses rather than invoking a native OS picker.
  await p.addInitScript(()=>Object.defineProperty(window,'showSaveFilePicker',{value:undefined,configurable:true}));
  p.on('dialog',d=>d.accept());
  p.context().on('request',r=>{
   if(/^https?:/.test(r.url())&&new URL(r.url()).origin!==new URL(url).origin)remote.push(r.url());
  });
  p.on('pageerror',e=>errors.push(e.message));
  p.on('response',async r=>{
   const u=new URL(r.url());
   if(r.request().method()==='GET'&&/^\/api\/jobs\/[a-f0-9]{32}$/.test(u.pathname)){
    try{seen.push({code:r.status(),...await r.json()});}catch{}
   }
  });
  const el=s=>p.locator(s), click=s=>el(s).click();
  const state=()=>fetchMock('/mock/state');
  const png=async()=>Buffer.from((await p.evaluate(()=>{
   const c=document.createElement('canvas');c.width=96;c.height=128;
   const g=c.getContext('2d');g.fillStyle='#273746';g.fillRect(0,0,96,128);
   g.fillStyle='#97cfd4';g.beginPath();g.ellipse(48,26,12,14,0,0,Math.PI*2);g.fill();
   g.fillStyle='#f26f62';g.fillRect(34,41,28,43);g.fillRect(27,46,8,31);g.fillRect(60,46,8,31);
   g.fillStyle='#ded9bc';g.fillRect(35,82,11,32);g.fillRect(50,82,11,32);
   return c.toDataURL('image/png');
  })).split(',')[1],'base64');
  const ready=async mode=>{
   const fake=await fetchMock('/mock/mode',mode);
   assert(fake.fakeGpu,'Safety: do not use this test against a real GPU instance');
   const response=p.waitForResponse(r=>new URL(r.url()).pathname==='/api/status');
   await p.goto(url);await el('#comfyCheck').waitFor();
   const r=await response;
   await p.waitForFunction(()=>!document.querySelector('#comfyCheck').disabled);
   return r.json();
  };
  const choose=async(name='hunyuan-shape')=>{
   const buffer=await png();
   await el('#sourceImage').setInputFiles({name:'QA-only-test.png',mimeType:'image/png',buffer});
   await el('#workflow').selectOption(name);
   return buffer;
  };
  const run=async()=>{
   const response=p.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/api/jobs');
   await click('#generate');
   const r=await response;
   return {code:r.status(),...await r.json()};
  };
  const terminal=async (job,last)=>{
   const found=async()=>seen.some(x=>x.id===job.id&&last.includes(x.state));
   let retries=64;
   while(!await found()&&retries--)await p.waitForTimeout(200);
   assert(await found(),JSON.stringify({job,seen,status:await el('#jobStatus').textContent()}));
  };
  const verifyGraph=async(name,input,job)=>{
   const s=await state();
   const entries=Object.values(s.jobs);
   assert.equal(entries.length,1);
   const {template,load,filename,phase}=entries[0];
   assert.equal(template,name);
   assert.equal(load,'nozomi_'+job.id+'.png');
   assert.equal(filename,'nozomi_'+job.id+'_00001'+(name==='hunyuan-shape'?'_':'')+'.glb');
   assert.equal(s.uploads[load].size,input.length);
   assert.equal(s.uploads[load].type,'input');
   assert.deepEqual(s.rejected,[]);
   assert.equal(s.fakeGpu,true);
   console.log(name,'mock graph + upload matched',phase);
  };
  for(const wf of ['hunyuan-shape','pixal3d']){
   const status=await ready('ok');
   assert(status.connected&&status.mock,'Bridge must display MOCK mode, not genuine GPU');
   assert(status.workflows.some(x=>x.id===wf&&x.available));
   assert(await el('#mockBadge').isVisible());
   assert.match(await el('#mockBadge').textContent(),/疑似GPU.*AI生成は行いません/);
   const input=await choose(wf),job=await run();
   assert.equal(job.code,201);assert.equal(job.state,'queued');
   await terminal(job,['finished']);
   assert(seen.some(x=>x.id===job.id&&x.state==='running'));
   await verifyGraph(wf,input,job);
   const event=p.waitForEvent('download');
   await click('#download');
   const dl=await event;
   assert.match(dl.suggestedFilename(),/\.glb$/i);
   const saved=fs.readFileSync(await dl.path());
   assert.deepEqual(saved,fixture,'QA output must be exactly the existing stock GLB');
   const s=await state();assert.equal(s.views.length,1);
   if(wf==='hunyuan-shape'){
    const event=p.waitForEvent('popup');
    await click('#preview');
    const preview=await event;
    try{
     await preview.waitForURL(/\/characters\/\?localJob=/);
     await preview.waitForFunction(()=>document.querySelector('#characterSummary').textContent.includes('頂点'));
     assert(await preview.locator('#characterCanvas canvas').isVisible());
     assert.equal((await state()).views.length,2,'same local job served the browser 3D preview');
     if(process.env.SHOTS)await preview.screenshot({path:path.join(process.env.SHOTS,'mock-3d-preview.png')});
    }finally{await preview.close();}
   }
   if(process.env.SHOTS)await p.screenshot({path:path.join(process.env.SHOTS,'mock-'+wf+'.png')});
  }

  await ready('hold');
  const retained=new Set((await state()).unrelated);
  const held=await choose(),job=await run();
  assert.equal(job.code,201);
  await verifyGraph('hunyuan-shape',held,job);
  const stopped=p.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname.endsWith('/'+job.id+'/cancel'));
  await click('#cancel');
  const stopResponse=await stopped;
  assert.equal((await stopResponse.json()).state,'cancelled');
  const after=await state();
  assert.equal(after.cancels.length,1);
  assert.deepEqual(after.cancels[0].delete,Object.keys(after.jobs),'only this bridge job can be dequeued');
  assert.deepEqual(new Set(after.unrelated),retained);

  const missing=await ready('missing-models');
  assert(missing.connected&&missing.workflows.every(x=>!x.available&&x.missing.length>=1));
  await el('#sourceImage').setInputFiles({name:'QA.png',mimeType:'image/png',buffer:await png()});
  assert(await el('#generate').isDisabled());
  assert.equal(Object.keys((await state()).uploads).length,0);

  const offline=await ready('unavailable');
  assert.equal(offline.connected,false);
  assert(await el('#generate').isDisabled());

  await ready('submit-error');await choose();
  const rejected=await run();
  assert(rejected.code>=400&&(await state()).rejected.length===0);

  for(const mode of ['execution-error','alien-history']){
   await ready(mode);await choose();
   const doomed=await run();assert.equal(doomed.code,201);
   await terminal(doomed,['failed']);
   assert.equal((await state()).views.length,0,'invalid output must not be fetched');
   assert(!await el('#download').isVisible()||await el('#download').isDisabled());
  }
  await ready('bad-queue');await choose();
  const broken=await run();assert.equal(broken.code,201);
  const q=await fetch(new URL('/api/jobs/'+broken.id,url));
  assert.equal(q.status,502,'malformed attached queue should produce a controlled error, not disconnect');
  assert.match((await q.json()).error,/キュー|queue/i);
  assert.deepEqual(errors,[]);
  assert.deepEqual(remote,[],'no external browser request');
  console.log('mock browser checks passed (no GPU exercised)');
 }finally{
  await browser.close();
  await fetchMock('/mock/mode','ok').catch(()=>{});
 }
})().catch(e=>{console.error(e);process.exitCode=1;});
