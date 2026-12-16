// v1 has its own store: never enumerate, migrate or overwrite v0 projects.
let database;
function open(){
  if(!database)database=new Promise((resolve,reject)=>{
    const req=indexedDB.open('nozomi.front.studio',1);
    req.onupgradeneeded=()=>req.result.createObjectStore('pieces',{keyPath:'id',autoIncrement:true});
    req.onerror=()=>reject(req.error);req.onsuccess=()=>resolve(req.result);
  });
  return database;
}
export async function transact(action,key){
  const db=await open();
  return new Promise((resolve,reject)=>{
    const tx=db.transaction('pieces',action==='add'||action==='delete'?'readwrite':'readonly');
    const store=tx.objectStore('pieces'),req=key===undefined?store[action]():store[action](key);
    tx.oncomplete=()=>resolve(req.result);
    tx.onerror=tx.onabort=()=>reject(tx.error);
  });
}
export async function entries(){
  const db=await open();
  return new Promise((resolve,reject)=>{
    const req=db.transaction('pieces').objectStore('pieces').openCursor(null,'prev');
    const list=[];
    req.onsuccess=()=>{
      const c=req.result;if(!c)return resolve(list);
      const {thumb,id,when}=c.value;
      list.push({thumb,id,when});c.continue();
    };
    req.onerror=()=>reject(req.error);
  });
}
export function toBlob(canvas){
  return new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(Error('画像を保存できません。')),'image/png'));
}
export async function savePiece({w,h,source,mask,paint,depth,confidence,labels,partConfidence,partSource,pointSource,points,rawLabels,rawPartConfidence,fixAnatomy,fixMaterial,depthSource,figurePoints,figureSetup},config){
  const thumb=document.createElement('canvas');thumb.width=96;thumb.height=96;
  const context=thumb.getContext('2d'),k=96/Math.max(w,h);
  context.drawImage(source,(96-w*k)*.5,(96-h*k)*.5,w*k,h*k);
  const piece={when:new Date(),thumb:thumb.toDataURL(),w,h,source:await toBlob(source),mask,paint,depth,confidence,labels,partConfidence,partSource,pointSource,points,rawLabels,rawPartConfidence,fixAnatomy,fixMaterial,depthSource,figurePoints,figureSetup,config};
  return transact('add',piece);
}
export async function decode(blob){
  if(blob.size>40*1024*1024)throw Error('40 MB以下の画像を選んでください。');
  if(blob.type.includes('svg'))throw Error('PNGやJPEGなどの画像を選んでください。');
  const url=URL.createObjectURL(blob),img=new Image();
  try{
    img.src=url;await img.decode();
    const w=img.naturalWidth,h=img.naturalHeight;
    if(!w||!h||Math.max(w/h,h/w)>20)throw Error('縦横の比率が大きすぎます。被写体を切り抜いてください。');
    const f=Math.min(1,2048/Math.max(w,h));
    const source=document.createElement('canvas');
    source.width=Math.max(1,Math.round(w*f));source.height=Math.max(1,Math.round(h*f));
    source.getContext('2d').drawImage(img,0,0,source.width,source.height);
    return source;
  }finally{URL.revokeObjectURL(url);}
}
export function sphere(){
  const c=document.createElement('canvas');c.width=c.height=960;
  const ctx=c.getContext('2d'),g=ctx.createRadialGradient(314,245,26,459,467,466);
  g.addColorStop(0,'#ffeaa8');g.addColorStop(.45,'#ff925b');g.addColorStop(.9,'#dc4a4a');g.addColorStop(1,'#ab365a');
  ctx.fillStyle=g;ctx.beginPath();ctx.arc(480,480,432,0,Math.PI*2);ctx.fill();
  return c;
}
