// アプリの実際のフレーム・作品棚処理を、ブラウザを起動せず時刻と描画を代替して回帰確認。
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const html = readFileSync(new URL('../legacy.html', import.meta.url), 'utf8');
function block(a,b) {
  const start = html.indexOf(a), end = html.indexOf(b,start+1);
  assert.ok(start >= 0 && end > start, a);
  return html.slice(start,end);
}
const boot = block("document.addEventListener('visibilitychange', syncFrameLoop);","// 動作確認用");
const code = block('let anim = null;', 'function hudText()') + block('function closeShelf(){','function selectWork(') + block('async function showShelf(){','function workSize(') + boot;
function fixture() {
  const stub = `
  let now=0, seq=0, dirty=false, img={}, rigEdit=false, drawsGL=0, overlays=0, rigSteps=0, dts=[], timeouts=0;
  const CHARACTER_TOOLS_ENABLED=true;let layerDemo=null;function endLayerDemo(){}let focalPicking=false,tapTimer=null,lastTap={t:0};
  const ptrs=new Map();const view={zoom:1,ax:.5,ay:.5}, look={x:0,y:0};let lookSrc='なし';
  const motion={acc:[1,2],w:[0,0,1]}, phys={lv:[9,8],lastLook:[9,8],roll0:.5};
  const fX={x:15,dx:3,filter(x){this.x=x;return x}},fY={...fX};
  const S={range:15,hud:true}, callbacks=new Map(), events=new Map(), performance={now:()=>now};
  const empty=()=>({hidden:true,replaceChildren(){},textContent:''});
  const els=new Map();function $(id){if(!els.has(id))els.set(id,empty());return els.get(id)}
  const shelf={serial:0,selected:new Set()}, localStorage={}, workLocal=[];
  let cancelCount=0;function cancelPoseInference(){cancelCount++}function updateShelfSelection(){}function releaseCovers(){} function workDB(){return Promise.resolve([])}
  const document={hidden:false,addEventListener:(key,fn)=>events.set(key,fn),body:{classList:{toggle(){}}}};
  function clamp(x,a,b){return Math.min(b,Math.max(a,x))}
  function smoothstep(a,b,v){let x=clamp((v-a)/(b-a),0,1);return x*x*(3-2*x)}
  function requestAnimationFrame(f){callbacks.set(seq,f);return seq++}
  function cancelAnimationFrame(id){callbacks.delete(id)}
  function rawLook(){return [0,0]}function autoCenter(){}function naturalView(){return false}
  function stepRig(){rigSteps++}function stepPhotoBlink(){}function drawOverlay(){overlays++}
  function draw(dt){dts.push(dt);drawsGL++;draws++}
  function hudText(){return String(fps)}
  function closeSetup(){}function closePanel(){}function resetPhys(){}function clearTimeout(){}
  `;
  return new Function(stub+code+`
    return {
      cancellations:()=>cancelCount,count:()=>callbacks.size, paint:()=>drawsGL, rigSteps:()=>rigSteps, lastDt:()=>dts.at(-1),fps:()=>fps, hud:()=>$('#hud').textContent,
      view, motion, phys, fX, fY, animateTo, showShelf, closeShelf,
      timeline:()=>anim&&anim.t0, pauseStamp:()=>pausedAt, setTime(t){now=t},
      tab(hidden){document.hidden=hidden;events.get('visibilitychange')()},
      volume(open){$('#volumeDialog').open=open;syncFrameLoop()},
      advance(t){now=t;const fns=[...callbacks.values()];callbacks.clear();for(const f of fns)f(now)},
      beginTrial:startTiltPreview, trialTime:()=>tiltPreview?.t,
      mouseMomentum(){phys.lv=[9,8];phys.lastLook=[9,8];phys.roll0=.5;motion.acc=[9,8]}
    };
  `)();
}
test('作品棚を開くと予約と描画・揺れが止まり、閉じると1本だけ再開', async () => {
  const x=fixture();
  assert.equal(x.count(),1); // RAFのID 0でも予約の有無を区別する
  await x.showShelf();
  assert.equal(x.cancellations(),1);
  x.advance(1000);
  assert.equal(x.count(),0);assert.equal(x.paint(),0);assert.equal(x.rigSteps(),0);
  x.closeShelf();x.closeShelf();assert.equal(x.count(),1);
  x.advance(1016);assert.equal(x.paint(),1);assert.equal(x.rigSteps(),1);assert.equal(x.count(),1);
  assert.ok(Math.abs(x.lastDt()-.016)<1e-9);
});
test("立体ビューで背後の鑑賞を停止、閉じると再開",()=>{
  const x=fixture();x.volume(true);x.advance(16);assert.equal(x.count(),0);assert.equal(x.paint(),0);
  x.volume(false);x.advance(32);assert.equal(x.count(),1);assert.equal(x.paint(),1);
});
test('作品棚と非表示の両方が解消するまで再開しない', async () => {
  const x=fixture();x.advance(16);
  await x.showShelf();x.tab(true);x.closeShelf();
  assert.equal(x.count(),0);x.advance(10000);assert.equal(x.paint(),1);
  x.tab(false);assert.equal(x.count(),1);
  await x.showShelf();x.tab(true);x.tab(false);assert.equal(x.count(),0);
  x.closeShelf();x.advance(10016);assert.equal(x.paint(),2);
});
test('復帰後のFPSは休止を含めない、古い慣性を持ち込まず構図は維持', () => {
  const x=fixture();
  for(let t=16;t<=1024;t+=16)x.advance(t);
  assert.ok(x.fps()>55);x.view.ax=.61;x.mouseMomentum();
  x.tab(true);x.advance(100000);
  x.tab(false);assert.equal(x.fps(),0);assert.equal(x.fX.x,null);assert.deepEqual(x.phys.lv,[0,0]);
  assert.equal(x.phys.lastLook,null);assert.equal(x.phys.roll0,null);assert.equal(x.motion.acc,null);
  assert.deepEqual(x.motion.w,[0,0,1]);
  x.advance(100016);assert.equal(x.view.ax,.61);assert.ok(x.lastDt()<.02);assert.equal(x.hud(),'0');
});
test('途中のズームと非表示中に予約した編集のズームが飛ばない', async () => {
  const x=fixture();
  x.animateTo(3,.6,.6);x.advance(64);const previous=x.view.zoom;
  x.tab(true);x.advance(3000);x.tab(false);
  x.advance(3016);assert.ok(x.view.zoom>previous && x.view.zoom<3);
  x.setTime(3020);await x.showShelf();
  x.setTime(3800);x.animateTo(1,.5,.5);x.setTime(6000);x.closeShelf();
  assert.equal(x.timeline(),6000);
  x.advance(6016);assert.ok(x.view.zoom>1);x.advance(6280);assert.equal(x.view.zoom,1);
});
test('ホーム画面や別タブから戻ると試写が中断位置から進む', () => {
  const x=fixture();
  x.beginTrial();x.advance(16);const before=x.trialTime();
  x.tab(true);x.advance(20000);
  assert.equal(x.trialTime(),before);
  x.tab(false);x.advance(20016);assert.ok(Math.abs(x.trialTime()-before-.016)<1e-9);
});
