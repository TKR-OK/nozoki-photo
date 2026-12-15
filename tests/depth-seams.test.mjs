import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const html=readFileSync(new URL('../legacy.html',import.meta.url),'utf8');
const part=(a,b)=>html.slice(html.indexOf(a),html.indexOf(b,html.indexOf(a)+a.length));
const {infer,repair,filter}=new Function(part('function depthFeather','const MOGE_RT=')+'return {infer:deriveMogeDepth,repair:repairDepthSeams,filter:depthDeband}')();
function sample(scene){
 const w=104,h=156,size=156,N=size**2,mask=new Float32Array(w*h),depth=new Float32Array(w*h);
 const points=new Float32Array(N*3),normal=new Float32Array(N*3),valid=new Float32Array(N).fill(.95);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const i=y*w+x;mask[i]=+(x>=8&&x<w-8&&y>=8&&y<h-8);depth[i]=.51+.08*y/h;
 }
 for(let y=0;y<size;y++)for(let x=0;x<size;x++){
  const i=y*size+x;
  const f=scene==='quantized'?Math.floor(y/7)*7:y;
  points[i*3+2]=1.75-f*.17/h;
  if(scene==='detail'){
   if(x>=63)points[i*3+2]-=.14;
   points[i*3+2]-=.080*Math.exp(-((x-28)**2+(y-78)**2)/15);
  }
  normal[i*3+2]=-1;
  if(scene==='confidence'&&y%13===5)valid[i]=.49;
  if(scene==='rim'&&(x===8||x===95))valid[i]=.49;
 }
 const o=infer({width:w,height:h,depth,mask},{points,normal,valid},{x:0,y:0,W:w,H:h,side:h},size);
 return {...o,base:depth,mask,w,h};
}
function worstNeighbor({depth:a,w,h}){
 let max=0;
 for(let y=12;y<h-12;y++)for(let x=9;x<w-8;x++){
  const i=y*w+x;max=Math.max(max,Math.abs(a[i]-a[i-1]),Math.abs(a[i]-a[i-w]));
 }
 return max;
}
test('low-confidence bands and rim lines no longer appear on a smooth region',()=>{
 const smooth=sample('control'),band=sample('confidence'),rim=sample('rim');
 assert.ok(band.coverage<.96&&rim.coverage<.99);
 assert.ok(worstNeighbor(band)<.009&&worstNeighbor(rim)<.009);
 assert.ok(Math.abs(worstNeighbor(smooth)-worstNeighbor(band))<.004);
 for(const m of [band,rim])for(let i=0;i<m.depth.length;i++)if(m.mask[i]===0)assert.equal(m.depth[i],m.base[i]);
});
test('stair-step softens, a real silhouette-depth boundary and a rounded nose survive',()=>{
 const staircase=sample('quantized');assert.ok(worstNeighbor(staircase)<.024);
 const m=sample('detail'),at=(x,y)=>m.depth[y*m.w+x];
 assert.ok(at(63,78)-at(62,78)>.30,'preserve strong real discontinuity');
 const dx=at(28,78)-(at(23,78)+at(33,78))/2;
 assert.ok(dx>.09,'retain shallow facial relief at several mesh cells');
});
test('large blind stripe keeps prior in the centre and transitions continuously at both ends',()=>{
 const w=40,h=22,n=w*h,mask=new Float32Array(n).fill(1);
 const base=new Float32Array(n).fill(.2),field=new Float32Array(n).fill(.65),q=new Float32Array(n).fill(1);
 for(let y=0;y<h;y++)for(let x=14;x<=25;x++){field[y*w+x]=NaN;q[y*w+x]=0;}
 const r=repair(field,q,mask,base,w,h),a=r.field.subarray(10*w,11*w);
 assert.equal(a[20],base[20]);assert.ok(a[8]>.55);
 assert.ok(a[10]>a[11]&&a[11]>a[12]&&a[12]>a[13]&&a[13]>a[14]);
 assert.ok(Math.max(...a.slice(1).map((v,i)=>Math.abs(v-a[i])))<.18);
});
test('8-bit export remains unchanged; view can sample a small continuous float tensor',()=>{
 const {capture,sample}=new Function(part('function lookupDepthPlane','function depthOutputToCanvas')+'return {capture:retainDepthPrecision,sample:lookupDepthPlane}')();
 const w=64,h=56,d=new Float32Array(w*h);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++)d[y*w+x]=(x*.0001)+10*(y===0);
 const copy=Float32Array.from(d),precise=capture({dims:[h,w],data:d});
 assert.deepEqual(d,copy);
 const a=sample(precise,.35,.5),b=sample(precise,.36,.5);
 assert.ok(b>a&&b-a<1/255);
 assert.equal(capture({dims:[2,2],data:[1,1,NaN,1]}),null);
 assert.match(html,/toBlob\(blob => rememberDepth\(key,blob\),'image\/png'\)/);
});
