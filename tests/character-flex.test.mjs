import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const html=readFileSync(new URL('../legacy.html',import.meta.url),'utf8');
function span(a,b){const i=html.indexOf(a),j=html.indexOf(b,i+a.length);assert.ok(i>=0&&j>i);return html.slice(i,j);}
const soft=span('const FLEX_SIZE=','async function restoreFlex');
const calc=span('function volumeSpringStep','function createVolumeRenderer');
const {step,stroke,field}=new Function(calc+soft+'return {step:volumeSpringStep,stroke:flexBrushStroke,field:volumeSoftCoefficients}')();
test('same continuous mesh: per-vertex rigid and soft, strength and height alter the response',()=>{
 const mesh={positions:[0,0,.2,0,0,.8,0,0,.8,0,0,.8],uvs:[.3,.5,.5,.5,78.5/112,56.5/112,78.5/112,56.5/112],bounds:{extentZ:.8}};
 const a=new Int8Array(112**2),blank=field(mesh,a);
 assert.ok(blank[1]>blank[0]);
 stroke(a,112,56,56,56,56,5,127,.45);const weak=field(mesh,a);
 stroke(a,112,56,56,56,56,5,127,1);const strong=field(mesh,a);
 assert.ok(strong[1]>weak[1]&&weak[1]>blank[1]);
 stroke(a,112,78,56,78,56,6,-127,1);const hard=field(mesh,a);
 assert.ok(hard[2]<.035&&hard[2]===hard[3]);
 assert.equal(hard[0],blank[0]);
 const anchors=field(mesh,new Int8Array(112**2),{j:{head:[.5,.5]}});
 assert.ok(anchors[1]<blank[1]*.4);
});
test('bounded critically damped spring: 30/60/120Hz, quicker hard response, return to rest',()=>{
 const advance=(hz,rate,goal,seconds,x=0,v=0)=>{
  for(let n=0;n<Math.round(rate*seconds);n++)[x,v]=step(x,v,goal,1/rate,hz);
  return [x,v];
 };
 assert.ok(advance(4.8,60,.03,.13)[0]>advance(2.05,60,.03,.13)[0]);
 const values=[30,60,120].map(rate=>advance(2.05,rate,.03,.4));
 assert.ok(values.every(([x,v])=>x<=.03&&v>=0));
 assert.ok(values.every(([x,v])=>Math.abs(x-values[0][0])<1e-8&&Math.abs(v-values[0][1])<1e-8));
 const [x,v]=advance(2.05,60,0,1.4,...values[0]);
 assert.ok(Math.abs(x)<1e-6&&Math.abs(v)<1e-5);
 assert.match(html,/mix\(uFlexQuick,uFlexMotion,aFlex\)\*aFlex/);
});
test('legacy independent faces cannot draw; continuous warp and saved bones remain',()=>{
 assert.match(html,/const SEGMENTED_PUPPET_ENABLED = false;/);
 assert.match(html,/const CHARACTER_TOOLS_ENABLED = true;/);
 assert.match(html,/const pieces=SEGMENTED_PUPPET_ENABLED && warpOn/);
 assert.match(span('function updateWarp()', 'const gesture ='),/if\(SEGMENTED_PUPPET_ENABLED && lay/);
 assert.match(span('async function loadMotion','function paintTarget'),/loadPhotoEyes\(key\)/);
 assert.doesNotMatch(span('function loadPhotoEyes','function savePhotoEyes'),/detectPhotoEyes\(scene/);
 assert.match(html,/workSlots=.*'softness:'/);
});
test('existing random blink and mouth transitions remain in actual viewer functions',()=>{
 const S={blinkRate:1,blinkGain:1,gestures:true,mouthMotion:true};
 const eye={texture:{},mouthTex:{},blinkTime:-1,blinkWait:.1,blink:0,mouthOpen:0,mouthTime:0,mouthAt:.3};
 const state=span('function advanceBlink','function stepGestures');
 const mouth=span('function stepPhotoBlink','function rebuildMouth');
 const f=new Function('S','photoEyeScene','rigEdit','smoothstep',state+mouth+'return stepPhotoBlink;')(S,eye,false,(a,b,t)=>Math.min(1,Math.max(0,(t-a)/(b-a))));
 let blink=0,lip=0;
 for(let i=0;i<180;i++){f(1/60);blink=Math.max(blink,eye.blink);lip=Math.max(lip,eye.mouthOpen);}
 assert.ok(blink>.9&&lip>.6);
 assert.ok(eye.mouthAt>4&&eye.mouthAt<11);
});
test('AI-directed material does not borrow color across a depth or normal discontinuity',()=>{
 const shade=new Function(span('function depthFeather','function sampleMogePatch')+span('function volumeGeometryColors','function createGeometryMaterial')+'return volumeGeometryColors')();
 const w=120,h=48,n=w*h,input=new Uint8ClampedArray(n*4),base=new Uint8ClampedArray(n*4);
 const mask=new Float32Array(n).fill(1),depth=new Float32Array(n),confidence=new Float32Array(n).fill(1),normals=new Float32Array(n*3);
 for(let i=0;i<n;i++){
  const l=i%w<60;input.set(l?[225,31,18,255]:[18,31,224,255],i*4);base.set([125,31,125,255],i*4);
  depth[i]=l?.5:.8;normals.set(l?[0,0,1]:[1,0,0],i*3);
 }
 const out=shade(input,base,w,h,mask,depth,normals,confidence);
 const l=(24*w+59)*4,r=l+4;
 assert.ok(out[l]>180&&out[l+2]<65&&out[r]<65&&out[r+2]>180);
 assert.deepEqual(shade(input,base,w,h,mask,depth,normals,new Float32Array(n)),base);
});
