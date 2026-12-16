// Neutral adult staging guides, not inferred anatomy. MediaPipe indexing
// preserves interoperability; this tree uses the right hip (24) as root.
// Left and right are the subject's own sides. Coordinates: image x right,
// y down, z toward viewer; positive roll is clockwise on the image.
export const RIG_ROOT=24;
export const RIG_LINKS=Object.freeze([
  [24,23],[24,12],[23,11],[12,0],
  [0,2],[2,1],[2,3],[3,7],[0,5],[5,4],[5,6],[6,8],[0,9],[0,10],
  [11,13],[13,15],[15,17],[15,19],[15,21],
  [12,14],[14,16],[16,18],[16,20],[16,22],
  [23,25],[25,27],[27,29],[29,31],
  [24,26],[26,28],[28,30],[30,32]
].map(Object.freeze));

// Widths are normalized half-spans in units of total guide height, upright.
export const RIG_PRESETS=Object.freeze({
  balanced:Object.freeze({shoulder:.129,hip:.091,head:.062,elbow:.17,knee:.068,ankle:.069,shoulderY:.204,hipY:.525,kneeY:.766,headY:.102}),
  athletic:Object.freeze({shoulder:.154,hip:.090,head:.062,elbow:.189,knee:.08,ankle:.083,shoulderY:.205,hipY:.53,kneeY:.775,headY:.097}),
  feminine:Object.freeze({shoulder:.112,hip:.100,head:.059,elbow:.147,knee:.070,ankle:.064,shoulderY:.200,hipY:.519,kneeY:.761,headY:.096}),
  stylized:Object.freeze({shoulder:.142,hip:.087,head:.084,elbow:.184,knee:.075,ankle:.075,shoulderY:.24,hipY:.527,kneeY:.754,headY:.123}),
});
const clamp=(x,lo,hi)=>Math.max(lo,Math.min(hi,x));
const value=(x,fallback=0)=>Number.isFinite(x)?x:fallback;
const RAD=Math.PI/180;

function rigFrame({w,h,mask,framing,upperVariant}){
  let x0=w,y0=h,x1=-1,y1=-1;
  if(mask?.length===w*h) for(let y=0;y<h;y++)for(let x=0;x<w;x++) if(mask[y*w+x]>=128){
    x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y);
  }
  const hasMask=x1>=x0;
  if(!hasMask){x0=0;x1=w-1;y0=0;y1=h-1;}
  const bw=x1-x0,bh=y1-y0,aspect=bw/Math.max(1,bh);
  const upper=framing==='upper'||(framing==='auto'&&hasMask&&aspect>=.77);
  const bust=upper&&(upperVariant==='bust'||(upperVariant!=='torso'&&aspect>=.98));
  return {x0,y0,x1,y1,bw,bh,hasMask,upper,bust};
}

// Silhouette alignment is a conservative staging suggestion, not anatomy
// inference. Look for a compact upper head and a sustained shoulder widening.
function portraitRows({w,mask},f){
  const {y0,y1,bh}=f;
  if(!f.hasMask||bh<24)return null;
  const extent=(y,guide)=>{
    y=Math.round(y);
    let a=-1,b=-1,score=0;
    for(let x=f.x0;x<=f.x1;){
      if(mask[y*w+x]<128){x++;continue;}
      const start=x++;
      while(x<=f.x1&&mask[y*w+x]>=128)x++;
      const length=x-start,d=guide==null?0:Math.max(start-guide,0,guide-(x-1));
      if(length-.7*d>score){score=length-.7*d;a=start;b=x-1;}
    }
    return a<0?null:{a,b,span:b-a+1,center:(a+b)*.5};
  };
  const headY=y0+bh*.325, head=extent(headY);
  if(!head||head.span<bh*.15)return null;
  const delta=Math.max(3,Math.round(bh*.055));
  let peak=0,widen=-1;
  for(let y=Math.ceil(y0+bh*.39);y<=Math.floor(y0+bh*.77);y++){
    const pre=extent(y-delta,head.center),post=extent(y+delta,head.center);
    if(!pre||!post||post.span<head.span*1.27||
       Math.abs(post.center-head.center)>Math.max(head.span*.55,bh*.22))continue;
    const gain=post.span-pre.span;
    if(gain>peak){peak=gain;widen=y;}
  }
  if(widen<0||peak<Math.max(4,head.span*.17))return null;
  const shoulderY=Math.min(y1-1,widen+bh*.098);
  const shoulder=extent(shoulderY,head.center);
  if(!shoulder||shoulder.span<head.span*1.24)return null;
  return {head,headY,shoulder,shoulderY};
}

function rigPointVisibility(p,i,{w,h,mask},{hasMask,upper,bust}){
  const {x,y}=p;
  let visible=x>=0&&y>=0&&x<w&&y<h?1:0;
  if(upper&&visible) {
    const onMask=hasMask&&mask[Math.min(h-1,Math.round(y))*w+Math.min(w-1,Math.round(x))]>=128;
    visible=i<=(bust?12:24)&&onMask?1:0;
  }
  return {...p,visibility:visible,presence:visible};
}

// Recheck cropped manual points after joint dragging; never pass AI landmarks
// through this function because it replaces confidence with manual validity.
export function validateRigPlacement(points,args){
  const f=rigFrame(args);
  return points.map((p,i)=>rigPointVisibility(p,i,args,f));
}

// 'auto' uses silhouette aspect as a framing hint, never as pose evidence.
// Explicit upperVariant selects a shoulder portrait or a torso-length crop.
export function placementRig({w,h,mask,preset='balanced',placement={},framing='full',upperVariant}){
  if(!Number.isInteger(w)||!Number.isInteger(h)||w<1||h<1)
    throw new TypeError('Invalid rig grid size');
  const f=rigFrame({w,h,mask,framing,upperVariant});
  const {x0,y0,x1,y1,bw,bh,upper,bust}=f;
  const S=Object.hasOwn(RIG_PRESETS,preset)?RIG_PRESETS[preset]:RIG_PRESETS.balanced;
  const {head,headY,shoulder,shoulderY,hip,hipY,knee,kneeY,ankle,elbow}=S;
  // A close portrait ends just below the shoulders. The torso crop reaches
  // the hip line but intentionally keeps every leg landmark unsupported.
  const cropTop=upper?.015:0, cropBottom=upper?(bust?shoulderY+.085:hipY+.065):1;
  const cropSpan=cropBottom-cropTop;
  const nominalHalfWidth=bust?shoulder*1.22:elbow+.04;
  const ref=Math.max(1,upper
    ? Math.min(bh/cropSpan,bw/(2*nominalHalfWidth)||bh/cropSpan)
    : Math.min(bh,bw*3.8||bh));
  const s=ref*clamp(value(placement?.scale,1),.55,1.5);
  const cx=(x0+x1)*.5+clamp(value(placement?.x),-w,w);
  const cy=(y0+y1)*.5+clamp(value(placement?.y),-h,h);
  const yaw=RAD*clamp(value(placement?.yaw),-50,50);
  const pitch=RAD*clamp(value(placement?.pitch),-30,30);
  const roll=RAD*clamp(value(placement?.roll),-35,35);
  const ca=Math.cos(yaw),sa=Math.sin(yaw),cb=Math.cos(pitch),sb=Math.sin(pitch),cc=Math.cos(roll),sc=Math.sin(roll);
  const raw=new Array(33);
  raw[0]=[0,headY,.060];
  for(let side=0;side<2;side++){
    const d=1-2*side,e=1+3*side;
    raw[e]=[d*head*.34,headY-head*.23,.057];
    raw[e+1]=[d*head*.48,headY-head*.25,.054];
    raw[e+2]=[d*head*.62,headY-head*.22,.049];
    raw[7+side]=[d*head*.9,headY-head*.04,.017];
    raw[9+side]=[d*head*.24,headY+head*.30,.054];
    raw[11+side]=[d*shoulder,shoulderY,.003];
    raw[13+side]=[d*elbow,shoulderY+.163,.005];
    raw[15+side]=[d*(elbow+.019),hipY+.008,.018];
    raw[17+side]=[d*(elbow+.032),hipY+.064,.014];
    raw[19+side]=[d*(elbow+.017),hipY+.075,.022];
    raw[21+side]=[d*(elbow+.001),hipY+.048,.024];
    raw[23+side]=[d*hip,hipY,-.006];
    raw[25+side]=[d*knee,kneeY,.018];
    raw[27+side]=[d*ankle,.940,-.005];
    raw[29+side]=[d*ankle,.966,-.018];
    raw[31+side]=[d*(ankle+.009),.974,.038];
  }
  if(upper) {
    const observed=portraitRows({w,mask},f);
    if(observed) {
      const centerX=(x0+x1)*.5,centerY=(y0+y1)*.5,base=(cropTop+cropBottom)*.5;
      const {head:headRow,headY:faceY,shoulder:shoulderRow,shoulderY:jointY}=observed;
      const headScale=clamp(headRow.span/(ref*head*2.35),.55,1.15);
      for(let i=0;i<11;i++){
        const v=raw[i];
        v[0]=v[0]*headScale+(headRow.center-centerX)/ref;
        v[1]=(v[1]-headY)*headScale+(faceY-centerY)/ref+base;
      }
      // Use each visible end, not an idealized symmetric shoulder span.
      const inset=shoulderRow.span*.17;
      const dx=[shoulderRow.b-inset,shoulderRow.a+inset].map((x,i)=>(x-centerX)/ref-raw[11+i][0]);
      const dy=(jointY-centerY)/ref+base-shoulderY;
      for(let i=11;i<=22;i++){
        const blend=i<13?1:i<15?.65:.37;
        raw[i][0]+=dx[(i-11)%2]*blend;
        raw[i][1]+=dy*blend;
      }
    }
  }
  return raw.map(([x,rawY,z],i)=>{
    const y=rawY-(cropTop+cropBottom)*.5;
    const a=x*ca+z*sa,c=-x*sa+z*ca,b=y*cb-c*sb;
    const u=cx+s*(a*cc-b*sc),v=cy+s*(a*sc+b*cc);
    const point={x:u,y:v,z:s*(y*sb+c*cb)};
    return rigPointVisibility(point,i,{w,h,mask},f);
  });
}

// Drag helper for editor overlays; all descendants translate by precisely
// the same amount, with guide z and confidence preserved.
export function translateRigJoint(points,index,dx,dy,descendants=false){
  if(!Array.isArray(points)||points.length!==33||!Number.isInteger(index)||index<0||index>32)
    throw new TypeError('Invalid rig joint');
  const selected=new Set([index]);
  if(descendants)for(let p=0;p<selected.size;p++){
    const parent=Array.from(selected)[p];
    for(const [a,b] of RIG_LINKS)if(a===parent)selected.add(b);
  }
  return points.map((point,i)=>selected.has(i)
    ? {...point,x:point.x+value(dx),y:point.y+value(dy)} : {...point});
}
