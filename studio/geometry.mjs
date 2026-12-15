// Silhouette-constrained front volume. Lengths are working-image pixels.
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const ease = x => (x = clamp(x, 0, 1), x*x*(3-2*x));

// Exact Euclidean distance transform, with a padded outside for cropped images.
function transform(f,d,n,v,b) {
  let k=0; v[0]=0; b[0]=-Infinity; b[1]=Infinity;
  for(let q=1;q<n;q++){
    let s;
    do {
      const p=v[k];
      s=((f[q]+q*q)-(f[p]+p*p))/(2*(q-p));
      if(s>b[k]) break;
      k--;
    } while(k>=0);
    v[++k]=q; b[k]=s; b[k+1]=Infinity;
  }
  k=0;
  for(let q=0;q<n;q++){while(b[k+1]<q) k++; const delta=q-v[k]; d[q]=delta*delta+f[v[k]];}
}
function distances(w,h,mask){
  const W=w+2,H=h+2,m=Math.max(W,H), cap=(W+H)**2;
  const field=new Float32Array(W*H), r=new Float32Array(w*h),f=new Float64Array(m),d=new Float64Array(m),v=new Int32Array(m),b=new Float64Array(m+1);
  for(let y=1;y<H-1;y++){
    f[0]=f[W-1]=0;
    for(let x=1;x<W-1;x++) f[x]=mask[(y-1)*w+x-1]>=128?cap:0;
    transform(f,d,W,v,b); field.set(d.subarray(0,W),y*W);
  }
  for(let x=1;x<W-1;x++){
    for(let y=0;y<H;y++) f[y]=field[y*W+x];
    transform(f,d,H,v,b);
    for(let y=1;y<H-1;y++) r[(y-1)*w+x-1]=Math.max(0,Math.sqrt(d[y])-1);
  }
  return r;
}

export function sculpt({w,h,mask,depth,confidence}){
  if(!Number.isInteger(w)||!Number.isInteger(h)||w<1||h<1||mask?.length!==w*h) throw new RangeError('Invalid silhouette');
  const n=w*h, r=distances(w,h,mask);
  let z=new Float32Array(n), temp=new Float32Array(n);
  const soft=new Float32Array(n);
  // Envelope of half-spheres whose equators fit inside silhouette. Local
  // centers thinner than their neighbors are redundant or nearly so.
  for(let cy=0;cy<h;cy++) for(let cx=0;cx<w;cx++){
    const c=cy*w+cx, R=r[c];
    if(R<1) continue;
    let redundant=false;
    for(let dy=-1;dy<=1&&!redundant;dy++) for(let dx=-1;dx<=1;dx++){
      if((dx||dy)&&cx+dx>=0&&cx+dx<w&&cy+dy>=0&&cy+dy<h&&r[c+dy*w+dx]>=R+.79*Math.hypot(dx,dy)) {redundant=true;break;}
    }
    if(redundant) continue;
    const R2=R*R;
    for(let y=Math.max(0,Math.ceil(cy-R));y<=Math.min(h-1,Math.floor(cy+R));y++){
      const h2=R2-(y-cy)**2, L=Math.sqrt(h2);
      for(let x=Math.max(0,Math.ceil(cx-L));x<=Math.min(w-1,Math.floor(cx+L));x++){
        const i=y*w+x, s=h2-(x-cx)**2;
        if(r[i]>0&&s>z[i]) z[i]=s;
      }
    }
  }
  for(let i=0;i<n;i++) z[i]=Math.max(r[i],Math.sqrt(z[i]));
  // Smooth disc transitions without flattening or moving contour vertices.
  for(let pass=0;pass<4;pass++) {
    for(let y=0;y<h;y++) for(let x=0;x<w;x++){
      const i=y*w+x;
      temp[i]=r[i]<=1 ? z[i] : .52*z[i]+.12*(z[i-1]+z[i+1]+z[i-w]+z[i+w]);
    }
    [z,temp]=[temp,z];
  }
  if(depth?.length===n){
    // Smooth signal and confidence together. Never hard-switch from AI to
    // geometry at confidence boundaries, or smooth across cutout gaps.
    let A=new Float32Array(n), C=new Float32Array(n);
    for(let i=0;i<n;i++) if(mask[i]>=128&&Number.isFinite(depth[i])){
      const c=confidence?.[i]??1;
      A[i]=(Number.isFinite(c)?clamp(c,0,1):0)*(clamp(depth[i],0,1)-.5);
    }
    for(let pass=0;pass<8;pass++){
      for(let y=0;y<h;y++) for(let x=0;x<w;x++){
        const i=y*w+x;
        if(mask[i]<128) continue;
        let a=2*A[i],s=2;
        if(x>0&&mask[i-1]>=128){a+=A[i-1];s++;}
        if(x+1<w&&mask[i+1]>=128){a+=A[i+1];s++;}
        if(y>0&&mask[i-w]>=128){a+=A[i-w];s++;}
        if(y+1<h&&mask[i+w]>=128){a+=A[i+w];s++;}
        C[i]=a/s;
      }
      [A,C]=[C,A];
    }
    for(let i=0;i<n;i++) z[i] *= 1 + .54 * A[i] * ease(r[i]/5);
  }
  for(let i=0;i<n;i++) if(mask[i]>=128){
    // Automatically more compliant across broad raised areas and stiffer
    // near their silhouette anchors. No unsupported anatomical inference.
    soft[i]=.09+.54*ease(z[i]/(Math.max(w,h)*.16))+.23*ease(r[i]/8);
  }
  return {z,soft};
}
