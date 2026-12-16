// Bake source-image bilinear stencils once; target is a displacement field in
// the same x-right, y-down, z-forward pixel units as makeElastic().offset.
export function bindFigureMotion({w,h,mask,positions,uv}) {
  const count=positions?.length/3, n=w*h;
  if(!Number.isInteger(w)||!Number.isInteger(h)||w<1||h<1||
     mask?.length!==n||!Number.isInteger(count)||uv?.length!==count*2)
    throw new TypeError('Invalid figure motion binding inputs');
  const indices=new Uint32Array(count*4), weights=new Float32Array(count*4);
  const active=new Uint32Array(count);
  let used=0;
  for(let i=0;i<count;i++){
    const x=uv[2*i],y=uv[2*i+1];
    if(!Number.isFinite(x)||!Number.isFinite(y)||x<0||y<0||x>w-1||y>h-1)continue;
    const x0=Math.floor(x),x1=Math.min(w-1,x0+1),y0=Math.floor(y),y1=Math.min(h-1,y0+1);
    const u=x-x0,v=y-y0;
    const cell=[y0*w+x0,y0*w+x1,y1*w+x0,y1*w+x1], base=(u>=.5?1:0)+(v>=.5?2:0);
    if(mask[cell[base]]<128)continue; // no source evidence for this UV
    const pass=cell.map(j=>mask[j]>=128);
    // A diagonal only connects if a foreground edge route exists in this cell.
    const hNeighbor=pass[base^1],vNeighbor=pass[base^2];
    const linear=[(1-u)*(1-v),u*(1-v),(1-u)*v,u*v];
    // Fade to zero before the nearest-grid sample crosses a mask discontinuity.
    const reachable=pass.map((on,k)=>on&&(k!==(base^3)||hNeighbor||vNeighbor));
    let support=1;
    for(let k=0;k<4;k++){
      if(reachable[k])continue;
      const du=Math.max(0,k%2?.5-u:u-.5),dv=Math.max(0,k>=2?.5-v:v-.5);
      support=Math.min(support,4*Math.hypot(du,dv));
    }
    if(!support)continue;
    for(let k=0;k<4;k++){
      if(reachable[k]){
        indices[4*i+k]=cell[k]*3;
        weights[4*i+k]=linear[k]*support;
      }
    }
    active[used++]=i;
  }
  const finite=(x,cap)=>Number.isFinite(x)?Math.max(-cap,Math.min(cap,x)):0;
  const scale=Math.max(w,h), lateral=scale*.075, axial=scale*.09;
  return function apply(offset,target){
    if(target?.length!==count*3||offset?.length!==n*3||
       ArrayBuffer.isView(offset)&&ArrayBuffer.isView(target)&&offset.buffer===target.buffer)
      throw new TypeError('Invalid or aliased displacement buffer');
    target.fill(0);
    for(let a=0;a<used;a++){
      const i=active[a], j=3*i;
      let dx=0,dy=0,dz=0;
      for(let q=4*i;q<4*i+4;q++){
        const t=weights[q];if(!t)continue;
        const v=indices[q];
        dx+=t*finite(offset[v],lateral);
        dy+=t*finite(offset[v+1],lateral);
        dz+=t*finite(offset[v+2],axial);
      }
      target[j]=dx;target[j+1]=dy;target[j+2]=dz;
    }
    return target;
  };
}
