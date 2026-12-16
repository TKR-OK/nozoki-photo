'use strict';
const $=id=>document.getElementById(id);
const notes={
 'hunyuan-shape':'形状のみです。テクスチャ・骨格なし。RTX 4070 12GBでまず試すならこちら。',
 'pixal3d':'色とPBR材質つき。INT8でもメモリ負荷は高めです。12GB実機では未検証です。'
};
let ready={},token='',file=null,ext='',previewURL='',job=null,timer=0,checking=false,sending=false;
const still=j=>j&&['queued','running','submitted','processing'].includes(j.state);
function text(value,working=false){
 $('jobStatus').textContent=value;$('jobStatus').dataset.working=String(working);
}
function controls(){
 const busy=sending||still(job),usable=ready[$('workflow').value]?.available;
 $('generate').disabled=!!busy||checking||!file||!usable;
 $('sourceImage').disabled=$('workflow').disabled=!!busy;
 $('cancel').hidden=!job||job.state!=='queued';
 $('outputStage').hidden=!job||job.state!=='finished';
 if(job?.state==='finished')$('preview').href='/characters/?localJob='+encodeURIComponent(job.id);
 $('workflowNote').textContent=notes[$('workflow').value]||'';
}
function update(jobResult){
 job=jobResult;
 controls();
 sessionStorage.setItem('nozomiJob',job.id);
 clearTimeout(timer);
 switch(job.state){
 case 'queued': text('ComfyUIの待機列に入りました。',true); break;
 case 'running':
 case 'processing': text('ComfyUIで生成中です。この画面は閉じても処理は続きます。',true);break;
 case 'finished': text('GLBが完成しました。保存または3Dプレビューができます。');break;
 case 'cancelled': text('自分の待機ジョブを取り消しました。');break;
 case 'failed': text(job.error||'生成に失敗しました。ComfyUIの画面で詳しいエラーを確認してください。');break;
 default: text('生成の開始を待っています。',true);
 }
 if(still(job))timer=setTimeout(poll,1250);
}
async function request(url,options){
 const resp=await fetch(url,{
   ...options,headers:{...(options?.headers||{}),...(options?.method==='POST'?{'X-Nozomi-Token':token}:{})}
 });
 let data={};
 try{data=await resp.json();}catch{throw Error('PC Studioの応答を読み取れませんでした。');}
 if(!resp.ok)throw Error(data.error||'PC Studioの処理に失敗しました。');
 return data;
}
async function check(){
 if(checking)return;
 checking=true;$('comfyCheck').disabled=true;controls();
 try{
   const x=await request('/api/status');token=x.token||'';
   ready=Object.fromEntries((x.workflows||[]).map(w=>[w.id,w]));
   $('mockBadge').hidden=!x.mock;
   $('connection').dataset.ready=String(!!x.connected);
   $('connection').textContent=x.connected?'ComfyUI 接続済み（'+x.port+'）':'ComfyUI 未接続（'+(x.port||8188)+'）';
   const list=$('availability');list.replaceChildren();
   for(const w of x.workflows||[]){
     const p=document.createElement('p');
     const missing=(w.missing||[]).map(m=>typeof m==='string'?m:m?.name||JSON.stringify(m)).join('、');
     p.textContent=(w.label||w.id)+'：'+(w.available?'準備済み':missing||w.error||'未準備');
     list.appendChild(p);
   }
   if(x.error){const p=document.createElement('p');p.textContent=x.error;list.appendChild(p);}
   if(!x.connected)$('modelDetails').open=true;
   if(!job&&!x.connected)text('先にComfyUIを起動し、「再チェック」を押してください。');
   else if(!job&&x.connected)text(file?'画像を確認し、「3Dを作る」を押してください。':'画像を選んでください。');
 }catch(e){text(e.message);$('connection').dataset.ready='false';$('connection').textContent='接続確認に失敗';}
 finally{checking=false;$('comfyCheck').disabled=false;controls();}
}
$('comfyCheck').onclick=check;
$('workflow').onchange=controls;
$('sourceImage').onchange=()=>{
 file=$('sourceImage').files[0]||null;
 if(previewURL){URL.revokeObjectURL(previewURL);previewURL='';}
 const f=file;
 ext=/\.png$/i.test(f?.name||'')?'.png':/\.jpe?g$/i.test(f?.name||'')?'.jpg':'';
 if(f&&(!ext||f.size>16*1024*1024)){file=null;$('sourceImage').value='';text('JPEGかPNG（16 MB以下）を選んでください。');}
 $('sourcePreview').hidden=!file;
 if(file){
  previewURL=URL.createObjectURL(file);$('sourcePreview').src=previewURL;
  $('selectLabel').textContent='画像を変更';$('fileNote').textContent=file.name;
 }else{
  $('sourcePreview').removeAttribute('src');$('selectLabel').textContent='JPEG・PNGを選択';
  $('fileNote').textContent='人物と背景の境がはっきりした画像がおすすめです。';
 }
 controls();
};
async function poll(){
 if(!job)return;
 try{
  update(await request('/api/jobs/'+encodeURIComponent(job.id)));
 }catch(e){
  text('状態の確認に失敗しました。再確認中です。 '+e.message,true);
  clearTimeout(timer);timer=setTimeout(poll,4500);
 }
}
$('generate').onclick=async()=>{
 if(sending||still(job)||!file||!ready[$('workflow').value]?.available)return;
 sending=true;controls();text('ComfyUIに画像を渡し、生成を準備しています…',true);
 try{
  const q=new URLSearchParams({workflow:$('workflow').value,ext});
  update(await request('/api/jobs?'+q,{method:'POST',body:file,headers:{'Content-Type':'application/octet-stream'}}));
 }catch(e){text(e.message);}
 finally{sending=false;controls();}
};
$('cancel').onclick=async()=>{
 if(job?.state!=='queued')return;
 $('cancel').disabled=true;
 try{update(await request('/api/jobs/'+encodeURIComponent(job.id)+'/cancel',{method:'POST'}));}
 catch(e){text(e.message);clearTimeout(timer);timer=setTimeout(poll,2400);}
 finally{$('cancel').disabled=false;}
};
$('download').onclick=async()=>{
 if(job?.state!=='finished')return;
 const url='/api/jobs/'+encodeURIComponent(job.id)+'/download';
 const name='Nozomi-'+job.id.slice(0,8)+'.glb';
 try{
  if(typeof window.showSaveFilePicker==='function'){
   const handle=await window.showSaveFilePicker({suggestedName:name,types:[{description:'3D Model (GLB)',accept:{'model/gltf-binary':['.glb']}}]});
   const response=await fetch(url);if(!response.ok)throw Error('完成したGLBを取得できません。');
   const output=await handle.createWritable();await output.write(await response.blob());await output.close();
   text('GLBを選んだ場所に保存しました。');
  }else{
   const a=document.createElement('a');a.href=url;a.download=name;a.click();text('ブラウザのダウンロード先からGLBを確認できます。');
  }
 }catch(e){if(e.name!=='AbortError')text(e.message);}
};
(async()=>{
 await check();
 const id=sessionStorage.getItem('nozomiJob');
 if(id)try{update(await request('/api/jobs/'+encodeURIComponent(id)));}catch{sessionStorage.removeItem('nozomiJob');}
})();

