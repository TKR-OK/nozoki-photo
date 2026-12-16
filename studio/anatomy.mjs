// A conservative, view-dependent anatomical estimate for one visible subject.
// Left/right always mean the subject's own sides, not viewport coordinates.
const item=(id,key,label,rgb,soft,anchor,coupling,damping)=>
  Object.freeze({id,key,label,rgb:Object.freeze(rgb),soft,anchor,coupling,damping});
export const ANATOMY=Object.freeze([
  item(0,'unknown','未判定',[133,131,157],null,1,1,1),
  item(1,'head','頭',[248,142,171],.35,1.2,1.2,1.15),
  item(2,'neck','首',[233,179,219],.39,1.25,1.25,1.18),
  item(3,'torso','胴体',[115,184,243],.47,1.13,1.32,1.13),
  item(4,'leftUpperArm','左上腕',[78,217,177],.55,.97,1.14,1.08),
  item(5,'leftForearm','左前腕',[49,177,167],.47,1.12,1.18,1.13),
  item(6,'leftHand','左手',[45,146,139],.43,1.18,1.22,1.18),
  item(7,'rightUpperArm','右上腕',[247,196,101],.55,.97,1.14,1.08),
  item(8,'rightForearm','右前腕',[225,159,70],.47,1.12,1.18,1.13),
  item(9,'rightHand','右手',[198,124,41],.43,1.18,1.22,1.18),
  item(10,'leftThigh','左太もも',[152,216,116],.6,.92,1.12,1.12),
  item(11,'leftShin','左すね',[111,184,88],.43,1.15,1.18,1.13),
  item(12,'leftFoot','左足',[70,151,66],.33,1.29,1.24,1.18),
  item(13,'rightThigh','右太もも',[193,157,252],.6,.92,1.12,1.12),
  item(14,'rightShin','右すね',[166,120,224],.43,1.15,1.18,1.13),
  item(15,'rightFoot','右足',[141,95,204],.33,1.29,1.24,1.18),
]);
const clamp=(x,a=0,b=1)=>Math.min(b,Math.max(a,x));
const mean=(v)=>v.reduce((a,b)=>a+b,0)/v.length;
const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
const mid=(a,b)=>a&&b?{x:(a.x+b.x)*.5,y:(a.y+b.y)*.5,q:Math.min(a.q,b.q)}:null;
const centroid=(p)=>{
  const a=p.filter(Boolean);
  return a.length>=2?{x:mean(a.map(p=>p.x)),y:mean(a.map(p=>p.y)),q:mean(a.map(p=>p.q))}:null;
};
export function segmentAnatomy({w,h,mask,rgba,depth,confidence,labels,partConfidence,points}) {
  const n=w*h, anatomy=new Uint8Array(n), anatomyConfidence=new Float32Array(n);
  const result={anatomy,anatomyConfidence};
  if(mask?.length!==n||!Array.isArray(points)||points.length<33)return result;
  const index=(x,y)=>x>=0&&y>=0&&x<w&&y<h?Math.round(y)*w+Math.min(w-1,Math.round(x)):-1;
  const hit=(x,y)=>y<=h-1&&x<=w-1&&mask[index(x,y)]>=128;
  const p=points.map(t=>{
    if(!Number.isFinite(t?.x)||!Number.isFinite(t?.y)||!hit(t.x,t.y))return null;
    const q=Math.min(Number.isFinite(t.visibility)?t.visibility:1,Number.isFinite(t.presence)?t.presence:1);
    return q>=.58?{x:t.x,y:t.y,q:clamp(q)}:null;
  });
  const should=mid(p[11],p[12]), hip=mid(p[23],p[24]);
  const spans=[];
  if(should)spans.push(dist(p[11],p[12]));
  if(hip)spans.push(1.2*dist(p[23],p[24]));
  if(should&&hip)spans.push(.75*dist(should,hip));
  const face=centroid([p[0],p[2],p[5],p[7],p[8],p[9],p[10]]);
  const eyes=mid(p[2],p[5]), ears=mid(p[7],p[8]), mouth=mid(p[9],p[10]);
  const eyeSpan=eyes?dist(p[2],p[5]):0, earSpan=ears?dist(p[7],p[8]):0;
  const size=Math.max(eyeSpan*4.4,earSpan*2.3,...spans);
  if(size<6)return result;
  const list=[];
  const add=(id,a,b,r1,r2=r1,bias=0)=>{
    if(!a||!b||!Number.isFinite(r1)||r1<1)return;
    let coverage=0;
    for(let k=0;k<=6;k++)coverage+=hit((a.x*(6-k)+b.x*k)/6,(a.y*(6-k)+b.y*k)/6);
    if(coverage<6)return; // don't join landmarks across separate silhouettes
    list.push({id,a,b,r1,r2,bias,q:Math.min(a.q,b.q)*(coverage===7?1:.88),
      dx:b.x-a.x,dy:b.y-a.y});
  };
  if(face&&(eyeSpan||earSpan)&&(eyes||ears)) {
    const upper=eyes||ears, vx=mouth?mouth.x-upper.x:0,
      vy=mouth?mouth.y-upper.y:Math.max(2,eyeSpan*.65,earSpan*.28);
    const headTop={x:upper.x-vx*.6,y:upper.y-vy*.60,q:upper.q};
    const chin=mouth?{x:mouth.x+vx*.38,y:mouth.y+vy*.38,q:mouth.q}:face;
    const rad=Math.max(eyeSpan*.97,earSpan*.57);
    add(1,hit(headTop.x,headTop.y)?headTop:upper,hit(chin.x,chin.y)?chin:face,rad,rad*.84,-.13);
    if(should&&mouth&&dist(mouth,should)>2 && dist(mouth,should)<size*.85)
      add(2,chin,should,size*.18,size*.16,.09);
  }
  if(should&&hip) {
    const sw=dist(p[11],p[12]), hw=dist(p[23],p[24]);
    // Pose hips are close to the front joint, not outer edges of the pelvis.
    add(3,should,hip,Math.max(size*.24,sw*.43),Math.max(size*.25,hw*.56));
  }
  const limb=(id,a,b,r)=>{
    if(!a||!b||dist(a,b)<Math.max(1.7,size*.065)||dist(a,b)>size*1.9)return;
    add(id,a,b,Math.max(1.5,size*r));
  };
  for(const d of [0,1]) {
    const arm=4+d*3,leg=10+d*3;
    limb(arm,p[11+d],p[13+d],.157);
    limb(arm+1,p[13+d],p[15+d],.128);
    limb(arm+2,p[15+d],centroid([p[17+d],p[19+d],p[21+d]]),.108);
    limb(leg,p[23+d],p[25+d],.203);
    limb(leg+1,p[25+d],p[27+d],.148);
    limb(leg+2,p[27+d],centroid([p[29+d],p[31+d]]),.135);
  }
  if(!list.length)return result;
  for(const c of list) c.len2=c.dx*c.dx+c.dy*c.dy;
  for(let y=0;y<h;y++) for(let x=0;x<w;x++) {
    const i=y*w+x;
    if(mask[i]<128)continue;
    let best=Infinity,next=Infinity, winner=0,q=0;
    for(const c of list) {
      const t=c.len2?clamp(((x-c.a.x)*c.dx+(y-c.a.y)*c.dy)/c.len2):0;
      const u=c.a.x+c.dx*t,v=c.a.y+c.dy*t;
      const r=c.r1+(c.r2-c.r1)*t;
      const semantic=partConfidence?.[i]>=.68 ? labels?.[i]:0;
      const headBoost=c.id===1&&(semantic===1||semantic===3);
      const rho=((x-u)**2+(y-v)**2)/(r*r);
      if(rho>(headBoost?1.55:1.10))continue;
      const link=index(u,v);
      if(mask[link]<128||!hit((x+u)*.5,(y+v)*.5))continue;
      let s=rho + c.bias + (1-c.q)*.45;
      if(headBoost)s-=.20;
      else if((semantic===1||semantic===3)&&c.id!==2)s+=.28;
      if((confidence?.[i]??1)>.48&&(confidence?.[link]??1)>.48&&
        Number.isFinite(depth?.[i])&&Number.isFinite(depth?.[link]))
        s+=.75*Math.min(.55,Math.abs(depth[i]-depth[link]));
      if(rgba?.length===n*4) {
        const a=i*4,b=link*4;
        s+=.21*(Math.abs(rgba[a]-rgba[b])+Math.abs(rgba[a+1]-rgba[b+1])+Math.abs(rgba[a+2]-rgba[b+2]))/765;
      }
      if(t===0||t===1)s+=.055;
      if(s<best){next=best;best=s;winner=c.id;q=c.q;}
      else if(s<next)next=s;
    }
    if(winner) {
      const certainty=q*clamp((1.25-best)/.9)*(.40+.60*clamp((next-best)/.34));
      if(certainty>=.43){anatomy[i]=winner;anatomyConfidence[i]=certainty;}
    }
  }
  return result;
}
