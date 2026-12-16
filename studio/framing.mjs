// Framing refers to visible evidence, not the proportions of the canvas.
// Points are in working-grid pixel coordinates, as returned by pose().
const qual=p=>Math.min(p?.visibility??0,p?.presence??p?.visibility??0);
function visible(p,w,h,mask,min){
 if(qual(p)<min||!Number.isFinite(p?.x)||!Number.isFinite(p?.y))return false;
 const x=Math.round(p.x),y=Math.round(p.y);
 return x>=0&&y>=0&&x<w&&y<h&&(!mask||mask[y*w+x]>=128);
}
function bounds(w,h,mask){
 const rows=new Uint32Array(h),cols=new Uint32Array(w);
 let total=0;
 for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(mask[y*w+x]>=128){rows[y]++;cols[x]++;total++;}
 if(total<w*h*.025||total>w*h*.97)return null;
 const trim=(values,tail)=>{
   let a=0,b=values.length-1,s=0;
   while(a<b&&s+values[a]<tail)s+=values[a++];
   s=0;while(b>a&&s+values[b]<tail)s+=values[b--];
   return [a,b];
 };
 return {x:trim(cols,total*.02),y:trim(rows,total*.012),rows};
}
export function detectFraming({w,h,mask,points}){
 if(!Number.isInteger(w)||!Number.isInteger(h)||w<1||h<1)return 'full';
 const m=mask?.length===w*h?mask:null,b=m&&bounds(w,h,m);
 const at=(i,min=.48)=>{const p=points?.[i];return visible(p,w,h,m,min)?p:null;};
 const shoulders=[at(11),at(12)].filter(Boolean),hips=[at(23),at(24)].filter(Boolean);
 const avg=ps=>ps.reduce((s,p)=>s+p.y,0)/ps.length;
 const sy=avg(shoulders),hy=avg(hips),torso=hy-sy;
 const width=b?b.x[1]-b.x[0]+1:0,height=b?b.y[1]-b.y[0]+1:0;
 const edge=b&&b.rows.subarray(Math.max(0,h-3)).some(n=>n>=Math.max(3,width*.20));
 // Cropped bodies can still produce very confident collapsed hips and feet.
 // A shoulder line immediately above a clipped edge cannot contain legs.
 const shoulderSpan=shoulders.length===2?Math.hypot(shoulders[0].x-shoulders[1].x,shoulders[0].y-shoulders[1].y):0;
 if(b&&edge&&shoulderSpan>6&&b.y[1]-sy<shoulderSpan*.55&&!(torso>shoulderSpan*.38))return 'upper';
 // One credible track ending below the hip is enough, including side views.
 for(const side of [0,1]){
   const knee=at(25+side),ankle=at(27+side),foot=at(31+side);
   const low=Number.isFinite(torso)&&torso>5?hy+torso*.68:sy+h*.22;
   if(ankle&&(knee||foot)&&ankle.y>=low)return 'full';
   if(ankle&&knee&&foot&&!shoulders.length)return 'full';
 }
 if(b&&torso>5){
   const below=(b.y[1]-hy)/torso;
   // A hip or mid-thigh crop is not enough evidence to infer a whole figure.
   if(below<.86&&(edge||below<.40))return 'upper';
   if(below>1.32)return 'full';
 }
 if(b&&shoulders.length&&!hips.length&&!at(25)&&!at(26)){
   if(height/width<1.6&&edge)return 'upper';
   if(at(0)&&b.y[1]-sy<width*.82&&height/width<1.45)return 'upper';
 }
 // Without valid landmarks, require a wide foreground cut at the bottom.
 // In particular, a thin full-body silhouette inside a wide image stays full.
 if(b&&edge&&height/width<1.27&&!at(25)&&!at(26))return 'upper';
 return 'full';
}
