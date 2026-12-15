// Optional Chromium E2E. npm i playwright pngjs; set CHROME_BIN as needed.
// Serve the repository over localhost (TEST_URL, default http://127.0.0.1:8722).
// PORTRAIT should point to a local JPEG/PNG. AI_MIRROR maps external asset URLs to local paths via JSON.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { chromium, devices } = require('playwright');
const { PNG } = require('pngjs');
const url = process.env.TEST_URL || 'http://127.0.0.1:8722/';
const shot = async (page, name) => {
  await page.waitForTimeout(200);
  const bytes = await page.locator('#scene').screenshot();
  if (process.env.SHOTS) fs.writeFileSync(process.env.SHOTS + '/' + name + '.png', bytes);
  return PNG.sync.read(bytes);
};
function changed(a, b) {
  assert.equal(a.width, b.width);
  assert.equal(a.height, b.height);
  let count=0;
  for (let i=0; i<a.data.length; i+=4)
    if ([0,1,2].reduce((n,d) => n + Math.abs(a.data[i+d]-b.data[i+d]),0)>18) count++;
  return count;
}
async function run() {
  const browser = await chromium.launch({executablePath:process.env.CHROME_BIN,
    args:['--use-angle=swiftshader','--enable-unsafe-swiftshader',
      ...(process.env.TEST_PROXY?['--proxy-server='+process.env.TEST_PROXY,'--ignore-certificate-errors']:[])]});
  try {
    const p = await browser.newPage({ ...devices['iPad Mini'], defaultBrowserType:undefined });
    p.setDefaultTimeout(15000);
    const pageErrors=[], requests=[];
    p.on('pageerror', err => pageErrors.push(err.message));
    p.on('request', req => {if (!req.url().startsWith(new URL(url).origin + '/')) requests.push(req);});
    const click = (s) => p.locator(s).click();
    const pressed = async (s) => assert.equal(await p.locator(s).getAttribute('aria-pressed'),'true');
    const start = Date.now();
    await p.goto(url, {waitUntil:'domcontentloaded'});
    await p.locator('#scene').waitFor();
    const front=await shot(p,'front');
    console.log('entry boot + capture ms',Date.now()-start);
    assert(await p.locator('#open').isEnabled());
    assert.equal(requests.length,0,'initial sample should require no external requests');
    const label = await p.locator('#label').textContent();
    for(const angle of [45,90,-90,0]){
      const selector='[data-deg="'+angle+'"]';
      await click(selector); await pressed(selector);
      const rendered=await shot(p,'angle'+angle);
      const d=changed(front,rendered);
      console.log('angle', angle, 'pixel delta', d);
      assert(angle===0?d<front.width*front.height*.005:d>front.width*front.height*.02);
    }
    const partView=p.locator('#partView');
    if(!await partView.isChecked())await partView.check();
    assert(await p.locator('#partsLegend').isVisible());
    const colors=await shot(p,'part-overlay');
    assert(changed(front,colors)>front.width*front.height*.015);
    await partView.uncheck();
    if (!await p.locator("#advanced").evaluate(el=>el.open)) await click("#advanced summary");
    const visualToggles=['#shadow'];
    assert.equal(await p.locator('#folds').isVisible(),false,'relief toggle requires depth');
    for(const selector of visualToggles){
      const checkbox=p.locator(selector);
      const original=await checkbox.isChecked();
      const baseline=await shot(p,'toggle-before'+selector.slice(1));
      await checkbox.setChecked(!original);
      assert.equal(await checkbox.isChecked(),!original);
      await click('#shake');
      await shot(p,'toggle-active-'+selector.slice(1));
      await click('#reset');
      const delta=changed(baseline,await shot(p,'toggle-after-'+selector.slice(1)));
      console.log(selector,'resting delta pixels',delta);
      await checkbox.setChecked(original);
    }
    await click('#material');
    assert(await p.locator('#paint').isVisible());
    const box=await p.locator('#paint').boundingBox();
    await p.touchscreen.tap(box.x+box.width*.51,box.y+box.height*.46);
    assert(await p.locator('#undo').isEnabled());
    await click('#undo');
    assert(await p.locator('#undo').isDisabled());
    await p.touchscreen.tap(box.x+box.width*.51,box.y+box.height*.46);
    await click('#apply');
    assert(await p.locator('#scene').isVisible());
    await click('#reset');

    const fail = async ()=>{
      await p.route('https://**/*',r=>r.abort());
      const before=await p.locator('#label').textContent(),t=Date.now();
      await click('#parts');
      await p.locator('#progress').waitFor({state:'hidden',timeout:30000});
      console.log('classification offline ms',Date.now()-t,'status',await p.locator('#toast').textContent());
      assert.equal(await p.locator('#label').textContent(),before);
      assert(await p.locator('#open').isEnabled());
      assert(await p.locator('#scene').isVisible());
      await p.unroute('https://**/*');
    };
    if(process.env.PORTRAIT){
      await p.setInputFiles('#file',process.env.PORTRAIT);
      const modal=p.locator('dialog[open]');
      try {
        await modal.waitFor({state:'visible',timeout:1000});
        const accept=modal.locator('#yes');
        await accept.click();
      } catch(e) {
        if(e.name!=='TimeoutError') throw e;
      }
      await p.waitForFunction(()=>document.querySelector('#label').textContent.includes('マイ画像'));
      await shot(p,'photo');
      await fail();
      if(process.env.AI_MIRROR||process.env.AI_DIRECT){
        if(process.env.AI_MIRROR){
        const routes=JSON.parse(fs.readFileSync(process.env.AI_MIRROR,'utf8'));
        await p.route('https://**/*',r=>{
          const req=r.request(), pathname=new URL(req.url()).pathname;
          const path=routes[req.url()]||routes[pathname];
          return path?r.fulfill({path,headers:{'access-control-allow-origin':'*'}}):r.abort();
        });
        }
        const t=Date.now();
        await click('#parts');
        await p.locator('#progress').waitFor({state:'hidden',timeout:120000});
        const status=await p.locator('#toast').textContent();
        console.log('classification actual model ms',Date.now()-t,'status',status);
        assert.match(status,/反映|推定しました|分類しました/);
        await partView.check();
        assert(await p.locator('#partsLegend').isVisible());
        await click('[data-deg="45"]');await shot(p,'photo-classified-45');
        if(process.env.DEPTH_DIRECT){
          const started=Date.now(); await click('#ai');
          await p.locator('#progress').waitFor({state:'hidden',timeout:120000});
          console.log('depth actual model ms',Date.now()-started,'status',await p.locator('#toast').textContent());
          await p.locator('#folds').waitFor();
          const enabled=await p.locator('#folds').isChecked();
          const folded=await shot(p,'depth-relief-before');
          await p.locator('#folds').setChecked(!enabled);
          const delta=changed(folded,await shot(p,'depth-relief-after'));
          console.log('depth-fold toggle pixel delta',delta);
          assert(delta>10);
        }
      }
    } else if(await p.locator('#parts').isEnabled()) await fail();

    for(const [width,height] of [[744,1133],[1133,744]]) {
      await p.setViewportSize({width,height});
      await p.waitForTimeout(250);
      const [scrollWidth,clientWidth,sceneHeight]=await p.evaluate(()=>[document.body.scrollWidth,document.documentElement.clientWidth,document.querySelector('#scene').clientHeight]);
      assert.equal(scrollWidth,clientWidth,'no horizontal overflow on emulated iPad Mini');
      assert(sceneHeight>170);
    }
    for (const r of requests) assert.equal(r.method(),'GET','no external image upload');
    assert.deepEqual(pageErrors,[]);
    console.log('material browser checks passed:',label);
  } finally {await browser.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
