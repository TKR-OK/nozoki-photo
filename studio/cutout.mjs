/** Run foreground inference without posting image data over the network. */
export async function cutout({w,h,rgba,signal,onProgress=()=>{}}){
  if(!Number.isInteger(w)||!Number.isInteger(h)||w<1||h<1||w*h>1024**2||rgba?.length!==w*h*4){
    throw new TypeError('画像のサイズを確認できませんでした。');
  }
  if(signal?.aborted) throw new DOMException('中止しました。','AbortError');
  if(typeof Worker!=='function'||typeof OffscreenCanvas!=='function') throw new Error('このブラウザでは人物AIを利用できません。輪郭を手で編集できます。');
  const worker=new Worker(new URL('./cutout.worker.js',import.meta.url));
  return new Promise((resolve,reject)=>{
    let done=false;
    const finish=(cb,value)=>{
      if(done) return;
      done=true;
      worker.terminate();
      signal?.removeEventListener('abort',abort);
      clearTimeout(timer);
      cb(value);
    };
    const abort=()=>finish(reject,new DOMException('中止しました。','AbortError'));
    const timer=setTimeout(()=>finish(reject,new Error('人物AIが時間内に実行できませんでした。輪郭を手で編集できます。')),65000);
    signal?.addEventListener('abort',abort,{once:true});
    worker.onmessage=({data})=>{
      if(data.progress){
        onProgress(data.progress);
      } else if(data.mask?.length===w*h){
        finish(resolve,data.mask);
      } else {
        finish(reject,new Error(data.error || '人物を切り抜けませんでした。'));
      }
    };
    worker.onerror=()=>finish(reject,new Error('人物AIを読み込めませんでした。輪郭を手で編集できます。'));
    const pixels=new Uint8ClampedArray(rgba);
    try {worker.postMessage({w,h,pixels},[pixels.buffer]);}
    catch(e){finish(reject,e);}
  });
}
