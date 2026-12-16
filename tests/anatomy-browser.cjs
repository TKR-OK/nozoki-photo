// Optional Chromium integration. Install playwright + pngjs; serve the project over localhost.
// TEST_URL, CHROME_BIN, SHOTS and optional PORTRAIT (local .jpg/.png).
// Set AI_DIRECT=1 to exercise real CDN model assets on PORTRAIT after testing a failed download.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { chromium, devices } = require('playwright');
const { PNG } = require('pngjs');
const url = process.env.TEST_URL || 'http://127.0.0.1:8722/';
function diff(a,b){
 assert.equal(a.width,b.width);assert.equal(a.height,b.height);
 let changed=0;
 for(let i=0;i<a.data.length;i+=4) if(Math.abs(a.data[i]-b.data[i])+Math.abs(a.data[i+1]-b.data[i+1])+Math.abs(a.data[i+2]-b.data[i+2])>18) changed++;
 return changed;
}
(async()=>{
 const browser=await chromium.launch({
   executablePath:process.env.CHROME_BIN,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader',
   ...(process.env.TEST_PROXY?['--proxy-server='+process.env.TEST_PROXY,'--ignore-certificate-errors']:[])]
 });
 try{
   const page=await browser.newPage({...devices['iPad Mini'],defaultBrowserType:undefined});
   page.setDefaultTimeout(15000);
   const errors=[],external=[];
   page.on('pageerror',e=>errors.push(e.message));
   page.on('request',r=>{if(new URL(r.url()).origin!==new URL(url).origin)external.push(r.method());});
   const el=s=>page.locator(s), tap=s=>el(s).tap(), txt=s=>el(s).textContent();
   const menu=async s=>{await tap('#more');await tap(s);};
   const shot=async(s,name)=>{
      await page.waitForTimeout(160);
      const raw=await el(s).screenshot({scale:'css'});
      if(process.env.SHOTS)fs.writeFileSync(process.env.SHOTS+'/'+name+'.png',raw);
      return PNG.sync.read(raw);
   };
   await page.goto(url);
   await tap('#fullSample');
   assert.match(await txt('#label'),/全身サンプル/);
   assert.match(await txt('#partsInfo'),/サンプル/);
   assert.deepEqual(external,[],'the artwork and its annotations are bundled and local');
   const front=await shot('#scene','ren-front');
   await el('#partView').check();
   await el('#partViewKind').selectOption('anatomy');
   assert.match(await txt('#partsLegend'),/頭|胴/);
   assert.match(await txt('#partsLegend'),/脚|すね|足/);
   const anatomy=await shot('#scene','ren-anatomy');
   assert(diff(front,anatomy)>1000);
   await el('#partViewKind').selectOption('material');
   assert.match(await txt('#partsLegend'),/髪|服/);
   assert(diff(anatomy,await shot('#scene','ren-material'))>500);
   await el('#partView').uncheck();
   for(const deg of [45,90,-90,0]){
     await tap('[data-deg="'+deg+'"]');
     const delta=diff(front,await shot('#scene','ren-'+deg));
     assert(deg===0?delta<100:delta>1000);
   }
   if(!await el('#advanced').evaluate(e=>e.open))await tap('#advanced summary');
   await el('#overlap').waitFor();
   const overlapText=await txt('#overlapInfo');
   const old=await el('#overlap').isChecked();assert(old);
   await tap('[data-deg="45"]');
   const on=await shot('#scene','overlap-on');
   await el('#overlap').uncheck();assert.match(await txt('#overlapInfo'),/オフ/);
   const overlapPixels=diff(on,await shot('#scene','overlap-off'));
   console.log('overlap pixels',overlapPixels,overlapText);
   assert.match(overlapText,/別の面/,'sample foreground layer must be present');
   assert(overlapPixels>20,'sample foreground layer should affect the view');
   await el('#overlap').check();
   await tap('#reset');
   await tap('#partFix');
   const skel=await shot('#paint','ren-joints');
   await el('#jointView').uncheck();
   assert(diff(skel,await shot('#paint','ren-no-joints'))>30);
   await el('#partKind').selectOption('anatomy');
   const opts=await el('#partSelect option').evaluateAll(xs=>xs.map(x=>x.value));
   assert(opts.length>=8);
   await el('#partSelect').selectOption(opts.at(-1));
   const box=await el('#paint').boundingBox();
   await page.touchscreen.tap(box.x+box.width*.50,box.y+box.height*.35);
   assert(await el('#undo').isEnabled());
   await tap('#undo');assert(await el('#undo').isDisabled());
   await page.touchscreen.tap(box.x+box.width*.50,box.y+box.height*.35);
   await tap('#apply');
   assert(await el('#scene').isVisible());
   await menu('#save');
   await page.waitForFunction(()=>document.querySelector('#toast').textContent.includes('保存しました'));
   await menu('#load');await tap('#items .item button:first-child');
   await page.waitForFunction(()=>document.querySelector('#label').textContent.includes('保存作品'));
   assert.match(await txt('#partsInfo'),/サンプル/);
   if(process.env.AI_DIRECT){
     // Start with a pristine sample, not the deliberately mispainted saved copy.
     await tap('#fullSample');
     const start=Date.now();await tap('#parts');
     await el('#progress').waitFor({state:'hidden',timeout:120000});
     const status=await txt('#toast');
     console.log('CG classification ms',Date.now()-start,status);
     assert.match(status,/推定しました|分類しました/);
     await el('#partView').check();
     const cgLegend=await txt('#partsLegend');
     console.log('CG classification legend',cgLegend);
     await shot('#scene','ren-cg-ai');
   }
   if(process.env.PORTRAIT){
     await page.setInputFiles('#file',process.env.PORTRAIT);
     if(await el('#confirm').isVisible()) await tap('#yes');
     await page.waitForFunction(()=>document.querySelector('#label').textContent.includes('マイ画像'));
     await page.route('https://**/*',r=>r.abort());
     await tap('#parts');
     await el('#progress').waitFor({state:'hidden'});
     assert(await el('#open').isEnabled());
     assert.match(await txt('#label'),/マイ画像/);
     await page.unroute('https://**/*');
     if(process.env.AI_DIRECT){
       const start=Date.now();await tap('#parts');
       await el('#progress').waitFor({state:'hidden',timeout:120000});
       console.log('photo classification ms',Date.now()-start,await txt('#toast'));
       await el('#partView').check();
       const photoLegend=await txt('#partsLegend');
       console.log('photo classification legend',photoLegend);
       assert.match(photoLegend,/頭|胴|上腕|前腕|脚/);
       await shot('#scene','photo-ai');
     }
   }
   for(const [width,height] of [[744,1133],[1133,744]]){
      await page.setViewportSize({width,height});
      const dimensions=await page.evaluate(()=>[document.body.scrollWidth,document.documentElement.clientWidth,document.querySelector('#scene').clientHeight]);
      assert.equal(dimensions[0],dimensions[1]);assert(dimensions[2]>170);
   }
   assert(!external.some(m=>m!=='GET'),'no image upload');
   assert.deepEqual(errors,[]);
   console.log('anatomy browser checks passed');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
