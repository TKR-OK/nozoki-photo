import test from 'node:test';
import assert from 'node:assert/strict';
import {detectFraming} from '../studio/framing.mjs';
const w=180,h=120;
const rect=(l,r,t,b)=>Uint8Array.from({length:w*h},(_,i)=>i%w>=l&&i%w<=r&&i/w>=t&&Math.floor(i/w)<=b?255:0);
function pts(entries){
 const p=[]; for(const [i,x,y,visibility=1] of entries)p[i]={x,y,visibility,presence:visibility};
 return p;
}
test('wide-canvas thin full-body stays full without joints',()=>{
 assert.equal(detectFraming({w,h,mask:rect(65,100,6,114)}),'full');
});
test('wide bottom-cut silhouette with no pose is upper',()=>{
 assert.equal(detectFraming({w,h,mask:rect(18,159,7,119)}),'upper');
});
test('hip crop uses torso ratio, does not trust projected feet outside outline',()=>{
 const points=pts([[11,64,30],[12,103,33],[23,75,79],[24,95,79],[25,75,119],[27,75,130],[31,78,134]]);
 assert.equal(detectFraming({w,h,points,mask:rect(43,126,8,119)}),'upper');
});
test('credible ankle link beats ambiguous crop for full body',()=>{
 const points=pts([[11,64,30],[12,103,33],[23,75,63],[24,95,64],[25,70,85],[27,65,113]]);
 assert.equal(detectFraming({w,h,points,mask:rect(27,154,4,119)}),'full');
});
test('high-confidence landmarks collapsed at clipped shoulder line cannot invent legs',()=>{
 const points=pts([[0,82,80],[11,66,108],[12,110,109],[23,89,115],[24,93,114],[25,90,113],[27,90,109],[31,91,112]]);
 assert.equal(detectFraming({w,h,points,mask:rect(40,135,68,119)}),'upper');
});
