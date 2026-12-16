// Local-only GLB validation before any third-party loader sees user bytes.
// The supported subset uses a single embedded BIN buffer and PNG/JPEG textures.
export const GLB_LIMITS=Object.freeze({
 bytes:48*1024*1024,json:4*1024*1024,vertices:250000,triangles:400000,
 primitives:512,nodes:768,accessors:4096,textures:32,texels:24*1024*1024,
 dimension:4096,targets:64,morphVertices:3500000,joints:128,skins:20
});
const ok=(condition,message)=>{if(!condition)throw new Error(message);};
const int=(x,hi,lo=0)=>Number.isSafeInteger(x)&&x>=lo&&x<=hi;
const extensions=new Set(['KHR_materials_unlit','KHR_texture_transform','KHR_mesh_quantization',
 'KHR_materials_emissive_strength','KHR_materials_clearcoat','KHR_materials_specular',
 'KHR_materials_ior','KHR_materials_transmission','KHR_materials_volume','KHR_materials_sheen',
 'KHR_materials_iridescence','KHR_materials_anisotropy','KHR_materials_dispersion']);
const dangerous=new Set(['KHR_draco_mesh_compression','EXT_meshopt_compression','KHR_texture_basisu',
 'EXT_texture_webp','EXT_texture_avif','EXT_mesh_gpu_instancing']);
const components={5120:1,5121:1,5122:2,5123:2,5125:4,5126:4};
const arities={SCALAR:1,VEC2:2,VEC3:3,VEC4:4,MAT4:16};

function textureSize(bytes,mime){
 const d=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 if(mime==='image/png'&&bytes.length>=33&&d.getUint32(0)===0x89504e47&&
    d.getUint32(4)===0x0d0a1a0a&&d.getUint32(8)===13&&d.getUint32(12)===0x49484452)
   return [d.getUint32(16),d.getUint32(20)];
 if(mime==='image/jpeg'&&bytes.length>=4&&d.getUint16(0)===0xffd8){
   for(let p=2;p+3<bytes.length;){
     if(bytes[p++]!==255)break;
     while(p<bytes.length&&bytes[p]===255)p++;
     const k=bytes[p++];if(!int(p,bytes.length-2)||k===0xda||k===0xd9)break;
     const size=d.getUint16(p);
     if(size<2||p+size>bytes.length)break;
     if([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(k)&&size>=8)
       return [d.getUint16(p+5),d.getUint16(p+3)];
     p+=size;
   }
 }
 throw new Error('対応する埋め込みPNG/JPEG画像ではありません。');
}

export function inspectGLB(arrayBuffer){
 const L=GLB_LIMITS;
 ok(arrayBuffer instanceof ArrayBuffer&&int(arrayBuffer.byteLength,L.bytes,20),'GLBが大きすぎるか、読み込めません。');
 const d=new DataView(arrayBuffer), bytes=arrayBuffer.byteLength;
 ok(d.getUint32(0,true)===0x46546c67&&d.getUint32(4,true)===2&&d.getUint32(8,true)===bytes,'GLB 2.0形式ではありません。');
 let json,binAt=0,binN=0;
 for(let p=12;p<bytes;){
   ok(p+8<=bytes,'GLBチャンクヘッダーが途中で切れています。');
   const len=d.getUint32(p,true),tag=d.getUint32(p+4,true);p+=8;
   ok(len%4===0&&p+len<=bytes,'GLBチャンク長が不正です。');
   if(p===20){
     ok(tag===0x4e4f534a&&len<=L.json,'GLBのJSONチャンクが不正か、大きすぎます。');
     try{json=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(new Uint8Array(arrayBuffer,p,len)));}
     catch{throw new Error('GLBのJSONが破損しています。');}
   } else if(tag===0x004e4942&&!binAt){binAt=p;binN=len;}
   else throw new Error('未対応のGLB追加チャンクです。');
   p+=len;
 }
 ok(json?.asset?.version==='2.0','glTF 2.0のデータが必要です。');
 let visited=0;
 function scan(value,level){
   if(value===null||typeof value!=='object')return;
   ok(level<=36&&++visited<=75000,'GLBの構造が複雑すぎます。');
   for(const [key,v] of Object.entries(value)){
     ok(key!=='uri','ファイル外参照やdata URIは使えません。埋め込みBINのGLBに書き出してください。');
     ok(key!=='__proto__'&&key!=='prototype'&&key!=='constructor','GLBに不正な属性名があります。');
     if(key==='extensions'&&v&&typeof v==='object')
       for(const e of Object.keys(v))ok(!dangerous.has(e),'圧縮またはGPUインスタンス化されたGLBには未対応です。');
     scan(v,level+1);
   }
 }
 scan(json,0);
 const arr=(obj,key,cap)=>{const a=obj[key]??[];ok(Array.isArray(a)&&a.length<=cap,'glTFの項目数が不正か、多すぎます。');return a;};
 for(const e of arr(json,'extensionsUsed',100))ok(!dangerous.has(e),'圧縮されたGLBには未対応です。');
 for(const e of arr(json,'extensionsRequired',100))ok(extensions.has(e),'GLBに未対応の必須拡張があります。');
 const buffers=arr(json,'buffers',1), views=arr(json,'bufferViews',L.accessors),
   accessors=arr(json,'accessors',L.accessors), images=arr(json,'images',L.textures);
 ok(binAt&&buffers.length===1&&int(buffers[0]?.byteLength,binN,1)&&binN-buffers[0].byteLength<=3,'埋め込みBINがありません。');
 const bufferN=buffers[0].byteLength;
 for(const v of views){
   ok(v?.buffer===0&&int(v.byteOffset??0,bufferN)&&int(v.byteLength,bufferN,1)&&
      (v.byteOffset??0)+v.byteLength<=bufferN&&
      (v.byteStride==null||(int(v.byteStride,252,4)&&v.byteStride%4===0)),'GLBのバッファ範囲が不正です。');
 }
 for(const a of accessors){
   const c=components[a?.componentType],v=views[a?.bufferView],k=arities[a?.type];
   ok(c&&k&&v&&a.sparse==null&&int(a.count,L.triangles*3,1)&&int(a.byteOffset??0,v.byteLength),
     'glTFのアクセサ形式（疎行列など）は未対応、または不正です。');
   const stride=v.byteStride??c*k,base=a.byteOffset??0;
   ok(stride>=c*k&&stride%c===0&&(base+(v.byteOffset??0))%c===0&&
      base+(a.count-1)*stride+c*k<=v.byteLength,'GLBのアクセサ範囲が不正です。');
 }
 let texels=0;
 for(const image of images){
   const v=views[image?.bufferView];
   ok(v,'画像がGLBのBINに埋め込まれていません。');
   const [w,h]=textureSize(new Uint8Array(arrayBuffer,binAt+(v.byteOffset??0),v.byteLength),image.mimeType);
   ok(int(w,L.dimension,1)&&int(h,L.dimension,1)&&(texels+=w*h)<=L.texels,'埋め込み画像の解像度が高すぎます。');
 }
 const meshes=arr(json,'meshes',L.nodes),nodes=arr(json,'nodes',L.nodes),scenes=arr(json,'scenes',32);
 let triangles=0,vertices=0,targets=0,primitives=0,morphVertices=0;
 const totals=[];
 let sourceVertices=0,sourceTriangles=0,sourceMorph=0;
 const seenIndices=new Map();
 for(const mesh of meshes){
   let vs=0,ts=0,mt=0;
   for(const p of arr(mesh,'primitives',L.primitives)){
     ok(++primitives<=L.primitives&&(p.mode==null||p.mode===4),'三角形以外、またはメッシュが多すぎます。');
     const pos=accessors[p.attributes?.POSITION],ix=accessors[p.indices];
     ok(pos?.type==='VEC3','メッシュに有効な座標がありません。');
     for(const i of Object.values(p.attributes))ok(accessors[i]?.count===pos.count,'頂点属性の個数が一致しません。');
     const ni=ix?.count??pos.count;
     ok(ni%3===0,'三角形インデックスの個数が不正です。');
     vs+=pos.count;ts+=ni/3;sourceVertices+=pos.count;sourceTriangles+=ni/3;
     ok(sourceVertices<=L.vertices&&sourceTriangles<=L.triangles,'モデルに含まれる頂点や面が多すぎます。');
     if(p.indices!=null){
       ok(ix?.type==='SCALAR'&&[5121,5123,5125].includes(ix.componentType)&&!ix.normalized,'インデックスの形式が不正です。');
       const v=views[ix.bufferView], c=components[ix.componentType], o=binAt+(v.byteOffset??0)+(ix.byteOffset??0);
       let max=seenIndices.get(p.indices);
       if(max===undefined){
         max=0;
         for(let j=0;j<ix.count;j++){
           const a=o+j*(v.byteStride??c);
           max=Math.max(max,c===1?d.getUint8(a):c===2?d.getUint16(a,true):d.getUint32(a,true));
         }
         seenIndices.set(p.indices,max);
       }
       ok(max<pos.count,'頂点の範囲外を指すインデックスがあります。');
     }
     const slots=arr(p,'targets',L.targets); targets=Math.max(targets,slots.length);mt+=slots.length*pos.count;
     sourceMorph+=slots.length*pos.count;
     ok(sourceMorph<=L.morphVertices,'モーフの頂点数が多すぎます。');
     for(const slot of slots)for(const i of Object.values(slot))
       ok(accessors[i]?.count===pos.count&&accessors[i]?.type==='VEC3','モーフ頂点の形式が不正です。');
   }
   totals.push([vs,ts,mt]);
 }
 let samples=0;
 for(const animation of arr(json,'animations',24)){
   const samplers=arr(animation,'samplers',192);
   for(const s of samplers) {
     const input=accessors[s?.input],output=accessors[s?.output];
     ok(input?.type==='SCALAR'&&input.componentType===5126&&output&&
        (samples+=input.count+output.count*arities[output.type])<=750000,'アニメーションが不正か、大きすぎます。');
   }
   for(const c of arr(animation,'channels',192)){
     ok(int(c?.sampler,samplers.length-1)&&int(c?.target?.node,nodes.length-1)&&
       ['translation','rotation','scale','weights'].includes(c.target.path),'アニメーション先の参照が不正です。');
   }
 }
 const skins=arr(json,'skins',L.skins);
 for(const s of skins){
   const js=arr(s,'joints',L.joints);
   ok(js.length>0&&js.every(i=>int(i,nodes.length-1))&&
     (s.inverseBindMatrices==null||(accessors[s.inverseBindMatrices]?.count===js.length&&accessors[s.inverseBindMatrices]?.type==='MAT4')),'骨格の参照が不正です。');
 }
 for(const t of arr(json,'textures',L.textures))ok(int(t?.source,images.length-1),'テクスチャの参照が不正です。');
 const parents=new Int32Array(nodes.length).fill(-1);
 for(let i=0;i<nodes.length;i++){
   const node=nodes[i];
   for(const c of arr(node,'children',L.nodes)){
     ok(int(c,nodes.length-1)&&parents[c]===-1,'骨格に無効または重複した子ノードがあります。');parents[c]=i;
   }
   if(node.mesh!=null){
     const item=totals[node.mesh];ok(item,'メッシュの参照が不正です。');
     vertices+=item[0];triangles+=item[1];morphVertices+=item[2];
   }
   ok(node.skin==null||int(node.skin,skins.length-1),'骨格の参照が不正です。');
 }
 for(let i=0;i<nodes.length;i++){
   let n=i;
   for(let hops=0;n>=0;hops++,n=parents[n])ok(hops<Math.min(nodes.length,100),'骨格が循環しているか、深すぎます。');
 }
 for(const sc of scenes)for(const i of arr(sc,'nodes',L.nodes))
   ok(int(i,nodes.length-1)&&parents[i]===-1,'シーンの参照が不正です。');
 ok(vertices>0&&triangles>0&&vertices<=L.vertices&&triangles<=L.triangles&&morphVertices<=L.morphVertices,
   'モデルのメッシュが空か、端末の処理上限を超えています。');
 return {json,vertices,triangles,targets,skins:skins.length,nodes:nodes.length,textures:images.length,primitives,morphVertices};
}
