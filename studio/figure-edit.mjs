// Joint handles are saved separately from the model's original result.
export const anchors=[0,7,8,11,12,13,14,15,16,23,24,25,26,27,28,31,32];
const labels={0:'顔の中心',7:'左耳',8:'右耳',11:'左肩',12:'右肩',13:'左ひじ',14:'右ひじ',15:'左手首',16:'右手首',23:'左股関節',24:'右股関節',25:'左ひざ',26:'右ひざ',27:'左足首',28:'右足首',31:'左つま先',32:'右つま先'};
const links=[[7,0],[8,0],[11,12],[11,13],[13,15],[12,14],[14,16],[11,23],[12,24],[23,24],[23,25],[25,27],[27,31],[24,26],[26,28],[28,32]];
const $=id=>document.getElementById(id);
const clamp=(x,a,b)=>Math.min(b,Math.max(a,x));
const clone=ps=>Array.from({length:33},(_,i)=>ps?.[i]?{...ps[i]}:{x:0,y:0,z:0,presence:0,visibility:0});
const valid=t=>Number.isFinite(t?.x)&&Number.isFinite(t?.y)&&(t.visibility??0)>.54&&(t.presence??0)>.54;
export function figureEditor({w,h,mask,source,points,figurePoints,figureDraft}, preview){
  const canvas=$('paint'),ctx=canvas.getContext('2d');
  const base=figureDraft??points;
  const start=clone(figurePoints??base);
  let edited=clone(start),undo=[],selected=anchors[0],drag=null,moved=false,mesh;
  const strength=$('fitGuide');
  function update(){mesh=preview(edited);draw();}
  function draw(){
    const W=canvas.clientWidth,H=canvas.clientHeight,q=Math.min(devicePixelRatio,2);
    if(W<1||H<1)return;
    if(canvas.width!==Math.round(W*q)||canvas.height!==Math.round(H*q)){
      canvas.width=Math.round(W*q);canvas.height=Math.round(H*q);
    }
    const scale=.96*Math.min(W/w,H/h);
    ctx.setTransform(q,0,0,q,0,0);ctx.clearRect(0,0,W,H);ctx.translate((W-w*scale)/2,(H-h*scale)/2);ctx.scale(scale,scale);
    ctx.drawImage(source,0,0,w,h);
    const side=1/scale;
    if(strength.checked&&mesh){
      const {positions:P,wireIndices:I}=mesh;
      ctx.strokeStyle='rgba(210,242,255,.65)';ctx.lineWidth=.65*side;ctx.beginPath();
      for(let i=0;i<I.length;i+=2){
        ctx.moveTo(P[3*I[i]],P[3*I[i]+1]);ctx.lineTo(P[3*I[i+1]],P[3*I[i+1]+1]);
      }ctx.stroke();
    }
    ctx.lineWidth=1.35*side;ctx.strokeStyle='#fff';
    for(const [i,j] of links)if(valid(edited[i])&&valid(edited[j])){
      ctx.beginPath();ctx.moveTo(edited[i].x,edited[i].y);ctx.lineTo(edited[j].x,edited[j].y);ctx.stroke();
    }
    for(const i of anchors)if(valid(edited[i])){
      const p=edited[i],r=i===selected?6:3.5;
      ctx.strokeStyle='#221941';ctx.fillStyle=i===selected?'#aeffe8':'#fff';
      ctx.beginPath();ctx.arc(p.x,p.y,r*side,0,Math.PI*2);ctx.fill();ctx.stroke();
    }
    $('undo').disabled=undo.length===0;
    $('editInfo').textContent=mesh?'下絵に合わせて白い点を動かせます。人物から見た左右です。':'必要な点を選び、画像をタップして置きます。肩・腰と、両腕・両脚の点を揃えると型を合わせられます。';
  }
  $('figureJoint').replaceChildren(...anchors.map(i=>new Option(labels[i],i)));
  $('figureJoint').onchange=()=>{selected=+$('figureJoint').value;draw();};
  strength.onchange=draw;
  function position(e){
    const r=canvas.getBoundingClientRect(),scale=.96*Math.min(r.width/w,r.height/h);
    return {x:clamp((e.clientX-r.left-r.width/2)/scale+w/2,0,w-1),
      y:clamp((e.clientY-r.top-r.height/2)/scale+h/2,0,h-1),radius:18/scale};
  }
  function mark(i,p){
    // Keep valid explicit guides separate from auto pose. Confidence here
    // denotes a point placed by the maker, not model probability.
    const old=edited[i];
    const dx=p.x-old.x,dy=p.y-old.y;
    edited[i]={x:p.x,y:p.y,z:old.z??0,visibility:1,presence:1};
    const companions={0:[1,2,3,4,5,6,9,10],15:[17,19,21],16:[18,20,22],27:[29],28:[30]};
    for(const j of companions[i]??[])if(valid(edited[j])){
      edited[j].x=clamp(edited[j].x+dx,0,w-1);edited[j].y=clamp(edited[j].y+dy,0,h-1);
    }
  }
  function checkpoint(){undo.push(clone(edited));if(undo.length>18)undo.shift();}
  canvas.onpointerdown=e=>{
    if(drag!==null||e.button!==0)return;
    const p=position(e);
    let id=selected,best=p.radius;
    for(const i of anchors)if(valid(edited[i])){
      const d=Math.hypot(edited[i].x-p.x,edited[i].y-p.y);
      if(d<best){best=d;id=i;}
    }
    selected=id;$('figureJoint').value=id;
    checkpoint();drag=e.pointerId;moved=false;canvas.setPointerCapture(e.pointerId);
    if(best===p.radius){mark(id,p);moved=true;}draw();
  };
  canvas.onpointermove=e=>{if(e.pointerId===drag){mark(selected,position(e));moved=true;draw();}};
  canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=e=>{
    if(e.pointerId!==drag)return;
    drag=null;if(!moved)undo.pop();update();
  };
  $('undo').onclick=()=>{if(undo.length)edited=undo.pop();update();};
  $('clear').onclick=()=>{checkpoint();edited=clone(base);update();};
  update();
  return {draw,get value(){return edited;},get mesh(){return mesh;}};
}
