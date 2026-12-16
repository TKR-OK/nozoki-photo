import { WebGLRenderer,PerspectiveCamera,Scene,Color,Group,HemisphereLight,DirectionalLight,AmbientLight,Box3,Vector3,GridHelper,SRGBColorSpace,ACESFilmicToneMapping,AnimationMixer,LoadingManager,OrbitControls,GLTFLoader } from './vendor/runtime.mjs';
import {inspectGLB} from '../studio/character-glb.mjs';
import {writeGLBWeights} from './weights.mjs';

const $=id=>document.getElementById(id), host=$('characterCanvas');
const nameMap={
  shoulderwidth:'肩幅',armmass:'腕の太さ',legmass:'脚の太さ',waistwidth:'腰の幅',headsize:'頭の大きさ',
  musculature:'筋肉のボリューム',muscle:'筋肉のボリューム',torso:'胴のボリューム',
  torsoheight:'上半身の長さ',height:'身長',hipswidth:'腰幅',
};
const forbidden=/nippl|areol|breast|genital|vulv|penis|anus|乳頭|乳輪|乳房|性器/iu;
const status=s=>$('characterStatus').textContent=s;
let renderer,scene,camera,controls,current,frame=0,last=0,serial=0,animating=false,amount=0;
const contextReady=()=>{
  try{
    renderer=new WebGLRenderer({alpha:true,antialias:true,powerPreference:'default',premultipliedAlpha:true});
  }catch{throw new Error('WebGL 2で初期化できませんでした。対応するブラウザで開いてください。');}
  renderer.setPixelRatio(Math.min(devicePixelRatio,1.75));
  renderer.outputColorSpace=SRGBColorSpace;
  renderer.toneMapping=ACESFilmicToneMapping;renderer.toneMappingExposure=1.30;
  host.appendChild(renderer.domElement);renderer.domElement.setAttribute('aria-label','3Dモデル。ドラッグで回転できます。');
  scene=new Scene();
  camera=new PerspectiveCamera(34,1,.015,40);
  camera.position.set(1.1,1.35,4.3);
  controls=new OrbitControls(camera,renderer.domElement);
  controls.enableDamping=true;controls.dampingFactor=.115;controls.minDistance=.75;controls.maxDistance=11;
  controls.maxPolarAngle=Math.PI*.96;controls.target.set(0,1.01,0);
  controls.addEventListener('change',wake);controls.addEventListener('start',()=>{amount=18;wake();});
  controls.addEventListener('end',()=>{amount=22;wake();});
  scene.add(new HemisphereLight(0xffffff,0x62718d,2.0));
  scene.add(new AmbientLight(0xc0d8ff,.22));
  for(const [hex,intensity,p] of [[0xfff1df,2.6,[3,5,4]],[0xa8cbff,1.55,[-3,2,3]],[0x86ffde,2.4,[1,2.8,-4]]]){
    const l=new DirectionalLight(hex,intensity);l.position.set(...p);scene.add(l);
  }
  const lattice=new GridHelper(6,28,0x53748a,0x344f63);lattice.position.y=-.015;
  lattice.material.transparent=true;lattice.material.opacity=.30;scene.add(lattice);
  new ResizeObserver(resize).observe(host);
  renderer.domElement.addEventListener('webglcontextlost',e=>{e.preventDefault();status('描画の再開を待っています。');});
  renderer.domElement.addEventListener('webglcontextrestored',()=>{status('描画が戻りました。');wake();});
};
function resize(){
  if(!host.clientWidth||!host.clientHeight)return;
  renderer.setSize(host.clientWidth,host.clientHeight,false);
  camera.aspect=host.clientWidth/host.clientHeight;camera.updateProjectionMatrix();
  wake();
}
function wake(){if(renderer&&!frame&&!document.hidden)frame=requestAnimationFrame(paint);}
function paint(now){
  frame=0;
  const dt=last?Math.min(.055,(now-last)*.001):0;last=now;
  if(animating&&current?.mixer)current.mixer.update(dt);
  controls.update();
  renderer.render(scene,camera);
  if(animating||amount>0){amount=Math.max(0,amount-1);wake();}
}
document.addEventListener('visibilitychange',()=>{last=0;if(!document.hidden)wake();});
function cameraView(name){
  controls.target.set(0,.99,0);
  const d=Math.max(4.40,3.20/(camera.aspect||1));
  if(name==='side')camera.position.set(d,1.10,0);
  else if(name==='back')camera.position.set(0,1.10,-d);
  else if(name==='front')camera.position.set(0,1.10,d);
  else camera.position.set(d*.31,1.22,d*.96);
  controls.update();wake();
}
const urlManager=new LoadingManager();
// GLB textures use renderer-created blob URLs. No network dependencies
// are resolved from a user's file, even after validation.
urlManager.setURLModifier(url=>{
  if(url.startsWith('blob:')||url.startsWith('data:image/'))return url;
  throw new Error('GLBに外部ファイルの参照が含まれます。');
});
const loader=new GLTFLoader(urlManager);
function dispose(obj){
 const geo=new Set(),mat=new Set(),tex=new Set(),images=new Set();
 obj.traverse(o=>{
  if(o.geometry)geo.add(o.geometry);
  if(o.skeleton?.boneTexture)tex.add(o.skeleton.boneTexture);
  for(const m of [o.material??[]].flat())if(m){mat.add(m);for(const v of Object.values(m))if(v?.isTexture)tex.add(v);}
 });
 for(const t of tex){if(typeof t.image?.close==='function')images.add(t.image);t.dispose();}
 for(const g of geo)g.dispose();
 for(const m of mat)m.dispose();
 for(const i of images)i.close();
}
function displayName(key){
 const label=nameMap[key.toLowerCase().replace(/[^a-z]/g,'')]??key;
 return label.replace(/[\u0000-\u001f]/g,' ').slice(0,60);
}
function findNode(parser,mesh){
 for(let x=mesh;x;x=x.parent){
  const tag=parser.associations.get(x);
  if(Number.isInteger(tag?.nodes))return tag.nodes;
 }
 return null;
}
function getMorphs(gltf){
 const entries=[], byName=new Map();
 gltf.scene.traverse(mesh=>{
  if(!mesh.isMesh||!mesh.morphTargetDictionary||!mesh.morphTargetInfluences)return;
  const node=findNode(gltf.parser,mesh);
  for(const [key,index] of Object.entries(mesh.morphTargetDictionary)){
   if(forbidden.test(key)||!Number.isInteger(index)||index>=mesh.morphTargetInfluences.length)continue;
   let group=byName.get(key);
   if(!group){group={key,label:displayName(key),values:[]};byName.set(key,group);entries.push(group);}
   group.values.push({mesh,index,node,initial:mesh.morphTargetInfluences[index]});
  }
 });
 return entries.slice(0,40);
}
function writeMorph(group,value){
 for(const v of group.values)v.mesh.morphTargetInfluences[v.index]=value;
 group.input.value=value;group.output.textContent=Math.round(value*100)+'%';
 wake();
}
const presetValues={
 base:{},
 strong:{ShoulderWidth:.76,ArmMass:.83,LegMass:.62,WaistWidth:.14,HeadSize:-.12},
 lean:{ShoulderWidth:-.24,ArmMass:-.22,LegMass:-.19,WaistWidth:-.40,HeadSize:.055}
};
function markPreset(value){
 for(const b of $('characterPresets').children)b.setAttribute('aria-pressed',b.dataset.characterPreset===value);
}
for(const b of $('characterPresets').children)b.onclick=()=>{
 if(!current?.reference)return;
 const name=b.dataset.characterPreset;
 for(const g of current.entries)writeMorph(g,presetValues[name][g.key]??0);
 markPreset(name);status('サンプルの体型を変更しました。各部の値はさらに編集できます。');
};
function controlsForModel(data){
 const panel=$('characterMorphs');panel.replaceChildren();
 if(!data.entries.length){
   const p=document.createElement('p');p.textContent='このGLBには表示できる形状キーがありません。回転と拡大は使えます。';panel.append(p);
 }
 for(const g of data.entries){
  const label=document.createElement('label'),out=document.createElement('output'),slider=document.createElement('input'),row=document.createElement('div');
  const value=g.values[0].initial;
  row.className='morph';slider.type='range';slider.id='charMorph'+panel.children.length;
  slider.min=Math.min(-1,value);slider.max=Math.max(1,value);slider.step=.01;slider.dataset.morph=g.key;
  label.htmlFor=out.htmlFor=slider.id;label.textContent=g.label;
  slider.value=value;out.textContent=Math.round(value*100)+'%';
  row.append(label,out,slider);panel.append(row);
  g.input=slider;g.output=out;
  slider.oninput=()=>{writeMorph(g,Number(slider.value));markPreset('');};
 }
 const opts=[new Option('停止','')];
 for(const [i,a] of data.gltf.animations.entries())opts.push(new Option(a.name?.slice(0,64)||'動き '+(i+1),i));
 $('characterAnimation').replaceChildren(...opts);
 $('characterAnimation').disabled=opts.length<2;
 $('characterSave').disabled=false;$('characterWire').checked=false;
 const {vertices,triangles,skins,targets}=data.info;
 $('characterSummary').textContent=vertices.toLocaleString('ja-JP')+'頂点 ／ '+triangles.toLocaleString('ja-JP')+'三角面 ／ '+targets+'形状キー'+(skins?' ／ ボーンあり':'');
 $('characterTitle').textContent=data.title.slice(0,80);
 $('characterKind').textContent=data.reference?'FIELD SUIT / CC BY 4.0':'LOCAL GLB / 端末内';
}
async function showModel(buffer,title,{reference=false,request}={}){
 const info=inspectGLB(buffer);
 if(!info.vertices||!info.triangles)throw new Error('表示できる三角面がありません。');
 const gltf=await loader.parseAsync(buffer,'');
 if(request!==serial){dispose(gltf.scene);return;}
 gltf.scene.updateMatrixWorld(true);
 const box=new Box3().setFromObject(gltf.scene,true),span=box.getSize(new Vector3()),center=box.getCenter(new Vector3());
 const longest=Math.max(span.x,span.y,span.z);
 if(!Number.isFinite(longest)||longest<1e-7||box.isEmpty()){dispose(gltf.scene);throw new Error('モデルの大きさを確認できません。');}
 const k=Math.min(2.08/Math.max(span.y,longest*.72),1e7);
 const holder=new Group();holder.add(gltf.scene);holder.scale.setScalar(k);
 holder.position.set(-center.x*k,-box.min.y*k,-center.z*k);
 if(current){current.mixer?.stopAllAction();scene.remove(current.holder);dispose(current.holder);}
 const next={buffer,gltf,info,title,reference,holder,mixer:new AnimationMixer(gltf.scene)};
 next.entries=getMorphs(gltf);
 scene.add(holder);current=next;animating=false;controlsForModel(next);cameraView('oblique');
 status(reference?'服を着たサンプルです。体型スライダーと回転を試せます。':'GLBを開きました。');
}
async function openSample(){
 const request=++serial;status('サンプルを準備しています…');
 try{
  const response=await fetch('./field-suit.glb');
  if(!response.ok)throw new Error('サンプルを取得できません。');
  await showModel(await response.arrayBuffer(),'FIELD SUIT · 01',{reference:true,request});
 }catch(e){if(request===serial)status(e.message);}
}
$('characterSample').onclick=openSample;
$('characterOpenFile').onclick=()=>$('characterFile').click();
$('characterFile').onchange=async()=>{
 const f=$('characterFile').files[0];$('characterFile').value='';
 if(!f)return;
 const request=++serial;status('GLBを読み込み中…');
 try{
  if(f.size>48*1024*1024)throw new Error('48 MB以下のGLBを選んでください。');
  await showModel(await f.arrayBuffer(),f.name.replace(/\.glb$/i,''),{request});
 }catch(e){if(request===serial)status((e.message||'GLBを開けませんでした。')+(current?' 前のモデルを保っています。':''));}
};
$('characterWire').onchange=()=>{
 current?.holder.traverse(o=>{for(const m of [o.material??[]].flat())if(m)m.wireframe=$('characterWire').checked;});wake();
};
$('characterAnimation').onchange=()=>{
 if(!current)return;
 const n=$('characterAnimation').value;current.mixer.stopAllAction();
 animating=n!=='';if(animating)current.mixer.clipAction(current.gltf.animations[+n]).reset().play();
 wake();
};
$('characterReset').onclick=()=>{
 if(current){
   current.mixer.stopAllAction();animating=false;$('characterAnimation').value='';
   for(const g of current.entries){
    for(const v of g.values)v.mesh.morphTargetInfluences[v.index]=v.initial;
    g.input.value=g.values[0].initial;g.output.textContent=Math.round(g.values[0].initial*100)+'%';
   }
   $('characterWire').checked=false;$('characterWire').onchange();markPreset('base');status('読み込んだときの値に戻しました。');
 }
 cameraView('oblique');
};
for(const n of ['Front','Side','Back'])$('character'+n).onclick=()=>cameraView(n.toLowerCase());
$('characterSave').onclick=()=>{
 if(!current)return;
 try{
  const {buffer,info,entries,title}=current,nodeWeights=new Map();
  for(const g of entries)for(const v of g.values)if(v.node!==null)nodeWeights.set(v.node,[...v.mesh.morphTargetInfluences]);
  const out=writeGLBWeights(buffer,info.json,nodeWeights);
  inspectGLB(out);
  const link=document.createElement('a'),url=URL.createObjectURL(new Blob([out],{type:'model/gltf-binary'}));
  link.href=url;link.download=(title.replace(/[^\p{Letter}\p{Number}\-_. ]/gu,'').slice(0,52)||'Nozomi')+'-custom.glb';link.click();
  setTimeout(()=>URL.revokeObjectURL(url),30000);status('調整値を入れたGLBを書き出しました。');
 }catch(e){status(e.message||'書き出しに失敗しました。');}
};
async function loadEntry(){
 const job=new URLSearchParams(location.search).get('localJob');
 if(!job||!['127.0.0.1','localhost'].includes(location.hostname)||!(/^[A-Za-z0-9-]{8,80}$/).test(job)){openSample();return;}
 const link=document.querySelector('header .back');link.textContent='‹ PC Studio';link.setAttribute('aria-label','PC Studioに戻る');
 const request=++serial;status('PC StudioのGLBを読み込んでいます…');
 try{
  const r=await fetch('/api/jobs/'+encodeURIComponent(job)+'/download');
  if(!r.ok)throw new Error('PC StudioのGLBを取得できませんでした。保存済みなら「GLBを開く」から選べます。');
  await showModel(await r.arrayBuffer(),'PC Studio · '+job.slice(0,8),{request});
 }catch(e){if(request===serial)status(e.message);}
}
try{contextReady();resize();loadEntry();}
catch(e){status(e.message);$('characterSummary').textContent='3D描画を開始できません。';}

