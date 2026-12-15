// MediaPipe SelfieMulticlass class order. Keep indices stable in stored projects.
export const PARTS = Object.freeze(['unknown','hair','body-skin','face-skin','clothes','accessories']);

export function decodeParts({w,h,pixels,mask,channels,sw,sh,offsetX=0,offsetY=0,sideW=w,sideH=h}){
  if(channels?.length!==6||channels.some(a=>a?.length!==sw*sh))throw Error('部位AIの出力形式が異なります。');
  const labels=new Uint8Array(w*h), confidence=new Float32Array(w*h);
  const clamp=(v,max)=>Math.min(max,Math.max(0,v));
  for(let y=0;y<h;y++){
    const v=clamp((y+offsetY+.5)*sh/sideH-.5,sh-1);
    const y0=Math.floor(v),y1=Math.min(sh-1,y0+1),fy=v-y0;
    for(let x=0;x<w;x++){
      const i=y*w+x;
      if(mask[i]<128||pixels[i*4+3]<128)continue;
      const u=clamp((x+offsetX+.5)*sw/sideW-.5,sw-1);
      const x0=Math.floor(u),x1=Math.min(sw-1,x0+1),fx=u-x0;
      let label=0,best=-1,runner=-1;
      for(let c=0;c<6;c++){
        const z=channels[c];
        const p=(1-fy)*(z[y0*sw+x0]*(1-fx)+z[y0*sw+x1]*fx)
          +fy*(z[y1*sw+x0]*(1-fx)+z[y1*sw+x1]*fx);
        if(!Number.isFinite(p))continue;
        if(p>best){runner=best;best=p;label=c;}
        else if(p>runner)runner=p;
      }
      // Keep uncertain class boundaries neutral. In particular, an
      // ambiguous foreground cannot get the material of a random accessory.
      if(label&&best>=.5&&best-runner>=.1){
        labels[i]=label;
        confidence[i]=clamp(best,1);
      }
    }
  }
  return {labels,confidence};
}

export async function classifyParts({w,h,rgba,mask,signal,onProgress=()=>{}}){
  signal?.throwIfAborted();
  const n=w*h;
  if(!Number.isInteger(w)||!Number.isInteger(h)||w<1||h<1||n>1048576||rgba?.length!==n*4||mask?.length!==n)
    throw new TypeError('部位を推定する画像の形式が異なります。');
  if(!mask.some(a=>a>=128))return {labels:new Uint8Array(n),confidence:new Float32Array(n)};
  if(typeof Worker!=='function')throw Error('このブラウザでは部位を別処理で推定できません。');
  const pixels=new Uint8ClampedArray(rgba), isolatedMask=new Uint8Array(mask);
  return new Promise((resolve,reject)=>{
    const worker=new Worker(new URL('./parts.worker.js',import.meta.url),{name:'Nozomi local parts'});
    let timer,settled=false;
    const finish=(fn,result)=>{
      if(settled)return;settled=true;
      clearTimeout(timer);worker.terminate();signal?.removeEventListener('abort',stop);fn(result);
    };
    const stop=()=>finish(reject,signal?.reason??new DOMException('中止しました','AbortError'));
    signal?.addEventListener('abort',stop,{once:true});
    if(signal?.aborted){stop();return;}
    timer=setTimeout(()=>finish(reject,Error('部位の推定が時間内に終わりませんでした。')),90000);
    worker.onerror=worker.onmessageerror=()=>finish(reject,Error('部位AIの別処理を起動できませんでした。'));
    worker.onmessage=({data})=>{
      if(data.progress){try{onProgress(data.progress);}catch(e){finish(reject,e);}return;}
      if(data.labels instanceof Uint8Array&&data.confidence instanceof Float32Array&&data.labels.length===n&&data.confidence.length===n)
        finish(resolve,{labels:data.labels,confidence:data.confidence});
      else finish(reject,Error(data.error||'部位AIの結果を読み込めませんでした。'));
    };
    try{worker.postMessage({w,h,pixels,mask:isolatedMask},[pixels.buffer,isolatedMask.buffer]);}
    catch(e){finish(reject,e);}
  });
}
