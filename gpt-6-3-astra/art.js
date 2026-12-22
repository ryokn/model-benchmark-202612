"use strict";
const $ = id => document.getElementById(id);
const canvas = $("space"), ctx = canvas.getContext("2d");
const TAU = Math.PI*2, {sin,cos,sqrt,abs,max,min,floor,random,hypot} = Math;
const clamp = (v,a=0,b=1) => max(a,min(b,v));
const mix = (a,b,k) => a+(b-a)*k;
function seeded(seed) {
  return () => ((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
}
function surface(w,h=w) {
  const c=document.createElement("canvas");
  c.width=w; c.height=h;
  return c.getContext("2d");
}
function glow(x,y,r,color,alpha=1,c=ctx){
  const g=c.createRadialGradient(x,y,0,x,y,r);
  g.addColorStop(0,color); g.addColorStop(.28,color+"65"); g.addColorStop(1,color+"00");
  c.save();c.globalAlpha*=alpha;c.fillStyle=g;c.fillRect(x-r,y-r,r*2,r*2);c.restore();
}
function line(x,y,X,Y,color,w=1,c=ctx){
  c.strokeStyle=color; c.lineWidth=w;c.beginPath();c.moveTo(x,y);c.lineTo(X,Y);c.stroke();
}
function circle(x,y,r,color,stroke=0,c=ctx){
  c.beginPath();c.arc(x,y,r,0,TAU);
  if(stroke){c.lineWidth=stroke;c.strokeStyle=color;c.stroke()}
  else{c.fillStyle=color;c.fill()}
}
// Seeded 3D value noise, sampled on the surface normal to avoid pole seams.
const rng=seeded(812), field=Float32Array.from({length:262144},rng);
function noise(x,y,z=0){
  const i=floor(x),j=floor(y),k=floor(z), n=(i+317*j+7919*k)&262143;
  x-=i;y-=j;z-=k;x*=x*(3-2*x);y*=y*(3-2*y);z*=z*(3-2*z);
  const f=field;
  return mix(mix(mix(f[n],f[n+1&262143],x),mix(f[n+317&262143],f[n+318&262143],x),y),
    mix(mix(f[n+7919&262143],f[n+7920&262143],x),mix(f[n+8236&262143],f[n+8237&262143],x),y),z);
}
function fractal(x,y,z,octaves,falloff=.54){
  let value=0,amp=1;
  for(let i=0;i<octaves;i++){
    value+=(noise(x,y,z)-.5)*amp;
    amp*=falloff;x=x*2.07+7.2;y*=2.07;z=z*2.07+5;
  }
  return value;
}
function starfield(w,h,dpr){
  const s=min(1,1050/w), sw=Math.ceil(w*s),sh=Math.ceil(h*s),bg=surface(sw,sh);
  const img=bg.createImageData(sw,sh), a=img.data,rand=seeded(144);
  for(let j=0,n=0;j<sh;j++)for(let i=0;i<sw;i++){
    const x=i/sw,y=j/sh, u=i/max(sw,sh), v=j/max(sw,sh);
    const k=fractal(u*4,v*4,17,5);
    const dust=fractal(10*u+k,10*v-k,5,8,.64);
    const f=y+x*.63-.86+k*.26;
    const band=Math.exp(-f*f*19);
    const cloud=band*Math.pow(max(0,.53+dust*.7+k*.3),2);
    const t=clamp(x*1.6-.22), grain=rand()*2;
    a[n++]=2+grain+band*4+cloud*(13+36*t);
    a[n++]=6+grain+band*10+cloud*(52-24*t);
    a[n++]=17+grain+band*20+cloud*92;
    a[n++]=255;
  }
  bg.putImageData(img,0,0);
  const c=surface(w*dpr,h*dpr);
  c.scale(dpr,dpr); c.drawImage(bg.canvas,0,0,w,h);
  for(let i=0;i<w*h/250;i++){
    const x=rand()*w,y=rand()*h,p=rand()**9;
    const color=rand()<.18?"#fff3ce":"#cce8ff";
    c.globalAlpha=.24+rand()*.72;
    if(p>.91)glow(x,y,4+p*4,"#72aaff",.41,c);
    circle(x,y,.28+p*.84,color,0,c);
    if(p>.98){
      line(x-4,y,x+4,y,color,.38,c);line(x,y-5,x,y+5,color,.38,c);
    }
  }
  return c.canvas;
}
function globe(size,yaw,pitch){
  const plane=surface(size),img=plane.createImageData(size,size), a=img.data;
  const cy=cos(yaw),sy=sin(yaw),cp=cos(pitch),sp=sin(pitch),low=size<=240;
  for(let j=0,n=0;j<size;j++)for(let i=0;i<size;i++,n+=4){
    const u=(2*i+1)/size-1,v=(2*j+1)/size-1,d=1-u*u-v*v;
    if(d<0)continue;
    const w=sqrt(d),Y=v*cp+w*sp, Z=w*cp-v*sp;
    const x=u*cy-Z*sy+1.05,y=Y+5,z=u*sy+Z*cy+2;
    const sun=clamp(-.82*u-.55*v+.06*w,-1,1);
    const daylight=clamp(sun*2.3+.38), light=sqrt(max(0,sun));
    const h=fractal(3*x,3*y,3*z,low?5:9,.61);
    const land=clamp((h-.09)*55),shore=clamp((h-.02)*15);
    const relief=low?0:fractal(x*90,y*90,z*90,4);
    const warm=clamp(h*2+relief*.6);
    const warp=noise(x*5,y*5,z*5)*1.9;
    const cloud=clamp((fractal(12*x+warp,17*y+warp,12*z-warp,low?4:8,.67)+.015)*1.9);
    const atmosphere=(1-w)**3, rim=(1-w)**9;
    const spec=max(0,1-hypot(u+.58,v+.38)*2.6)**3*(1-land);
    const sparkle=noise(230*x,230*y,230*z);
    const city=land*(1-daylight)*clamp((sparkle-.66)*8)*clamp((noise(43*x,43*y,43*z)-.53)*5)*(1-cloud*.84);
    const l=light+.07*daylight, ca=cloud*(.1+light*.83);
    let r=3+l*mix(6,37+warm*110+relief*58,land)+city*330+spec*145;
    let g=10+l*mix(59+shore*92,96+warm*50+relief*79,land)+city*191+spec*152;
    let b=27+l*mix(134+shore*60,89+warm*34+relief*67,land)+city*79+spec*133;
    r=mix(r,250,ca);g=mix(g,255,ca);b=mix(b,255,ca);
    a[n]=r+atmosphere*daylight*74+rim*170;
    a[n+1]=g+atmosphere*(58+daylight*113)+rim*127;
    a[n+2]=b+atmosphere*(114+daylight*138)+rim*120+daylight*28;
    a[n+3]=clamp(d*size*.35)*255;
  }
  plane.putImageData(img,0,0);
  return plane.canvas;
}
function planet(x,y,r,texture){
  ctx.save();ctx.translate(x,y);
  const grad=ctx.createRadialGradient(-r*.13,-r*.08,r*.78,0,0,r*1.48);
  grad.addColorStop(0,"#83eaff");grad.addColorStop(.18,"#2a90ff90");
  grad.addColorStop(.44,"#165bd632");grad.addColorStop(1,"#163adc00");
  circle(0,0,r*1.48,grad);
  ctx.shadowBlur=min(35,r*.13);ctx.shadowColor="#1b97ff";
  ctx.drawImage(texture,-r,-r,2*r,2*r);
  ctx.shadowBlur=0;
  ctx.strokeStyle="#8adaffbf";ctx.lineWidth=max(.75,r*.004);
  ctx.beginPath();ctx.arc(0,0,r,2.2,5.56);ctx.stroke();
  ctx.restore();
}
function flare(x,y,size){
  ctx.save();ctx.translate(x,y);ctx.globalCompositeOperation="lighter";
  glow(0,0,size*.65,"#268fff",.52);
  glow(0,0,size*.25,"#ff913c",.85);
  glow(0,0,size*.075,"#fff5c6");
  ctx.scale(1,.014);glow(0,0,size*.75,"#79bfff",.7);
  ctx.restore();
}

// Manufacture a mirrored, layered hull at high resolution and reuse it as a billboard.
function interceptor(){
  const c=surface(1080,720);
  c.translate(540,360);c.scale(2,2);
  const ink="#081324",gold="#ffad18",light="#f3fbff",metal="#778da9",dark="#233851",blue="#55f6ff";
  function plate(fill,...coords){
    c.beginPath();
    for(let i=0;i<coords.length;i+=2)c.lineTo(coords[i],coords[i+1]);
    c.closePath();c.fillStyle=fill;c.fill();c.strokeStyle=ink;c.lineWidth=1.65;c.stroke();
  }
  for(const side of [-1,1]){
    c.save();c.scale(1,side);
    const white=side<0?"#b6cee4":"#dfedfa";
    plate(ink,-136,3,-181,102,-156,116,35,25,102,0);
    plate(metal,-96,26,-177,148,-160,146,60,21);
    plate(white,-122,70,-90,46,83,17,42,42,-160,144,-201,142);
    plate(dark,-122,70,-156,127,-200,142,-189,116);
    plate(gold,-121,72,-140,104,-91,80,-56,51);
    plate(metal,-93,80,-65,57,29,39);
    plate(dark,-182,128,-128,118,-99,117,-110,126,-198,144);
    plate(white,-159,116,-98,112,-75,118,-116,128,-183,131);
    plate(ink,-130,112,16,107,22,110,-90,117);
    plate(metal,4,107,78,105,78,109,7,112);
    plate(gold,-145,117,-122,114,-133,128,-156,129);
    plate(ink,-159,26,-187,26,-203,40,-202,67,-176,77,-101,69,-24,30);
    plate(metal,-185,34,-148,32,-149,68,-187,71);
    for(let i=0;i<5;i++)line(-181+i*7,35,-184+i*7,70,ink,3,c);
    plate(white,-162,26,-68,18,68,25,4,52,-91,77,-164,75,-148,50);
    plate(dark,-148,50,-111,50,-49,43,-90,66,-163,75);
    plate(gold,-128,27,-102,23,-121,49,-147,50);
    plate(ink,-95,39,-77,26,-27,26,-44,36);
    for(let i=0;i<4;i++)line(-81+i*10,36,-75+i*10,28,metal,3,c);
    plate(dark,-170,0,-124,35,-76,44,116,24,236,0);
    plate(white,-151,2,-102,31,32,43,170,18,254,0);
    plate(metal,-103,30,16,28,171,15,45,40);
    plate(gold,76,23,110,20,122,26,88,32);
    plate(light,-126,0,-98,19,40,26,216,0);
    plate(ink,-182,2,-106,14,-57,15,-91,0);
    plate(metal,-188,0,-118,0,-95,10,-140,9);
    plate(ink,-31,0,1,23,66,19,116,0);
    plate(side<0?"#4dbbdf":"#145983",-15,0,8,16,63,14,101,0);
    line(12,14,63,12,blue,2,c);
    line(137,11,218,1,dark,2,c);
    line(-189,120,-165,118,blue,3,c);
    line(-196,37,-196,66,blue,6,c);glow(-197,51,30,blue,.9,c);
    for(let i=0;i<3;i++)line(-71+i*9,22,-66+i*9,15,ink,3,c);
    c.restore();
  }
  return c.canvas;
}
const ship=interceptor();
const smallShip=surface(216,144);
smallShip.imageSmoothingQuality="high";
smallShip.drawImage(ship,0,0,216,144);
function fighter(x,y,length,angle,t){
  ctx.save();ctx.translate(x,y);ctx.rotate(angle);ctx.scale(length/500,length/500);
  ctx.globalCompositeOperation="lighter";
  for(const offset of [-51,51]){
    ctx.save();ctx.translate(-195,offset);ctx.scale(1+.07*sin(t*33),1);
    const f=ctx.createLinearGradient(0,0,-320,0);
    f.addColorStop(0,"#dbffff");f.addColorStop(.26,"#23caffaf");f.addColorStop(1,"#235eff00");
    ctx.fillStyle=f;ctx.beginPath();ctx.moveTo(0,-12);ctx.lineTo(-340,0);ctx.lineTo(0,12);ctx.fill();
    ctx.scale(1,.2);glow(-80,0,160,"#096bff");glow(-14,0,72,"#89fbff");ctx.restore();
  }
  ctx.globalCompositeOperation="source-over";
  ctx.drawImage(length<135?smallShip.canvas:ship,-270,-180,540,360);
  ctx.restore();
}
// A rough triangular mesh lit by the star and a hot leading edge.
function rock(seed){
  const rand=seeded(seed),c=surface(200); c.translate(100,100);
  let prev=Array(15).fill([0,0,1]);
  for(let k=1;k<=5;k++){
    const row=[];
    for(let j=0;j<15;j++){
      const a=j*TAU/15+k*.22,r=(.73+.32*rand())*sin(k*.31);
      row.push([r*cos(a),r*sin(a),cos(k*.31)*(.68+rand()*.48)]);
    }
    function facet(a,b,d){
      const shade=clamp(.28-(a[0]+a[1])*.34+rand()*.36);
      const hot=clamp((-.55-a[0]+rand()*.23)*3);
      c.beginPath();for(const p of [a,b,d])c.lineTo(91*p[0],91*p[1]);c.closePath();
      c.strokeStyle=c.fillStyle='rgb('+(23+shade*84+hot*190)+','+(16+shade*74+hot*53)+','+(21+shade*71)+')';
      c.fill();c.stroke();
      if(rand()<.095 && a[0]<.15)line(a[0]*91,a[1]*91,d[0]*91,d[1]*91,"#ff7526",2,c);
    }
    for(let j=0;j<15;j++){
      const next=(j+1)%15;
      facet(row[j],row[next],prev[next]);facet(row[j],prev[j],prev[next]);
    }
    prev=row;
  }
  return c.canvas;
}
const rocks=[rock(663),rock(312321),rock(67)];
function meteor(x,y,r,angle,type=0){
  ctx.save();ctx.translate(x,y);ctx.rotate(angle);ctx.scale(r,r);
  ctx.globalCompositeOperation="lighter";
  const g=ctx.createLinearGradient(0,0,8,0);
  g.addColorStop(0,"#ff7215");g.addColorStop(.16,"#ff470392");g.addColorStop(1,"#e83d0000");
  ctx.fillStyle=g; ctx.beginPath();ctx.moveTo(-.5,-.75);ctx.lineTo(8,-.15);ctx.lineTo(-.5,.8);ctx.fill();
  for(let j=0;j<9;j++)line(0,sin(j*44)*.72,4+4*cos(j*8),sin(j*33)*.63,g,.055);
  glow(0,0,2.2,"#ff4506");glow(-.36,0,1.06,"#ffa032");
  ctx.globalCompositeOperation="source-over";ctx.drawImage(rocks[type%3],-1,-1,2,2);ctx.restore();
}
