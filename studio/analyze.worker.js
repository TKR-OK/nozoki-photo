const repo='https://huggingface.co/litert-community/MoGe-2-LiteRT/resolve/6af93bb77c766c9c63aa364e51506a98cc35ccba/moge_fp16.tflite';
const rt='https://cdn.jsdelivr.net/npm/@litertjs/core@2.5.3';
const size=448;
self.onmessage=async ({data:{w,h,rgba,mask}})=>{
  const progress=message=>postMessage({type:'progress',message});
  let model, input, output;
  try {
    const {makeInput,interpret}=await import("./analyze-math.mjs");
    let hasGpu=false;
    try {hasGpu=!!(await navigator.gpu?.requestAdapter());}catch{}
    progress('端末内AIの実行環境を準備中…');
    const {loadLiteRt,loadAndCompile,Tensor}=await import(rt+'/+esm');
    self.Module={locateFile:name=>rt+'/wasm/'+name};
    await loadLiteRt(rt+'/wasm/',{threads:false});
    progress('奥行きモデルを取得中（初回約71 MB）…');
    const response=await fetch(repo,{credentials:'omit',referrerPolicy:'no-referrer',cache:'force-cache'});
    if(!response.ok)throw Error('AIモデルを取得できませんでした。');
    const bytes=new Uint8Array(await response.arrayBuffer());
    if(bytes.byteLength<65000000||bytes.byteLength>75000000)throw Error('モデルが正しく読み込めませんでした。');
    let backend='wasm';
    if(hasGpu){
      progress('GPUでAIモデルを準備中…');
      try{
        model=await loadAndCompile(bytes,{accelerator:'webgpu'});
        if(model.options?.accelerator==='webgpu'&&model.isFullyAccelerated)backend='webgpu';
        else{model.delete();model=null;}
      }catch{model=null;}
    }
    if(!model){
      progress('GPUを使えないためCPUで推定します。少し時間がかかります…');
      model=await loadAndCompile(bytes,{accelerator:'wasm'});
    }
    const field=makeInput({w,h,rgba,mask,size});
    input=Tensor.fromTypedArray(field.image,[1,3,size,size]);
    progress('画像の奥行きと面の向きを推定中…');
    output=await model.run([input]);
    const buffers=[];
    for(const t of output)buffers.push(Float32Array.from(await t.data()));
    const result=interpret({w,h,mask,size,fit:field.fit,buffers});
    postMessage({type:'done',result:{...result,backend}},[result.depth.buffer,result.confidence.buffer,result.mask.buffer,result.normals.buffer]);
  }catch(e){postMessage({type:'error',message:String(e?.message??e).slice(0,240)});}
  finally{
    for(const t of output??[])t.delete();
    input?.delete();model?.delete();
  }
};
