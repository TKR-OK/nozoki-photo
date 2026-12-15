import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const html=readFileSync(new URL('../legacy.html',import.meta.url),'utf8');
const meshCode=html.slice(html.indexOf('const volumeThickness'),html.indexOf('function createVolumeRenderer'));
export const build=new Function(meshCode+'return buildVolumeMesh')();
export function data(fn,side=141){
 const depth=new Float32Array(side*side),mask=new Float32Array(depth.length);
 for(let y=0;y<side;y++)for(let x=0;x<side;x++){
  const u=2*(x+.5)/side-1,v=1-2*(y+.5)/side;
  const [m,z]=fn(u,v),p=y*side+x;mask[p]=m;depth[p]=z;
 }
 return {width:side,height:side,depth,mask};
}
export const sphere=(a=.78,b=.78,d=d=>d)=>data((x,y)=>{
 const r=(x/a)**2+(y/b)**2;return [r<=1?1:0,d(Math.sqrt(Math.max(0,1-r)),x,y)];
});
function ext(mesh,deg){
 const fi=deg*Math.PI/180,xs=[],ys=[],ds=[];
 for(let i=0;i<mesh.positions.length;i+=3){
  const [x,y,z]=mesh.positions.subarray(i,i+3);
  xs.push(Math.cos(fi)*x-Math.sin(fi)*z);ys.push(y);ds.push(Math.sin(fi)*x+Math.cos(fi)*z);
 }
 const span=a=>Math.max(...a)-Math.min(...a);
 return {width:span(xs),height:span(ys),side:span(ds)};
}
test('sphere rotates through ±45° and ±90° with a measurable hemispherical profile',()=>{
 const m=build(sphere());
 const v0=ext(m,0),v45=ext(m,45),v90=ext(m,90),vl=ext(m,-90);
 assert.ok(v0.width>1.9&&v0.width<2.05);
 assert.ok(v45.width/v0.width>.78&&v45.width/v0.width<.93);
 assert.ok(v90.width/v0.width>.44&&v90.width/v0.width<.55);
 assert.ok(Math.abs(v90.width-vl.width)<.0001&&Math.abs(v90.height-v0.height)<.0001);
 const p=m.positions, centerHeight=Math.max(...p.filter((_,i)=>i%3===2));
 assert.ok(centerHeight>.89&&centerHeight<1.1);
 const profile=[];
 for(let i=0;i<p.length;i+=3)if(Math.abs(p[i])<.02 && Math.abs(p[i+1]-.7)<.025)profile.push(p[i+2]);
 assert.ok(profile.some(z=>z>.61&&z<.84));
 assert.ok(m.confidence.some(c=>c===0)&&m.confidence.some(c=>c>.95));
});
test('ellipse width does not become side-plane, thickness is adjustable',()=>{
 const m=build(sphere(.53,.84));
 const v0=ext(m,0),v90=ext(m,90);
 assert.ok(v0.height/v0.width>1.48&&v90.width/v0.width>.44);
 const low=build({...sphere(.53,.84),thickness:.6}),hi=build({...sphere(.53,.84),thickness:1.4});
 assert.ok(ext(hi,90).width/ext(low,90).width>2);
 assert.equal(ext(hi,0).width,ext(low,0).width);
});
test('depth can create a real concavity while the rim stays closed in XY',()=>{
 const convex=build(sphere()),dent=build(sphere(.78,.78,(d,x,y)=>d*(1-.90*Math.exp(-(x*x+y*y)/.015))));
 function central(m){let max=-1;for(let i=0;i<m.positions.length;i+=3){
  if(Math.hypot(m.positions[i],m.positions[i+1])<.045)max=Math.max(max,m.positions[i+2]);}return max;}
 assert.ok(central(dent)<central(convex)*.74);
 assert.ok(ext(dent,90).width>central(dent)*1.22);
 assert.equal(ext(dent,0).width,ext(convex,0).width);
 assert.deepEqual(dent.indices,convex.indices);
});
export function silhouette(){
 const ell=(x,y,cx,cy,rx,ry)=>1-((x-cx)/rx)**2-((y-cy)/ry)**2;
 return data((x,y)=>{
  const torso=ell(x,y,0,.04,.30,.48);
  const head=ell(x,y,0,.66,.19,.25);
  const arms=Math.max(ell(x,y,-.33,.12,.12,.32),ell(x,y,.38,.03,.135,.35));
  const legs=Math.max(ell(x,y,-.14,-.53,.13,.45),ell(x,y,.15,-.53,.13,.45));
  const max=Math.max(torso,head,arms,legs);
  return [max>=0?1:0,.36+.55*Math.sqrt(Math.max(0,max))];
 });
}
test('person outline stays connected where touching, leaves actual gaps, and shares triangle edges',()=>{
 const m=build(silhouette()),p=m.positions,idx=m.indices;
 assert.ok(idx.length>5000&&p.length<176**2*3);
 const use=new Map(), at=(x,y)=>p.some((_,i)=>i%3===0&&Math.hypot(x-p[i],y-p[i+1])<.022);
 for(let i=0;i<idx.length;i+=3){
  const t=[idx[i],idx[i+1],idx[i+2]];
  assert.equal(new Set(t).size,3);
  for(let k=0;k<3;k++){const a=t[k],b=t[(k+1)%3],key=Math.min(a,b)*100000+Math.max(a,b);use.set(key,(use.get(key)||0)+1);}
 }
 assert.ok([...use.values()].every(n=>n===1||n===2));
 assert.ok(at(0,.1));assert.ok(!p.some((_,i)=>i%3===0&&Math.abs(p[i])<.006&&Math.abs(p[i+1]+.64)<.025),'gap between legs stays empty');
 assert.ok(ext(m,90).width>.23);
});
test('small or empty outline fails clearly, noisy maximum grid remains finite/indexed',()=>{
 const malformed=sphere();malformed.mask.fill(0);assert.throws(()=>build(malformed),/範囲が小さすぎ/);
 const dense=data((x,y)=>[((Math.round(x*90)+Math.round(y*90))&1)===0?1:0,NaN],176);
 const m=build(dense);
 assert.ok(m.positions.every(Number.isFinite));assert.ok(m.indices.every(i=>i<m.positions.length/3));
});
