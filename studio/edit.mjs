// The editor uses source coordinates, never a projection of hidden texels.
const el=id=>document.getElementById(id);
export function editSession(data,mode){
  const outline=mode==='mask', {w,h,mask,auto,source,rgba,paint}=data;
  const canvas=el('paint'),ctx=canvas.getContext('2d');
  const layer=document.createElement('canvas');layer.width=w;layer.height=h;
  const lc=layer.getContext('2d'), pixels=lc.createImageData(w,h);
  let active=(outline?mask:paint).slice(),tool='positive',stack=[],stroke=null;
  const available=i=>rgba[i*4+3]>=128;
  const enabled=i=>available(i)&&(outline||mask[i]>=128);
  function draw(){
    const W=canvas.clientWidth,H=canvas.clientHeight,s=Math.min(2,devicePixelRatio);
    if(!W||!H)return;
    if(canvas.width!==Math.round(W*s)||canvas.height!==Math.round(H*s)){
      canvas.width=Math.round(W*s);canvas.height=Math.round(H*s);
    }
    const k=Math.min(W/w,H/h)*.97;
    ctx.setTransform(s,0,0,s,0,0);ctx.clearRect(0,0,W,H);
    ctx.translate((W-w*k)/2,(H-h*k)/2);ctx.scale(k,k);
    ctx.drawImage(source,0,0,w,h);
    const a=pixels.data;
    for(let i=0;i<w*h;i++){
      const p=i*4;
      if(outline||!enabled(i)){
        if(!available(i)||outline&&active[i]>=128){a[p+3]=0;continue;}
        a[p]=31;a[p+1]=28;a[p+2]=70;a[p+3]=183;
      }else{
        const t=auto[i]+active[i]*(active[i]>0?1-auto[i]:auto[i]);
        a[p]=54+198*t;a[p+1]=117-31*t;a[p+2]=252-173*t;a[p+3]=151;
      }
    }
    lc.putImageData(pixels,0,0);ctx.drawImage(layer,0,0);
    if(stroke){
      ctx.beginPath();ctx.arc(stroke.x,stroke.y,+el('size').value/2,0,Math.PI*2);
      ctx.strokeStyle='#242242';ctx.lineWidth=2.7/k;ctx.stroke();
      ctx.strokeStyle='white';ctx.lineWidth=1.4/k;ctx.stroke();
    }
    el('undo').disabled=!stack.length;
  }
  function checkpoint(){stack.push(active.slice());if(stack.length>18)stack.shift();}
  function replace(next){
    checkpoint();active=next.slice();
    if(outline)for(let i=0;i<w*h;i++)if(!available(i))active[i]=0;
    draw();
  }
  function dab(x,y){
    const r=+el('size').value/2,opacity=+el('opacity').value/100;
    const pre=stack[stack.length-1],goal=tool==='positive'?1:tool==='negative'?-1:0;
    for(let j=Math.max(0,Math.floor(y-r));j<=Math.min(h-1,y+r);j++)
      for(let k=Math.max(0,Math.floor(x-r));k<=Math.min(w-1,x+r);k++){
        const i=j*w+k;if(!enabled(i))continue;
        const d=Math.hypot(k+.5-x,j+.5-y)/r;
        if(d>1)continue;
        if(outline){active[i]=goal>0?255:0;continue;}
        // Maximum brush coverage within one stroke, independent of event rate.
        const amount=opacity*Math.min(1,(1-d)*1.7);
        const next=pre[i]+amount*(goal-pre[i]);
        if(Math.abs(next-pre[i])>=Math.abs(active[i]-pre[i]))active[i]=next;
      }
  }
  function move(e,start=false){
    const rect=canvas.getBoundingClientRect();
    const k=Math.min(rect.width/w,rect.height/h)*.97;
    const x=(e.clientX-rect.left-rect.width/2)/k+w/2,y=(e.clientY-rect.top-rect.height/2)/k+h/2;
    if(start)checkpoint();
    if(stroke&&!start){
      const steps=Math.ceil(Math.hypot(stroke.x-x,stroke.y-y)/Math.max(.8,+el('size').value/6));
      for(let i=1;i<steps;i++)dab(stroke.x+(x-stroke.x)*i/steps,stroke.y+(y-stroke.y)*i/steps);
    }
    stroke={x,y,id:e.pointerId};dab(x,y);draw();
  }
  canvas.onpointerdown=e=>{if(!stroke&&e.button===0){canvas.setPointerCapture(e.pointerId);move(e,true);}};
  canvas.onpointermove=e=>{if(e.pointerId===stroke?.id)move(e);};
  canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=e=>{if(e.pointerId===stroke?.id){stroke=null;draw();}};
  for(const button of el('tools').children)button.onclick=()=>{
    tool=button.id;for(const b of el('tools').children)b.setAttribute('aria-pressed',b===button);
  };
  el('editTitle').textContent=outline?'輪郭を整える':'やわらかさを塗る';
  el('positive').textContent=outline?'残す':'やわらかく';
  el('negative').textContent=outline?'削る':'硬く';
  el('positive').click();
  el('erase').hidden=el('opacityGroup').hidden=outline;
  el('fill').hidden=el('segment').hidden=!outline;
  el('clear').textContent=outline?'輪郭を消す':'全て自動に戻す';
  el('clear').onclick=()=>replace(new (outline?Uint8Array:Float32Array)(w*h));
  el('fill').onclick=()=>replace(new Uint8Array(w*h).fill(255));
  el('undo').onclick=()=>{if(stack.length)active=stack.pop();draw();};
  el('editInfo').textContent=outline?'暗い部分は背景です。「残す」「削る」で修正します。人物AIは初回にモデルと実行環境を取得します。':'赤はやわらかく、青は硬くなります。塗り重ねるほど強く効きます。';
  draw();
  return {draw,replace,get value(){return active;}};
}
