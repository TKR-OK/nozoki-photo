// Optional Chromium E2E: install playwright and pngjs, serve this repository.
// TEST_URL (default http://127.0.0.1:8722/), CHROME_BIN, SHOTS and TEST_PROXY are optional.
// PORTRAIT is a local upright clothed photo (an oblique pose is useful).
// BASELINE_URL optionally points to a separate server containing an untouched v1.4 checkout.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {chromium,devices}=require('playwright'),{PNG}=require('pngjs');
const url=process.env.TEST_URL||'http://127.0.0.1:8722/';
function pixelDelta(a,b){
 assert.equal(a.width,b.width);assert.equal(a.height,b.height);
 let n=0;
 for(let i=96*a.width*4;i<a.data.length;i+=4)
   if(Math.abs(a.data[i]-b.data[i])+Math.abs(a.data[i+1]-b.data[i+1])+Math.abs(a.data[i+2]-b.data[i+2])>18)n++;
 return n;
}
async function legacyDoesNotFit(browser){
 if(!process.env.BASELINE_URL)return;
 const p=await browser.newPage();
 try{
  await p.goto(process.env.BASELINE_URL);
  const results=await p.evaluate(async()=>{
   const {figureSample,figurePoints}=await import('./studio/figure-sample.mjs');
   const {fitFigure}=await import('./studio/figure.mjs');
   const raw=figureSample(),canvas=document.createElement('canvas');
   return [335,500].map(bottom=>{
    const width=452,left=154,scale=232/Math.max(width,bottom);
    const w=canvas.width=Math.round(width*scale),h=canvas.height=Math.round(bottom*scale);
    const ctx=canvas.getContext('2d');ctx.drawImage(raw,left,0,width,bottom,0,0,w,h);
    const rgba=ctx.getImageData(0,0,w,h).data;
    const mask=Uint8Array.from({length:w*h},(_,i)=>rgba[4*i+3]);
    const points=figurePoints(raw.width,raw.height).map(p=>{
     const x=(p.x-left)*scale,y=p.y*scale,visible=x>=0&&x<w&&y>=0&&y<h?1:0;
     return {...p,x,y,visibility:visible,presence:visible};
    });
    const old=fitFigure({w,h,mask,points,pointsInImage:true,normalized:false});
    return {bottom,shoulders:[11,12].every(i=>points[i].visibility),ankles:[27,28].some(i=>points[i].visibility),vertices:old?.positions.length/3||0};
   });
  });
  assert(results.every(x=>x.shoulders&&!x.ankles&&x.vertices===0));
  console.log('v1.4 crop reproduction',results);
 }finally{await p.close();}
}
(async()=>{
 const browser=await chromium.launch({
  executablePath:process.env.CHROME_BIN,
  args:['--use-angle=swiftshader','--enable-unsafe-swiftshader',
   ...(process.env.TEST_PROXY?['--proxy-server='+process.env.TEST_PROXY,'--ignore-certificate-errors']:[])],
 });
 try{
  await legacyDoesNotFit(browser);
  const p=await browser.newPage({...devices['iPad Mini'],defaultBrowserType:undefined});
  const errors=[],externals=[];p.setDefaultTimeout(15000);
  p.on('pageerror',e=>errors.push(e.message));
  p.on('request',r=>{if(r.url().startsWith('https:')&&new URL(r.url()).origin!==new URL(url).origin)externals.push(r.method());});
  const el=s=>p.locator(s),tap=s=>el(s).tap(),txt=s=>el(s).textContent();
  const confirm=async()=>{
   if(await el('#confirm').isVisible())await tap('#yes');
  };
  const menu=async s=>{await tap('#more');await tap(s);};
  const shot=async(name,selector='#scene')=>{
   await p.waitForTimeout(180);
   const bytes=await el(selector).screenshot({scale:'css'});
   if(process.env.SHOTS)fs.writeFileSync(path.join(process.env.SHOTS,name+'.png'),bytes);
   return PNG.sync.read(bytes);
  };
  const ensureFigure=async()=>assert.equal(await el('#fromFigure').getAttribute('aria-pressed'),'true');
  const step=async n=>assert.equal(await el('#fitStage').getAttribute('data-step'),String(n));
  const takeAngles=async(name)=>{
   await tap('[data-deg="0"]');const front=await shot(name+'-0');
   for(const angle of [45,90,-90]) {
    await tap('[data-deg="'+angle+'"]');
    const v=await shot(name+'-'+angle);
    assert(pixelDelta(front,v)>500,name+' silhouette must change at '+angle);
   }
   await tap('[data-deg="0"]');assert(pixelDelta(front,await shot(name+'-front-reset'))<100);
  };
  const reopen=async()=>{
   await menu('#save');
   await p.waitForFunction(()=>document.querySelector('#toast').textContent.includes('保存しました'));
   await menu('#load');await el('#items .item button:first-child').first().tap();
   await p.waitForFunction(()=>document.querySelector('#label').textContent.includes('保存作品'));
   await ensureFigure();
  };
  const importData=async (data,name)=>{
   const buffer=Buffer.from(data.split(',')[1],'base64');
   await p.setInputFiles('#file',{name:name+'.png',mimeType:'image/png',buffer});
   await confirm();
   await p.waitForFunction(()=>document.querySelector('#label').textContent.includes('マイ画像'));
  };
  const cutout=async()=>{
   await tap('#outline');await tap('#person');
   await el('#progress').waitFor({state:'hidden',timeout:120000});
   assert.match(await txt('#toast'),/抽出結果/);
   await tap('#apply');
  };
  const fit=async({name,framing,ai=false,cropBottom=0})=>{
   await tap('#figureStart');await step(1);
   await el('#fitFraming').selectOption(framing);
   await tap('#fitNext');await step(2);
   if(cropBottom){
    await el('#fitChildren').uncheck();
    const canvas=await el('#paint').boundingBox();
    const extent=.95*Math.min(canvas.width/452,canvas.height/cropBottom);
    const ox=canvas.x+(canvas.width-452*extent)/2,oy=canvas.y+(canvas.height-cropBottom*extent)/2;
    for(const [id,x,y] of [[0,381,137],[11,464,232],[12,294,232]]){
     await el('#fitJoint').selectOption(String(id));
     await p.touchscreen.tap(ox+(x-154)*extent,oy+y*extent);
    }
    await shot(name+'-placed','#paint');
   }
   if(ai){
    const start=Date.now();await tap('#fitAi');
    await p.waitForFunction(()=>!document.querySelector('#fitAi').disabled,null,{timeout:120000});
    console.log(name,'AI ms',Date.now()-start,await txt('#fitBoneInfo'));
    assert.match(await txt('#fitBoneInfo'),/提案しました/);
   }
   await tap('#fitNext');await step(3);
   const result=await txt('#fitResult');
   console.log(name,framing,result);
   assert.match(result,/頂点/);
   assert(await el('#fitApply').isEnabled());
   await tap('#fitReviewSide');await shot(name+'-review-side','#paint');
   await tap('#fitApply');await el('#scene').waitFor();await ensureFigure();
   if(name.includes('crop')||name.includes('shoulders')||name.includes('torso'))
    assert.match(await txt('#figureInfo'),/上半身/);
  };
  await p.goto(url);
  await tap('#figureSample');assert.match(await txt('#label'),/AOI/);
  await ensureFigure();
  await fit({name:'aoi-full',framing:'full'});
  await takeAngles('aoi-full');
  await reopen();
  if(await el('#upperSampleMenu').count()){
   await menu('#upperSampleMenu');await ensureFigure();
   assert.match(await txt('#figureInfo'),/上半身/);
   await takeAngles('upper-shortcut');
  }
  for(const [name,bottom,framing] of [['aoi-shoulders',335,'upper'],['aoi-torso',500,'auto']]){
   const data=await p.evaluate(async bottom=>{
    const {figureSample}=await import('./studio/figure-sample.mjs');
    const raw=figureSample(),c=document.createElement('canvas');c.width=452;c.height=bottom;
    c.getContext('2d').drawImage(raw,154,0,452,bottom,0,0,452,bottom);
    return c.toDataURL('image/png');
   },bottom);
   await importData(data,name);
   await fit({name,framing,cropBottom:bottom});
   await takeAngles(name);
   if(bottom===335){
    await reopen();await tap('#figureStart');await step(1);
    assert.equal(await el('#fitFraming').inputValue(),framing);
    await tap('#fitAbort');await ensureFigure();
   }
  }
  if(process.env.PORTRAIT){
   await p.setInputFiles('#file',process.env.PORTRAIT);await confirm();
   await p.waitForFunction(()=>document.querySelector('#label').textContent.includes('マイ画像'));
   await cutout();
   await fit({name:'photo-full',framing:'full',ai:true});
   await takeAngles('photo-full');
   const jpg=fs.readFileSync(process.env.PORTRAIT).toString('base64');
   const data=await p.evaluate(async jpg=>{
    const im=new Image();im.src='data:image/jpeg;base64,'+jpg;await im.decode();
    const c=document.createElement('canvas');c.width=im.width;c.height=Math.round(im.height*.47);
    c.getContext('2d').drawImage(im,0,0);
    return c.toDataURL('image/png');
   },jpg);
   await importData(data,'photo-crop');await cutout();
   await fit({name:'photo-crop',framing:'auto',ai:true});
   await takeAngles('photo-crop');
   await reopen();
  }
  for(const [width,height] of [[744,1133],[1133,744]]){
   await p.setViewportSize({width,height});
   const sizes=await p.evaluate(()=>[document.body.scrollWidth,document.documentElement.clientWidth,document.querySelector('#scene').clientHeight]);
   assert.equal(sizes[0],sizes[1]);assert(sizes[2]>170);
  }
  assert(!externals.some(x=>x!=='GET'),'photos must not be uploaded');
  assert.deepEqual(errors,[]);
  console.log('cropped figure browser checks passed');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
