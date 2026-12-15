/* MediaPipe uses importScripts for its WASM loader, so do not make this a module worker. */
const MP='https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.22-rc.20250304';
const MODEL='https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_multiclass_256x256/float32/1/selfie_multiclass_256x256.tflite';
self.onmessage=async ({data:{w,h,pixels,mask}})=>{
  let segmenter,bitmap;
  try{
    self.postMessage({progress:'部位AIを読み込み中…'});
    const {decodeParts}=await import('./parts.mjs');
    const {FilesetResolver,ImageSegmenter}=await import(MP+'/vision_bundle.mjs');
    const vision=await FilesetResolver.forVisionTasks(MP+'/wasm');
    segmenter=await ImageSegmenter.createFromOptions(vision,{
      baseOptions:{modelAssetPath:MODEL,delegate:'CPU'},canvas:new OffscreenCanvas(1,1),
      runningMode:'IMAGE',outputConfidenceMasks:true,outputCategoryMask:false
    });
    self.postMessage({progress:'端末内で髪・肌・服などの範囲を推定中…'});
    // Preserve the image's proportions. Model/runtime fetches are the only
    // remote requests. All original pixels and masks stay in this worker.
    const side=Math.max(w,h), offsetX=Math.floor((side-w)/2), offsetY=Math.floor((side-h)/2);
    const fg=new OffscreenCanvas(w,h),cx=fg.getContext('2d');
    cx.putImageData(new ImageData(pixels,w,h),0,0);
    const frame=new OffscreenCanvas(side,side),fx=frame.getContext('2d');
    fx.fillStyle='#858585';fx.fillRect(0,0,side,side);fx.drawImage(fg,offsetX,offsetY);
    bitmap=frame.transferToImageBitmap();
    let output,error;
    segmenter.segment(bitmap,result=>{
      try{
        const confidence=result.confidenceMasks;
        if(!confidence?.length)throw Error('Missing confidence masks');
        output=decodeParts({w,h,pixels,mask,channels:confidence.map(c=>c.getAsFloat32Array()),
          sw:confidence[0].width,sh:confidence[0].height,offsetX,offsetY,sideW:side,sideH:side});
      }catch(e){error=e;}
    });
    if(!output)throw error??Error('Missing result');
    self.postMessage(output,[output.labels.buffer,output.confidence.buffer]);
  }catch(e){
    console.error('[parts]',e);
    self.postMessage({error:'部位AIを実行できませんでした。既存の設定は変えていません。'});
  }finally{
    bitmap?.close();segmenter?.close();
  }
};
