// AOI / Ridge survey. Original adult character in a neutral A-pose.
// These 33 landmarks are a hand-authored reference, not model output.
const W=760,H=1100,ink='#152c39';
const anchors=[
 [381,137],[391,120],[400,119],[410,119],[369,120],[360,119],[351,120],[430,136],[331,136],[398,158],[365,158],
 [464,232],[294,232],[519,355],[239,355],[546,454],[209,454],[565,490],[190,490],[563,488],[192,489],[549,475],[208,475],
 [428,502],[326,500],[448,712],[305,710],[466,933],[290,933],[461,959],[281,958],[512,989],[253,990],
];
export function figurePoints(w,h){
 return anchors.map(([x,y])=>({x:x/W*(w-1),y:y/H*(h-1),z:0,visibility:1,presence:1}));
}
export function figureSample(){
 const c=document.createElement('canvas');c.width=W;c.height=H;
 const g=c.getContext('2d');
 const grad=(x,y,u,v,...colors)=>{
  const a=g.createLinearGradient(x,y,u,v);
  colors.forEach((b,i)=>a.addColorStop(i/(colors.length-1),b));
  return a;
 };
 const p=(d,f,s=ink,w=5)=>{
  const a=new Path2D(d);
  if(f){g.fillStyle=f;g.fill(a);}
  if(s){g.lineWidth=w;g.lineJoin=g.lineCap='round';g.strokeStyle=s;g.stroke(a);}
 };
 const dot=(x,y,rx,ry,f)=>{
  g.beginPath();g.ellipse(x,y,rx,ry,0,0,Math.PI*2);g.fillStyle=f;g.fill();
 };
 const skin=grad(338,106,445,198,'#fce0ad','#e7aa81','#aa645e');
 const hair=grad(318,70,463,181,'#67576d','#322c48','#282539');
 const teal=grad(260,209,500,469,'#8db5ab','#3c7d77','#27595b','#204043');
 const mint=grad(282,198,477,372,'#afcdc0','#618f82','#306d65');
 const trouser=grad(270,471,484,940,'#c4b386','#958b68','#696856','#545953');
 const boot=grad(238,939,537,1019,'#78746f','#3a414b','#202d37');
 // Hair and combat trousers.
 p('M326 99Q337 62 368 58Q422 49 444 88Q458 112 445 169L458 213Q426 209 410 194L350 195Q326 219 304 215Q319 186 318 152Z',hair);
 p('M306 431Q354 413 422 427Q463 445 472 508L476 604L482 694Q487 758 485 819L498 922Q485 948 452 954L425 927L413 844L391 737L377 613L358 738L339 848L328 930Q296 958 258 932L268 840L275 718L281 582L281 498Q285 465 306 431Z',trouser);
 p('M288 531Q313 543 323 574L306 662L283 660Z','#aba17a','#73705d',3);
 p('M429 552Q450 537 466 541L475 661L440 663Q421 606 429 552Z','#aa9a73','#6d6c58',3);
 p('M287 552q17 9 30 17m114-7q15-12 34-16M283 637q13-1 21 8m140-2q12-8 28-6',null,'#c9b58b',3);
 p('M281 679Q314 670 349 689L344 744Q308 729 274 746Z','#8a876a','#625e51',4);
 p('M405 689Q445 671 480 681L485 746Q449 730 420 749Z','#818064','#5d5c50',4);
 p('M282 755q12-8 29-3m111 11q25-12 48-8m-191 120q12 9 32 8m124-9q25-3 40-14',null,'#ad9f7a',3);
 p('M373 536Q375 561 377 606M298 574l-8 71m170-80 8 74m-160 116-11 111m148-107 17 115',null,'#6d6b58',4);
 // Boots and straps.
 p('M264 913Q295 926 329 909L324 953Q323 979 311 997L292 1022L237 1027Q219 1023 221 1006L239 978L253 951Z',boot);
 p('M432 913Q470 930 495 909L499 950L511 975L537 998L539 1019Q511 1032 450 1023L437 1003L434 969Z',boot);
 p('M252 945Q284 957 318 943M250 960q36 13 66-3m123-13q30 10 61-2m-60 17q39 7 63-3',null,'#a79f88',5);
 p('M246 978l36 7m-44 6 35 9m205-22 34-7m-28 19 36-7',null,'#d7bf96',3);
 p('M224 1013q27 9 71-1m155 1q51 10 84-1',null,'#718688',4);
 // Sleeves and gloves; negative space clearly separates the arms.
 p('M301 209Q269 196 251 235L226 302L183 432Q193 457 226 469L255 421L278 357L316 270Z',teal);
 p('M443 210Q479 192 503 234L534 306L575 432Q562 460 531 468L510 420L484 357L444 272Z',teal);
 p('M185 441Q218 454 229 456L223 478L211 498L203 491L194 510Q182 510 177 496L182 466Z',skin);
 p('M532 453Q560 448 574 439L581 475L583 495Q577 512 564 510L558 493Q550 499 544 492L535 477Z',skin);
 p('M195 443q20 11 30 11m314 0 25-9M185 479l-1 16m375-21 10 19',null,'#aa655e',3);
 p('M250 256q-11 63-26 89m-11 11 12-3-18 60m-9 8 26 10m272-172q11 52 20 74m11 18 17 63m-14 15 25-9',null,'#70a397',4);
 // Neck, technical jacket and attached harness.
 p('M348 155L414 157L419 200L450 222L376 282L311 228L340 197Z',skin);
 p('M341 192Q376 212 418 190L445 213L466 236L457 305L449 380L472 451Q445 489 372 490Q317 488 287 463L301 385L293 317L280 234Z',teal);
 p('M338 195Q357 218 378 224L374 261L324 243L308 219Z',mint);
 p('M417 193Q402 216 380 224L382 261L432 239L453 216Z',mint);
 p('M298 299Q326 274 356 272L345 318L303 341Z','#458a80','#2c615d',3);
 p('M452 299Q429 277 405 273L417 321L448 339Z','#427e76','#295b58',3);
 p('M383 257Q373 332 376 392L377 482',null,'#a6b9a3',4);
 p('M382 269l-4 22',null,'#e7bd74',5);
 p('M302 376L344 368L341 390L299 410Z M451 376L411 367L412 392L453 407Z','#294f51','#1c4347',3);
 p('M308 381l29-6m112 6-31-7',null,'#6fa797',3);
 p('M294 429Q321 420 347 417L337 446L292 450Z M457 428Q429 419 407 417L421 447L468 454Z','#36716c','#294f52',3);
 p('M300 456Q348 468 374 466Q423 469 462 452',null,'#83a495',3);
 p('M308 299l39-17m65 2 33 16',null,'#a2c5ac',4);
 p('M308 315l21-7 7 16-23 8Z','#dbad68','#456956',2);
 p('M315 325l7-11 5 7',null,'#5f664e',2);
 // Face, hair framing the ears, earring and light details.
 p('M326 113Q329 94 351 81Q379 69 407 81Q430 94 436 117L432 149Q421 191 381 203Q352 196 333 161Z',skin);
 p('M331 126Q313 115 317 137Q321 150 335 149ZM429 123Q447 115 443 134Q440 145 428 148Z',skin,'#ae6b64',3);
 p('M322 128Q312 109 327 82Q343 51 374 51Q407 44 428 66Q450 82 449 113L435 136L423 105Q392 97 379 74Q371 93 343 102L332 141Z',hair);
 p('M343 84Q357 64 377 61M389 58Q418 67 431 91',null,'#897588',3);
 p('M345 114q11-7 23-2m23-1q12-6 26 0',null,'#61404f',4);
 p('M345 124q12-6 23 1q-11 10-23-1m46 1q12-8 26-2q-12 11-26 2','#fff4d8','#945c58',1.3);
 dot(359,125,4.4,4.5,'#37565a');dot(404,124,4.4,4.5,'#37565a');
 p('M379 128q-1 10-5 17q5 5 11 1m-13 18q10 3 19-3',null,'#98545b',3);
 dot(349,149,10,4,'rgba(189,83,106,.16)');dot(414,149,10,4,'rgba(189,83,106,.16)');
 dot(324,145,3.6,3.6,'#f1c782');dot(438,144,3.6,3.6,'#f1c782');
 g.fillStyle='#e4daa4';g.font='600 10px monospace';g.fillText('AOI · 12',408,442);
 return c;
}

// Intentionally cropped source: hips and all lower limbs are outside the
// image. Reference annotations are retained only where the crop contains them.
const crop={x:152,y:0,w:456,h:335};
export function upperFigureSample(){
 const c=document.createElement('canvas');c.width=crop.w;c.height=crop.h;
 c.getContext('2d').drawImage(figureSample(),crop.x,crop.y,crop.w,crop.h,0,0,c.width,c.height);
 return c;
}
export function upperFigurePoints(w,h){
 return anchors.map(([u,v])=>{
  const x=(u-crop.x)/crop.w*(w-1),y=(v-crop.y)/crop.h*(h-1);
  const visible=+(u>=crop.x&&v>=crop.y&&u<crop.x+crop.w&&v<crop.y+crop.h);
  return {x,y,z:0,visibility:visible,presence:visible};
 });
}
