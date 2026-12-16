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

export function placementRig({w,h,mask,preset='balanced',placement={}}){
  if(!Number.isInteger(w)||!Number.isInteger(h)||w<1||h<1)
    throw new TypeError('Invalid rig grid size');
  let x0=w,y0=h,x1=-1,y1=-1;
  if(mask?.length===w*h) for(let y=0;y<h;y++)for(let x=0;x<w;x++) if(mask[y*w+x]>=128){
    x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y);
  }
  if(x1<x0){x0=0;x1=w-1;y0=0;y1=h-1;}
  const S=Object.hasOwn(RIG_PRESETS,preset)?RIG_PRESETS[preset]:RIG_PRESETS.balanced;
  const {head,headY,shoulder,shoulderY,hip,hipY,knee,kneeY,ankle,elbow}=S;
  const ref=Math.max(1,Math.min(y1-y0,(x1-x0)*3.8 || y1-y0));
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
  return raw.map(([x,rawY,z])=>{
    const y=rawY-.5;
    const a=x*ca+z*sa,c=-x*sa+z*ca,b=y*cb-c*sb;
    const u=cx+s*(a*cc-b*sc),v=cy+s*(a*sc+b*cc);
    const visible=u>=0&&v>=0&&u<w&&v<h?1:0;
    return {x:u,y:v,z:s*(y*sb+c*cb),visibility:visible,presence:visible};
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
