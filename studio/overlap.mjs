// Visible overlap only: a shallow surface patch with the same UV and
// elasticity indices as the front shell. No hidden surfaces are generated.
const clamp=(v)=>Math.min(1,Math.max(0,v));
const ease=(x)=>(x=clamp(x),x*x*(3-2*x));
const ramp=(v,a,b)=>Number.isFinite(v)?ease((v-a)/(b-a)):0;
const arm=(a)=>a>=4&&a<=6?1:a>=7&&a<=9?2:0;

function shellIndices(w,h,z,on){
  const out=[];
  for(let y=0;y<h-1;y++)for(let x=0;x<w-1;x++){
    const a=y*w+x,b=a+1,c=a+w,d=c+1;
    if(on(a)&&on(d)&&(!on(b)||!on(c)||Math.abs(z[a]-z[d])<=Math.abs(z[b]-z[c]))){
      if(on(b))out.push(a,b,d);if(on(c))out.push(a,d,c);
    }else if(on(b)&&on(c)){
      if(on(a))out.push(a,b,c);if(on(d))out.push(c,b,d);
    }
  }
  return out;
}

export function buildOverlap({w,h,z,mask,depth,confidence,labels,partConfidence,anatomy,anatomyConfidence,enabled=true,indices:baseIndices}){
  if(!Number.isInteger(w)||!Number.isInteger(h)||w<1||h<1||z?.length!==w*h||mask?.length!==w*h)throw new RangeError('Invalid overlap grid');
  const n=w*h,lift=new Float32Array(n);
  const empty={lift,indices:new Uint32Array(0),count:0};
  if(!enabled||depth?.length!==n||labels?.length!==n)return empty;
  const on=i=>mask[i]>=128;
  const key=new Uint8Array(n), quality=new Float32Array(n);
  const L=2*w+2*h;
  for(let i=0;i<n;i++)if(on(i)&&labels[i]>0&&labels[i]<6){
    const a=anatomy?.[i]||0, role=arm(a), inferredAnatomy=ramp(anatomyConfidence?.[i],.62,.9);
    key[i]=(labels[i]===2||labels[i]===4)&&inferredAnatomy>.05
      ? (role?10+role:a===3?13:labels[i])
      : labels[i];
    quality[i]=ramp(partConfidence?.[i]??1,.59,.87)*ramp(confidence?.[i]??1,.62,.91);
    if(key[i]>10)quality[i]*=inferredAnatomy;
  }
  let field=new Float32Array(n), next=new Float32Array(n);
  const rim=new Uint16Array(n);
  const order=(i,j)=>{
    if(key[i]===key[j]||!key[j])return false;
    if(key[i]===11||key[i]===12)
      return key[j]===13;
    return labels[i]===1||labels[i]===4||labels[i]===5;
  };
  const steps=Math.max(7,Math.min(15,Math.round(Math.min(w,h)*.075)));
  // Follow cardinal silhouette connectivity. Evidence comes only from an
  // observed boundary, with confident near-to-far depth on both sides.
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=y*w+x,k=key[i];
    if(!k)continue;
    rim[i]=L;
    if(!x||x===w-1||!y||y===h-1||!on(i-1)||!on(i+1)||!on(i-w)||!on(i+w)||
      key[i-1]!==k||key[i+1]!==k||key[i-w]!==k||key[i+w]!==k)rim[i]=0;
    for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]){
      if(x-2*dx<0||x-2*dx>=w||x+3*dx<0||x+3*dx>=w||
         y-2*dy<0||y-2*dy>=h||y+3*dy<0||y+3*dy>=h)continue;
      const s=dx+dy*w,j=i+s,far=i+3*s,near=i-2*s;
      if(!order(i,j)||key[near]!==k||key[i-s]!==k||
        key[far]!==key[j]||key[i+2*s]!==key[j])continue;
      const reliable=Math.min(quality[i],quality[j],quality[near],quality[far]);
      const delta=depth[near]-depth[far];
      field[i]=Math.max(field[i],reliable*ramp(delta,.032,.145));
    }
  }
  // Exact grid-topology taper distances. Never extend lift onto a hole or an
  // uncertain/unclassified part. Seed spreads inward only on the same part.
  for(let pass=0;pass<steps;pass++){
    for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){
      const i=y*w+x,k=key[i];if(!k)continue;
      let value=field[i], distance=rim[i];
      for(const j of [i-1,i+1,i-w,i+w])if(key[j]===k){
        distance=Math.min(distance,rim[j]+1);
        value=Math.max(value,field[j]*.9);
      }
      rim[i]=distance;
      next[i]=value;
    }
    [field,next]=[next,field];
  }
  const amplitude=Math.min(6,Math.min(w,h)*.042);
  let count=0;
  for(let i=0;i<n;i++)if(on(i)&&rim[i]>0&&Number.isFinite(z[i])&&z[i]>1){
    const v=Math.min(z[i]*.14,amplitude)*field[i]*ease(rim[i]/3)*quality[i]*ease((z[i]-1)/7);
    if(v>.02){lift[i]=v;count++;}
  }
  if(!count)return empty;
  const base=baseIndices??shellIndices(w,h,z,on), selected=[];
  // Filter the exact base faces so an unfared region never changes diagonal.
  // The outer edges of this subset have zero lift, welding it to the shell.
  for(let t=0;t<base.length;t+=3){
    const a=base[t],b=base[t+1],c=base[t+2];
    if(on(a)&&on(b)&&on(c)&&(lift[a]>0||lift[b]>0||lift[c]>0))selected.push(a,b,c);
  }
  if(!selected.length)return empty;
  return {lift,indices:Uint32Array.from(selected),count};
}
