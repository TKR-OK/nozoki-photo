// Work-image UV is in pixel-centre grid coordinates: integer x right, y down.
// Quality is original-colour support, not a reconstruction confidence.
// A vertex with no local evidence keeps its supplied UV and gets quality 0.
export function fitTexture({w,h,mask,rgba,uv,indices,labels}){
  if(!Number.isInteger(w)||!Number.isInteger(h)||w<1||h<1||!uv||uv.length%2||mask?.length!==w*h)
    throw new TypeError('Invalid texture projection inputs');
  const n=uv.length/2, result=new Float32Array(uv), quality=new Float32Array(n), original=new Uint8Array(n);
  const valid=(x,y)=>{const i=y*w+x;return x>=0&&x<w&&y>=0&&y<h&&mask[i]>=128&&(!rgba||rgba[i*4+3]>=128);};
  const good=(u,v)=>Number.isFinite(u)&&Number.isFinite(v)&&u>=-.5&&u<=w-.5&&v>=-.5&&v<=h-.5;
  const xof=i=>Math.max(0,Math.min(w-1,Math.round(result[2*i])));
  const yof=i=>Math.max(0,Math.min(h-1,Math.round(result[2*i+1])));
  const support=(u,v,k)=>{
    const x=u,y=v,l=Math.floor(x),t=Math.floor(y),a=x-l,b=y-t;
    let weight=0;
    for(let j=0;j<2;j++)for(let i=0;i<2;i++){
      const xx=Math.max(0,Math.min(w-1,l+i)),yy=Math.max(0,Math.min(h-1,t+j));
      if(valid(xx,yy)&&(!k||!labels?.[yy*w+xx]||labels[yy*w+xx]===k))
        weight+=(i?a:1-a)*(j?b:1-b);
    }
    return weight;
  };
  let rewritten=0;
  for(let i=0;i<n;i++){
    const u=result[i*2],v=result[i*2+1];
    if(!good(u,v)||!valid(xof(i),yof(i)))continue;
    const k=labels?.[yof(i)*w+xof(i)]??0;
    original[i]=1;quality[i]=support(u,v,k);
  }
  if(!indices?.length)return {uv:result,quality,rewritten};
  const faces=Array.from({length:n},()=>[]);
  for(let t=0;t+2<indices.length;t+=3)
    for(let c=0;c<3;c++)if(indices[t+c]<n)faces[indices[t+c]].push(t);
  const area=(t,i= -1,u=0,v=0)=>{
    const a=indices[t],b=indices[t+1],c=indices[t+2];
    const ax=a===i?u:result[a*2],ay=a===i?v:result[a*2+1];
    const bx=b===i?u:result[b*2],by=b===i?v:result[b*2+1];
    const cx=c===i?u:result[c*2],cy=c===i?v:result[c*2+1];
    return (bx-ax)*(cy-ay)-(by-ay)*(cx-ax);
  };
  for(let i=0;i<n;i++){
    const u=result[i*2],v=result[i*2+1];
    if(original[i]||!good(u,v)||!faces[i].length)continue;
    const x=u,y=v;
    const anchors=new Set(faces[i].flatMap(t=>[indices[t],indices[t+1],indices[t+2]]).filter(j=>original[j]));
    if(!anchors.size)continue;
    const classes=new Set([...anchors].map(j=>labels?.[yof(j)*w+xof(j)]).filter(Boolean));
    if(classes.size>1)continue;
    const k=classes.values().next().value??0;
    const q=[];
    for(let yy=Math.floor(y)-2;yy<=Math.floor(y)+3;yy++)for(let xx=Math.floor(x)-2;xx<=Math.floor(x)+3;xx++){
      const d=Math.hypot(xx-x,yy-y);
      if(d>2||!valid(xx,yy)||(k&&labels[yy*w+xx]&&labels[yy*w+xx]!==k))continue;
      q.push({xx,yy,d});
    }
    if(!q.length)continue;
    q.sort((a,b)=>a.d-b.d);
    const near=q[0];
    // Two nearly equal candidates on opposite sides imply a narrow gap.
    if(q.some(p=>p.d-near.d<.8&&(p.xx-x)*(near.xx-x)+(p.yy-y)*(near.yy-y)<-.35))continue;
    const uu=near.xx,vv=near.yy;
    if(faces[i].some(t=>{const a=area(t),b=area(t,i,uu,vv);return !Number.isFinite(b)||(Math.abs(a)>1e-8&&(Math.sign(a)!==Math.sign(b)||Math.abs(b)<Math.abs(a)*.35));}))continue;
    result[i*2]=uu;result[i*2+1]=vv;
    quality[i]=Math.max(.16,.6-.17*near.d);
    rewritten++;
  }
  return {uv:result,quality,rewritten};
}
