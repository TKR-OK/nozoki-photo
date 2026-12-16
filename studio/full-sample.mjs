// REN / Alpine field survey. Original vector art, procedural and entirely local.
const W=760,H=1160;
// MediaPipe landmark order. Hand-set artwork coordinates, not model output.
const anchors=[
 [385,152],[403,130],[410,130],[421,131],[356,131],[364,130],[371,130],[441,153],[335,153],[404,177],[372,177],
 [479,274],[282,278],[539,399],[216,411],[588,480],[167,494],[607,511],[147,525],[605,512],[153,531],[587,509],[171,517],
 [441,525],[333,529],[470,748],[311,751],[498,952],[261,955],[496,999],[242,997],[552,1017],[188,1019],
];
export function demoPoints(w,h) {
 return anchors.map(([x,y])=>({x:x/W*(w-1),y:y/H*(h-1),z:0,visibility:1,presence:1}));
}
const ink='#24243e';
const layers=[
 // Back hair, split coat tails and scarf extension behind the body.
 [1,'M327 130 Q320 65 375 57 Q428 37 461 93 Q478 125 456 196 Q457 237 478 268 Q431 264 406 227 Q382 251 351 241 L318 247 Q333 219 323 188Z','#6e4d68','#3a304c'],
 [4,'M291 291 Q250 333 260 446 L230 675 Q274 697 318 652 L371 488 L431 488 Q483 595 518 646 Q555 659 583 630 Q539 538 523 444 L504 326Z','#615679','#332d50'],
 [5,'M443 231 Q515 255 528 302 Q558 333 614 349 Q632 362 636 386 Q573 397 518 358 Q492 336 463 333Z','#ffb379','#ad4160'],
 // Legs and boots.
 [4,'M318 473 Q372 449 452 478 Q480 526 478 568 Q471 632 496 736 L529 934 Q498 970 461 948 L435 825 L407 716 L382 600 L353 712 L336 826 L296 952 Q255 978 232 936 L264 788 Q271 702 280 635 Q277 556 318 473Z','#8896aa','#3f425f'],
 [4,'M371 536Q379 604 341 712L312 809L277 938Q299 948 303 928L336 826L356 714L387 599Z','#5f6b88','#4a5371',false],
 [4,'M419 546Q442 655 472 773L499 937L520 933L493 751L459 562Z','#565c7e','#4d4f6f',false],
 [5,'M238 922Q265 937 297 926L286 989Q277 1016 248 1030L195 1041Q179 1040 174 1021L201 990L228 974Z','#55455d','#2b273f'],
 [5,'M466 927Q493 937 522 923L529 972Q545 987 568 998L576 1026Q537 1041 495 1033Q475 1030 466 1014Z','#61526c','#26243c'],
 // Arms, cuffed sleeves, hands.
 [4,'M285 243Q260 235 233 279Q202 322 186 380L153 468Q161 494 189 497Q230 462 247 419L292 358L327 275Z','#b1d7ce','#427279'],
 [4,'M473 236Q511 245 531 298L560 363L607 460Q608 478 580 490Q550 478 530 445L497 383L454 311Z','#b1d7ce','#427279'],
 [2,'M151 472Q171 470 187 484L182 519Q179 531 171 523L161 540Q153 545 145 537Q134 531 137 516L139 496Z','#ffd2a8','#ba6a6c'],
 [2,'M583 474Q595 466 609 471L622 502Q627 527 615 529Q613 534 605 529L593 516Q587 531 579 526Q573 519 579 499Z','#ffd2a8','#bb696b'],
 // Turtleneck and open lapels.
 [4,'M342 230 Q390 219 431 236 L479 278 L476 453 Q454 512 391 520 Q334 517 301 480 L287 281Z','#f6dda7','#af877b'],
 [2,'M355 172L355 232Q365 261 407 251L422 222L419 168Z','#ffd2a1','#b6676d'],
 [4,'M301 240Q326 231 351 228L375 303L347 385L348 507Q311 539 274 518L271 413L278 334L246 306Z','#d9ebcf','#5b8d87'],
 [4,'M424 227Q462 230 487 251L508 302L484 354L494 522Q459 537 417 507L423 401L404 310Z','#d0e9d0','#50817f'],
 [4,'M315 239L289 303L328 346L314 371L348 400 L367 303L350 229Z','#fff0c8','#91aa91'],
 [4,'M429 234L458 276L447 326L460 352L424 398L405 308Z','#f6efc6','#87a598'],
 [5,'M344 212Q354 216 373 220Q401 219 418 209L431 235Q433 245 423 254Q395 282 355 266L331 239Z','#ffac74','#b64c62'],
 [5,'M396 250Q444 242 457 269L475 334L455 381L425 365L420 306L387 271Z','#ffc482','#b84b66'],
 [5,'M285 384 L325 382 L322 419 L288 431Z','#579494','#34636f'],
 // Front face and hair.
 [2,'M342 94Q371 75 417 90Q443 102 448 129L447 169Q438 208 391 223Q357 225 338 194Q328 178 330 144Z','#ffe2b8','#bd7075'],
 [2,'M335 137Q314 130 319 156Q323 176 338 172ZM443 137Q459 134 456 153Q456 167 441 170Z','#ffd2a0','#b76a6d'],
 [1,'M320 133Q314 104 328 85Q339 59 371 48Q404 34 428 58Q463 65 470 111Q467 141 451 159Q441 135 425 119Q399 107 396 88Q378 125 344 130L338 163Q328 165 320 133Z','#7c5673','#38304f'],
 [1,'M341 99Q352 73 386 64Q373 86 348 102Z M402 61Q434 65 448 98Q428 79 408 74Z','#b97f8b','#87667d',false],
];
export function fullSample(){
 const c=document.createElement('canvas');c.width=W;c.height=H;
 const g=c.getContext('2d');
 for(const [id,d,light,dark,outline=true] of layers){
  const p=new Path2D(d), color=g.createLinearGradient(175,108,610,980);
  color.addColorStop(0,light);color.addColorStop(.60,light);color.addColorStop(1,dark);
  // Tighter gradients on small elements to retain local facial volume.
  const v=(id===1||id===2)&&d.startsWith('M3')?g.createLinearGradient(334,76,450,233):null;
  if(v){v.addColorStop(0,light);v.addColorStop(.53,light);v.addColorStop(1,dark);}
  g.fillStyle=v||color;g.fill(p);
  if(outline){g.lineWidth=4;g.strokeStyle=ink;g.lineJoin='round';g.stroke(p);}
 }
 const stroke=(d,color,width=3)=>{g.lineWidth=width;g.strokeStyle=color;g.lineCap='round';g.stroke(new Path2D(d));};
 const fill=(d,color)=>{g.fillStyle=color;g.fill(new Path2D(d));};
 const oval=(x,y,rx,ry,color)=>{g.beginPath();g.ellipse(x,y,rx,ry,0,0,Math.PI*2);g.fillStyle=color;g.fill();};
 stroke('M352 147q11-4 21 0m27-1q14-6 25 0','#624255',4);
 fill('M352 157q12-8 24 0q-12 10-24 0m48-1q13-10 26 0q-13 10-26 0','#ffedd2');
 oval(366,157,5,5,'#324e59');oval(414,156,5,5,'#324e59');
 oval(355,176,10,4,'rgba(183,65,97,.23)');oval(423,175,11,4,'rgba(183,65,97,.23)');
 stroke('M386 162q-1 10-5 12q3 4 8 2m-11 15q10 4 20-2','#a35466',3);
 stroke('M343 69q25-19 49-14m-43 62q24-6 37-23','#c28393',2);
 stroke('M348 239q44 23 77-4m-20 29q39 8 44 42m-27-37q25 22 23 49m-10 1 8 42','#d37165',3);
 stroke('M451 364l9 5m-13-4 6 6m8-10 7 4','#f5cea3',2);
 stroke('M257 312q-21 48-26 89m-16-29q11-19 25-28m272-37 31 69m6 3 14 39m-403 45 24 8m398-8 23-9','#799d98',3);
 stroke('M291 395l25-4m-30 72 33-15m123 7 30 13m-20-44 17-3m-150 84q-18 92-19 137m138-133q14 31 12 76','#68788d',3);
 stroke('M293 705q18 18 37 12m118 10q20 12 39-5m-204 13 28 8m146 8 31-9m-211 97-15 72m236-103 11 77','#58667e',3);
 stroke('M233 956l34 8m-45 4 35 8m231-20 28-7m-26 18 30-8','#c19486',3);
 stroke('M182 1024q31 2 72-14m229 4q50 14 86 3','#aa8e93',3);
 stroke('M152 511l1 14m9-16-2 17m436-31 7 19m-14-15 7 15','#b4686d',2);
 g.font='700 10px monospace';g.fillStyle='#f5edcc';g.fillText('REN · 04',286,414);
 return c;
}
// Same paths and stacking order as the artwork, not image inference.
export function demoLabels(w,h,mask){
 const c=document.createElement('canvas');c.width=w;c.height=h;
 const g=c.getContext('2d');g.setTransform(w/W,0,0,h/H,0,0);
 const colors=['#000000','#ff0000','#00ff00','#0000ff','#ffff00','#ff00ff'];
 for(const [id,d] of layers){g.fillStyle=colors[id===2&&d.startsWith('M3')&&!d.startsWith('M355')?3:id];g.fill(new Path2D(d));}
 const pixels=g.getImageData(0,0,w,h).data, labels=new Uint8Array(w*h), partConfidence=new Float32Array(w*h);
 for(let i=0;i<labels.length;i++)if(mask[i]>=128&&pixels[4*i+3]>180){
  const r=pixels[4*i]>192,a=pixels[4*i+1]>192,b=pixels[4*i+2]>192;
  labels[i]=r?(a?4:b?5:1):a?2:b?3:0;partConfidence[i]=labels[i]?1:0;
 }
 return {labels,partConfidence};
}

// Artist's guide for the demo: local relief centerlines plus actual artwork layer order.
// Relative, dimensionless, near=1. Never represent this field as a model prediction.
export function demoDepth(w,h,mask){
 const {labels}=demoLabels(w,h,mask);
 const depth=new Float32Array(w*h),confidence=new Float32Array(w*h);
 const arc=(x,y,cx,cy,rx,ry)=>Math.exp(-(((x-cx)/rx)**2+((y-cy)/ry)**2));
 const tube=(x,y,[ax,ay],[bx,by],r)=>{
  const dx=bx-ax,dy=by-ay;
  const t=Math.max(0,Math.min(1,((x-ax)*dx+(y-ay)*dy)/(dx*dx+dy*dy)));
  return Math.exp(-(((x-ax-t*dx)**2+(y-ay-t*dy)**2)/(r*r)));
 };
 const limbs=[[11,13,34],[13,15,26],[12,14,35],[14,16,26],[23,25,37],[25,27,29],[24,26,37],[26,28,29]];
 for(let i=0;i<depth.length;i++)if(mask[i]>=128){
  const x=(i%w+.5)/w*W,y=(Math.floor(i/w)+.5)/h*H,L=labels[i];
  let z=.38+.2*arc(x,y,381,356,81,155);
  const bulge=Math.max(...limbs.map(([a,b,r])=>tube(x,y,anchors[a],anchors[b],r)));
  z=Math.max(z,.39+.18*bulge);
  z=Math.max(z,.41+.29*arc(x,y,390,138,68,81));
  if(L===3) z+=.04+.095*arc(x,y,384,169,20,34);
  if(L===1) z+=.045*arc(x,y,396,83,79,62);
  if(L===5&&y<390) z+=.07+.09*arc(x,y,406,252,63,45);
  if(L===5&&y>900) z+=.08*arc(x,y,x<380?234:523,1007,70,40);
  depth[i]=z;confidence[i]=L?.86:.47;
 }
 return {depth,confidence};
}
