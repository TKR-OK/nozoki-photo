import {sculpt} from './geometry.mjs';
// Canonical welded front shells. Single image fitting gives a shape prior,
// not measured anatomy or a reconstruction of the unseen side.
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const lerp=(a,b,t)=>a+(b-a)*t;
const mix=(a,b,t=.5)=>[lerp(a[0],b[0],t),lerp(a[1],b[1],t)];
const cache=new Map();
const W=111,H=149;
const canonical={
 head:[55,16],neck:[55,26],chest:[55,39],waist:[55,54],pelvis:[55,68],
 Ls:[41,36],Le:[31,54],Lw:[24,71],Lh:[21,77],
 Rs:[69,36],Re:[79,54],Rw:[86,71],Rh:[89,77],
 Lp:[46,69],Lk:[42,98],La:[40,126],Lf:[38,133],
 Rp:[64,69],Rk:[68,98],Ra:[70,126],Rf:[72,133]
};
export const figurePresets=Object.freeze(['balanced','athletic','feminine','stylized']);
const priors={
  // head, neck, upper trunk, waist, hip, upper arm, forearm, hand, thigh, calf
  balanced:[10.2,5.3,17,12.4,15.5,6.7,4.75,4,8.4,5.4],
  athletic:[10.5,6.2,18.3,13.1,16.2,7.6,5.2,4.2,9.4,6.1],
  feminine:[10.2,5.3,15,10.4,17,6,4.75,4,9.4,5.4],
  stylized:[12.1,5.1,15.8,10.7,15.3,5.95,4.35,4.15,8.15,5.0],
};
function segments(preset){
  const [head,neck,upper,waist,hip,arm,forearm,hand,thigh,calf]=priors[preset];
  return [
    ['head','neck',head,neck+1.7,'head',.85],['neck','chest',neck,upper,'shoulders',.75],
    ['chest','waist',upper,waist,'waist',.84],
    ['waist','pelvis',waist,hip,'hips',.82],
    ...['L','R'].flatMap(s=>[
      [s+'s',s+'e',arm,forearm,'limbs',.8],[s+'e',s+'w',forearm+.05,3.35,'limbs',.78],
      [s+'w',s+'h',3.35,hand,'limbs',.67],
      [s+'p',s+'k',thigh,calf-.1,'limbs',.81],
      [s+'k',s+'a',calf,3.6,'limbs',.8],[s+'a',s+'f',3.6,4.15,'limbs',.65]
    ])
  ];
}
function local(p,a,b){
  const dx=b[0]-a[0],dy=b[1]-a[1],L=Math.hypot(dx,dy);
  const u=dx/L,v=dy/L,x=p[0]-a[0],y=p[1]-a[1];
  return [x*u+y*v,-x*v+y*u,L,u,v];
}
function template(preset){
  if(cache.has(preset))return cache.get(preset);
  const bones=segments(preset), grid=new Int32Array(W*H).fill(-1), vertices=[],indices=[];
  for(let y=0;y<H;y++)for(let x=0;x<W;x++){
    const v=[x,y],shell=[];
    let z=0,inside=false;
    for(let b=0;b<bones.length;b++){
      const [k1,k2,r1,r2,,depth]=bones[b];
      const [u,n,L]=local(v,canonical[k1],canonical[k2]);
      const r=lerp(r1,r2,clamp(u/L,0,1)), cap=u-clamp(u,0,L);
      const d=Math.hypot(n,cap)/r;
      if(d<=1){z=Math.max(z,r*depth*Math.sqrt(Math.max(0,1-d*d)));inside=true;}
      if(d<1.16)shell.push([b,Math.pow(1.16-d,3)]);
    }
    if(inside){grid[y*W+x]=vertices.length;vertices.push({v,z,shell});}
  }
  const used=new Uint8Array(vertices.length);
  const triangle=(a,b,c)=>{if(a>=0&&b>=0&&c>=0){indices.push(a,b,c);used[a]=used[b]=used[c]=1;}};
  for(let y=0;y<H-1;y++)for(let x=0;x<W-1;x++){
    const a=grid[y*W+x],b=grid[y*W+x+1],c=grid[(y+1)*W+x],d=grid[(y+1)*W+x+1];
    if(a>=0&&d>=0){triangle(a,b,d);triangle(a,d,c);}else{triangle(a,b,c);triangle(c,b,d);}
  }
  const packed=[];
  const rim=[];
  for(let i=0;i<vertices.length;i++)if(used[i]){
    const {v}=vertices[i], g=v[1]*W+v[0], r=[g-1,g+1,g-W,g+W].some(g=>grid[g]<0||!used[grid[g]]);
    rim.push(r?1:0);used[i]=1;
  }
  const map=new Int32Array(vertices.length).fill(-1);
  for(let i=0;i<vertices.length;i++)if(used[i]){map[i]=packed.length;packed.push(vertices[i]);}
  const edges=new Map();
  const edge=(a,b)=>{
    const key=Math.min(a,b)*vertices.length+Math.max(a,b);
    if(edges.has(key)) edges.delete(key); else edges.set(key,[map[a],map[b]]);
  };
  for(let i=0;i<indices.length;i+=3){
    const [a,b,c]=indices.slice(i,i+3);
    edge(a,b);edge(b,c);edge(a,c);
  }
  for(const [a,b] of edges.values())rim[a]=rim[b]=1;
  for(let i=0;i<packed.length;i++)if(rim[i])packed[i].z=0;
  // Fair the canonical depth only, keeping the measured silhouette plane.
  let depths=Float32Array.from(packed,v=>v.z);
  for(let pass=0;pass<4;pass++)depths=depths.map((v,i)=>{
    if(rim[i])return 0;
    const [x,y]=packed[i].v,g=y*W+x;
    const j=[g-1,g+1,g-W,g+W].map(g=>map[grid[g]]);
    return .56*v+.11*j.reduce((s,a)=>s+(a>=0?depths[a]:v),0);
  });
  const boundary=[...edges.values()],rails=new Map();
  const wire=(a,b)=>{
    const x=packed[a].v,y=packed[b].v;
    if((x[0]===y[0]&&x[0]%3===0)||(x[1]===y[1]&&x[1]%3===0))
      rails.set(Math.min(a,b)*packed.length+Math.max(a,b),[a,b]);
  };
  for(let j=0;j<indices.length;j+=3){
    const a=map[indices[j]],b=map[indices[j+1]],c=map[indices[j+2]];
    wire(a,b);wire(b,c);wire(c,a);
  }
  for(const [a,b] of boundary)rails.set(Math.min(a,b)*packed.length+Math.max(a,b),[a,b]);
  const data={bones,verts:packed,indices:Uint32Array.from(indices,i=>map[i]),depths,rim,boundary,wireIndices:Uint32Array.from([...rails.values()].flat())};
  cache.set(preset,data);return data;
}

function fitPoints(points,w,h,normalized){
  function get(i){
    let p=points?.[i];
    if(ArrayBuffer.isView(points))p={x:points[4*i],y:points[4*i+1],visibility:points[4*i+3]};
    if(!p)return null;
    const x=(p.x??p[0])*(normalized?w-1:1),y=(p.y??p[1])*(normalized?h-1:1);
    const q=Math.min(p.visibility??p[3]??1,p.presence??1);
    return Number.isFinite(x)&&Number.isFinite(y)&&q>=.30&&x>=0&&y>=0&&x<w&&y<h?[x,y]:null;
  }
  let s=[get(11),get(12)],p=[get(23),get(24)], e=[get(13),get(14)],r=[get(15),get(16)],
      k=[get(25),get(26)],a=[get(27),get(28)],hand=[get(19),get(20)],foot=[get(31),get(32)];
  const nose=get(0);
  if(![...s,...p,...e,...r,...k,...a,nose].every(Boolean))return null;
  if(s[0][0]>s[1][0]) for(const pair of [s,p,e,r,k,a,hand,foot])pair.reverse();
  if(p[0][0]>=p[1][0])return null;
  const sc=mix(...s),pc=mix(...p),body=dist(sc,pc),width=dist(...s);
  if(body<7||width<5||width/body<.38||width/body>1.65||pc[1]<sc[1]+body*.64||
      nose[1]>sc[1]-body*.11||a.some((v,i)=>v[1]<k[i][1]+body*.12)||
      k.some((v,i)=>v[1]<p[i][1]+body*.14))return null;
  const world={head:[nose[0],nose[1]-body*.10],neck:mix(nose,sc,.80),chest:mix(sc,pc,.10),waist:mix(sc,pc,.55),pelvis:pc};
  function extend(x,y,k){return [y[0]+(y[0]-x[0])*k,y[1]+(y[1]-x[1])*k];}
  for(let i=0;i<2;i++){
    const key=i?'R':'L';
    Object.assign(world,{[key+'s']:s[i],[key+'e']:e[i],[key+'w']:r[i],
      [key+'h']:hand[i]&&dist(hand[i],r[i])>2?hand[i]:extend(e[i],r[i],.25),
      [key+'p']:p[i],[key+'k']:k[i],[key+'a']:a[i],
      [key+'f']:foot[i]&&dist(foot[i],a[i])>2?foot[i]:extend(k[i],a[i],.19)});
  }
  return {world,body,width};
}

function fitFullFigure({w,h,mask,points,depth,confidence,preset='balanced',offsets={},placement={},pointsInImage=false,normalized=true}){
  const n=w*h;
  if(!Number.isInteger(w)||!Number.isInteger(h)||w<16||h<16||mask?.length!==n)return null;
  const fit=fitPoints(points,w,h,normalized);if(!fit)return null;
  preset=figurePresets.includes(preset)?preset:'balanced';
  const {world,body,width}=fit,{bones,verts,indices,depths,rim,boundary,wireIndices}=template(preset);
  const value=(key,lo,hi)=>clamp(Number.isFinite(offsets[key])?offsets[key]:1,lo,hi);
  const shifted=(key)=>Number.isFinite(offsets[key])?clamp(offsets[key],-body*.25,body*.25):0;
  const height=value('depth',.5,1.6);
  function param(key,lo,hi,fallback=0){
    return Number.isFinite(placement?.[key])?clamp(placement[key],lo,hi):fallback;
  }
  const shx=pointsInImage?0:param('x',-w*.45,w*.45,shifted('x'));
  const shy=pointsInImage?0:param('y',-h*.45,h*.45,shifted('y'));
  const scale=pointsInImage?1:param('scale',.55,1.5,1);
  const radians=Math.PI/180, yaw=param('yaw',-50,50)*radians,
    pitch=param('pitch',-30,30)*radians,roll=pointsInImage?0:param('roll',-35,35)*radians;
  const cyw=Math.cos(yaw),syw=Math.sin(yaw),cpt=Math.cos(pitch),spt=Math.sin(pitch),
    croll=Math.cos(roll),sroll=Math.sin(roll);
  let x0=w,x1=0,y0=h,y1=0;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(mask[y*w+x]>=128){
    x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y);
  }
  if(x1<=x0||y1<=y0)return null;
  const mx=(x0+x1)/2,my=(y0+y1)/2;
  function place(x,y){
    const dx=(x-mx)*scale,dy=(y-my)*scale;
    return [mx+dx*croll-dy*sroll+shx,my+dx*sroll+dy*croll+shy];
  }
  function pose(x,y,z,cx,cy){
    if(!yaw&&!pitch)return [...place(x,y),z*scale];
    // Rotate local cross-sections, not the landmarks/distance between
    // joints. Bounded screen displacement limits folds in steep curves.
    const dx=x-cx,dy=y-cy;
    const rx=dx*cyw+z*syw, rz=z*cyw-dx*syw;
    const ry=dy*cpt-rz*spt, nz=rz*cpt+dy*spt;
    return [...place(x+.44*(rx-dx),y+.44*(ry-dy)),nz*scale];
  }
  const maskAt=(x,y)=>{
    x=Math.round(x);y=Math.round(y);
    return x>=0&&y>=0&&x<w&&y<h&&mask[y*w+x]>=128;
  };
  function aiScale(x,y){
    if(depth?.length!==n)return 1;
    const cx=Math.round(x),cy=Math.round(y);
    let total=0,used=0;
    for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++){
      const ax=cx+dx,ay=cy+dy,j=ay*w+ax;
      if(ax<0||ax>=w||ay<0||ay>=h||mask[j]<128||!Number.isFinite(depth[j]))continue;
      const q=confidence?.[j]??1;
      if(!Number.isFinite(q))continue;
      const gain=clamp((q-.35)/.65,0,1)/(1+dx*dx+dy*dy);
      total+=gain*(clamp(depth[j],0,1)-.5);used+=gain;
    }
    return 1+.14*total/Math.max(4,used);
  }
  const worldBones=bones.map(([a,b,r1,r2,key])=>{
    const dstA=world[a],dstB=world[b],span=dist(dstA,dstB),rest=dist(canonical[a],canonical[b]);
    if(span<Math.max(1,body*.025)||span>body*1.55)return null;
    const [,,L,u,v]=local(dstA,dstA,dstB), ratio=span/rest;
    const typical=(key==='limbs'?clamp(ratio,body/44,body/25):width/28)*value(key,.7,1.3);
    const gain=t=>{
      const p=mix(dstA,dstB,t),ideal=lerp(r1,r2,t)*typical;
      if(ideal<1||!maskAt(...p))return 1;
      const max=ideal*1.33,d=[];
      for(const s of [-1,1]){
        let k=1;
        for(;k<=max;k++)if(!maskAt(p[0]+s*k*v,p[1]-s*k*u))break;
        d.push(k);
      }
      // Keep template regularization dominant; don't inflate into a connected
      // neighbor if the silhouette doesn't show an unambiguous local edge.
      return d[0]>=max&&d[1]>=max?1:lerp(1,clamp(Math.min(...d)/ideal,.72,1.25),.58);
    };
    return {a:dstA,ratio,typical,u,v,L,factors:[gain(.15),gain(.5),gain(.85)]};
  });
  if(worldBones.some(b=>!b))return null;
  const positions=new Float32Array(verts.length*3),uv=new Float32Array(verts.length*2);
  let inside=0,originalInside=0;
  for(let i=0;i<verts.length;i++){
    const {v,shell}=verts[i];
    let x=0,y=0,cx=0,cy=0,sw=0,zScale=0;
    for(const [j,weight] of shell){
      const [a,b]=bones[j],[l,d,L]=local(v,canonical[a],canonical[b]),p=worldBones[j];
      const t=clamp((l/L-.15)/.35,0,2), k=Math.min(1,Math.floor(t));
      const across=d*p.typical*lerp(p.factors[k],p.factors[k+1],t-k);
      const forward=l*p.ratio, tail=clamp(l,0,L)*p.ratio;
      const along=tail+(forward-tail)*clamp(p.typical/p.ratio,.55,1.5);
      x+=(p.a[0]+p.u*along-p.v*across)*weight;y+=(p.a[1]+p.v*along+p.u*across)*weight;
      cx+=(p.a[0]+p.u*tail)*weight;cy+=(p.a[1]+p.v*tail)*weight;
      zScale+=p.typical*weight;sw+=weight;
    }
    x/=sw;y/=sw;
    const original=maskAt(x,y);
    if(original)originalInside++;
    const relief=original?aiScale(x,y):1;
    const depth0=rim[i]?0:depths[i]*zScale/sw*height*relief;
    const guess=pose(x,y,depth0,cx/sw,cy/sw);
    positions.set(guess,i*3);
  }
  // Fair only the outer rim after anatomical fitting, preserving the
  // vertex topology and the source coordinates used to sample texture.
  const links=new Map();
  for(const [a,b] of boundary)for(const [i,j] of [[a,b],[b,a]]){
    if(!links.has(i))links.set(i,[]);links.get(i).push(j);
  }
  for(let pass=0;pass<2;pass++){
    const p=positions.slice();
    for(const [i,nbr] of links)if(nbr.length===2)
      for(let k=0;k<2;k++)positions[3*i+k]=.60*p[3*i+k]+.20*(p[3*nbr[0]+k]+p[3*nbr[1]+k]);
  }
  const quality=new Float32Array(verts.length);
  for(let i=0;i<verts.length;i++){
    const x=positions[i*3],y=positions[i*3+1];
    uv.set([clamp(x,0,w-1),clamp(y,0,h-1)],i*2);
    if(maskAt(x,y)){quality[i]=1;inside++;}
    else if(maskAt(x+1,y)||maskAt(x-1,y)||maskAt(x,y+1)||maskAt(x,y-1))quality[i]=.45;
  }
  let bad=0;
  for(let i=0;i<indices.length;i+=3){
    const a=indices[i]*3,b=indices[i+1]*3,c=indices[i+2]*3;
    const ax=positions[a],ay=positions[a+1],bx=positions[b],by=positions[b+1],cx=positions[c],cy=positions[c+1];
    if((bx-ax)*(cy-ay)-(by-ay)*(cx-ax)<=-.02)bad++;
  }
  const coverage=inside/verts.length, folded=bad/(indices.length/3);
  if(originalInside/verts.length<.72||coverage<.32||folded>.115)return null;
  return {positions,uv,indices:indices.slice(),wireIndices:wireIndices.slice(),status:'fitted',coverage,folded,quality,preset,framing:'full',
    guides:Object.entries(world).map(([key,p])=>{const [x,y]=place(...p);return {key,x,y};})};
}

function visiblePoint({points,w,h,normalized=true},i){
  let p=points?.[i];
  if(ArrayBuffer.isView(points))p={x:points[4*i],y:points[4*i+1],visibility:points[4*i+3]};
  if(!p)return null;
  const x=(p.x??p[0])*(normalized?w-1:1),y=(p.y??p[1])*(normalized?h-1:1);
  return Number.isFinite(x)&&Number.isFinite(y)&&x>=0&&y>=0&&x<w&&y<h&&
    Math.min(p.visibility??p[3]??1,p.presence??1)>=.32?[x,y]:null;
}
export function inspectFigureSupport(options){
  const get=i=>visiblePoint(options,i), a=get(11),b=get(12);
  const e1=get(2),e2=get(5),head=get(0)??(e1&&e2?mix(e1,e2):null);
  const upper=Boolean(head&&(a||b));
  // Reject pathological poses rather than reinterpreting them as portraits.
  const lower=[23,24,25,26,27,28].filter(i=>get(i)).length;
  return {upper,lower,shoulders:Number(Boolean(a))+Number(Boolean(b)),head:Boolean(head)};
}
export function fitFigure(options){
  const mode=options.framing??'auto';
  if(mode!=='upper'){
    const full=fitFullFigure(options);
    if(full||mode==='full')return full;
  }
  const support=inspectFigureSupport(options);
  if(!support.upper||(mode==='auto'&&support.lower>=4))return null;
  return fitUpper(options);
}
function fitUpper(options){
  const {w,h,mask,depth,confidence,placement={},offsets={},pointsInImage=false}=options,n=w*h;
  if(!Number.isInteger(w)||!Number.isInteger(h)||w<16||h<16||mask?.length!==n)return null;
  const preset=figurePresets.includes(options.preset)?options.preset:'balanced';
  const get=i=>visiblePoint(options,i),s1=get(11),s2=get(12),eye1=get(2),eye2=get(5);
  const head=get(0)??mix(eye1,eye2);
  const measured=s1&&s2?mix(s1,s2):s1??s2, dy=measured[1]-head[1];
  if(dy<Math.max(3,h*.028)||dy>h*.60)return null;
  const observedSpan=s1&&s2?dist(s1,s2):0;
  // In oblique crops the projected shoulders can coincide; in tight
  // framing they can reach both image edges. Keep the actual mask as the
  // hard boundary and use a conservative section width in either case.
  const inferredSpan=clamp(Math.max(2*Math.abs(measured[0]-head[0]),dy*1.05),dy*.9,dy*2.9);
  const shoulderSpan=clamp(observedSpan>=Math.max(4,dy*.35)?observedSpan:inferredSpan,4,w*.95);
  // With a single visible shoulder it remains on its observed side. The
  // center is a geometry prior, not a generated shoulder or appended limb.
  const body=s1&&s2?measured:mix([head[0],measured[1]],measured,.23);
  const hips=[get(23),get(24)].filter(Boolean);
  const end=hips.length?Math.min(h-1,Math.max(measured[1]+dy*.7,hips.reduce((s,p)=>s+p[1],0)/hips.length)):h-1;
  const maxX=shoulderSpan*1.35+dy*1.05;
  const allowed=(x,y)=>y<=end&&Math.abs(x-body[0])<=maxX&&mask[y*w+x]>=128;
  let seed=-1,near=Infinity;
  for(let y=0;y<=Math.min(h-1,Math.ceil(head[1]+dy*.4));y++)for(let x=0;x<w;x++)if(allowed(x,y)){
    const d=Math.hypot(x-head[0],y-head[1]);
    if(d<near){near=d;seed=y*w+x;}
  }
  if(seed<0||near>dy*.62)return null;
  const selection=new Uint8Array(n),queue=[seed];selection[seed]=255;
  for(let cursor=0;cursor<queue.length;cursor++){
    const i=queue[cursor],x=i%w,y=(i/w)|0;
    for(const [nx,ny] of [[x-1,y],[x+1,y],[x,y-1],[x,y+1]]){
      const j=ny*w+nx;
      if(nx>=0&&nx<w&&ny>=0&&ny<h&&!selection[j]&&allowed(nx,ny)){selection[j]=255;queue.push(j);}
    }
  }
  const around=(p,r)=>queue.some(i=>Math.hypot(i%w-p[0],(i/w|0)-p[1])<=r);
  if(queue.length<Math.max(34,n*.019)||!around(measured,Math.max(3,dy*.32)))return null;
  const {z:silhouette}=sculpt({w,h,mask:selection,depth,confidence});
  const values=priors[preset], scale=clamp(placement.scale??1,.55,1.5);
  // Corrected landmarks already include screen placement. Cross-sections
  // still turn in depth even when the original guide points are locked.
  const yaw=clamp(placement.yaw??0,-50,50)*Math.PI/180,pitch=clamp(placement.pitch??0,-30,30)*Math.PI/180;
  const roll=pointsInImage?0:clamp(placement.roll??0,-35,35)*Math.PI/180;
  const screenScale=pointsInImage?1:scale, shx=pointsInImage?0:placement.x??0,shy=pointsInImage?0:placement.y??0;
  const height=clamp(offsets.depth??1,.5,1.6), headGain=clamp(offsets.head??1,.7,1.3);
  const shouldersGain=clamp(offsets.shoulders??1,.7,1.3);
  const id=new Int32Array(n).fill(-1),positions=[],uv=[],quality=[],indices=[];
  const put=(a,b,c)=>{if(a>=0&&b>=0&&c>=0)indices.push(a,b,c);};
  // A connected visible shell with a genuine elliptical front section: head,
  // narrower neck, then broader torso. The silhouette/arm observation remains
  // the hard spatial support, independent of all preset widths.
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=y*w+x;
    if(!selection[i])continue;
    const t=(y-head[1])/dy;
    const neck=clamp((t-.31)/.47,0,1), bodyWeight=clamp((t-.66)/.48,0,1);
    const smooth=v=>v*v*(3-2*v);
    const radius=lerp(lerp(dy*values[0]/19*headGain,dy*values[1]/24,smooth(neck)),shoulderSpan*values[2]/28*shouldersGain,smooth(bodyWeight));
    const cx=lerp(head[0],body[0],smooth(clamp(t,0,1)));
    const dx=x-cx;
    const fittedDepth=.79*Math.sqrt(Math.max(0,radius*radius-dx*dx));
    const s=silhouette[i], taper=s/(s+2.5);
    let z=lerp(s,fittedDepth,.61*taper)*height;
    if(!s)z=0;
    const reliefTilt=(z*(Math.cos(yaw)*Math.cos(pitch)-1)-dx*Math.sin(yaw)*Math.cos(pitch)*.29+
      clamp((y-head[1])*.11,-dy*.25,dy*.34)*Math.sin(pitch))*taper;
    const u=(x-body[0])*screenScale,v=(y-body[1])*screenScale;
    const sx=body[0]+u*Math.cos(roll)-v*Math.sin(roll)+shx;
    const sy=body[1]+u*Math.sin(roll)+v*Math.cos(roll)+shy;
    id[i]=positions.length/3;
    positions.push(sx,sy,Math.max(0,z+reliefTilt)*screenScale);
    uv.push(clamp(sx,0,w-1),clamp(sy,0,h-1));
    const tx=Math.round(sx),ty=Math.round(sy);
    quality.push(tx>=0&&tx<w&&ty>=0&&ty<h&&mask[ty*w+tx]>=128?1:0);
  }
  for(let y=0;y<h-1;y++)for(let x=0;x<w-1;x++){
    const g=y*w+x,a=id[g],b=id[g+1],c=id[g+w],d=id[g+w+1];
    if(a>=0&&d>=0){put(a,b,d);put(a,d,c);}else{put(a,b,c);put(c,b,d);}
  }
  if(indices.length<45)return null;
  // Only the component actually joined by triangles (not stray one-pixel
  // connections) counts; vertex compaction happens once for this crop.
  const neighbors=Array.from({length:positions.length/3},()=>[]);
  for(let t=0;t<indices.length;t+=3){
    const [a,b,c]=indices.slice(t,t+3);
    neighbors[a].push(b,c);neighbors[b].push(a,c);neighbors[c].push(a,b);
  }
  let start=id[seed];
  if(!neighbors[start]?.length)start=indices[0];
  const visited=new Uint8Array(neighbors.length),joined=[start];visited[start]=1;
  for(let i=0;i<joined.length;i++)for(const j of neighbors[joined[i]])
    if(!visited[j]){visited[j]=1;joined.push(j);}
  if(joined.length<queue.length*.60)return null;
  const mapped=new Int32Array(neighbors.length).fill(-1);
  joined.forEach((i,j)=>mapped[i]=j);
  const tri=[],lines=new Map(),edge=(a,b)=>{
    const k=Math.min(a,b)*joined.length+Math.max(a,b),prior=lines.get(k);
    if(prior)prior[2]++;
    else lines.set(k,[a,b,1]);
  };
  for(let t=0;t<indices.length;t+=3){
    const [a,b,c]=indices.slice(t,t+3).map(i=>mapped[i]);
    if(a<0)continue;tri.push(a,b,c);edge(a,b);edge(b,c);edge(c,a);
  }
  const positionsOut=Float32Array.from(joined.flatMap(i=>positions.slice(3*i,3*i+3)));
  for(const [a,b,n] of lines.values())if(n===1){positionsOut[3*a+2]=0;positionsOut[3*b+2]=0;}
  const q=Float32Array.from(joined,i=>quality[i]),coverage=q.reduce((a,b)=>a+b,0)/q.length;
  if(coverage<.32)return null;
  const gridStep=Math.max(3,Math.round(Math.max(w,h)/48));
  const wires=[...lines.values()].flatMap(([a,b,n])=>{
    if(n===1)return [a,b];
    const ai=joined[a]*2,bi=joined[b]*2,ax=uv[ai],ay=uv[ai+1],bx=uv[bi],by=uv[bi+1];
    return (Math.abs(ax-bx)<.04&&Math.round(ax)%gridStep===0)||(Math.abs(ay-by)<.04&&Math.round(ay)%gridStep===0)?[a,b]:[];
  });
  return {positions:positionsOut,uv:Float32Array.from(joined.flatMap(i=>uv.slice(2*i,2*i+2))),
    indices:Uint32Array.from(tri),wireIndices:Uint32Array.from(wires),
    quality:q,coverage,folded:0,framing:'upper',status:'fitted',preset,
    guides:[{key:'head',x:head[0],y:head[1]},...[[s1,'Ls'],[s2,'Rs']].filter(([p])=>p).map(([p,key])=>({key,x:p[0],y:p[1]}))]};
}
