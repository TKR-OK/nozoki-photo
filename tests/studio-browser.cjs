// Optional integration smoke test: npm i -D playwright pngjs
// Serve the repository over localhost. TEST_URL and CHROME_BIN may be set.
const {chromium}=require('playwright'),{PNG}=require('pngjs'),assert=require('node:assert/strict');
(async()=>{
  const browser=await chromium.launch({
    ...(process.env.CHROME_BIN?{executablePath:process.env.CHROME_BIN}:{}),
    args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']
  });
  try{
    const p=await browser.newPage({viewport:{width:1024,height:768},hasTouch:true});
    const errors=[],network=[];
    p.setDefaultTimeout(12000);
    p.on('pageerror',e=>{console.error(e);errors.push(e);});
    p.on('request',r=>{if(r.url().startsWith('https:'))network.push(r.method());});
    await p.goto(process.env.TEST_URL||'http://127.0.0.1:8722/');
    const pause=ms=>p.waitForTimeout(ms);
    const click=selector=>p.click(selector);
    const menu=async id=>{await click('#more');await click('#'+id);};
    async function screen(name){
      await pause(200);
      const bytes=await p.locator('#scene').screenshot();
      if(process.env.SHOTS)require('node:fs').writeFileSync(process.env.SHOTS+'/'+name+'.png',bytes);
      return PNG.sync.read(bytes);
    }
    const diff=(a,b)=>{
      let d=0;
      for(let i=32*a.width*4;i<a.data.length;i+=4)if(Math.abs(a.data[i]-b.data[i])+Math.abs(a.data[i+1]-b.data[i+1])>18)d++;
      return d;
    };
    const bounds=image=>{
      let l=Infinity,r=-Infinity,n=0;
      for(let i=0;i<image.data.length;i+=4)if(image.data[i]-image.data[i+2]>35){
        const x=i/4%image.width;l=Math.min(x,l);r=Math.max(x,r);n++;
      }
      return {width:r-l+1,count:n};
    };
    await pause(400);assert.equal(await p.isEnabled('#open'),true);
    const initial=await screen('MIRA');
    const box=await p.locator('#scene').boundingBox(),x=box.x+box.width/2,y=box.y+box.height*.39;
    await p.mouse.move(x,y);await p.mouse.down();await p.mouse.move(x+48,y+12,{steps:4});
    const changed=await screen('drag');await p.mouse.up();const change=diff(initial,changed);
    console.log('drag changed pixels',change);assert(change>350);
    await click('#reset');await click('#material');await click('#negative');await p.mouse.click(x,y);
    assert(await p.isEnabled('#undo'));await click('#undo');assert(await p.isDisabled('#undo'));
    await p.mouse.click(x,y);await click('#apply');await menu('save');await pause(500);
    await menu('sphere');assert.equal(await p.textContent('#label'),'半球');
    const widths=[];
    for(const angle of [0,45,90,-90]){
      await click('[data-deg="'+angle+'"]');widths.push(bounds(await screen('sphere'+angle)).width);
    }
    console.log('rendered widths 0/45/90/-90',widths);
    assert(widths[0]>200);assert(Math.abs(widths[2]/widths[0]-.5)<.05);
    assert(Math.abs(widths[3]-widths[2])<5);
    assert(Math.abs(widths[1]/widths[0]-.854)<.055);
    await menu('load');await click('.item button:first-child');await p.waitForFunction(()=>document.getElementById('label').textContent==='保存作品');
    await click('#outline');await click('#clear');await click('#apply');
    assert(await p.isVisible('#editor'));await click('#undo');await click('#cancel');
    await click('#turn');await p.mouse.move(x,y);await p.mouse.down();await p.mouse.move(x-110,y);await p.mouse.up();
    await click('#reset');
    const cdp=await p.context().newCDPSession(p);
    const touch=(type,touchPoints)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints});
    const two=d=>[{x:x-d,y,id:1},{x:x+d,y,id:2}];
    await touch('touchStart',two(48));await touch('touchMove',two(76));await touch('touchEnd',[]);
    const zoom=await screen('pinch');const pinchDelta=diff(initial,zoom);
    console.log('pinch changed pixels',pinchDelta);assert(pinchDelta>12000);
    await click('#reset');await pause(1200);
    assert(diff(initial,await screen('reset'))<80);
    await p.route('https://**/*',r=>r.abort());await click('#ai');
    await p.waitForFunction(()=>document.querySelector('#progress').hidden);
    assert.equal(await p.textContent('#label'),'保存作品');
    await p.unroute('https://**/*');assert(!network.some(m=>m!=='GET'));
    if(process.env.PORTRAIT){
      await p.setInputFiles('#file',process.env.PORTRAIT);
      await p.waitForFunction(()=>document.getElementById('label').textContent==='マイ画像');
      console.log('photo import passed');await screen('input');
      if(process.env.CUTOUT_MIRROR){
        await p.route('https://**/*',async r=>{
          const key=new URL(r.request().url()).pathname.split('/').pop();
          const target=key==='selfie_segmenter.tflite'?'selfie.tflite':key==='vision_bundle.mjs'?key:'wasm/'+key;
          await r.fulfill({path:process.env.CUTOUT_MIRROR+'/'+target,headers:{'access-control-allow-origin':'*'}});
        });
        await click('#outline');await click('#person');await p.waitForFunction(()=>document.querySelector('#progress').hidden);
        console.log('cutout result',await p.textContent('#toast'));assert(await p.isEnabled('#undo'));
        await click('#apply');await click('[data-deg="45"]');await screen('photo45');
      }
    }
    const download=p.waitForEvent('download');await menu('png');const png=PNG.sync.read(require('node:fs').readFileSync(await (await download).path()));assert(png.data.some((v,i)=>i%4===3&&v>0));
    for(const [width,height] of [[744,1133],[1133,744],[390,844],[844,390]]){
      await p.setViewportSize({width,height});await pause(250);
      const m=await p.evaluate(()=>[document.body.scrollWidth,document.documentElement.clientWidth,document.querySelector('#scene').clientHeight]);
      assert.equal(m[0],m[1]);assert(m[2]>170);
    }
    assert.deepEqual(errors,[]);console.log('browser checks passed');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
