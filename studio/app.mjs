import {sample} from './sample.mjs';
import {sculpt} from './geometry.mjs';
import {makeElastic} from './elastic.mjs';
import {renderer} from './render.mjs';
import {analyze,estimateMask} from './analyze.mjs';
import {cutout} from './cutout.mjs';
import {classifyParts} from './parts.mjs';
import {materials,mapMaterials,sampleParts} from './materials.mjs';
import {refineRelief} from './relief.mjs';
import {editSession} from './edit.mjs';
import {pose} from './pose.mjs';
import {ANATOMY,segmentAnatomy} from './anatomy.mjs';
import {partEditor,seamOverlay} from './part-edit.mjs';
import {fitFigure} from './figure.mjs';
import {fitTexture} from './figure-projection.mjs';
import {figureEditor} from './figure-edit.mjs';
import {figureFlow} from './figure-flow.mjs';
import {detectFraming} from './framing.mjs';
import {figureSample,figurePoints,upperFigureSample,upperFigurePoints} from './figure-sample.mjs';
import * as demonstration from './full-sample.mjs';
import {entries,savePiece,transact,toBlob,decode,sphere} from './local.mjs';
const $=id=>document.getElementById(id), canvas=$('scene');
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
const angles=Array.from(document.querySelectorAll('[data-deg]'));
const camera={angle:0,x:0,y:0,zoom:1,thickness:1,clay:false,tint:0,wire:false};
let gl,work,editor,mode,job,flow,dirty=false,noticeTimer;
function notice(message,delay=3800){
  clearTimeout(noticeTimer);$('toast').textContent=message;$('toast').hidden=false;
  if(delay)noticeTimer=setTimeout(()=>$('toast').hidden=true,delay);
}
function ask(question){
  $('question').textContent=question;
  return new Promise(resolve=>{
    const d=$('confirm');d.returnValue='';d.onclose=()=>resolve(d.returnValue==='yes');
    $('no').onclick=()=>d.close();$('yes').onclick=()=>d.close('yes');d.showModal();
  });
}
function toggleMenu(visible){
  $('menu').hidden=!visible;$('more').setAttribute('aria-expanded',visible);
}
$('more').onclick=()=>toggleMenu($('menu').hidden);
document.addEventListener('click',e=>{if(!e.target.closest('#more'))toggleMenu(false);});
document.addEventListener('keydown',e=>{if(e.key==='Escape')toggleMenu(false);});
function slider(id,value){
  const node=$(id);
  if(value!==undefined)node.value=value;
  node.style.setProperty('--p',(node.value-node.min)/(node.max-node.min)*100+'%');
  $(id+'Val').textContent=node.value+(id==='size'?'':'%');
}
for(const id of ['height','soft','depth','size','opacity']){
  slider(id);$(id).addEventListener('input',()=>slider(id));
}
const figFields={figShoulders:'shoulders',figWaist:'waist',figHips:'hips',figLimbs:'limbs',figHead:'head'};
const figureDefaults=(preset='balanced')=>({enabled:false,preset,offsets:{},framing:'auto'});
function fit(data,override,modelDepth){
  const points=override??data.figurePoints??data.points;
  const {preset='balanced',offsets={},placement,framing='auto'}=data.figureSetup??{};
  const mode=framing==='auto'&&detectFraming({...data,points})==='upper'?'upper':framing;
  return fitFigure({...data,normalized:false,points,preset,offsets,placement,framing:mode,pointsInImage:true,depth:modelDepth});
}
function showFigure(data){
  const setup=data.figureSetup??figureDefaults(),active=!!data.figure;
  $('fromFigure').setAttribute('aria-pressed',active);$('fromPixels').setAttribute('aria-pressed',!active);
  $('figurePreset').value=setup.preset;$('figureWire').disabled=!active;
  for(const [id,name] of Object.entries(figFields))slider(id,Math.round((setup.offsets[name]??1)*100));
  if(!active)camera.wire=false;
  else camera.wire=$('figureWire').checked;
  $('figureInfo').textContent=active
    ? (data.figure.framing==='upper'?'上半身':'人型')+'の頂点を合わせました（'+data.figure.positions.length/3+'頂点）。'+(data.pointSource==='preset'&&!data.figurePoints?'サンプルの関節を使用。':'写真にない面は質感を補いません。')+(setup.placement?' 左右 '+Math.round(setup.placement.yaw)+'° / 上下 '+Math.round(setup.placement.pitch)+'°。':'')
    :setup.enabled?'この画像では無理に人型を使わず、元の立体を表示中です。':'関節と輪郭を使い、人型の型に画像を合わせます。';
}
function showParts(data){
  const anyAnatomy=data.anatomy?.some(Boolean),ready=!!data.labels||anyAnatomy;
  const visible=ready&&$('partView').checked,kind=$('partViewKind').value;
  $('partViewRow').hidden=!ready;$('shadowRow').hidden=!data.labels||!!data.figure;
  $('partViewKindRow').hidden=!visible;
  $('foldsRow').hidden=!data.depth||!!data.figure;
  $('overlapRow').hidden=$('overlapInfo').hidden=!(data.depth&&ready)||!!data.figure;
  $('partsLegend').hidden=!visible;
  camera.tint=visible?(kind==='anatomy'?2:1):0;
  if(visible){
    const tags=kind==='anatomy'?ANATOMY:materials, values=kind==='anatomy'?data.anatomy:data.labels;
    const selected=new Set();
    for(let i=0;i<data.mask.length;i++)if(data.mask[i]>=128)selected.add(values?.[i]??0);
    $('partsLegend').replaceChildren(...tags.flatMap((m,i)=>{
      if(!selected.has(i))return [];
      const key=document.createElement('span'),chip=document.createElement('i');
      chip.style.backgroundColor='rgb('+m.rgb.join(',')+')';
      key.append(chip,m.label);return [key];
    }));
  }
  const count=new Set(data.anatomy).size-(data.anatomy.includes(0)?1:0);
  const origin=data.pointSource==='preset'?'サンプル設定':data.pointSource==='ai'?'関節AI':'関節未判定';
  const basis=data.partSource==='preset'?'サンプルの髪・服':data.rawLabels?'髪・服AI':'髪・服未判定';
  $('partsInfo').textContent=ready
    ? origin+'：'+count+'種の人体部位。'+basis+'。灰色は未判定。'
    :'関節の位置と髪・服などから、見えている部位を端末内で推定します。';
  const faces=data.overlapFaces??0;
  $('overlapInfo').textContent=!data.overlap?'重なり表示はオフです。':faces?'奥行き差を確認できた範囲を別の面で表示中。':'手前と判定できる部位はありません。輪郭やAI深度を確認してください。';
}
function predictParts(data,depth){
  const n=data.w*data.h;
  if(!('rawLabels' in data))data.rawLabels=data.labels;
  if(!('rawPartConfidence' in data))data.rawPartConfidence=data.partConfidence;
  const hasMaterial=!!data.rawLabels||data.fixMaterial?.some(id=>id!==255);
  data.labels=hasMaterial?(data.rawLabels??new Uint8Array(n)).slice():undefined;
  data.partConfidence=hasMaterial?(data.rawPartConfidence??new Float32Array(n)).slice():undefined;
  for(let i=0;i<n;i++)if(data.labels){
    const edit=data.fixMaterial?.[i]??255;
    if(data.mask[i]<128){data.labels[i]=0;data.partConfidence[i]=0;}
    else if(edit!==255){data.labels[i]=edit;data.partConfidence[i]=edit?1:0;}
  }
  const scan=segmentAnatomy({...data,depth});
  data.autoAnatomy=scan.anatomy;data.autoAnatomyConfidence=scan.anatomyConfidence;
  data.anatomy=scan.anatomy.slice();data.anatomyConfidence=scan.anatomyConfidence.slice();
  for(let i=0;i<n;i++){
    const edit=data.fixAnatomy?.[i]??255;
    if(data.mask[i]<128){data.anatomy[i]=0;data.anatomyConfidence[i]=0;}
    else if(edit!==255){data.anatomy[i]=edit;data.anatomyConfidence[i]=edit?1:0;}
  }
}
function jointMaterial(data){
  const {w,h,mask,anatomy,anatomyConfidence,material}=data;
  for(let i=0;i<anatomy.length;i++){
    if(mask[i]<128||!anatomy[i])continue;
    let weight=0,a=0,c=0,d=0,soft=0;
    const x=i%w,y=(i/w)|0;
    for(let v=Math.max(0,y-2);v<=Math.min(h-1,y+2);v++)
      for(let u=Math.max(0,x-2);u<=Math.min(w-1,x+2);u++){
        const j=v*w+u,m=ANATOMY[anatomy[j]];
        if(mask[j]<128||!anatomy[j]||!m)continue;
        const s=Math.max(0,anatomyConfidence[j]-.38)/(1+(u-x)**2+(v-y)**2);
        weight+=s;a+=s*m.anchor;c+=s*m.coupling;d+=s*m.damping;soft+=s*m.soft;
      }
    if(weight<=.01)continue;
    const blend=Math.min(.46,.64*weight);
    const fabric=[1,4,5].includes(data.labels?.[i]) ? .50 : 1;
    material.anchor[i]=material.anchor[i]*(1-blend*fabric)+a/weight*blend*fabric;
    material.coupling[i]=material.coupling[i]*(1-blend)+c/weight*blend;
    material.damping[i]=material.damping[i]*(1-blend*fabric)+d/weight*blend*fabric;
    material.soft[i]=material.soft[i]*(1-blend*fabric)+soft/weight*blend*fabric;
  }
}
function updateMaterial(data){
  const {paint,auto}=data;
  data.soft=auto.map((m,i)=>m+paint[i]*(paint[i]>0?1-m:m));
  data.elastic=makeElastic(data);
}
function construct(data){
  let depth=data.depth;
  if(depth&&data.strength!==1)depth=depth.map(d=>.5+(d-.5)*data.strength);
  predictParts(data,depth);
  const volume=sculpt({...data,depth});
  const refineDepth=data.folds&&data.strength>0?depth:undefined;
  data.z=(refineDepth||data.shadow)
    ?refineRelief({...data,z:volume.z,depth:refineDepth,shadow:data.shadow ? .65 : 0}):volume.z;
  data.material=mapMaterials({...data,soft:volume.soft});
  jointMaterial(data);data.anatomyOverlay=seamOverlay(data);
  data.auto=data.material.soft;updateMaterial(data);
  data.figure=null;
  if(data.figureSetup?.enabled){
    const f=fit(data,undefined,data.strength>0?depth:undefined);
    if(f){
      const texture=fitTexture({...data,indices:f.indices,uv:f.uv});
      if(f.quality)texture.quality=texture.quality.map((q,i)=>Math.min(q,f.quality[i]||0));
      data.figure={...f,...texture};
    }
  }
  gl.upload(data);work=data;showFigure(data);
  $('depthRow').hidden=!data.depth;showParts(data);
  $('analysisInfo').textContent=data.depth?(data.depthSource==='preset'?'サンプルの手作業設定。':'AI推定済み。')+' 0%で深度補正なしと比較できます。':'AIは端末内で実行。初回にモデル約71 MBを取得します。';
  $('label').textContent=data.title+(data.depth&&data.depthSource!=='preset'?' · AI':'');
  wake();
}
function create(source,title,saved){
  const scale=232/Math.max(source.width,source.height);
  const w=saved?.w??Math.round(source.width*scale),h=saved?.h??Math.round(source.height*scale);
  const mini=document.createElement('canvas');mini.width=w;mini.height=h;
  const context=mini.getContext('2d');context.drawImage(source,0,0,w,h);
  const rgba=context.getImageData(0,0,w,h).data;
  const mask=saved?.mask??estimateMask({w,h,rgba});
  const paint=saved?.paint??new Float32Array(w*h);
  const {height=100,soft=80,depth=100,folds=true,shadow=false,overlap=true}=saved?.config??{};
  $('folds').checked=folds;$('shadow').checked=shadow;$('partView').checked=false;$('overlap').checked=overlap;
  $('partViewKind').value='anatomy';$('figureWire').checked=false;
  let annotations={};
  if(saved){
    const {labels,partConfidence,partSource,points,pointSource,fixAnatomy,fixMaterial,depth,confidence,depthSource,figurePoints,figureSetup}=saved;
    annotations={rawLabels:saved.rawLabels??labels,rawPartConfidence:saved.rawPartConfidence??partConfidence,partSource,points,pointSource,fixAnatomy,fixMaterial,depth,confidence,depthSource,figurePoints,figureSetup};
  }else if(title==='MIRA · 07'){
    annotations={...sampleParts(w,h,mask),partSource:'preset'};
    $('partViewKind').value='material';
  }else if(title==='AOI · 12'){
    annotations={points:figurePoints(w,h),pointSource:'preset',figureSetup:{...figureDefaults('feminine'),enabled:true}};
    $('figureOptions').open=true;
  }else if(title==='AOI · 上半身'){
    annotations={points:upperFigurePoints(w,h),pointSource:'preset',figureSetup:{...figureDefaults('feminine'),enabled:true,framing:'upper'}};
    $('figureOptions').open=true;
  }else if(title==='全身サンプル'){
    annotations={...demonstration.demoLabels?.(w,h,mask),...demonstration.demoDepth?.(w,h,mask),points:demonstration.demoPoints(w,h),pointSource:'preset',partSource:'preset',depthSource:'preset'};
  }
  construct({w,h,source,title,rgba,mask,paint,strength:depth/100,folds,shadow,overlap,...annotations,figureSetup:annotations.figureSetup??figureDefaults()});
  slider('height',height);slider('soft',soft);slider('depth',depth);
  camera.thickness=height/100;camera.clay=false;
  $('clay').setAttribute('aria-pressed','false');$('idle').checked=false;
  reset();dirty=false;
  if(!mask.some(m=>m<128))notice('背景を分けられませんでした。「輪郭を整える」で人物AIかブラシを使えます。',7000);
}
function angle(value){
  camera.angle=clamp(value,-90,90);
  for(const b of angles)b.setAttribute('aria-pressed',Math.abs(+b.dataset.deg-camera.angle)<.5);
  wake();
}
const pointers=new Map();
let drag,touch=null,pinch,turn=false,animation=0,last=0,settle=0,impulse=0,spin=0;
function clearPointers(){pointers.clear();drag=touch=pinch=null;spin=0;}
function reset(){
  clearPointers();impulse=0;work?.elastic.reset();camera.x=camera.y=0;camera.zoom=1;angle(0);wake();
}
function wake(duration=80){
  settle=Math.max(settle,performance.now()+duration);
  if(!animation&&!editor&&!flow&&!document.hidden)animation=requestAnimationFrame(frame);
}
function frame(now){
  animation=0;
  if(!work||editor||flow||document.hidden)return;
  const dt=Math.min(.05,(now-last)/1000);last=now;
  const t=now/1000,amount=+$('soft').value/100,idle=$('idle').checked&&amount>0;
  const age=(now-impulse)/1000;
  const kick=impulse&&age<.72?Math.sin(14*age)*Math.exp(-2.2*age)*2.5:0;
  const gx=clamp(kick+spin+(idle?.39*Math.sin(2.5*t)+.17*Math.sin(1.24*t):0),-1,1);
  const gy=idle?.29*Math.sin(3*t):0;
  work.elastic.step(dt,{amount,gx,gy,touch});
  spin*=Math.exp(-9*dt);
  gl.draw(camera);
  if(idle||touch||now<settle||kick)animation=requestAnimationFrame(frame);
}
document.addEventListener('visibilitychange',()=>{clearPointers();if(!document.hidden){work?.elastic.reset();wake();}});
new ResizeObserver(()=>{if(flow)flow.draw();else if(editor)editor.draw();else wake();}).observe($('workarea'));
$('reset').onclick=()=>{reset();notice('正面・等倍に戻しました',1100);};
angles.forEach(b=>b.onclick=()=>{clearPointers();angle(+b.dataset.deg);wake(2000);});
function gesture(rotate){
  turn=rotate;$('turn').setAttribute('aria-pressed',turn);$('touch').setAttribute('aria-pressed',!turn);
  $('hint').textContent=turn?'左右になぞって回転。2本指で拡大・移動。':'指で押して、少し引いて離す。背景をなぞると回転。';
}
$('turn').onclick=()=>gesture(true);$('touch').onclick=()=>gesture(false);
$('shake').onclick=()=>{
  if(+$('soft').value===0)return notice('やわらかさを上げてください。');
  impulse=performance.now();wake(4000);
};
$('idle').onchange=()=>wake(3600);
$('clay').onclick=()=>{camera.clay=!camera.clay;$('clay').setAttribute('aria-pressed',camera.clay);wake();};
$('height').oninput=()=>{camera.thickness=+$('height').value/100;dirty=true;wake();};
$('soft').oninput=()=>{dirty=true;if(+$('soft').value===0)work.elastic.reset();wake(3000);};
$('depth').onchange=()=>{if(!work.depth)return;construct({...work,strength:+$('depth').value/100});dirty=true;};
$('partView').onchange=$('partViewKind').onchange=()=>{showParts(work);wake();};
$('folds').onchange=$('shadow').onchange=$('overlap').onchange=()=>{
  construct({...work,folds:$('folds').checked,shadow:$('shadow').checked,overlap:$('overlap').checked});dirty=true;
};
function configureFigure(setup){
  construct({...work,figureSetup:setup});dirty=true;
  if(setup.enabled&&!work.figure)notice('この形では人型を合わせられません。「人型を手で合わせる」で、写っている範囲と関節点を調整してください。',6000);
  return !!work.figure;
}
function useFigure(){
  const setup={...work.figureSetup,enabled:true};
  const f=fit({...work,figureSetup:setup});
  if(f){configureFigure(setup);return;}
  infer('figure');
}
$('figureFit').onclick=useFigure;
$('fromFigure').onclick=()=>{if(!work.figure&&!work.figureSetup.enabled&&(work.figurePoints||work.points))useFigure();else if(!work.figure)startFit();};
$('figureStart').onclick=startFit;
$('fromPixels').onclick=()=>{if(work.figureSetup.enabled)configureFigure({...work.figureSetup,enabled:false});};
$('figurePreset').onchange=()=>configureFigure({...work.figureSetup,preset:$('figurePreset').value});
$('figureWire').onchange=()=>{camera.wire=!!work.figure&&$('figureWire').checked;wake();};
$('figureReset').onclick=()=>configureFigure({...work.figureSetup,offsets:{}});
for(const [id,key] of Object.entries(figFields)){
  const input=$(id);input.oninput=()=>slider(id);input.onchange=()=>configureFigure({...work.figureSetup,offsets:{...work.figureSetup.offsets,[key]:+input.value/100}});
}
function point(e){const r=canvas.getBoundingClientRect();return {x:e.clientX-r.left,y:e.clientY-r.top};}
function pair(){
  const [a,b]=pointers.values();
  return {x:(a.x+b.x)/2-canvas.clientWidth/2,y:(a.y+b.y)/2-canvas.clientHeight/2,d:Math.max(1,Math.hypot(a.x-b.x,a.y-b.y))};
}
function push(dx,dy){
  const {C,S,fit,x,y}=drag.hit;
  const s=Math.max(work.w,work.h),force=dx/fit;
  touch={x,y,dx:force*C+S*s*.05,dy:dy/fit,dz:force*S-C*s*.067,radius:s*.125};
}
canvas.onpointerdown=e=>{
  if(e.button!==0||!work||pointers.size>=2)return;
  canvas.setPointerCapture(e.pointerId);
  const p=point(e);pointers.set(e.pointerId,p);
  if(pointers.size===2){drag=touch=null;pinch={...pair(),view:{...camera}};}
  else{
    drag={...p,angle:camera.angle,hit:turn?null:gl.hit(p.x,p.y)};
    if(drag.hit)push(0,0);
  }
  wake(1200);
};
canvas.onpointermove=e=>{
  if(!pointers.has(e.pointerId))return;
  const p=point(e);pointers.set(e.pointerId,p);
  if(pinch&&pointers.size===2){
    const a=pair(),v=pinch.view;
    camera.zoom=clamp(v.zoom*a.d/pinch.d,.55,4);
    camera.x=clamp(a.x-(pinch.x-v.x)*camera.zoom/v.zoom,-canvas.clientWidth*.76,canvas.clientWidth*.76);
    camera.y=clamp(a.y-(pinch.y-v.y)*camera.zoom/v.zoom,-canvas.clientHeight*.76,canvas.clientHeight*.76);
  }else if(drag){
    const dx=p.x-drag.x,dy=p.y-drag.y;
    if(drag.hit)push(dx,dy);
    else{
      const old=camera.angle;
      angle(drag.angle+dx*170/canvas.clientWidth);spin=clamp((camera.angle-old)*-.35,-1,1);
    }
  }
  wake(2800);
};
canvas.onpointerup=canvas.onlostpointercapture=canvas.onpointercancel=e=>{
  if(pointers.delete(e.pointerId)){drag=touch=pinch=null;wake(4000);}
};
canvas.addEventListener('wheel',e=>{
  e.preventDefault();camera.zoom=clamp(camera.zoom*Math.exp(-e.deltaY*.001),.55,4);wake();
},{passive:false});
function startFit(){
  if(!work||flow||editor||job)return;
  clearPointers();work.elastic.reset();
  $('controls').hidden=canvas.hidden=$('quick').hidden=$('reset').hidden=true;
  $('fitStage').hidden=$('paint').hidden=false;
  $('open').disabled=$('more').disabled=true;
  $('label').textContent='人型 · 下絵';
  document.querySelector('aside').scrollTop=0;
  function close(){
    flow?.dispose();flow=null;
    $('controls').hidden=canvas.hidden=$('quick').hidden=$('reset').hidden=false;
    $('fitStage').hidden=$('paint').hidden=true;
    $('open').disabled=$('more').disabled=false;
    $('label').textContent=work.title+(work.depth&&work.depthSource!=='preset'?' · AI':'');
    document.querySelector('aside').scrollTop=0;
    gesture(turn);wake();
  }
  flow=figureFlow(work,{
    fit:(points,setup)=>fit({...work,figureSetup:setup},points,work.depth?.map(v=>.5+(v-.5)*work.strength)),
    suggest:async(signal,onProgress)=>(await pose({...work,signal,onProgress})).points,
    apply:(points,figureSetup)=>{
      try{
        construct({...work,figurePoints:points,figureSetup,figureDraft:undefined});
        if(!work.figure)throw Error('この配置は採用できません。関節点を調整してください。');
        dirty=true;close();notice('配置とボーンを反映しました。左右に回して確認できます。');
      }catch(e){notice(e.message);}
    },
    cancel:close,notice,
  });
}
function editing(type){
  mode=type;clearPointers();work.elastic.reset();const enabled=!!type;
  $('controls').hidden=canvas.hidden=$('quick').hidden=$('reset').hidden=enabled;
  $('editor').hidden=$('paint').hidden=!enabled;
  $('open').disabled=$('more').disabled=enabled;
  $('label').textContent=enabled?'正面 · 編集中':work.title+(work.depth&&work.depthSource!=='preset'?' · AI':'');
  document.querySelector('aside').scrollTop=0;
  const partMode=type==='parts',figureMode=type==='figure';
  $('partTools').hidden=!partMode;$('figureTools').hidden=!figureMode;$('tools').hidden=partMode||figureMode;
  $('size').hidden=figureMode;$('size').previousElementSibling.hidden=figureMode;
  if(figureMode){
    $('editTitle').textContent='人型を下絵に合わせる';
    $('fill').hidden=$('segment').hidden=$('opacityGroup').hidden=true;
    $('clear').textContent='点を元に戻す';
  }
  if(partMode){
    $('editTitle').textContent='部位の境界を直す';
    $('fill').hidden=$('segment').hidden=$('opacityGroup').hidden=true;
    $('clear').textContent='この分類の修正を消す';
    $('editInfo').textContent='関節は白線。灰色は未判定。右・左は絵の人物から見た向きです。部位を選んで、必要な範囲だけ塗って直します。';
  }
  editor=enabled?(figureMode?figureEditor(work,points=>fit(work,points)):partMode?partEditor(work):editSession(work,type)):null;
  if(editor)$('hint').textContent=figureMode?'白い点をドラッグ。なければ関節を選んでタップ。':partMode?'境界と関節を見比べ、必要な部分だけ修正します。':type==='mask'?'暗くなった部分は切り取られます。':'赤がやわらかく、青が硬い部分です。';
  else{gesture(turn);wake();}
}
$('outline').onclick=()=>editing('mask');
$('partFix').onclick=()=>editing('parts');
$('figureAdjust').onclick=()=>work.figure?.framing==='upper'?startFit():editing('figure');
$('material').onclick=()=>editing('paint');
$('auto').onclick=()=>editor.replace(estimateMask(work));
$('cancel').onclick=()=>editing(null);
$('apply').onclick=()=>{
  try{
    if(mode==='mask')construct({...work,mask:editor.value});
    else if(mode==='parts')construct({...work,...editor.value});
    else if(mode==='figure'){
      if(!editor.mesh)throw Error('まだ型を合わせられません。見えている関節を確認してください。');
      construct({...work,figurePoints:editor.value,figureSetup:{...work.figureSetup,enabled:true}});
    }
    else{work.paint=editor.value;updateMaterial(work);}
    dirty=true;editing(null);notice('立体に反映しました',1800);
  }catch(e){notice(e.message);}
};
async function infer(kind){
  if(job)return;
  const controller=job=new AbortController();
  $('progress').hidden=false;$('progressText').textContent='準備中…';
  $('progress').parentElement.prepend($('progress'));
  document.querySelector('aside').scrollTop=0;
  $('controls').inert=$('editor').inert=$('paint').inert=true;
  $('open').disabled=$('more').disabled=true;
  try{
    const args={...work,signal:job.signal,onProgress:s=>$('progressText').textContent=s};
    if(kind==='person'){const mask=await cutout(args);editor.replace(mask);notice('抽出結果を確認して、立体に反映してください。');}
    else if(kind==='figure'){
      const {points}=await pose(args);
      controller.signal.throwIfAborted();
      const setup={...work.figureSetup,enabled:true};
      const aligned=points?.length?fit({...work,figureSetup:setup},points):null;
      if(!aligned){
        if(points?.length)work.figureDraft=points;
        $('figureOptions').open=true;
        throw Error('姿勢や輪郭を人型の型に合わせられませんでした。「人型を手で合わせる」で、写っている範囲と関節点を調整してください。');
      }
      construct({...work,points,pointSource:'ai',figurePoints:undefined,figureDraft:undefined,figureSetup:setup});
      dirty=true;$('figureOptions').open=true;
      notice('関節と輪郭に人型を合わせました。ワイヤーで確認できます。');
    }else if(kind==='parts'){
      let changes={},limbs=false,coat=false;
      try{
        const {points}=await pose(args);
        if(points?.length&&segmentAnatomy({...args,points}).anatomy.some(Boolean)){
          limbs=true;Object.assign(changes,{points,pointSource:'ai'});
        }
      }catch(e){if(controller.signal.aborted)throw e;}
      try{
        const {labels,confidence:partConfidence}=await classifyParts(args);
        if(labels.some((label,i)=>label>0&&partConfidence[i]>.5)){
          coat=true;Object.assign(changes,{rawLabels:labels,rawPartConfidence:partConfidence,partSource:'ai'});
        }
      }catch(e){if(controller.signal.aborted)throw e;}
      controller.signal.throwIfAborted();
      if(!limbs&&!coat)throw Error('部位を推定できませんでした。全身が見える画像や「部位の境界を直す」をお試しください。');
      $('partViewKind').value=limbs?'anatomy':'material';
      $('partView').checked=true;
      construct({...work,...changes});dirty=true;
      notice(limbs&&coat?'関節と髪・服から部位を推定しました。':limbs?'関節から人体部位を推定しました。髪・服は更新していません。':'髪・服などを分類しました。関節は判定できず、既存の設定を保ちます。',5500);
    }else{
      const {depth,confidence}=await analyze(args);
      construct({...work,depth,confidence,strength:1,depthSource:'ai'});slider('depth',100);
      dirty=true;notice('AIで推定した凹凸を反映しました。');
    }
  }catch(e){
    if(controller.signal.aborted)notice('中止しました。元の状態を保っています。');
    else notice((/[ぁ-んァ-ヶ一-龠]/.test(e.message)?e.message:'AIを起動できませんでした。通信環境とブラウザをご確認ください。')+' 元の状態を保っています。',7000);
  }finally{
    job=null;$('progress').hidden=true;
    $('controls').inert=$('editor').inert=$('paint').inert=false;
    $('open').disabled=$('more').disabled=!!editor;
  }
}
$('stop').onclick=()=>job?.abort();
$('ai').onclick=()=>infer('depth');$('person').onclick=()=>infer('person');$('parts').onclick=()=>infer('parts');
async function replace(make){
  if(dirty&&!await ask('保存していない調整を終了し、別の画像を開きますか？'))return;
  $('open').disabled=$('more').disabled=true;
  $('controls').inert=true;
  try{await make();}
  catch(e){notice(e.name==='EncodingError'?'画像を開けません。写真をJPEGかPNGでお試しください。':e.message,6000);}
  finally{$('open').disabled=$('more').disabled=false;$('controls').inert=false;}
}
$('open').onclick=()=>$('file').click();
$('file').onchange=()=>{
  const file=$('file').files[0];$('file').value='';
  if(file)replace(async()=>create(await decode(file),'マイ画像'));
};
$('sample').onclick=()=>replace(()=>create(sample(),'MIRA · 07'));
$('fullSampleMenu').onclick=$('fullSample').onclick=()=>replace(()=>create(demonstration.fullSample(),'全身サンプル'));
$('sphere').onclick=()=>replace(()=>create(sphere(),'半球'));
$('figureSample').onclick=$('figureSampleMenu').onclick=()=>replace(()=>create(figureSample(),'AOI · 12'));
$('upperSample').onclick=$('upperSampleMenu').onclick=()=>replace(()=>create(upperFigureSample(),'AOI · 上半身'));
$('save').onclick=async()=>{
  try{
    const item=work;
    await savePiece(item,{height:+$('height').value,soft:+$('soft').value,depth:+$('depth').value,folds:$('folds').checked,shadow:$('shadow').checked,overlap:$('overlap').checked});
    if(item===work)dirty=false;
    notice('このブラウザに保存しました。「保存した作品を開く」から再開できます。');
  }catch{notice('保存できません。端末の空き容量とブラウザの保存設定をご確認ください。');}
};
$('load').onclick=async()=>{
  try{
    const list=await entries(),items=$('items');items.replaceChildren();
    if(!list.length)return notice('このブラウザに保存された作品はありません。');
    for(const {id,when,thumb} of list){
      const row=document.createElement('div'),open=document.createElement('button'),del=document.createElement('button'),img=new Image();
      row.className='item';img.src=thumb;img.alt='';
      open.append(img,when.toLocaleString('ja-JP'));del.textContent='削除';
      open.onclick=()=>{
        $('library').close();
        replace(async()=>{const s=await transact('get',id);create(await decode(s.source),'保存作品',s);});
      };
      del.onclick=async()=>{
        if(await ask('この端末からこの保存作品を削除しますか？')){
          try{await transact('delete',id);row.remove();if(!items.children.length)$('library').close();}
          catch{notice('削除できませんでした。');}
        }
      };
      row.append(open,del);items.append(row);
    }
    $('library').showModal();
  }catch{notice('端末の保存領域にアクセスできません。');}
};
$('close').onclick=()=>$('library').close();
$('png').onclick=async()=>{
  try{
    gl.draw(camera);
    const url=URL.createObjectURL(await toBlob(canvas)),link=document.createElement('a');
    link.href=url;link.download='Nozomi-photo.png';link.click();setTimeout(()=>URL.revokeObjectURL(url),45000);
  }catch{notice('PNGを書き出せませんでした。');}
};
canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();clearPointers();job?.abort();notice('描画の再開を待っています。',0);});
canvas.addEventListener('webglcontextrestored',()=>{gl=renderer(canvas);if(work)gl.upload(work);notice('描画が戻りました。');wake();});
try{
  gl=renderer(canvas);create(sample(),'MIRA · 07');
}catch(e){
  console.error(e);notice(e.message,0);$('controls').inert=true;$('open').disabled=true;
}
