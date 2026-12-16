import {placementRig,RIG_LINKS,translateRigJoint,validateRigPlacement} from './figure-rig.mjs';
import {detectFraming} from './framing.mjs';
import {anchors} from './figure-edit.mjs';
const $=id=>document.getElementById(id);
const presets=[
  ['balanced','実写・標準','M10 5q4-4 8 0l-1 6 6 4 4 15-3 1-6-12 1 12 3 17h-4l-4-15-4 15H6l3-17 1-12-6 12-3-1 4-15 6-4Z'],
  ['athletic','実写・しっかり','M10 5q4-4 8 0l-1 6 8 3 3 16-4 1-5-12v12l3 17h-4l-4-15-4 15H6l3-17v-12l-5 12-4-1 3-16 8-3Z'],
  ['feminine','CG・フィギュア風','M9 6q5-6 10 0l-2 6 6 4 4 15-3 1-6-12-1 8 3 5 2 15h-4l-4-14-4 14H6l2-15 3-5-1-8-6 12-3-1 4-15 6-4Z'],
  ['stylized','CG・イラスト風','M8 5q6-7 12 0l-2 9 4 3 5 16-3 1-6-15-1 12 5 17h-3l-5-15-5 15H6l5-17-1-12-6 15-3-1 5-16 4-3Z'],
];
const names={0:'顔の中心',7:'左耳',8:'右耳',11:'左肩',12:'右肩',13:'左ひじ',14:'右ひじ',15:'左手首',16:'右手首',23:'左股関節',24:'右股関節',25:'左ひざ',26:'右ひざ',27:'左足首',28:'右足首',31:'左つま先',32:'右つま先'};
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const def={x:0,y:0,scale:1,yaw:0,pitch:0,roll:0};
const config={fitScale:['scale',100,'%'],fitYaw:['yaw',1,'°'],fitPitch:['pitch',1,'°'],fitRoll:['roll',1,'°'],fitX:['x',1,' px'],fitY:['y',1,' px']};
const copy=p=>p.map(a=>({...a}));
const good=p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&Math.min(p.visibility??0,p.presence??0)>.30;
export function figureFlow(data,{fit,suggest,apply,cancel,notice}){
  const {w,h,mask,source}=data,stage=$('fitStage'),canvas=$('paint'),ctx=canvas.getContext('2d');
  const initial=data.figureSetup??{},initialPreset=initial.preset??'balanced',initialPlacement={...def,...initial.placement};
  const initialFraming=initial.framing??'auto',previous=data.figurePoints??data.points;
  let evidence=previous;
  const resolved=(choice)=>choice==='auto'?detectFraming({w,h,mask,points:evidence}):choice;
  const rig=(preset,placement,choice)=>placementRig({w,h,mask,preset,placement,framing:resolved(choice)});
  const original=rig(initialPreset,initialPlacement,initialFraming);
  // Landmarks from the earlier setup are a starting pose, not measurements
  // of depth. Without them the template starts at the silhouette hull.
  const initialMax=resolved(initialFraming)==='upper'?24:32;
  const start=original.map((r,i)=>i<=initialMax&&good(previous?.[i])?{...r,...previous[i]}:r);
  let step=1,preset=initialPreset,framing=initialFraming,placement={...initialPlacement},points=copy(start),changed=new Set(),history=[],
    selection=11,mesh,reviewYaw=0,drag=null,animation=0,busy=null;
  const fingers=new Map();
  function snapshot(){return {preset,framing,evidence,placement:{...placement},points:copy(points),changed:[...changed],step};}
  const origin=snapshot();
  function save(){history.push(snapshot());if(history.length>22)history.shift();}
  const activeOpts=()=>({...initial,preset,framing,placement:{...placement},enabled:true});
  function layout(){
    const W=canvas.clientWidth,H=canvas.clientHeight,s=Math.min(W/w,H/h)*.95;
    return {W,H,s,ox:(W-w*s)/2,oy:(H-h*s)/2};
  }
  const update=()=>{mesh=fit(points,activeOpts());refresh();};
  function schedule(){
    clearTimeout(animation);mesh=null;draw();
    for(const [id,[key,scale,unit]] of Object.entries(config))$(id+'Out').textContent=Math.round(placement[key]*scale)+unit;
    animation=setTimeout(update,95);
  }
  function draw(){
    const {W,H,s,ox,oy}=layout();
    if(!W||!H)return;
    const d=Math.min(2,devicePixelRatio);
    if(canvas.width!==Math.round(W*d)||canvas.height!==Math.round(H*d)){canvas.width=Math.round(W*d);canvas.height=Math.round(H*d);}
    ctx.setTransform(d,0,0,d,0,0);ctx.clearRect(0,0,W,H);ctx.translate(ox,oy);ctx.scale(s,s);
    if(!reviewYaw||step<3)ctx.drawImage(source,0,0,w,h);
    const line=1/s;
    if(mesh&&(step!==2)){
      const {positions:p,wireIndices:e}=mesh;
      const yaw=step===3?reviewYaw*Math.PI/180:0,C=Math.cos(yaw),S=Math.sin(yaw),cx=w/2;
      const at=i=>[cx+(p[i*3]-cx)*C+p[i*3+2]*S,p[i*3+1]];
      ctx.strokeStyle=reviewYaw&&step===3?'#41387b':'rgba(187,250,234,.88)';ctx.lineWidth=(reviewYaw?.82:.88)*line;
      ctx.beginPath();
      for(let i=0;i<e.length;i+=2){ctx.moveTo(...at(e[i]));ctx.lineTo(...at(e[i+1]));}
      ctx.stroke();
    }
    if(step===3)return;
    const p=points,kids=new Set([selection]);
    for(let j=0;j<4;j++)for(const [a,b] of RIG_LINKS)if(kids.has(a))kids.add(b);
    ctx.strokeStyle='#f5fbff';ctx.lineWidth=1.6*line;
    for(const [a,b] of RIG_LINKS)if(good(p[a])&&good(p[b])){
      ctx.strokeStyle=step===2&&kids.has(a)?'#7af6d3':'#f5fbff';
      ctx.beginPath();ctx.moveTo(p[a].x,p[a].y);ctx.lineTo(p[b].x,p[b].y);ctx.stroke();
    }
    for(const i of visibleAnchors())if(good(p[i])){
      const q=p[i];ctx.fillStyle=step===2&&i===selection?'#8effdd':changed.has(i)?'#ffeaba':'white';
      ctx.strokeStyle='#3e325d';ctx.lineWidth=line;
      ctx.beginPath();ctx.arc(q.x,q.y,(step===2&&i===selection?6:3.2)*line,0,7);ctx.fill();ctx.stroke();
    }
  }
  function visibleAnchors(){
    return resolved(framing)==='upper'
      ?anchors.filter(i=>i<=12||(i<=24&&good(points[i]))):anchors;
  }
  function syncJoints(){
    const ids=visibleAnchors();
    if(!ids.includes(selection))selection=11;
    const signature=ids.join(',');
    if($('fitJoint').dataset.ids!==signature){
      $('fitJoint').replaceChildren(...ids.map(i=>new Option(names[i],i)));
      $('fitJoint').dataset.ids=signature;
    }
    $('fitJoint').value=selection;
  }
  function refresh(){
    stage.dataset.step=step;stage.dataset.framing=mesh?.framing??resolved(framing);$('fitFraming').value=framing;syncJoints();
    $('fitTitle').textContent=['','型と配置','ボーンを合わせる','メッシュを確認'][step];
    const hints=['','画像の上で1本指で移動、2本指で拡大。向きはスライダーで調整できます。','白い関節点をドラッグ。親を選ぶと、つながる枝が緑になります。','実際に使うメッシュです。斜めからも形を確認し、合っていれば採用してください。'];
    $('fitInfo').textContent=hints[step]+(step===1&&framing==='auto'?' 現在の目安：'+(resolved(framing)==='upper'?'上半身':'全身')+'。':step===2&&resolved(framing)==='upper'?' 写っている顔と肩を合わせ、画面外は調整不要です。':'');
    $('hint').textContent=['','下絵に型の大きさと向きを合わせる','関節と、その先につながるボーンを合わせる','合わない場合は前の工程に戻れます'][step];
    $('fitPlacement').hidden=step!==1;$('fitBones').hidden=step!==2;$('fitReview').hidden=step!==3;
    $('fitBack').hidden=step===1;$('fitNext').hidden=step===3;$('fitApply').hidden=step!==3;
    $('fitNext').textContent=step===1?'ボーンへ':'メッシュを合わせる';
    $('fitApply').disabled=!mesh;$('fitUndo').disabled=!history.length;
    $('fitResult').textContent=mesh?(mesh.framing==='upper'?'上半身・':'全身・')+mesh.positions.length/3+'頂点。'+(mesh.framing==='upper'?'写っていない腰・脚は作りません。':'見えない側の形や色は復元しません。'):resolved(framing)==='upper'?'顔の中央と写っている肩の点を輪郭の内側へ。片肩や、腰・脚が写らない画像でも使えます。':'全身の目印が合いません。顔・肩・腰と手足を合わせます。腰や脚が写らない画像なら「上半身」を選んでください。';
    Array.from($('fitSteps').children).forEach((b,i)=>i+1===step?b.setAttribute('aria-current','step'):b.removeAttribute('aria-current'));
    for(const b of $('fitPresets').children)b.setAttribute('aria-pressed',b.dataset.fitPreset===preset);
    for(const [id,[key,scale,unit]] of Object.entries(config)){
      $(id).value=Math.round(placement[key]*scale);
      $(id+'Out').textContent=$(id).value+unit;
    }
    draw();
  }
  function reposition(next,nextPreset=preset){
    const a=rig(preset,placement,framing),b=rig(nextPreset,next,framing);
    points=points.map((p,i)=>({...p,x:p.x+b[i].x-a[i].x,y:p.y+b[i].y-a[i].y,z:(p.z??0)+(b[i].z-a[i].z),visibility:p.visibility||b[i].visibility,presence:p.presence||b[i].presence}));
    preset=nextPreset;placement=next;
  }
  $('fitPresets').replaceChildren(...presets.map(([id,label,path])=>{
    const b=document.createElement('button'),NS='http://www.w3.org/2000/svg',svg=document.createElementNS(NS,'svg'),p=document.createElementNS(NS,'path');
    b.dataset.fitPreset=id;svg.setAttribute('viewBox','0 0 28 51');svg.setAttribute('aria-hidden','true');p.setAttribute('d',path);svg.append(p);b.append(svg,label);
    b.onclick=()=>{if(preset!==id){save();reposition(placement,id);update();}};return b;
  }));
  $('fitFraming').onchange=()=>{
    save();framing=$('fitFraming').value;
    points=rig(preset,placement,framing).map((r,i)=>i<=(resolved(framing)==='upper'?24:32)&&good(evidence?.[i])?{...r,...evidence[i]}:r);
    changed.clear();update();
  };
  syncJoints();
  $('fitJoint').onchange=()=>{selection=+$('fitJoint').value;draw();};
  for(const [id,[key,scale]] of Object.entries(config)){
    const b=$(id);
    b.onpointerdown=()=>save();b.onkeydown=e=>{if(!e.repeat&&['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End'].includes(e.key))save();};
    b.oninput=()=>{reposition({...placement,[key]:+b.value/scale});schedule();};
  }
  function go(n){step=n;reviewYaw=0;$('fitReviewFront').setAttribute('aria-pressed','true');$('fitReviewSide').setAttribute('aria-pressed','false');update();stage.parentElement.scrollTop=0;}
  $('fitUndo').onclick=()=>{if(!history.length)return;const prev=history.pop();preset=prev.preset;framing=prev.framing;evidence=prev.evidence;placement=prev.placement;points=prev.points;changed=new Set(prev.changed);update();};
  $('fitReset').onclick=()=>{
    save();
    if(step===1){preset=origin.preset;framing=origin.framing;evidence=origin.evidence;placement={...origin.placement};points=copy(origin.points);changed.clear();}
    else if(step===2){points=rig(preset,placement,framing);changed.clear();$('fitBoneInfo').textContent='型の初期関節に戻しました。';}
    else {reviewYaw=0;$('fitReviewFront').setAttribute('aria-pressed',true);$('fitReviewSide').setAttribute('aria-pressed',false);}
    update();
  };
  $('fitAbort').onclick=()=>{busy?.abort();cancel();};
  $('fitBack').onclick=()=>go(step-1);$('fitNext').onclick=()=>go(step+1);
  $('fitReviewFront').onclick=()=>{reviewYaw=0;$('fitReviewFront').setAttribute('aria-pressed',true);$('fitReviewSide').setAttribute('aria-pressed',false);draw();};
  $('fitReviewSide').onclick=()=>{reviewYaw=45;$('fitReviewFront').setAttribute('aria-pressed',false);$('fitReviewSide').setAttribute('aria-pressed',true);draw();};
  $('fitApply').onclick=()=>{if(mesh)apply(points,activeOpts());};
  $('fitAi').onclick=async()=>{
    if(busy)return;
    const ctl=new AbortController();busy=ctl;
    const nodes=[$('fitBack'),$('fitNext'),$('fitAi'),$('fitUndo'),$('fitReset')];
    nodes.forEach(b=>b.disabled=true);
    $('fitBoneInfo').textContent='端末内で関節を推定中…';
    try{
      const next=await suggest(ctl.signal,s=>$('fitBoneInfo').textContent=s);
      if(ctl.signal.aborted)return;
      const found=next?.filter(good).length??0;
      if(found<4){$('fitBoneInfo').textContent='確かな関節を提案できませんでした。手動の配置を保ちます。';return;}
      save();evidence=next;
      if(resolved(framing)==='upper'){
        points=points.map((p,i)=>i>24?{...p,visibility:0,presence:0}:changed.has(i)||!good(next[i])?p:{...next[i]});
      }else points=points.map((p,i)=>changed.has(i)||!good(next[i])?p:{...next[i]});
      $('fitBoneInfo').textContent='確かな関節だけ提案しました。手で修正済みの点は保持しています。';
    }catch(e){if(!ctl.signal.aborted)$('fitBoneInfo').textContent='関節AIを起動できませんでした。手動の配置を保ちます。';}
    finally{busy=null;if(!ctl.signal.aborted){nodes.forEach(b=>b.disabled=false);update();}}
  };
  function coord(e){const r=canvas.getBoundingClientRect(),{s,ox,oy}=layout();return {x:(e.clientX-r.left-ox)/s,y:(e.clientY-r.top-oy)/s};}
  function duo(){const [a,b]=fingers.values();return {x:(a.x+b.x)/2,y:(a.y+b.y)/2,d:Math.max(1,Math.hypot(a.x-b.x,a.y-b.y))};}
  function moveJoint(dx,dy){
    const prev=points;
    points=translateRigJoint(prev,selection,dx,dy,$('fitChildren').checked);
    const checked=validateRigPlacement(points,{w,h,mask,framing:resolved(framing)});
    points.forEach((p,i)=>{
      if(p.x===prev[i].x&&p.y===prev[i].y)return;
      changed.add(i);
      // A user can place a visible shoulder by hand even if the model could
      // not see it. Keep points outside the crop inactive.
      if(resolved(framing)==='upper'&&i>=13)points[i]=checked[i];
      else{p.presence=p.visibility=+(p.x>=0&&p.x<w&&p.y>=0&&p.y<h);}
    });
  }
  canvas.onpointerdown=e=>{
    if(step===3||e.button!==0||busy||fingers.size>=2||(step===2&&fingers.size))return;
    const q=coord(e);save();fingers.set(e.pointerId,q);canvas.setPointerCapture(e.pointerId);
    if(step===1){drag={p:q,duo:fingers.size===2?duo():null};return;}
    let best=23/layout().s,id=selection;
    for(const i of visibleAnchors())if(good(points[i])){
      const d=Math.hypot(points[i].x-q.x,points[i].y-q.y);if(d<best){id=i;best=d;}
    }
    selection=id;$('fitJoint').value=id;
    if(best===23/layout().s)moveJoint(q.x-points[id].x,q.y-points[id].y);
    drag={p:q};draw();
  };
  canvas.onpointermove=e=>{
    if(!drag||!fingers.has(e.pointerId))return;
    const q=coord(e);fingers.set(e.pointerId,q);
    if(step===2){moveJoint(q.x-drag.p.x,q.y-drag.p.y);drag.p=q;draw();return;}
    if(step===1&&fingers.size===2){
      const d=duo(),a=drag.duo??d;
      reposition({...placement,x:clamp(placement.x+d.x-a.x,-w*.65,w*.65),y:clamp(placement.y+d.y-a.y,-h*.65,h*.65),scale:clamp(placement.scale*d.d/a.d,.55,1.5)});
      drag.duo=d;
    }else if(step===1){
      reposition({...placement,x:clamp(placement.x+q.x-drag.p.x,-w*.65,w*.65),y:clamp(placement.y+q.y-drag.p.y,-h*.65,h*.65)});drag.p=q;
    }
    mesh=null;draw();
  };
  canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=e=>{
    if(!fingers.delete(e.pointerId))return;
    if(fingers.size){drag={p:fingers.values().next().value};return;}
    drag=null;update();
  };
  $('fitBoneInfo').textContent='左右は人物本人の向きです。AIは任意で使えます。';
  update();
  return {draw,dispose(){busy?.abort();clearTimeout(animation);}};
}
