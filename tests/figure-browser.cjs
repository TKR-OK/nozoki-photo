// Optional Chromium integration. Install playwright + pngjs; serve the repository over localhost.
// TEST_URL, CHROME_BIN and SHOTS are optional. Set PORTRAIT to a local photo to run the genuine
// cutout + pose + template fitting path after the sample. TEST_PROXY is for a local test proxy only.
const assert=require('node:assert/strict');
const {chromium,devices}=require('playwright');
const {PNG}=require('pngjs'), fs=require('node:fs');
const path=require('node:path');
const url=process.env.TEST_URL||'http://127.0.0.1:8722/';
const diff=(a,b)=>{let n=0;for(let i=0;i<a.data.length;i+=4)if(Math.abs(a.data[i]-b.data[i])+Math.abs(a.data[i+1]-b.data[i+1])+Math.abs(a.data[i+2]-b.data[i+2])>18)n++;return n};
(async()=>{
const browser=await chromium.launch({executablePath:process.env.CHROME_BIN,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader',...(process.env.TEST_PROXY?['--ignore-certificate-errors','--proxy-server='+process.env.TEST_PROXY]:[])]});
try{
const page=await browser.newPage({...devices['iPad Mini'],defaultBrowserType:undefined});page.setDefaultTimeout(12000);
const errors=[];page.on('pageerror',e=>errors.push(e.message));
const el=s=>page.locator(s), tap=s=>el(s).tap(), txt=s=>el(s).textContent();
const shot=async(name,sel='#scene')=>{await page.waitForTimeout(200);const a=await el(sel).screenshot({scale:'css'});if(process.env.SHOTS)fs.writeFileSync(path.join(process.env.SHOTS,name+'.png'),a);return PNG.sync.read(a);};
const action=async(s)=>{const t=Date.now();await tap(s);await el('#progress').waitFor({state:'hidden',timeout:120000});console.log(s,Date.now()-t,await txt('#toast'));};
await page.goto(url);
{
 await tap('#figureSample');
 assert.match(await txt('#label'),/AOI/);console.log('sample',await txt('#figureInfo'));assert.match(await txt('#figureInfo'),/頂点.*サンプル/);
 const f=await shot('aoi-face');
 for(const d of [45,90,-90,0]){await tap('[data-deg="'+d+'"]');const n=diff(f,await shot('aoi-'+d));console.log('angle',d,n);assert(d===0?n<80:n>1000);}
 if(!await el('#figureOptions').evaluate(e=>e.open)) await tap('#figureOptions summary');
 await el('#figureWire').check();const wire=diff(f,await shot('aoi-wire'));assert(wire>100);console.log('wire diff',wire);
 await el('#figureWire').uncheck();await el('#figurePreset').selectOption('balanced');const a=await shot('aoi-standard');
 await el('#figurePreset').selectOption('feminine');const p=await shot('aoi-figure-style');assert(diff(a,p)>100);console.log('preset diff',diff(a,p));
 await el('#figShoulders').fill('125');await el('#figShoulders').dispatchEvent('change');const custom=await shot('aoi-custom');assert(diff(p,custom)>100);
 await tap('#figureAdjust');await el('#figureJoint').selectOption('11');const before=await shot('aoi-joints','#paint');
 const box=await el('#paint').boundingBox();const cdp=await page.context().newCDPSession(page);const x=box.x+box.width*413/750,y=box.y+box.height*121/548;for(const [type,touchPoints] of [['touchStart',[{x,y}]],['touchMove',[{x:x+12,y:y-3}]],['touchEnd',[]]])await cdp.send('Input.dispatchTouchEvent',{type,touchPoints});
 assert(await el('#undo').isEnabled());assert(diff(before,await shot('aoi-joint-new','#paint'))>5);
 await tap('#undo');await tap('#apply');assert.match(await txt('#figureInfo'),/頂点/);
 await tap('#fromPixels');assert.equal(await el('#fromPixels').getAttribute('aria-pressed'),'true');const pix=await shot('aoi-pixels');
 await tap('#fromFigure');assert.equal(await el('#fromFigure').getAttribute('aria-pressed'),'true');assert(diff(pix,await shot('aoi-figure-restored'))>100);
 const menu=async s=>{await tap('#more');await tap(s);};
 await menu('#save');await page.waitForFunction(()=>document.querySelector('#toast').textContent.includes('保存しました'));
 await menu('#load');await tap('#items .item button:first-child');await page.waitForFunction(()=>document.querySelector('#label').textContent.includes('保存作品'));
 assert.equal(await el('#figurePreset').inputValue(),'feminine');
 assert.equal(await el('#figShoulders').inputValue(),'125');
 assert.match(await txt('#figureInfo'),/頂点/);
 for(const [width,height] of [[744,1133],[1133,744]]){await page.setViewportSize({width,height});assert(await el('#scene').isVisible());}
 assert.deepEqual(errors,[]);
 console.log('figure sample checks passed');
}
if(process.env.PORTRAIT){
 await page.setInputFiles('#file',process.env.PORTRAIT);
 await page.waitForFunction(()=>document.querySelector('#label').textContent==='マイ画像');
 await tap('#outline');await action('#person');assert.match(await txt('#toast'),/抽出結果/);await tap('#apply');
 await action('#figureFit');
 console.log('real photo',await txt('#figureInfo'));
 assert.match(await txt('#figureInfo'),/頂点/);
 for(const d of [0,45,90]){await tap('[data-deg="'+d+'"]');await shot('real-'+d);}
 assert.deepEqual(errors,[]);
}
}finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
