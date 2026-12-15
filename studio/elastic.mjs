// Coarse viscoelastic displacement field with fixed rest anchors.
// Coupling is restricted to foreground, even across the diagonal of a cell.
const clamp = (v, a, b) => Math.max(a, Math.min(b, Number.isFinite(v) ? v : 0));
export function makeElastic({w,h,mask,z,soft,material}) {
  const stride = Math.max(2, Math.round(Math.max(w,h)/36));
  const nx = Math.ceil((w-1)/stride)+1, ny = Math.ceil((h-1)/stride)+1;
  const n = nx * ny, count = w*h;
  const ax = new Float32Array(n), ay = new Float32Array(n);
  const active = new Uint8Array(n);
  const pos = new Float32Array(n*3), vel = new Float32Array(n*3), force = new Float32Array(n*3);
  const offset = new Float32Array(count*3), mat = new Float32Array(n);
  const sum = new Float32Array(n), weights = new Float32Array(count*4);
  const indices = new Int32Array(count*4);
  const fore = [], nodes = [], edges = [];
  // Material maps are static for this mesh. Coarse averaging prevents physical
  // discontinuities at segmentation boundaries; brush softness remains live.
  const field = (name,lo,hi) => ({
    data: material?.[name]?.length===count ? material[name] : null,
    coarse: new Float32Array(n), lo, hi
  });
  const anchorField=field('anchor',.6,1.6),
    couplingField=field('coupling',.4,1.8), dampingField=field('damping',.6,1.5);
  const fields=[anchorField,couplingField,dampingField];
  let clock = 0, global = 0, energy = 0, unsettled = false;

  const on = (x,y) => mask[Math.round(y)*w+Math.round(x)] >= 128;
  const joined = (x,y,u,v) => {
    const d = Math.max(Math.abs(x-u),Math.abs(y-v));
    for(let j=1;j<d;j++) if(!on(x+(u-x)*j/d,y+(v-y)*j/d)) return false;
    return true;
  };
  for(let iy=0;iy<ny;iy++) for(let ix=0;ix<nx;ix++) {
    const i=iy*nx+ix, x=Math.min(ix*stride,w-1), y=Math.min(iy*stride,h-1);
    ax[i]=x; ay[i]=y;
    if(on(x,y)){ active[i]=1; nodes.push(i); }
  }
  for(const i of nodes) for(const [dx,dy] of [[1,0],[0,1],[1,1],[-1,1]]) {
    const x=i%nx+dx,y=(i/nx|0)+dy, j=y*nx+x;
    if(x>=0&&x<nx&&y<ny&&active[j]&&joined(ax[i],ay[i],ax[j],ay[j])) edges.push(i,j);
  }
  for(let y=0;y<h;y++) for(let x=0;x<w;x++) {
    if(!on(x,y)) continue;
    const i=y*w+x; fore.push(i);
    const ix=Math.min(x/stride|0,nx-1), iy=Math.min(y/stride|0,ny-1);
    const bx=Math.min(ix+1,nx-1),by=Math.min(iy+1,ny-1);
    const x0=ix*stride,y0=iy*stride,x1=Math.min(bx*stride,w-1),y1=Math.min(by*stride,h-1);
    const u=x1===x0?0:(x-x0)/(x1-x0),v=y1===y0?0:(y-y0)/(y1-y0);

    for(let k=0;k<4;k++) {
      const j=(k>=2?by:iy)*nx+(k%2?bx:ix);
      const a=(k%2?u:1-u)*(k>=2?v:1-v);
      if(a>0&&active[j]&&joined(x,y,ax[j],ay[j])) {
        weights[4*i+k]=a; indices[4*i+k]=j; sum[j]+=a;
        if(material) for(const f of fields) {
          const val=f.data?.[i];
          if(f.data) f.coarse[j]+=a*(Number.isFinite(val)?clamp(val,f.lo,f.hi):1);
        }
      }
    }
    // Missing neighbors are stationary (unmodelled thin rim), not renormalized.

  }

  for(const f of fields) for(const i of nodes) {
    f.coarse[i]=f.data&&sum[i]>0?f.coarse[i]/sum[i]:1;
  }
  const edgeRate = new Float32Array(edges.length/2);
  for(let k=0;k<edges.length;k+=2) {
    const a=couplingField.coarse[edges[k]], b=couplingField.coarse[edges[k+1]];
    // Harmonic mean: compliant side limits the force across an interface.
    edgeRate[k/2]=2*a*b/(a+b);
  }

  function reset(){
    pos.fill(0); vel.fill(0); offset.fill(0); clock=0; global=0; energy=0; unsettled=false;
  }
  function step(dt,{amount=0,gx=0,gy=0,touch=null}={}){
    amount=clamp(amount,0,1); gx=clamp(gx,-1,1); gy=clamp(gy,-1,1);
    if(!unsettled&&(!amount||(!gx&&!gy&&!touch))) return offset;
    clock+=clamp(dt,0,0.05);
    const dt0=1/120, steps=Math.floor(clock/dt0);
    if(steps===0) return offset;
    clock-=steps*dt0; unsettled=true;
    mat.fill(0);
    for(let a=0;a<fore.length;a++) {
      const i=fore[a], m=clamp(soft[i],0,1);
      if(!m) continue;
      for(let k=4*i;k<4*i+4;k++) if(weights[k]) mat[indices[k]]+=weights[k]*m;
    }
    for(const i of nodes) mat[i]/=Math.max(sum[i],1e-6);
    const R=touch?clamp(touch.radius,3,Math.max(w,h)):1;
    const s=Math.max(w,h);
    const drag=[clamp(touch?.dx,-0.12*s,0.12*s),clamp(touch?.dy,-0.12*s,0.12*s),
      clamp(touch?.dz,-0.09*s,0.09*s)];

    for(let l=0;l<steps;l++) {
      global+=0.085*(amount-global);
      for(const i of nodes) {
        const j=i*3, m=mat[i]*global, prox=touch
            ? clamp(1-((ax[i]-touch.x)**2+(ay[i]-touch.y)**2)/(R*R),0,1) : 0;
        const pull=125*prox*prox*m, anchor= ((1-m)*290+34)*anchorField.coarse[i];
        const height=clamp((z?.[ay[i]*w+ax[i]]??0)/s*5,0,1);
        const drive=s*(0.64+1.81*height)*m, lateral=pull*2.6;
        force[j]=drive*gx+lateral*drag[0]-(anchor+lateral)*pos[j];
        force[j+1]=drive*gy+lateral*drag[1]-(anchor+lateral)*pos[j+1];
        force[j+2]=pull*drag[2]-(anchor+pull)*pos[j+2];
      }
      for(let k=0;k<edges.length;k+=2){
        const a=edges[k]*3,b=edges[k+1]*3;
        for(let c=0;c<3;c++){
          const spring=edgeRate[k/2]*(68*(pos[b+c]-pos[a+c])+1.5*(vel[b+c]-vel[a+c]));
          force[a+c]+=spring; force[b+c]-=spring;
        }
      }
      energy=0;
      for(const i of nodes) {
        const damp=Math.exp(-(9-5.7*mat[i]*global)*dampingField.coarse[i]*dt0);
        for(let c=0;c<3;c++){
          const j=i*3+c, cap=s*(c===2?.09:.075);
          vel[j]=(vel[j]+force[j]*dt0)*damp;
          pos[j]=clamp(pos[j]+vel[j]*dt0,-cap,cap);
          energy=Math.max(energy,Math.abs(pos[j]),Math.abs(vel[j]));
        }
      }
    }
    if(energy<1e-4&&(!amount||(!gx&&!gy&&!touch))) {reset();return offset;}
    for(let a=0;a<fore.length;a++) {
      const i=fore[a], m=clamp(soft[i],0,1), j=i*3;
      let x=0,y=0,d=0;
      // Pointwise paint multiplier keeps a thin hard stroke active even below node pitch.
      for(let k=i*4;k<i*4+4;k++) {
        const b=indices[k]*3,t=weights[k];
        x+=t*pos[b]; y+=t*pos[b+1]; d+=t*pos[b+2];
      }
      // Lateral displacement uses a soft floor so a material boundary doesn't snap.
      const shear=0.74*(0.15+0.85*m);
      offset[j]=x*shear;offset[j+1]=y*shear;offset[j+2]=d*m;
    }
    return offset;
  }
  return {offset,reset,step};
}
