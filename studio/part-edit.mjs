import {materials} from './materials.mjs';
import {ANATOMY} from './anatomy.mjs';
const $=id=>document.getElementById(id);
const rgb=m=>m?.rgb??m?.color??[135,132,159];
const clamp=(x,a,b)=>Math.max(a,Math.min(x,b));
export function partEditor(data){
  const {w,h,source,mask,autoAnatomy:anatomy,autoAnatomyConfidence:anatomyConfidence,rawLabels:labels,rawPartConfidence:partConfidence,points}=data;
  const canvas=$('paint'),ctx=canvas.getContext('2d');
  const layer=document.createElement('canvas'),lc=layer.getContext('2d');
  layer.width=w;layer.height=h;
  const colors=lc.createImageData(w,h);
  let coat=(data.fixMaterial??new Uint8Array(w*h).fill(255)).slice();
  let limb=(data.fixAnatomy??new Uint8Array(w*h).fill(255)).slice();
  let kind='anatomy',stack=[],stroke=null;
  const pending=()=>kind==='anatomy'?limb:coat;
  const opts=()=>kind==='anatomy'?ANATOMY:materials;
  function draw(){
    const W=canvas.clientWidth,H=canvas.clientHeight,R=Math.min(2,devicePixelRatio);
    if(!W||!H)return;
    const a=Math.round(W*R),b=Math.round(H*R);
    if(canvas.width!==a||canvas.height!==b){canvas.width=a;canvas.height=b;}
    const k=Math.min(W/w,H/h)*.97;
    ctx.setTransform(R,0,0,R,0,0);ctx.clearRect(0,0,W,H);ctx.translate((W-w*k)/2,(H-h*k)/2);ctx.scale(k,k);
    ctx.drawImage(source,0,0,w,h);
    const fix=pending(), types=opts(), field=kind==='anatomy'?anatomy:labels, certainty=kind==='anatomy'?anatomyConfidence:partConfidence;
    const value=i=>fix[i]===255?field?.[i]??0:fix[i];
    for(let i=0;i<mask.length;i++){
      const p=i*4;
      if(mask[i]<128){colors.data[p+3]=0;continue;}
      const id=value(i), col=rgb(types[id]), c=fix[i]===255?certainty?.[i]??0:1;
      let line=false;
      if(id && i%w)line=id!==value(i-1);
      if(id && i>=w)line ||= id!==value(i-w);
      colors.data.set([...col,line?238:id&&c>=.46?90+c*60:60],p);
    }
    lc.putImageData(colors,0,0);ctx.drawImage(layer,0,0);
    if(kind==='anatomy'&&$('jointView').checked&&points?.length){
      const pairs=[[11,12],[11,13],[13,15],[12,14],[14,16],[11,23],[12,24],[23,24],[23,25],[25,27],[27,31],[24,26],[26,28],[28,32]];
      const visible=p=>p&&Math.min(p.visibility??0,p.presence??0)>.54;
      ctx.lineWidth=1.6/k;ctx.strokeStyle='white';ctx.shadowColor='#352960';ctx.shadowBlur=2;
      for(const [i,j] of pairs)if(visible(points[i])&&visible(points[j])){
        ctx.beginPath();ctx.moveTo(points[i].x,points[i].y);ctx.lineTo(points[j].x,points[j].y);ctx.stroke();
      }
      ctx.fillStyle='#fff';
      for(const p of points)if(visible(p)){ctx.beginPath();ctx.arc(p.x,p.y,2.6/k,0,7);ctx.fill();}
      ctx.shadowBlur=0;
    }
    if(stroke){
      ctx.beginPath();ctx.arc(stroke.x,stroke.y,+$('size').value/2,0,7);ctx.strokeStyle='white';ctx.lineWidth=1.5/k;ctx.stroke();
    }
    $('undo').disabled=!stack.length;
  }
  function checkpoint(){stack.push([coat.slice(),limb.slice()]);if(stack.length>16)stack.shift();}
  function dab(x,y){
    const data=pending(),val=+$('partSelect').value,r=+$('size').value/2;
    for(let v=Math.max(0,Math.floor(y-r));v<=Math.min(h-1,y+r);v++)
      for(let u=Math.max(0,Math.floor(x-r));u<=Math.min(w-1,x+r);u++){
        const i=v*w+u;
        if(mask[i]>=128&&Math.hypot(u+.5-x,v+.5-y)<=r)data[i]=val;
      }
  }
  function move(e,start){
    const rect=canvas.getBoundingClientRect(),k=Math.min(rect.width/w,rect.height/h)*.97;
    const x=(e.clientX-rect.left-rect.width/2)/k+w/2,y=(e.clientY-rect.top-rect.height/2)/k+h/2;
    if(start)checkpoint();
    else if(stroke){
      const n=Math.ceil(Math.hypot(x-stroke.x,y-stroke.y)/Math.max(1,+$('size').value/4));
      for(let i=1;i<n;i++)dab(stroke.x+(x-stroke.x)*i/n,stroke.y+(y-stroke.y)*i/n);
    }
    stroke={x,y,id:e.pointerId};dab(x,y);draw();
  }
  canvas.onpointerdown=e=>{if(!stroke&&e.button===0){canvas.setPointerCapture(e.pointerId);move(e,true);}};
  canvas.onpointermove=e=>{if(e.pointerId===stroke?.id)move(e,false);};
  canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=e=>{if(e.pointerId===stroke?.id){stroke=null;draw();}};
  function select(){
    kind=$('partKind').value;
    const options=[new Option('自動判定に戻す','255')];
    opts().forEach((m,i)=>options.push(new Option(i?m.label:'未判定にする',i)));
    $('partSelect').replaceChildren(...options);$('partSelect').value='255';draw();
  }
  $('partKind').value='anatomy';$('partKind').onchange=select;$('jointView').onchange=draw;
  $('undo').onclick=()=>{if(stack.length)[coat,limb]=stack.pop();draw();};
  $('clear').onclick=()=>{checkpoint();pending().fill(255);draw();};
  $('undo').disabled=true;select();
  return {draw,get value(){return {fixMaterial:coat,fixAnatomy:limb};}};
}
export function seamOverlay({w,h,mask,anatomy,anatomyConfidence}){
  const out=new Uint8Array(w*h*4);
  if(!anatomy)return out;
  for(let i=0;i<anatomy.length;i++)if(mask[i]>=128){
    const id=anatomy[i],col=rgb(ANATOMY[id]),c=clamp(anatomyConfidence?.[i]??0,0,1);
    const edge=(i%w&&anatomy[i-1]!==id)||(i>=w&&anatomy[i-w]!==id);
    out.set([...col,id?Math.round(edge?230:100+121*c):75],4*i);
  }
  return out;
}
