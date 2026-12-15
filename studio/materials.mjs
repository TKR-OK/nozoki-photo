// Class IDs follow MediaPipe's Selfie Multiclass output. These are estimates
// of visible surfaces, not a skeleton, segmentation of hidden body parts,
// or an assertion about a garment's actual mechanical properties.
export const materials=[
  {label:'未判定',rgb:[133,131,157],soft:null,anchor:1,coupling:1,damping:1},
  {label:'髪',rgb:[198,101,240],soft:.75,anchor:.63,coupling:.56,damping:.71},
  {label:'首・腕・脚などの肌',rgb:[249,172,101],soft:.55,anchor:1,coupling:1.27,damping:1.16},
  {label:'顔',rgb:[249,111,145],soft:.30,anchor:1.42,coupling:1.44,damping:1.24},
  {label:'服',rgb:[54,194,174],soft:.61,anchor:.83,coupling:1.55,damping:1.38},
  {label:'小物',rgb:[106,151,250],soft:.20,anchor:1.58,coupling:1.66,damping:1.43},
];
const clamp=(p,l,h)=>Math.max(l,Math.min(h,Number.isFinite(p)?p:0));
export function mapMaterials({w,h,mask,soft,labels,partConfidence}){
  const n=w*h, result={soft:soft.slice(),anchor:new Float32Array(n).fill(1),coupling:new Float32Array(n).fill(1),
    damping:new Float32Array(n).fill(1),diagnostic:new Uint8Array(n*4)};
  if(!labels||labels.length!==n)return result;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=y*w+x;
    if(mask[i]<128)continue;
    let total=0,a=0,c=0,d=0,s=0,r=0,g=0,b=0,reliability=0;
    for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++){
      const v=y+dy,u=x+dx;if(v<0||v>=h||u<0||u>=w)continue;
      const j=v*w+u;if(mask[j]<128)continue;
      // A diagonal kernel may not cross holes in the silhouette.
      const mid=(y+Math.trunc(dy/2))*w+x+Math.trunc(dx/2);
      if(mask[mid]<128)continue;
      const m=materials[labels[j]]||materials[0],weight=1/(1+dx*dx+dy*dy);
      let v0=labels[j]?clamp(((partConfidence?.[j]??1)-.4)/.45,0,1):0;
      v0=v0*v0*(3-2*v0);
      const confidence=v0*weight;
      const fallback=weight-confidence;
      a+=m.anchor*confidence+fallback;c+=m.coupling*confidence+fallback;d+=m.damping*confidence+fallback;
      s+=(m.soft??soft[i])*confidence+soft[i]*fallback;
      r+=m.rgb[0]*confidence+materials[0].rgb[0]*fallback;
      g+=m.rgb[1]*confidence+materials[0].rgb[1]*fallback;
      b+=m.rgb[2]*confidence+materials[0].rgb[2]*fallback;
      reliability+=confidence;total+=weight;
    }
    result.anchor[i]=a/total;result.coupling[i]=c/total;result.damping[i]=d/total;
    const rim=Math.min(1,soft[i]*2.4);
    result.soft[i]=(s/total)*rim+soft[i]*(1-rim);
    result.diagnostic.set([r/total,g/total,b/total,90+145*reliability/total],i*4);
  }
  return result;
}
export function sampleParts(w,h,mask){
  // Hand-authored layers from the original source illustration, so the
  // demo is deterministic and does not need to download an inference model.
  const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
  const ctx=canvas.getContext('2d');ctx.scale(w/900,h/1100);
  const part=(id,svg)=>{ctx.fillStyle='rgb('+id*40+',0,0)';ctx.fill(new Path2D(svg));};
  part(4,'M0 0H900V1100H0Z');
  part(5,'M188 445Q176 351 211 256Q257 133 370 80Q458 42 553 73Q686 111 727 245Q756 322 718 467Q682 614 580 655Q452 706 314 651Q212 612 188 445Z M187 336Q141 345 139 393L155 514Q159 556 218 549L213 386Z M712 334Q757 337 761 390L746 510Q742 550 682 548L695 375Z M345 737Q447 719 551 737L568 868Q451 899 332 869Z');
  part(2,'M375 495L365 548Q451 592 525 548L519 494Z');
  part(1,'M285 421Q272 355 299 290Q341 215 437 207Q547 195 600 287Q635 355 606 410L581 491Q563 558 536 558L353 556Q318 549 300 491Z');
  part(3,'M327 337Q346 280 420 268Q527 246 568 324Q599 403 565 489Q525 548 453 550Q391 552 345 504Q307 445 327 337Z M287 427a28 43 0 1 0 56 0a28 43 0 1 0 -56 0 M560 423a28 43 0 1 0 56 0a28 43 0 1 0 -56 0');
  part(1,'M312 392Q313 347 296 346Q303 271 366 243Q430 214 491 243Q553 235 590 308Q618 365 587 405L567 378Q556 334 533 320Q489 347 447 321Q410 354 363 339Q347 348 333 395Z');
  const pixels=ctx.getImageData(0,0,w,h).data,labels=new Uint8Array(w*h),partConfidence=new Float32Array(w*h);
  for(let i=0;i<labels.length;i++)if(mask[i]>=128){labels[i]=Math.round(pixels[i*4]/40);partConfidence[i]=1;}
  return {labels,partConfidence};
}
