/* Classic worker: MediaPipe loads its WASM support via importScripts. */
const MP='https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.22-rc.20250304';
const MODEL='https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';
self.onmessage=async ({data:{w,h,pixels,outline}})=>{
 let model,bitmap;
 try{
   postMessage({progress:'骨格AIを読み込み中…'});
   const {mapPose}=await import('./pose.mjs');
   const {FilesetResolver,PoseLandmarker}=await import(MP+'/vision_bundle.mjs');
   model=await PoseLandmarker.createFromOptions(await FilesetResolver.forVisionTasks(MP+'/wasm'),{
     baseOptions:{modelAssetPath:MODEL,delegate:'CPU'},canvas:new OffscreenCanvas(1,1),
     runningMode:'IMAGE',numPoses:1,outputSegmentationMasks:false,
     minPoseDetectionConfidence:.5,minPosePresenceConfidence:.5
   });
   postMessage({progress:'端末内で人物の骨格を推定中…'});
   const side=Math.max(w,h),offsetX=Math.floor((side-w)/2),offsetY=Math.floor((side-h)/2);
   const fg=new OffscreenCanvas(w,h),cx=fg.getContext('2d');
   // A tight outline may hide useful lighting. Preserve original opaque
   // pixels and use the outline solely to gate reliably visible points.
   cx.putImageData(new ImageData(pixels,w,h),0,0);
   const frame=new OffscreenCanvas(side,side),fx=frame.getContext('2d');
   fx.fillStyle='#858585';fx.fillRect(0,0,side,side);fx.drawImage(fg,offsetX,offsetY);
   bitmap=frame.transferToImageBitmap();
   const result=model.detect(bitmap);
   const data=mapPose({landmarks:result.landmarks?.[0],w,h,side,offsetX,offsetY});
   for(const p of data.points){
     const x=Math.round(p.x),y=Math.round(p.y);
     if(x<0||x>=w||y<0||y>=h||outline[y*w+x]<128||pixels[(y*w+x)*4+3]<128){p.visibility=0;p.presence=0;}
   }
   if(data.points.length)data.confidence=[11,12,23,24].reduce((s,i)=>s+Math.min(data.points[i].visibility,data.points[i].presence),0)/4;
   postMessage(data);
 }catch(e){
   console.error('[pose]',e);
   postMessage({error:'骨格AIを実行できませんでした。元の画像と設定を保っています。'});
 }finally{
   bitmap?.close();model?.close();
 }
};
