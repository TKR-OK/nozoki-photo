export function estimateMask({w,h,rgba}){
  const n=w*h, out=new Uint8Array(n), distance=new Float32Array(n);
  if (!Number.isInteger(w)||!Number.isInteger(h)||w<1||h<1||rgba?.length!==n*4) throw new TypeError('画像の形式が異なります。');
  let clear=0, solid=0;
  for(let i=0;i<n;i++){
    const a=rgba[i*4+3]; if(a<128)clear++;else solid++;
    out[i]=a;
  }
  if(clear||!solid)return out; // Preserve existing alpha literally, including holes.
  const ring=[];
  for(let x=0;x<w;x++)ring.push(x,(h-1)*w+x);
  for(let y=1;y+1<h;y++)ring.push(y*w,y*w+w-1);
  const rgb=i=>[rgba[i*4],rgba[i*4+1],rgba[i*4+2]];
  const metric=(i,c)=>Math.hypot(rgba[i*4]-c[0],rgba[i*4+1]-c[1],rgba[i*4+2]-c[2]);
  // Three widely supported edge colours prevent a single clipping threshold
  // from stripping a subject on a two-tone studio background.
  const representatives=[];
  let candidates=ring;
  for(let k=0;k<3&&candidates.length>ring.length*.08;k++){
    let best=-1,count=0;
    for(let j=0;j<candidates.length;j+=Math.max(1,Math.floor(candidates.length/40))){
      const c=rgb(candidates[j]);let hits=0;
      for(const i of candidates)if(metric(i,c)<36)hits++;
      if(hits>count){count=hits;best=j;}
    }
    if(best<0||count<ring.length*(k===0?.45:.14))break;
    const c=rgb(candidates[best]); representatives.push(c); candidates=candidates.filter(i=>metric(i,c)>=36);
  }
  if(!representatives.length)return out.fill(255);
  for(let i=0;i<n;i++)distance[i]=Math.min(...representatives.map(c=>metric(i,c)));
  const queue=new Int32Array(n); let head=0,tail=0;
  const push=i=>{if(out[i]&&distance[i]<42){out[i]=0;queue[tail++]=i;}};
  for(const i of ring)push(i);
  while(head<tail){
    const i=queue[head++],x=i%w;
    if(x)push(i-1);if(x+1<w)push(i+1);if(i>=w)push(i-w);if(i+w<n)push(i+w);
  }
  if(tail<n*.06||tail>n*.985)return out.fill(255);
  return out;
}

export async function analyze({w,h,rgba,mask:manualMask,signal,onProgress=()=>{}}){
  signal?.throwIfAborted();
  if(typeof Worker!=='function')throw Error('このブラウザでは別処理を使用できません。');
  const mask=manualMask?.length===w*h?new Uint8Array(manualMask):estimateMask({w,h,rgba});
  if(!mask.some(a=>a>=128))throw Error('見える対象がありません。');
  const copy=new Uint8ClampedArray(rgba);
  return new Promise((resolve,reject)=>{
    const worker=new Worker(new URL('./analyze.worker.js',import.meta.url),{name:'Nozomi local depth'});
    let timer;
    const finish=(callback,value)=>{
      clearTimeout(timer);worker.terminate();signal?.removeEventListener('abort',abort);callback(value);
    };
    const abort=()=>finish(reject,signal?.reason??new DOMException('中止','AbortError'));
    signal?.addEventListener('abort',abort,{once:true});
    if(signal?.aborted){abort();return;}
    timer=setTimeout(()=>finish(reject,Error('AI処理が時間内に終わりませんでした。')),180000);
    worker.onerror=worker.onmessageerror=()=>finish(reject,Error('AIの別処理を起動できませんでした。'));
    worker.onmessage=({data})=>{
      if(data.type==='progress'){onProgress(data.message);return;}
      if(data.type==='done')finish(resolve,data.result);
      else finish(reject,Error(data.message||'端末内AIを実行できませんでした。'));
    };
    try{worker.postMessage({w,h,rgba:copy,mask},[copy.buffer,mask.buffer]);}
    catch(e){finish(reject,e);}
  });
}
