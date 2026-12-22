"use strict";
let W,H,dpr,sky,earth,mode="title",time=0;
function resize(){
  W=innerWidth;H=innerHeight;dpr=min(devicePixelRatio||1,2);
  canvas.width=W*dpr;canvas.height=H*dpr;ctx.setTransform(dpr,0,0,dpr,0,0);
  sky=starfield(W,H,dpr);
}
resize();
earth=globe(1000,0,0);
window.addEventListener("resize",resize);
function title(t){
  const tall=W<=H;
  const r=tall?min(W*.385,H*.197):min(W*.24,H*.385);
  const x=W*(tall?.56:.743),y=H*(tall?.278:.48);
  function orbit(radius,tilt,thin,front){
    ctx.save();ctx.translate(x,y);ctx.rotate(tilt);
    for(let i=0;i<3;i++){
      ctx.beginPath();const size=r*radius-i*5;
      ctx.ellipse(0,0,size,size*thin,0,front?0:Math.PI,front?Math.PI:TAU);
      ctx.strokeStyle=["#9beaffab","#60caef48","#bdefff8a"][i];
      ctx.lineWidth=i===0?1.45:.8;ctx.setLineDash(i===2?[2,9]:[]);ctx.stroke();
    }
    for(let i=0;i<9;i++){
      const a=(i*TAU/9+t*.038)%TAU;
      if((sin(a)>0)===front){
        const px=cos(a)*radius*r,py=sin(a)*radius*r*thin;
        glow(px,py,10,"#4adfff");circle(px,py,2,"#edffff");
      }
    }
    ctx.restore();
  }
  for(const front of [false,true]){
    if(front)planet(x,y,r,earth);
    orbit(1.58,-.39,.28,front);
  }
  flare(x-r*.715,y-r*.704,r);
  const shade=ctx.createLinearGradient(0,0,tall?0:W,tall?H:0);
  if(tall){
    shade.addColorStop(.36,"#02081900");shade.addColorStop(.63,"#020819bb");shade.addColorStop(1,"#030a17b0");
  }else{
    shade.addColorStop(0,"#02091497");shade.addColorStop(.34,"#02091471");shade.addColorStop(.63,"#02091400");
  }
  ctx.fillStyle=shade;ctx.fillRect(0,0,W,H);
  const drift=sin(t*.6);
  meteor(x+r*(.76-.02*drift),y-r*.91+drift*6,r*.068,-.61,1);
  meteor(x+r*.37,y-r*1.12+drift*3,r*.027,-.61,2);
  meteor(x+r*1.08,y-r*.57+drift*3,r*.033,-.61);
  meteor(x-r*1.44,y-r*.68+drift*4,r*.037,-.51,2);
  fighter(x-r*.96,y+r*.31+drift*4,r*.29,-.48,t);
  fighter(x+r*.22,y+r*.93+drift*5,r*.32,-.48,t);
  fighter(x-r*.48,y+r*.62+drift*6,r*1.06,-.48,t);
}
function paintSky(){
  ctx.drawImage(sky,0,0,W,H);
}

// World coordinates use the planetary radius as one unit. Rotate then project.
let yaw=0,pitch=0,zoom=1,lastTurn=-1,texture=earth;
const center=()=>[W/2,H*.52],unit=()=>min(W,H)*.149*zoom;
function project([x,y,z]){
  const X=x*cos(yaw)+z*sin(yaw), Z=z*cos(yaw)-x*sin(yaw);
  const Y=y*cos(pitch)-Z*sin(pitch),depth=y*sin(pitch)+Z*cos(pitch);
  const scale=unit()*9/(9-depth);
  return {x:W*.5+X*scale,y:H*.52+Y*scale,z:depth,s:scale};
}
function orbitPoint(a,r=1.43,angle=.48){
  return [cos(a)*r,sin(a)*r*sin(angle),sin(a)*r*cos(angle)];
}
function orbitLine(front,r,angle){
  ctx.beginPath();
  let move=true;
  for(let i=0;i<=180;i++){
    const p=project(orbitPoint(i*TAU/180,r,angle));
    if((p.z>=0)!==front){move=true;continue}
    if(move)ctx.moveTo(p.x,p.y);else ctx.lineTo(p.x,p.y);
    move=false;
    if(i%12===0)ctx.fillRect(p.x-1.5,p.y-1.5,3,3);
  }
  ctx.strokeStyle=r===1.43?"#8aeeffd9":"#82dbff54";ctx.lineWidth=1;
  ctx.setLineDash(r===1.43?[]:[3,6]);ctx.stroke();ctx.setLineDash([]);
}

const key="gpt-6-3-astra:best",format=n=>String(n).padStart(6,"0");
let best=0;
try{best=Number(localStorage.getItem(key))||0}catch{}
$("best").textContent=format(best);
let muted=false,audio,noiseBuffer;
function enableSound(){
  if(muted||!window.AudioContext)return;
  if(!audio){
    audio=new AudioContext();
    noiseBuffer=audio.createBuffer(1,audio.sampleRate*.42,audio.sampleRate);
    const channel=noiseBuffer.getChannelData(0);
    for(let i=0;i<channel.length;i++)channel[i]=random()*2-1;
  }
  if(audio.state==="suspended")audio.resume().catch(()=>{});
}
function tone(start,end,duration,volume,type="sine",delay=0){
  if(!audio||muted)return;
  const t=audio.currentTime+delay, g=audio.createGain();
  const o=type==="noise"?audio.createBufferSource():audio.createOscillator();
  if(type==="noise"){
    o.buffer=noiseBuffer;
    const filter=audio.createBiquadFilter();filter.type="lowpass";
    filter.frequency.setValueAtTime(start,t);filter.frequency.exponentialRampToValueAtTime(end,t+duration);
    o.connect(filter);filter.connect(g);
  }else{
    o.type=type;o.frequency.setValueAtTime(start,t);o.frequency.exponentialRampToValueAtTime(end,t+duration);o.connect(g);
  }
  g.gain.setValueAtTime(0,t);g.gain.linearRampToValueAtTime(volume,t+.007);
  g.gain.exponentialRampToValueAtTime(.0001,t+duration);
  g.connect(audio.destination);o.start(t);o.stop(t+duration);
}
function chime(){[392,523,784].forEach((f,i)=>tone(f,f,.38,.11,"sine",i*.092))}
function mute(){
  muted=!muted;
  $("audio").querySelector("use").setAttribute("href",muted?"#silent":"#sound");
  $("audio").querySelector("span").textContent=muted?"音声 OFF":"音声 ON";
  if(muted)audio?.suspend().catch(()=>{});else{enableSound();tone(540,770,.15,.08)}
}

const types=[
  {name:"隕石",hp:2,damage:24,speed:.34,color:"#ff9447",reward:100},
  {name:"旋回機",hp:3,damage:29,speed:.39,color:"#ff5396",reward:180},
  {name:"突撃機",hp:4,damage:36,speed:.28,color:"#ffdb51",reward:240},
  {name:"母艦",hp:52,damage:200,speed:.1,color:"#ff4865",reward:3000},
  {name:"誘導弾",hp:1,damage:16,speed:.55,color:"#ff6740",reward:80}
];
const waves=[
  [0,0,0,0,0,0,0],
  [1,0,1,0,0,1,1,0,1,0],
  [2,0,1,2,0,1,0,2,2,1,0,1,2],
  [0,1,0,2,1,1,2,0,2,2,0,1,1,0,2,1],
  [0,1,2,0,2,1,0,3,2,1,0]
];
let hp,shield,score,combo,comboLeft,kills,wave,nextSpawn,spawned,intermission;
let message,messageLeft,power,pulseWait,flash,cooldown,shipAngle,aim,shooting;
let enemies=[],shots=[],particles=[],ripples=[],labels=[];
function setMode(next){
  mode=next;document.body.dataset.mode=mode;shooting=false;
  pointers.clear();
  if($("panel").open)$("panel").close();
  document.activeElement?.blur();
}
function begin(){
  enableSound();setMode("play");
  time=score=combo=comboLeft=kills=power=pulseWait=flash=cooldown=wave=0;
  hp=shield=100;shipAngle=.85;
  enemies=[];shots=[];particles=[];ripples=[];labels=[];
  textureAt=-1;resetCamera();aim={x:W*.5,y:H*.28};
  beginWave();hud();
}
function resetCamera(){yaw=pitch=0;zoom=1;lastTurn=-1;texture=earth}
function beginWave(){
  wave++;spawned=intermission=0;nextSpawn=.42;
  announce(wave===5?"最終波　母艦接近":"第 "+wave+" 波　迎撃開始",1.55);chime();
}
function announce(text,seconds){message=text;messageLeft=seconds}
function spawn(type,source){
  const def=types[type],boss=type===3;
  const angle=boss?-1.22:source?source.angle:spawned===0?-.62:random()*TAU;
  if(boss){announce("母艦出現",1.2);tone(350,105,.65,.1,"triangle")}
  const e={...def,type,age:0,r:source?source.r:boss?2.62:3.66+random()*.45,angle,
    tilt:source?source.tilt:boss?.16:(random()-.5)*1.46,
    spin:random()<.5?-1:1,id:floor(random()*300),hit:0,fireIn:2.7};
  enemies.push(e);
}
function positionOf(e){
  const radius=e.r*cos(e.tilt);
  return [radius*cos(e.angle),radius*sin(e.angle),e.r*sin(e.tilt)];
}
function marker(e){
  const p=project(positionOf(e)),r=clamp(p.s*(e.type===3?.39:e.type===4?.08:.14),e.type===3?29:11,e.type===3?66:25);
  const margin=r+11;
  const top=(p.x<W*.28||p.x>W*.72)?min(H*.24,108):min(H*.18,68);
  const bottom=p.x<max(W*.28,210)?min(H*.22,82):W>1000?H*.07:12;
  const x=clamp(p.x,margin,W-margin),y=clamp(p.y,top+margin,H-bottom-margin);
  return {...p,x,y,r,edge:abs(p.x-x)+abs(p.y-y)>1,behind:p.z<0&&hypot(p.x-W/2,p.y-H*.52)<unit()};
}
function target(){
  let bestHit=null,nearest=Infinity;
  for(const e of enemies){
    const p=marker(e),dist=hypot(aim.x-p.x,aim.y-p.y);
    if(dist<p.r+(aim.touch?34:19)&&dist/p.r<nearest){bestHit=e;nearest=dist/p.r}
  }
  return bestHit;
}
function burst(x,y,color,n,speed){
  for(let i=0;i<n;i++){
    const a=random()*TAU,v=(.14+random())*speed;
    particles.push({x,y,vx:cos(a)*v,vy:sin(a)*v,color:i%4?color:"#fffbe0",life:.16+random()*.47});
  }
}
function ripple(x,y,r,color,duration=.46){
  ripples.push({x,y,r,color,duration,life:duration});
}
function award(e,p){
  enemies.splice(enemies.indexOf(e),1);
  combo++;comboLeft=3.1;kills++;
  const gain=Math.round(e.reward*(1+min(combo-1,10)*.2));
  score+=gain;
  labels.push({x:p.x,y:p.y-p.r,text:"+"+gain,life:.78});
  burst(p.x,p.y,e.color,e.type===3?110:37,p.r*10);
  ripple(p.x,p.y,p.r*3.5,e.color);
  tone(2000,70,.36,.33,"noise");tone(117,31,.32,.18);
  if(kills%6===0){
    power=5.5;shield=min(100,shield+12);chime();
  }
}
function fire(){
  const e=target(),p=e?marker(e):aim;
  shots.push({start:orbitPoint(shipAngle),x:p.x,y:p.y,life:.13,powered:power>0});
  cooldown=power>0?.081:.16;
  tone(power>0?1410:920,120,.13,.065,"triangle");
  if(!e)return;
  e.hp-=power>0?2:1;e.hit=.12;
  burst(p.x,p.y,e.color,9,115);
  if(e.hp<=0)award(e,p);
}
function pulse(){
  if(mode!=="play"||pulseWait>0)return;
  pulseWait=15;
  ripple(...center(),hypot(W,H)*.58,"#6afaff",.75);
  tone(75,1300,.42,.19);tone(800,50,.42,.48,"noise");
  for(const e of [...enemies]){
    e.hit=.22;e.hp-=e.type===3?7:3;
    if(e.hp<=0)award(e,marker(e));
    else if(e.type!==3)e.r+=.55;
  }
}
function impact(e){
  enemies.splice(enemies.indexOf(e),1);
  const p=project(positionOf(e));
  burst(p.x,p.y,"#ff782b",50,230);ripple(...center(),unit()*1.4,"#ff613b");
  flash=.42;combo=comboLeft=0;
  tone(740,80,.41,.52,"noise");tone(170,35,.39,.22,"sawtooth");
  hp=max(0,hp-max(0,e.damage-shield));shield=max(0,shield-e.damage);
}
function advance(e,dt){
  e.age+=dt;e.hit=max(0,e.hit-dt);
  switch(e.type){
    case 1:e.angle+=e.spin*dt*.49;e.tilt+=cos(e.age*2)*dt*.39;break;
    case 2:
      if(e.age>3&&e.age<4.2)return;
      if(e.age>=4.2)e.speed=1.15;
      else e.angle+=e.spin*dt*.32;
      break;
    case 3:
      e.angle+=dt*.225;e.tilt=sin(e.age*.58)*.43;
      e.fireIn-=dt;
      if(e.fireIn<=0){spawn(4,e);e.fireIn=2.35;tone(180,710,.29,.08)}
      if(e.age<15)return;
      break;
    case 4:e.angle+=e.spin*dt*.2;break;
  }
  e.r-=dt*e.speed;
  if(e.r<=1)impact(e);
}
function tick(dt){
  time+=dt;shipAngle+=dt*.48;
  flash=max(0,flash-dt);messageLeft-=dt;comboLeft-=dt;
  if(comboLeft<=0)combo=0;
  cooldown-=dt;power=max(0,power-dt);pulseWait=max(0,pulseWait-dt);
  if(intermission>0){
    intermission-=dt;if(intermission<=0)beginWave();
  }else{
    nextSpawn-=dt;
    const schedule=waves[wave-1];
    if(spawned<schedule.length&&nextSpawn<=0){
      spawn(schedule[spawned]);spawned++;
      nextSpawn=wave===5?1.55:1.9-wave*.197;
    }
    for(const e of [...enemies])advance(e,dt);
    if(hp<=0){finish(false);return}
    if(shooting&&cooldown<=0)fire();
    if(spawned===schedule.length&&!enemies.length){
      if(wave===waves.length){finish(true);return}
      intermission=2.7;shield=min(100,shield+25);
      announce("第 "+wave+" 波突破　シールド回復",2.3);chime();
    }
  }
  for(const p of particles){p.x+=p.vx*dt;p.y+=p.vy*dt}
  for(const list of [particles,shots,labels,ripples]){
    for(let i=list.length-1;i>=0;i--)if((list[i].life-=dt)<=0)list.splice(i,1);
  }
  hud();
}
function show(id,text){const el=$(id);if(el.textContent!==text)el.textContent=text}
function hud(){
  show("hp",hp);show("shield",shield);
  $("hpBar").value=hp;$("shieldBar").value=shield;
  const waveText='第 '+wave+' 波 / 5<small>残り '+(waves[wave-1].length-spawned+enemies.length)+' 体</small>';
  if($("wave").innerHTML!==waveText)$("wave").innerHTML=waveText;
  show("score",format(score));show("chain",combo>=2?combo+" コンボ":"");
  show("notice",messageLeft>0?message:"");
  show("boost",power>0?"火力強化　"+power.toFixed(1)+" 秒":"");
  $("hints").hidden=power>0||time>12;
  $("pulse").disabled=pulseWait>0;
  show("charge",pulseWait>0?Math.ceil(pulseWait)+" 秒":"[Space]");
}

function drone(type,x,y,r,a,color){
  ctx.save();ctx.translate(x,y);ctx.rotate(a);ctx.scale(r,r);
  function hull(fill,...points){
    ctx.fillStyle=fill;ctx.strokeStyle="#0e091b";ctx.lineWidth=.044;
    ctx.beginPath();for(let i=0;i<points.length;i+=2)ctx.lineTo(points[i],points[i+1]);
    ctx.closePath();ctx.fill();ctx.stroke();
  }
  glow(.22,0,2,color,.75);
  for(const side of [-1,1]){
    ctx.save();ctx.scale(1,side);
    if(type===3){
      hull("#473b60",-.96,0,-.44,.66,.65,1.23,.48,.48,.83,.15,.65,0);
      hull("#a990ab",-.44,.65,.43,.61,.64,1.21,.24,.85);
      hull(color,-.1,.67,.43,.72,.48,.91);
      hull("#634772",-.51,.32,-.8,.95,.1,.48,.38,.23);
      hull("#c0a7c1",-.52,.32,-.74,.84,-.34,.39,.32,.25);
      hull(color,-.65,.07,-.34,.41,.31,.21,.51,.04);
      glow(.57,.56,.53,color);
    }else if(type===1){
      hull("#dce4ff",-.9,.01,.86,1.05,.42,.28,.7,0);
      hull(color,-.88,0,.86,1.06,.15,.4,.62,0);
      hull("#2b1d43",-.86,0,.4,.27,.52,0);
    }else{
      hull("#d6cee5",-1.3,0,.25,.48,.87,.21,.66,0);
      hull(color,-.91,.21,.74,.77,.36,.32,.62,.05);
      hull("#463158",-1.13,0,.37,.28,.51,0);
    }
    ctx.restore();
  }
  circle(-.18,0,.29,"#230e26");circle(-.18,0,.18,color);
  glow(-.18,0,.5,color);circle(-.18,0,.09,"white");
  ctx.restore();
}
function brackets(x,y,r,color,angle=0){
  ctx.strokeStyle=color;ctx.lineWidth=1.6;
  for(let i=0;i<4;i++){
    const a=angle+i*TAU/4;
    ctx.beginPath();ctx.arc(x,y,r,a-.37,a+.37);ctx.stroke();
  }
}
function hostile(e,focus){
  const p=marker(e),{x,y,r}=p,c=e.color;
  const angle=Math.atan2(y-H*.52,x-W/2);
  if(e.type===0)meteor(x,y,r*1.24,angle,e.id);
  else drone(e.type,x,y,r,angle,c);
  if(e.hit>0)glow(x,y,r*2,"#ffffff",e.hit*10);
  if(p.edge){
    const a=angle;
    for(const k of [-1,1])line(x+(r+9)*cos(a),y+(r+9)*sin(a),x+(r+2)*cos(a+k*.29),y+(r+2)*sin(a+k*.29),c,2.5);
  }
  if(p.behind)circle(x,y,r+5,"#c1d3ff90",1);
  brackets(x,y,r+4,focus?"#ffffff":c,time*.48);
  if(e.type===3||e.hp<types[e.type].hp){
    const w=e.type===3?2*r:1.65*r,b=y-r-12;
    line(x-w/2,b,x+w/2,b,"#080812",6);
    line(x-w/2,b,x-w/2+w*e.hp/types[e.type].hp,b,c,3);
  }
  if(e.type===3||(e.type===2&&e.age>3&&e.age<4.2)){
    ctx.font="bold 13px sans-serif";ctx.textAlign="center";ctx.fillStyle=c;
    ctx.fillText(e.type===3?"母艦":"突撃注意",x,y+r+20);
  }
}
function renderPlay(){
  const [cx,cy]=center(),r=unit(),p=project(orbitPoint(shipAngle));
  ctx.fillStyle="#040e2480";ctx.fillRect(0,0,W,H);
  const gradient=ctx.createLinearGradient(0,0,0,H);
  gradient.addColorStop(0,"#020612bf");gradient.addColorStop(.21,"#02061200");
  gradient.addColorStop(.8,"#02061200");gradient.addColorStop(1,"#020612bf");
  ctx.fillStyle=gradient;ctx.fillRect(0,0,W,H);
  ctx.fillStyle="#b4edffb2";
  for(const front of [false,true]){
    if(front){
      planet(cx,cy,r,texture);
      if(shield>0){
        const sh=ctx.createRadialGradient(cx,cy,r*.96,cx,cy,r*1.09);
        sh.addColorStop(0,"#23c6ff00");sh.addColorStop(1,"#40bfff48");
        circle(cx,cy,r*1.09,sh);circle(cx,cy,r*1.09,"#72edffaa",1.4);
      }
    }
    orbitLine(front,1.43,.48);orbitLine(front,1.78,-.56);
    if((p.z>=0)===front){
      fighter(p.x,p.y,clamp(p.s*.58,42,90),Math.atan2(aim.y-p.y,aim.x-p.x),time);
    }
  }
  const focus=target();
  for(const e of enemies)hostile(e,e===focus);
  ctx.save();ctx.globalCompositeOperation="lighter";
  for(const b of shots){
    const start=project(b.start),color=b.powered?"#ffbb23":"#26cfff";
    ctx.globalAlpha=b.life/.13;
    line(start.x,start.y,b.x,b.y,color+"44",9);
    line(start.x,start.y,b.x,b.y,color,3.5);
    line(start.x,start.y,b.x,b.y,"#ffffff",1.4);
    glow(start.x,start.y,21,color);glow(b.x,b.y,23,color);
  }
  for(const part of particles){
    ctx.globalAlpha=min(1,part.life*3);
    line(part.x,part.y,part.x+part.vx*.045,part.y+part.vy*.045,part.color,2.3);
  }
  for(const f of ripples){
    const k=f.life/f.duration;
    ctx.globalAlpha=k;
    circle(f.x,f.y,f.r*(1-k*k),f.color,1+4*k);glow(f.x,f.y,f.r*.7,f.color,k);
  }
  ctx.restore();
  ctx.textAlign="center";ctx.font="bold 18px monospace";
  for(const a of labels){
    ctx.fillStyle="#ffda51";ctx.globalAlpha=clamp(a.life*3);ctx.fillText(a.text,a.x,a.y-(.78-a.life)*50);
  }
  ctx.globalAlpha=1;
  if(flash>0){
    const g=ctx.createRadialGradient(cx,cy,0,cx,cy,hypot(cx,cy));
    g.addColorStop(0,"#ff191900");g.addColorStop(1,"#ff281b");
    ctx.globalAlpha=flash;ctx.fillStyle=g;ctx.fillRect(0,0,W,H);ctx.globalAlpha=1;
  }
  if(mode==="play"){
    const {x,y}=aim,c=focus?"#ffdc55":"#c7ffff";
    brackets(x,y,17,c,.78);circle(x,y,2,c);
    for(let i=0;i<4;i++){
      const a=i*TAU/4;line(x+8*cos(a),y+8*sin(a),x+22*cos(a),y+22*sin(a),c,1.5);
    }
  }
}
function panel(label,title,html,accept,action,back=true){
  show("label",label);$("panel").querySelector("h2").textContent=title;
  $("content").innerHTML=html;show("accept",accept);$("accept").onclick=action;
  $("back").hidden=!back;$("panel").showModal();
  $("panel").scrollTop=0;
}
function help(){
  setMode("help");
  panel("防衛マニュアル","遊び方",`
    <p>母艦を含む全5波の襲撃を迎え撃ちましょう。シールドが切れると惑星の HP が減り、0 で防衛失敗です。</p>
    <p><strong>照準・連射</strong>　敵や画面端のマーカーにカーソルを合わせ、左ボタンまたはタッチで長押し。惑星の裏にも届きます。</p>
    <p><strong>衝撃波</strong>　Space キーか左下のボタンで全体攻撃。15 秒で再使用できます。</p>
    <p><strong>連続撃破</strong>　3.1 秒以内に続けて倒すと得点アップ。累計 6 体ごとに 5.5 秒間の火力強化とシールド回復を獲得。</p>
    <p><strong>視点</strong>　右ドラッグで回転、ホイールでズーム。タッチは2本指で移動・拡縮。R で視点をリセット。</p>
    <p><strong>P / Esc</strong>　一時停止・再開　 <strong>M</strong>　消音切替</p>`,"タイトルへ戻る",home,false);
}
function home(){setMode("title")}
function pause(){
  if(mode!=="play")return;
  setMode("pause");
  panel("第 "+wave+" 波","一時停止","照準は長押しで連射できます。衝撃波は Space キーで発動します。","防衛を再開",resume);
}
function resume(){enableSound();setMode("play")}
function finish(won){
  const record=score>best;
  if(record){
    best=score;show("best",format(best));
    try{localStorage.setItem(key,String(best))}catch{}
  }
  if(won)chime();else tone(245,43,1.1,.26,"triangle");
  setMode("end");hud();
  panel(won?"全5波突破":"第 "+wave+" 波","防衛"+(won?"成功":"失敗"),
    '<p>スコア　<b>'+format(score)+'</b></p><p>撃破数　'+kills+'　 /　ハイスコア　'+format(best)+'</p>'+
    (record?'<strong>ハイスコア更新！</strong>':""),"リトライ",begin);
}
$("panel").oncancel=event=>{
  event.preventDefault();
  if(mode==="pause")resume();else home();
};
$("start").onclick=begin;$("stop").onclick=pause;$("help").onclick=help;
$("back").onclick=home;$("audio").onclick=mute;$("pulse").onclick=pulse;
$("full").hidden=!document.fullscreenEnabled;
$("full").onclick=async()=>{
  try{
    if(document.fullscreenElement)await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  }catch{$("full").hidden=true}
};
document.addEventListener("keydown",e=>{
  if(e.repeat)return;
  if(e.code==="KeyM")mute();
  if(e.code==="KeyP"){if(mode==="play")pause();else if(mode==="pause")resume()}
  if(mode!=="play")return;
  if(e.code==="Escape"){e.preventDefault();pause()}
  if(e.code==="Space"){e.preventDefault();pulse()}
  if(e.code==="KeyR")resetCamera();
});
window.addEventListener("blur",pause);
document.addEventListener("visibilitychange",()=>{if(document.hidden)pause()});
const pointers=new Map();
function point(e){return {x:e.clientX,y:e.clientY,touch:e.pointerType==="touch"}}
canvas.oncontextmenu=e=>e.preventDefault();
canvas.onpointerdown=e=>{
  if(mode!=="play")return;
  canvas.setPointerCapture(e.pointerId);
  const pt=point(e);
  pointers.set(e.pointerId,pt);aim=pt;
  shooting=pointers.size===1&&e.button===0&&!e.shiftKey;
  if(shooting&&cooldown<=0)fire();
};
canvas.onpointermove=e=>{
  if(mode!=="play")return;
  const old=pointers.get(e.pointerId),pt=point(e);
  if(old){
    pointers.set(e.pointerId,pt);
    if(!shooting){
      const second=[...pointers.values()].find(o=>o!==pt);
      if(second){
        const last=hypot(old.x-second.x,old.y-second.y);
        if(last>4)zoom=clamp(zoom*hypot(pt.x-second.x,pt.y-second.y)/last,.56,1.6);
      }
      const k=second ? .004 : .009;
      yaw+=(pt.x-old.x)*k;pitch=clamp(pitch+(pt.y-old.y)*k,-1.5,1.5);
      lastTurn=time;
    }
  }
  aim=pt;
};
function release(e){
  pointers.delete(e.pointerId);shooting=false;
}
canvas.onpointerup=release;canvas.onpointercancel=release;canvas.onlostpointercapture=release;
canvas.onwheel=e=>{
  if(mode==="play"){e.preventDefault();zoom=clamp(zoom*Math.exp(-e.deltaY*.001),.56,1.6)}
};
let previous=0,textureAt=-1;
function frame(ms){
  const dt=clamp((ms-previous)/1000,0,.06);previous=ms;
  if(mode==="play"){
    tick(dt);
    if(lastTurn>=0&&time-textureAt>.065){
      const settled=time-lastTurn>.12;
      texture=globe(settled?460:158,yaw,pitch);textureAt=time;
      if(settled)lastTurn=-1;
    }
  }
  paintSky();
  if(mode==="title"||mode==="help")title(ms/1000);
  else renderPlay();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
