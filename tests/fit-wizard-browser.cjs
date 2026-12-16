// Optional iPad-viewport Chromium E2E. Install playwright + pngjs, and serve the repository.
// TEST_URL defaults to http://127.0.0.1:8722/. CHROME_BIN and SHOTS are optional.
// PORTRAIT is a local, upright, fully clothed photo for the real model path.
// TEST_PROXY opts into a local test proxy.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {chromium,devices}=require('playwright'),{PNG}=require('pngjs');
function delta(a,b){
 assert.equal(a.width,b.width);assert.equal(a.height,b.height);
 let count=0;
 // Ignore status/title overlays at the top of the stage.
 for(let i=100*a.width*4;i<a.data.length;i+=4)
   if(Math.abs(a.data[i]-b.data[i])+Math.abs(a.data[i+1]-b.data[i+1])+Math.abs(a.data[i+2]-b.data[i+2])>18)count++;
 return count;
}
(async()=>{
 const browser=await chromium.launch({
   executablePath:process.env.CHROME_BIN,
   args:['--use-angle=swiftshader','--enable-unsafe-swiftshader',
    ...(process.env.TEST_PROXY?['--proxy-server='+process.env.TEST_PROXY,'--ignore-certificate-errors']:[])],
 });
 try{
 const url=process.env.TEST_URL||'http://127.0.0.1:8722/';
 const p=await browser.newPage({...devices['iPad Mini'],defaultBrowserType:undefined});
 const errors=[],externals=[];
 p.setDefaultTimeout(13000);
 p.on('pageerror',e=>errors.push(e.message));
 p.on('request',r=>{if(r.url().startsWith('https:')&&new URL(r.url()).origin!==new URL(url).origin)externals.push(r.method());});
 const el=s=>p.locator(s),tap=s=>el(s).tap(),txt=s=>el(s).textContent();
 const menu=async s=>{await tap('#more');await tap(s);};
 const shot=async(name,selector='#scene')=>{
  await p.waitForTimeout(180);
  const bytes=await el(selector).screenshot({scale:'css'});
  if(process.env.SHOTS)fs.writeFileSync(path.join(process.env.SHOTS,name+'.png'),bytes);
  return PNG.sync.read(bytes);
 };
 const slider=async(s,value)=>{await el(s).fill(String(value));await el(s).dispatchEvent('change');};
 const step=async n=>assert.equal(await el('#fitStage').getAttribute('data-step'),String(n));
 const confirm=async()=>{
   if(await el('#confirm').isVisible())await tap('#yes');
 };
 const assertFigure=async()=>assert.equal(await el('#fromFigure').getAttribute('aria-pressed'),'true');
 await p.goto(url);
 await tap('#figureSample');
 assert.match(await txt('#label'),/AOI/);
 await assertFigure();
 const initial=await shot('aoi-before');
 await tap('#figureStart');
 assert(await el('#paint').isVisible());await step(1);
 await el('#fitYaw').waitFor();
 const draft=await shot('aoi-neutral-setup','#paint');
 const initialYaw=+(await el('#fitYaw').inputValue());
 let yaw=initialYaw+15;
 const max=+(await el('#fitYaw').getAttribute('max'));
 if(yaw>max)yaw=initialYaw-15;
 await el('#fitYaw').press('ArrowRight');
 await p.waitForFunction(()=>!document.querySelector('#fitUndo').disabled);
 await tap('#fitUndo');
 assert.equal(+(await el('#fitYaw').inputValue()),initialYaw);
 await slider('#fitYaw',yaw);
 assert(delta(draft,await shot('aoi-yaw-setup','#paint'))>60);
 await tap('#fitNext');await step(2);
 await tap('#fitBack');await step(1);
 assert.equal(+(await el('#fitYaw').inputValue()),yaw);
 await tap('#fitAbort');
 await confirm();
 assert(await el('#scene').isVisible());
 await assertFigure();
 const unchanged=delta(initial,await shot('aoi-cancelled'));
 console.log('cancel pixel delta',unchanged);
 assert(unchanged<100);
 assert.equal(externals.length,0,'bundled sample flow does not fetch assets');

 await tap('#figureStart');await step(1);
 assert(await el('[data-fit-preset]').count()>=3);
 await slider('#fitYaw',yaw);
 await tap('#fitNext');await step(2);
 const joint=el('#fitJoint');
 await joint.selectOption('11');
 const bone=await shot('aoi-before-bone','#paint');
 const box=await el('#paint').boundingBox();
 const x=box.x+box.width*.55,y=box.y+box.height*.23;
 const cdp=await p.context().newCDPSession(p);
 for(const [type,touchPoints] of [['touchStart',[{x,y}]],['touchMove',[{x:x+8,y:y-3}]],['touchEnd',[]]])
   await cdp.send('Input.dispatchTouchEvent',{type,touchPoints});
 assert(await el('#fitUndo').isEnabled());
 assert(delta(bone,await shot('aoi-bone-moved','#paint'))>20);
 await tap('#fitUndo');
 await tap('#fitNext');await step(3);
 await el('#fitApply').waitFor();
 await shot('aoi-review','#paint');
 await tap('#fitReviewSide');
 assert.equal(await el('#fitReviewSide').getAttribute('aria-pressed'),'true');
 await shot('aoi-review-side',(await el('#paint').isVisible())?'#paint':'#scene');
 await tap('#fitReviewFront');
 await tap('#fitApply');
 await el('#scene').waitFor();
 await assertFigure();
 const changed=delta(initial,await shot('aoi-applied'));
 assert(changed>100,'yaw still affects the committed textured figure');
 console.log('applied angle pixel delta',changed);
 for(const deg of [45,90,-90,0]){
   const selector='[data-deg="'+deg+'"]';
   await tap(selector);
   assert.equal(await el(selector).getAttribute('aria-pressed'),'true');
   const changed=delta(initial,await shot('aoi-applied-'+deg));
   assert(changed>100);
 }

 await menu('#save');
 await p.waitForFunction(()=>document.querySelector('#toast').textContent.includes('保存しました'));
 const beforeLoad=await shot('aoi-before-load');
 await menu('#load');await tap('#items .item button:first-child');
 await p.waitForFunction(()=>document.querySelector('#label').textContent.includes('保存作品'));
 await assertFigure();
 const afterLoad=await shot('aoi-loaded');
 assert(delta(beforeLoad,afterLoad)<120);

 if(process.env.PORTRAIT){
   await p.setInputFiles('#file',process.env.PORTRAIT);
   await p.waitForFunction(()=>document.querySelector('#label').textContent.includes('マイ画像'));
   const action=async(s)=>{const t=Date.now();await tap(s);await el('#progress').waitFor({state:'hidden',timeout:120000});console.log(s,Date.now()-t,await txt('#toast'));};
   await tap('#outline');await action('#person');
   assert.match(await txt('#toast'),/抽出結果/);
   await tap('#apply');
   await tap('#figureStart');await tap('#fitNext');
   const start=Date.now();
   await tap('#fitAi');
   await p.waitForFunction(()=>!document.querySelector('#fitAi').disabled,null,{timeout:120000});
   console.log('optional photo pose',Date.now()-start,await txt('#fitBoneInfo'));
   assert.match(await txt('#fitBoneInfo'),/確かな関節だけ提案しました/);
   await tap('#fitNext');
   await tap('#fitApply');await el('#scene').waitFor();
   await assertFigure();
   for(const deg of [0,45,90]){await tap('[data-deg="'+deg+'"]');await shot('portrait-'+deg);}
 }
 for(const [width,height] of [[744,1133],[1133,744]]){
   await p.setViewportSize({width,height});
   const sizes=await p.evaluate(()=>[document.body.scrollWidth,document.documentElement.clientWidth,document.querySelector('#scene').clientHeight]);
   assert.equal(sizes[0],sizes[1]);assert(sizes[2]>170);
 }
 assert(!externals.some(x=>x!=='GET'),'photos must not be uploaded');
 assert.deepEqual(errors,[]);
 console.log('fit wizard browser checks passed');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
