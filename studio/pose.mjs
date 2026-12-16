// x/y are working-grid pixel indices, x right and y down, and may be
// outside the image for hidden joints. z is the raw MediaPipe normalized
// landmark depth, not reconstructed scene depth. Preserve all 33 indices.
export function mapPose({landmarks,w,h,side=Math.max(w,h),offsetX=0,offsetY=0}){
 if(landmarks?.length!==33)return {points:[],confidence:0};
 const prob=v=>Number.isFinite(v)?Math.max(0,Math.min(1,v)):0;
 const points=landmarks.map(p=>{
   const finite=Number.isFinite(p?.x)&&Number.isFinite(p?.y);
   const x=finite?p.x*side-offsetX-.5:0,y=finite?p.y*side-offsetY-.5:0;
   const inView=finite&&x>=-.5&&x<w-.5&&y>=-.5&&y<h-.5;
   // The pinned JavaScript API exposes visibility, but not independent presence.
   return {x,y,z:Number.isFinite(p?.z)?p.z:0,visibility:inView?prob(p.visibility):0,presence:inView?prob(p.presence??p.visibility):0};
 });
 const confidence=[11,12,23,24].reduce((s,i)=>s+Math.min(points[i].visibility,points[i].presence),0)/4;
 return {points,confidence};
}
export async function pose({w,h,rgba,mask,signal,onProgress=()=>{}}){
 signal?.throwIfAborted();
 const n=w*h;
 if(!Number.isInteger(w)||!Number.isInteger(h)||w<1||h<1||n>1048576||rgba?.length!==n*4||mask?.length!==n)
   throw new TypeError('骨格を推定する画像の形式が異なります。');
 if(!mask.some(v=>v>=128))return {points:[],confidence:0};
 if(typeof Worker!=='function')throw Error('このブラウザでは骨格を別処理で推定できません。');
 const pixels=new Uint8ClampedArray(rgba),outline=new Uint8Array(mask);
 return new Promise((resolve,reject)=>{
   const worker=new Worker(new URL('./pose.worker.js',import.meta.url),{name:'Nozomi local pose'});
   let timer,done=false;
   const finish=(f,v)=>{if(done)return;done=true;clearTimeout(timer);worker.terminate();signal?.removeEventListener('abort',abort);f(v);};
   const abort=()=>finish(reject,signal.reason??new DOMException('中止しました','AbortError'));
   signal?.addEventListener('abort',abort,{once:true});
   if(signal?.aborted){abort();return;}
   timer=setTimeout(()=>finish(reject,Error('骨格の推定が時間内に終わりませんでした。')),90000);
   worker.onerror=worker.onmessageerror=()=>finish(reject,Error('骨格AIの別処理を起動できませんでした。'));
   worker.onmessage=({data})=>{
     if(data.progress){try{onProgress(data.progress);}catch(e){finish(reject,e);}return;}
     if(Array.isArray(data.points)&&(data.points.length===0||data.points.length===33))finish(resolve,data);
     else finish(reject,Error(data.error||'骨格AIの結果を読み込めませんでした。'));
   };
   try{worker.postMessage({w,h,pixels,outline},[pixels.buffer,outline.buffer]);}catch(e){finish(reject,e);}
 });
}
