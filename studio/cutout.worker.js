/* Classic worker required by the pinned MediaPipe CPU/WASM graph loader. */
const MP='https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.22-rc.20250304';
const MODEL='https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/1/selfie_segmenter.tflite';
self.onmessage=async ({data:{w,h,pixels}})=>{
  let segmenter, bitmap;
  try{
    self.postMessage({progress:'人物AIを読み込み中…'});
    const {FilesetResolver,ImageSegmenter}=await import(MP+'/vision_bundle.mjs');
    const vision=await FilesetResolver.forVisionTasks(MP+'/wasm');
    segmenter=await ImageSegmenter.createFromOptions(vision,{
      baseOptions:{modelAssetPath:MODEL,delegate:'CPU'},canvas:new OffscreenCanvas(1,1),
      runningMode:'IMAGE',outputConfidenceMasks:true,outputCategoryMask:false
    });
    self.postMessage({progress:'端末内で人物の輪郭を推定中…'});
    // Send only model/runtime GETs. Bitmap and alpha remain in this worker.
    bitmap=await createImageBitmap(new ImageData(pixels,w,h));
    segmenter.segment(bitmap,result=>{
      const mp=result.confidenceMasks?.[0];
      if(!mp) throw new Error('Missing confidence mask');
      const sw=mp.width, sh=mp.height, src=mp.getAsFloat32Array(), mask=new Uint8Array(w*h);
      let selected=0;
      for(let y=0;y<h;y++){
        const sy=Math.max(0,Math.min(sh-1,(y+.5)*sh/h-.5)),y0=Math.floor(sy),y1=Math.min(sh-1,y0+1),fy=sy-y0;
        for(let x=0;x<w;x++){
          const sx=Math.max(0,Math.min(sw-1,(x+.5)*sw/w-.5)),x0=Math.floor(sx),x1=Math.min(sw-1,x0+1),fx=sx-x0;
          const a=src[y0*sw+x0]*(1-fx)+src[y0*sw+x1]*fx;
          const b=src[y1*sw+x0]*(1-fx)+src[y1*sw+x1]*fx;
          const i=y*w+x;
          mask[i]=Math.min(pixels[4*i+3],Math.round(255*Math.max(0,Math.min(1,a*(1-fy)+b*fy))));
          if(mask[i]>=128) selected++;
        }
      }
      // Never silently replace the hand-editable silhouette with an empty
      // or near-full cutout on pictures out of the model's training domain.
      if(selected<w*h*.012 || selected>w*h*.985){
        self.postMessage({error:'人物の輪郭を判定できませんでした。切り抜きを手で調整してください。'});
      }else{
        self.postMessage({mask},[mask.buffer]);
      }
    });
  }catch(e){
    console.error('[cutout]',e);
    self.postMessage({error:'人物AIを実行できませんでした。輪郭を手で編集できます。'});
  }finally{
    bitmap?.close();
    segmenter?.close();
  }
};
