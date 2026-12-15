// Adds bounded local relief to a silhouette-constrained front shell.
// No topology edits, background fills, anatomical inference, or backside reconstruction.
const cap=(v,a=0,b=1)=>Math.min(b,Math.max(a,v));
const smooth=(v)=>(v=cap(v),v*v*(3-2*v));
const valid=(value)=>Number.isFinite(value)?cap(value):0;

function boxMean(values,w,h,R){
  const sums=new Float64Array((w+1)*(h+1)), W=w+1;
  for(let y=0;y<h;y++){
    let row=0;
    for(let x=0;x<w;x++){
      row+=values[y*w+x];
      sums[(y+1)*W+x+1]=row+sums[y*W+x+1];
    }
  }
  const output=new Float32Array(w*h);
  for(let y=0;y<h;y++) for(let x=0;x<w;x++){
    const y0=Math.max(0,y-R),y1=Math.min(h,y+R+1),x0=Math.max(0,x-R),x1=Math.min(w,x+R+1);
    output[y*w+x]=(sums[y1*W+x1]-sums[y0*W+x1]-sums[y1*W+x0]+sums[y0*W+x0])/((y1-y0)*(x1-x0));
  }
  return output;
}

function neighbors(i,w,h,add){
  const x=i%w, y=(i/w)|0;
  if(x) add(i-1);
  if(x+1<w) add(i+1);
  if(y) add(i-w);
  if(y+1<h) add(i+w);
}

export function refineRelief({w,h,z,mask,rgba,depth,confidence,labels,partConfidence,shadow=0}){
  const n=w*h;
  if(!Number.isInteger(w)||!Number.isInteger(h)||w<1||h<1||z?.length!==n||mask?.length!==n) throw new RangeError('Invalid front shell');
  const out=new Float32Array(n);
  const add=new Float32Array(n);
  const scale=Math.min(w,h);
  if(depth?.length===n){
    const signal=new Float32Array(n), weights=new Float32Array(n);
    for(let i=0;i<n;i++) if(mask[i]>=128&&Number.isFinite(depth[i])){
      weights[i]=valid(confidence?.[i]??1);
      signal[i]=cap(depth[i])*weights[i];
    }
    // Compare supported local averages, not individual pixels or raw confidence.
    const close=Math.max(2,Math.round(scale*.012)), wide=Math.max(close+3,Math.round(scale*.062));
    const small=boxMean(signal,w,h,close), smallW=boxMean(weights,w,h,close);
    const broad=boxMean(signal,w,h,wide), broadW=boxMean(weights,w,h,wide);
    for(let i=0;i<n;i++) if(mask[i]>=128&&smallW[i]>.05&&broadW[i]>.05){
      const support=smooth((smallW[i]-.35)/.45)*smooth((broadW[i]-.25)/.55);
      const detail=small[i]/smallW[i]-broad[i]/broadW[i];
      // Local depth valleys remain shallow relative to the hemisphere.
      add[i]=cap(detail,-.32,.26)*Math.min(31,scale*.20)*support;
    }
  }

  if(rgba?.length===n*4&&labels?.length===n&&valid(shadow)>0){
    const luminance=new Float32Array(n), trusted=new Uint8Array(n);
    for(let i=0;i<n;i++) if(mask[i]>=128&&labels[i]>0&&valid(partConfidence?.[i]??1)>=.66){
      trusted[i]=1;
      luminance[i]=(.2126*rgba[4*i]+.7152*rgba[4*i+1]+.0722*rgba[4*i+2])/255;
    }
    let illumination=luminance, next=new Float32Array(n);
    // Diffusion respects confident part boundaries. Large raw contrast often
    // encodes albedo/print, not shape, so suppress it and its adjacent band.
    const flatness=new Float32Array(n);
    for(let i=0;i<n;i++) if(trusted[i]){
      let edge=0,boundary=false;
      neighbors(i,w,h,j=>{
        if(!trusted[j]||labels[j]!==labels[i]) boundary=true;
        else edge=Math.max(edge,Math.abs(luminance[j]-luminance[i]));
      });
      flatness[i]=boundary?0:1-smooth((edge-.035)/.105);
    }
    const clear=boxMean(flatness,w,h,3);
    for(let pass=0;pass<12;pass++){
      for(let i=0;i<n;i++) if(trusted[i]){
        let value=2*illumination[i],weight=2;
        neighbors(i,w,h,j=>{
          if(!trusted[j]||labels[j]!==labels[i]) return;
          const gain=1-smooth((Math.abs(luminance[j]-luminance[i])-.045)/.12);
          value+=gain*illumination[j];weight+=gain;
        });
        next[i]=value/weight;
      }
      [illumination,next]=[next,illumination===luminance?new Float32Array(n):illumination];
    }
    // Recover only the softly changing residual, never global material colour.
    for(let i=0;i<n;i++) if(trusted[i]){
      const v=cap(luminance[i]-illumination[i],-.035,.035);
      add[i]+=v*Math.min(18,scale*.15)*valid(shadow)*smooth((clear[i]-.72)/.25);
    }
  }

  // Lightly smooth the correction before fading it at the original low rim.
  for(let i=0;i<n;i++) if(mask[i]>=128&&Number.isFinite(z[i])&&z[i]>0){
    let rest=4*add[i],weight=4;
    neighbors(i,w,h,j=>{if(mask[j]>=128){rest+=add[j];weight++;}});
    const change=cap(rest/weight,-.28*z[i],.25*z[i])*smooth(z[i]/Math.max(3,scale*.055));
    out[i]=z[i]+change;
  }
  return out;
}
