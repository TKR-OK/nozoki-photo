const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
function samples(x,y,w,h){
  x=clamp(x,0,w-1);y=clamp(y,0,h-1);
  const i=Math.floor(x),j=Math.floor(y),a=x-i,b=y-j,x1=Math.min(i+1,w-1),y1=Math.min(j+1,h-1);
  return [[j*w+i,(1-a)*(1-b)],[j*w+x1,a*(1-b)],[y1*w+i,(1-a)*b],[y1*w+x1,a*b]];
}
export function makeInput({w,h,rgba,mask,size}){
  let l=w,r=0,t=h,b=0;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(mask[y*w+x]>=128){
    l=Math.min(l,x);r=Math.max(r,x+1);t=Math.min(t,y);b=Math.max(b,y+1);
  }
  const side=Math.max(r-l,b-t)*1.22;
  const fit={x:(l+r-side)/2,y:(t+b-side)/2,k:size/side};
  const n=size*size,image=new Float32Array(n*3).fill(.5);
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const u=(x+.5)/fit.k+fit.x-.5,v=(y+.5)/fit.k+fit.y-.5;
    if(u<-.5||v<-.5||u>w-.5||v>h-.5)continue;
    const i=y*size+x;
    for(const [j,p] of samples(u,v,w,h)){
      const a=rgba[j*4+3]/255;
      for(let c=0;c<3;c++)image[i+c*n]+=p*a*(rgba[j*4+c]/255-.5);
    }
  }
  return {image,fit};
}
export function interpret({w,h,mask,size,fit,buffers}){
  const n=size*size,big=buffers.filter(b=>b.length===n*3),valid=buffers.find(b=>b.length===n);
  if(big.length!==2||!valid)throw Error('AI出力の形式が異なります。');
  const error=buf=>{
    let sum=0,k=0;
    for(let i=0;i<n;i+=Math.max(1,Math.floor(n/521))){
      const q=i*3,len=Math.hypot(buf[q],buf[q+1],buf[q+2]);
      if(Number.isFinite(len)){sum+=Math.abs(1-len);k++;}
    }
    return k?sum/k:Infinity;
  };
  const e=big.map(error),best=+(e[1]<e[0]);
  if(e[best]>.08||e[1-best]-e[best]<.01)throw Error('AIの形状と法線を区別できませんでした。');
  const point=big[1-best],normal=big[best];
  const depth=new Float32Array(w*h).fill(.5), confidence=new Float32Array(w*h),normals=new Float32Array(w*h*3),distances=[];
  let seen=0;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=y*w+x;if(mask[i]<128)continue;seen++;
    const u=(x+.5-fit.x)*fit.k-.5,v=(y+.5-fit.y)*fit.k-.5;
    let d=0,total=0,nx=0,ny=0,nz=0;
    for(const [j,p] of samples(u,v,size,size)){
      const k=j*3,z=point[k+2],q=valid[j];
      if(!Number.isFinite(z)||z<=0||!Number.isFinite(q))continue;
      const f=p*clamp(q,0,1);
      if(!f)continue;
      d+=f*z; total+=f;
      if(Number.isFinite(normal[k]+normal[k+1]+normal[k+2])){
        nx+=f*normal[k];ny+=f*normal[k+1];nz+=f*normal[k+2];
      }
    }
    if(total<.015)continue;
    d/=total;depth[i]=d;confidence[i]=total;
    if(total>.5)distances.push(d);
    const mag=Math.hypot(nx,ny,nz);
    if(mag>1e-6){const k=i*3;normals[k]=nx/mag;normals[k+1]=ny/mag;normals[k+2]=nz/mag;}
  }
  if(distances.length<Math.max(8,seen*.52))throw Error('十分な奥行きを判断できませんでした。');
  distances.sort((a,b)=>a-b);
  const lo=distances[Math.floor(.045*(distances.length-1))],hi=distances[Math.floor(.955*(distances.length-1))];
  if(hi-lo<Math.max(.0001,lo*.004))throw Error('画像から有効な凹凸を判断できませんでした。');
  for(let i=0;i<depth.length;i++)if(confidence[i]>0){
    const p=(hi-depth[i])/(hi-lo);
    depth[i]=p<0?.08*Math.exp(p*10):p>1?1-.08*Math.exp((1-p)*10):.08+.84*p;
  }
  return {depth,confidence,mask,normals};
}
