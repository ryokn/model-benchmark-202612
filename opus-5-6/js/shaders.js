// GLSL ES 3.00 のシェーダー集
(function () {
  'use strict';
  const AK = window.AK;
  const H = '#version 300 es\nprecision highp float;\nprecision highp samplerCube;\n';

  const NOISE = `
float hash(vec3 p){ p=fract(p*vec3(.1031,.1030,.0973)); p+=dot(p,p.yxz+33.33); return fract((p.x+p.y)*p.z); }
float noise(vec3 p){ vec3 i=floor(p),f=fract(p); f=f*f*f*(f*(f*6.-15.)+10.);
  return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z); }
const mat3 ROT=mat3(.00,.80,.60,-.80,.36,-.48,-.60,-.48,.64);
float fbm(vec3 p,int o){ float a=.5,s=0.; for(int i=0;i<o;i++){ s+=a*noise(p); p=ROT*p*2.03; a*=.5; } return s; }
`;

  const FULL_VS = H + `out vec2 uv; void main(){ uv=vec2((gl_VertexID<<1)&2,gl_VertexID&2); gl_Position=vec4(uv*2.-1.,0.,1.); }`;

  const S = {};

  // --- 起動時の焼き込み ---
  S.bakeSky = [FULL_VS, H + NOISE + `
in vec2 uv; uniform mat3 uFace; out vec4 o;
void main(){
  vec3 d=normalize(uFace*vec3(uv*2.-1.,1.));
  vec3 ax=normalize(vec3(.35,.85,-.4)); float band=dot(d,ax);
  vec3 w=vec3(fbm(d*2.2+3.,4),fbm(d*2.2+11.,4),fbm(d*2.2+19.,4))-.5;
  float n=fbm(d*3.+w*2.2,6), m=fbm(d*5.+w*1.4+40.,6);
  float g=exp(-pow((band+(n-.5)*.35)/.33,2.));
  float dust=smoothstep(.38,.66,m)*exp(-pow(band/.17,2.));
  vec3 c=vec3(.0035,.0045,.011);
  c+=g*n*n*vec3(.066,.038,.044);
  c+=g*pow(m,3.)*vec3(.20,.085,.045);
  c+=pow(smoothstep(.42,.8,fbm(d*1.7+w+70.,5)),2.)*vec3(.012,.07,.10);
  c*=1.-.8*dust;
  o=vec4(c,1.);
}`];

  S.bakePlanet = [FULL_VS, H + NOISE + `
in vec2 uv; uniform mat3 uFace; uniform int uMode; out vec4 o;
float height(vec3 d){
  vec3 w=vec3(fbm(d*1.6+5.,4),fbm(d*1.6+17.,4),fbm(d*1.6+29.,4))-.5;
  float h=fbm(d*1.55+w*1.5+2.3,8);
  float r=1.-abs(2.*fbm(d*4.2+w*2.+50.,7)-1.);
  return h+(r-.72)*.16*smoothstep(.46,.6,h);
}
void main(){
  vec3 d=normalize(uFace*vec3(uv*2.-1.,1.));
  float h=height(d), sea=.505, land=smoothstep(sea-.002,sea+.004,h);
  float lat=abs(d.y), moist=fbm(d*3.1+80.,5), e=clamp((h-sea)/.2,0.,1.);
  if(uMode==0){
    float dp=clamp((sea-h)/.16,0.,1.);
    vec3 water=mix(vec3(.025,.21,.215),vec3(.004,.032,.075),pow(dp,.45));
    vec3 dry=vec3(.33,.165,.075), green=vec3(.055,.105,.035), rock=vec3(.17,.125,.10);
    vec3 l=mix(dry,green,smoothstep(.40,.56,moist+.12*(lat-.3)));
    l=mix(l,vec3(.42,.27,.14),smoothstep(.045,.0,e)*.7);
    l=mix(l,rock,smoothstep(.35,.62,e)); l=mix(l,vec3(.75,.77,.8),smoothstep(.66,.86,e+.25*lat));
    l*=.72+.56*fbm(d*22.,4);
    float ice=smoothstep(.80,.88,lat+.12*(fbm(d*6.,5)-.5)+.05*e);
    vec3 c=mix(mix(water,l,land),vec3(.70,.76,.80),ice);
    o=vec4(c,max(land,ice));
  } else {
    float pop=smoothstep(.47,.64,fbm(d*3.6+120.,4))*smoothstep(.5,.03,e)*land*smoothstep(.82,.6,lat);
    float spk=pow(noise(d*95.),5.)*1.6+pow(noise(d*210.+7.),7.)*2.4+.35*pow(noise(d*28.),3.);
    float web=pow(1.-abs(2.*noise(d*34.+3.)-1.),14.)*.35;
    vec3 w=vec3(fbm(d*2.+200.,4),fbm(d*2.+211.,4),fbm(d*2.+223.,4))-.5;
    vec3 q=vec3(d.x,d.y*2.1,d.z);
    float cl=fbm(q*2.3+w*2.6+300.,8);
    cl=smoothstep(.50,.72,cl+.05*sin(d.y*11.));
    o=vec4(h,clamp(pop*(spk+web),0.,1.),cl,1.);
  }
}`];

  // --- 背景 ---
  S.sky = [H + `uniform mat4 uInv; out vec3 vD; void main(){ vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2)*2.-1.;
  vec4 a=uInv*vec4(p,-1.,1.), b=uInv*vec4(p,1.,1.); vD=b.xyz/b.w-a.xyz/a.w; gl_Position=vec4(p,1.,1.); }`,
  H + `in vec3 vD; uniform samplerCube uSky; uniform vec3 uSun; out vec4 o;
void main(){ vec3 d=normalize(vD); vec3 c=texture(uSky,d).rgb; float s=max(dot(d,uSun),0.);
  c+=vec3(1.,.72,.42)*(pow(s,2200.)*30.+pow(s,220.)*.8+pow(s,18.)*.07); o=vec4(c,1.); }`];

  S.stars = [H + `layout(location=0) in vec4 aP; layout(location=1) in vec3 aC; uniform mat4 uVP; uniform vec3 uEye; uniform float uPx,uT; out vec3 vC;
void main(){ gl_Position=uVP*vec4(uEye+aP.xyz*300.,1.); gl_Position.z=gl_Position.w*.99999; gl_PointSize=max(1.,aP.w*uPx);
  vC=aC*(.8+.2*sin(uT*(1.+aP.w)+aP.x*90.)); }`,
  H + `in vec3 vC; out vec4 o; void main(){ float r=length(gl_PointCoord-.5)*2.; o=vec4(vC*smoothstep(1.,.1,r),0.); }`];

  // --- 惑星 ---
  S.planet = [H + `layout(location=0) in vec3 aP; uniform mat4 uVP; uniform float uR; out vec3 vN; void main(){ vN=aP; gl_Position=uVP*vec4(aP*uR,1.); }`,
  H + NOISE + `
in vec3 vN; uniform samplerCube uA,uB; uniform vec3 uSun,uEye; uniform float uR,uT,uSpin,uHp; uniform vec4 uScar[12]; out vec4 o;
vec3 spin(vec3 v,float a){ float c=cos(a),s=sin(a); return vec3(c*v.x-s*v.z,v.y,s*v.x+c*v.z); }
void main(){
  vec3 N=normalize(vN), P=N*uR, E=normalize(uEye-P), L=spin(N,uSpin);
  vec4 A=texture(uA,L), B=texture(uB,L);
  // 高さから法線を作る
  vec3 t=normalize(cross(abs(L.y)<.99?vec3(0,1,0):vec3(1,0,0),L)), b=cross(L,t); float e=.0035;
  float hx=texture(uB,L+t*e).r-texture(uB,L-t*e).r, hy=texture(uB,L+b*e).r-texture(uB,L-b*e).r;
  vec3 nL=normalize(L-(t*hx+b*hy)*5.*A.a), n=spin(nL,-uSpin);
  float ndl0=dot(N,uSun), ndl=dot(n,uSun), day=smoothstep(-.12,.22,ndl0);
  vec3 sunC=mix(vec3(1.25,.42,.14),vec3(1.32,1.2,1.05),smoothstep(-.02,.38,ndl0))*1.25;
  vec3 Lc=spin(N,uSpin+uT*.004); float cl=texture(uB,Lc).b;
  float sh=texture(uB,normalize(Lc+spin(uSun,uSpin+uT*.004)*.018)).b;
  vec3 c=A.rgb*(max(ndl,0.)*sunC*(1.-.6*sh)+vec3(.012,.018,.032));
  float rl=max(dot(reflect(-uSun,N),E),0.), sp=pow(rl,130.)*.5+pow(rl,18.)*.07;
  c+=(1.-A.a)*sp*sunC*(1.-sh)*day;
  c=mix(c,vec3(.86,.88,.92)*(max(ndl0*.9+.08,0.)*sunC*.62+vec3(.008,.012,.020)),cl*.88);
  // 夜側の街明かり。地表HPが減ると暗くなる
  float city=B.g*(1.-day)*(1.-.75*cl);
  float blk=smoothstep(uHp-.12,uHp+.12,noise(L*5.+9.));
  c+=city*vec3(1.9,.98,.36)*2.3*(1.-blk);
  // 防衛に失敗した星は焼け、地割れだけが光る
  float dead=smoothstep(.02,0.,uHp); if(dead>0.){ vec3 q=L+(vec3(fbm(L*4.,4),fbm(L*4.+9.,4),fbm(L*4.+18.,4))-.5)*.55; float cr=pow(1.-abs(2.*noise(q*7.)-1.),16.)+pow(1.-abs(2.*noise(q*17.+4.)-1.),12.)*.45;
    c=mix(c,A.rgb*.12*max(ndl,0.)+vec3(2.2,.42,.06)*cr*(.5+.5*noise(L*4.+uT*.3)),dead*.9); }
  // 着弾痕
  for(int i=0;i<12;i++){ float k=uScar[i].w; if(k<=0.) continue; float d=distance(L,uScar[i].xyz);
    if(d<.34){ float r=d+(.05*noise(L*24.)-.025); float hot=smoothstep(.13,.0,r)*k;
      c=mix(c,vec3(.012,.009,.008),smoothstep(.17,.03,r)*min(1.,k*3.)*.85);
      c+=vec3(3.4,.75,.12)*hot*hot*(.35+noise(L*60.+uT*.4))+vec3(1.,.28,.06)*smoothstep(.012,.0,abs(r-(.34-.3*k)*.9))*max(0.,k-.55)*3.; } }
  float f=1.-max(dot(N,E),0.);
  c+=mix(vec3(.95,.34,.12),vec3(.16,.42,.72),smoothstep(-.05,.35,ndl0))*pow(f,2.6)*smoothstep(-.2,.3,ndl0)*.85;
  o=vec4(c,1.);
}`];

  S.atmo = [H + `layout(location=0) in vec3 aP; uniform mat4 uVP; uniform float uR; out vec3 vP; void main(){ vP=aP*uR*1.32; gl_Position=uVP*vec4(vP,1.); }`,
  H + `in vec3 vP; uniform vec3 uSun,uEye; uniform float uR; out vec4 o;
void main(){ vec3 d=normalize(vP-uEye); vec3 q=uEye-d*dot(uEye,d); float b=length(q); 
  float h=(b-uR)/uR; float a=h<0.?0.:exp(-h*21.); a*=smoothstep(.30,.12,h);
  float s=dot(q/b,uSun); vec3 c=mix(vec3(1.,.34,.10),vec3(.18,.46,.82),smoothstep(-.1,.42,s));
  o=vec4(c*a*smoothstep(-.42,.38,s)*.95,0.); }`];

  S.shield = [H + `layout(location=0) in vec3 aP; layout(location=1) in vec3 aB; uniform mat4 uVP; uniform float uR; out vec3 vN,vB; void main(){ vN=aP; vB=aB; gl_Position=uVP*vec4(aP*uR,1.); }`,
  H + `in vec3 vN,vB; uniform vec3 uEye; uniform float uR,uT,uS,uBreak; uniform vec4 uHit[8]; out vec4 o;
void main(){ vec3 N=normalize(vN),E=normalize(uEye-N*uR); float m=max(vB.x,max(vB.y,vB.z)), mn=min(vB.x,min(vB.y,vB.z)), md=1.-m-mn;
  float ed=m-md, w=fwidth(ed)*1.2; float line=1.-smoothstep(w*.5,w*1.5+.03,ed);
  float f=pow(1.-abs(dot(N,E)),2.5);
  vec3 col=mix(vec3(1.,.27,.1),vec3(.30,.95,.72),smoothstep(.12,.55,uS));
  float a=(f*.075+line*(.020+f*.13))*(uS>0.?(.45+.55*uS):0.);
  float sweep=smoothstep(.03,0.,abs(fract(N.y*.5-uT*.03)-.5)-.006); a+=line*sweep*.08*step(.001,uS);
  for(int i=0;i<8;i++){ float t=uHit[i].w; if(t<0.) continue; float d=acos(clamp(dot(N,uHit[i].xyz),-1.,1.));
    float k=max(0.,1.-t/1.1); float ring=smoothstep(.16,0.,abs(d-t*.95)); a+=k*k*(ring*(.12+line*1.1)+smoothstep(.34,0.,d)*(.25+line*1.6)); }
  a+=uBreak*(line*1.8+.12)*step(fract(sin(dot(floor(N*9.),vec3(12.9,78.2,37.7)))*43758.5),uBreak);
  o=vec4(col*a,0.); }`];

  // --- 機体・岩（インスタンス描画） ---
  S.mesh = [H + `layout(location=0) in vec3 aP; layout(location=1) in vec3 aN; layout(location=2) in vec4 aC;
layout(location=3) in mat4 iM; layout(location=7) in vec4 iT; layout(location=8) in vec4 iF; uniform mat4 uVP; out vec3 vP,vN; out vec4 vC,vF; 
void main(){ vec4 p=iM*vec4(aP,1.); vP=p.xyz; vN=mat3(iM)*aN; vC=vec4(aC.rgb*iT.rgb,aC.a*iT.a); vF=iF; gl_Position=uVP*p; }`,
  H + `in vec3 vP,vN; in vec4 vC,vF; uniform vec3 uEye,uSun; uniform float uR; out vec4 o;
void main(){ vec3 N=normalize(vN),E=normalize(uEye-vP); if(dot(N,E)<0.) N=-N;
  float al=dot(vP,uSun), pd=length(vP-uSun*al); float sh=al>0.?1.:smoothstep(uR*.96,uR*1.06,pd); // 惑星の影
  float d=max(dot(N,uSun),0.); vec3 H=normalize(E+uSun);
  vec3 up=-normalize(vP); float r=length(vP); float pl=max(dot(N,up)*.5+.5,0.)*uR*uR/(r*r);
  float lit=smoothstep(-.3,.6,dot(-up,uSun));
  vec3 c=vC.rgb*(d*sh*vec3(1.75,1.55,1.3)+pl*lit*vec3(.30,.52,.66)+vec3(.10,.105,.13));
  c+=pow(max(dot(N,H),0.),40.)*sh*.5*vec3(1.,.9,.75);
  c+=vC.rgb*vC.a+vF.rgb*pow(1.-max(dot(N,E),0.),2.2);
  c=mix(c,vec3(3.2,2.7,2.2),vF.a); o=vec4(c,1.); }`];

  // --- 太さのある線（弾道・軌道・光線） ---
  S.line = [H + `layout(location=0) in vec3 iA; layout(location=1) in vec3 iB; layout(location=2) in vec4 iCa; layout(location=3) in vec4 iCb; layout(location=4) in float iW;
uniform mat4 uVP; uniform vec2 uRes; uniform float uPx,uFocal; out vec4 vC; out float vS;
void main(){ int k=gl_VertexID; float t=(k==1||k==3||k==4)?1.:0., s=(k==2||k==4||k==5)?1.:-1.;
  vec4 a=uVP*vec4(iA,1.), b=uVP*vec4(iB,1.); const float n=.2;
  if(a.w<n&&b.w<n){ gl_Position=vec4(2.,2.,2.,1.); vC=vec4(0.); vS=0.; return; }
  if(a.w<n) a=mix(a,b,(n-a.w)/(b.w-a.w)); if(b.w<n) b=mix(b,a,(n-b.w)/(a.w-b.w));
  vec2 pa=a.xy/a.w*uRes*.5, pb=b.xy/b.w*uRes*.5, d=pb-pa; float l=length(d); d=l>1e-3?d/l:vec2(1.,0.);
  vec4 c=t<.5?a:b; float w=iW*uFocal/c.w, mw=1.1*uPx, fade=min(1.,w/mw); w=max(w,mw);
  vec2 off=(vec2(-d.y,d.x)*s+d*(t*2.-1.)*.5)*w; c.xy+=off/uRes*2.*c.w; gl_Position=c; vC=(t<.5?iCa:iCb)*mix(.55,1.,fade); vS=s; }`,
  H + `in vec4 vC; in float vS; out vec4 o; void main(){ float x=abs(vS); float a=(1.-x)*(1.-x)+smoothstep(.45,.1,x)*.8; o=vec4(vC.rgb*vC.a*a,0.); }`];

  // --- パーティクル（常にカメラを向く板） ---
  S.part = [H + `layout(location=0) in vec4 iP; layout(location=1) in vec4 iC; layout(location=2) in vec2 iK; uniform mat4 uVP; uniform vec3 uRt,uUp; out vec4 vC; out vec2 vU; flat out vec2 vK;
void main(){ vec2 q=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1.; vU=q; vC=iC; vK=iK; float c=cos(iK.y),s=sin(iK.y); vec2 r=vec2(c*q.x-s*q.y,s*q.x+c*q.y)*iP.w;
  gl_Position=uVP*vec4(iP.xyz+uRt*r.x+uUp*r.y,1.); }`,
  H + NOISE + `in vec4 vC; in vec2 vU; flat in vec2 vK; out vec4 o;
void main(){ float r=length(vU); if(r>1.) discard; int k=int(vK.x+.5); float a;
  if(k==0){ a=pow(1.-r,2.2); o=vec4(vC.rgb*vC.a*a,0.); }
  else if(k==1){ a=smoothstep(.80,.955,r)*smoothstep(1.,.95,r)+.06*smoothstep(.5,.95,r)*smoothstep(1.,.95,r); o=vec4(vC.rgb*vC.a*a,0.); }
  else if(k==2){ float n=noise(vec3(vU*2.2,vK.y*7.))*.65+noise(vec3(vU*5.,vK.y*3.))*.35; a=smoothstep(1.,.15,r+n*.55)*vC.a; o=vec4(vC.rgb*a*(.5+n),a*.55); }
  else { float s=max(0.,1.-abs(vU.x)*(1.+22.*abs(vU.y)))*max(0.,1.-abs(vU.y)*(1.+22.*abs(vU.x))); a=s+pow(1.-r,5.); o=vec4(vC.rgb*vC.a*a,0.); } }`];

  // --- 後処理 ---
  S.down = [FULL_VS, H + `in vec2 uv; uniform sampler2D uTex; uniform vec2 uTx; uniform float uTh; out vec4 o;
void main(){ vec3 c=texture(uTex,uv).rgb*4.; c+=texture(uTex,uv+uTx).rgb+texture(uTex,uv-uTx).rgb+texture(uTex,uv+vec2(uTx.x,-uTx.y)).rgb+texture(uTex,uv+vec2(-uTx.x,uTx.y)).rgb; c/=8.;
  if(uTh>0.){ float l=max(c.r,max(c.g,c.b)); c*=max(0.,l-uTh)/max(l,1e-4); c=min(c,vec3(14.)); } o=vec4(c,1.); }`];
  S.up = [FULL_VS, H + `in vec2 uv; uniform sampler2D uTex; uniform vec2 uTx; uniform float uK; out vec4 o;
void main(){ vec3 c=vec3(0.); c+=texture(uTex,uv+vec2(-2.,0.)*uTx).rgb+texture(uTex,uv+vec2(2.,0.)*uTx).rgb+texture(uTex,uv+vec2(0.,2.)*uTx).rgb+texture(uTex,uv+vec2(0.,-2.)*uTx).rgb;
  c+=2.*(texture(uTex,uv+uTx).rgb+texture(uTex,uv-uTx).rgb+texture(uTex,uv+vec2(uTx.x,-uTx.y)).rgb+texture(uTex,uv+vec2(-uTx.x,uTx.y)).rgb); o=vec4(c/12.*uK,1.); }`];
  S.post = [FULL_VS, H + `in vec2 uv; uniform sampler2D uTex,uBloom; uniform vec3 uFx; uniform float uT,uAsp; out vec4 o; // uFx: 被弾, 時滞, 暗転
vec3 aces(vec3 x){ return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.); }
void main(){ vec2 c=uv-.5; float r2=dot(c*vec2(uAsp,1.),c*vec2(uAsp,1.)); vec2 ab=c*r2*(.0012+uFx.x*.014);
  vec3 s=vec3(texture(uTex,uv+ab).r,texture(uTex,uv).g,texture(uTex,uv-ab).b);
  s+=vec3(texture(uBloom,uv+ab).r,texture(uBloom,uv).g,texture(uBloom,uv-ab).b);
  s*=1.-.5*smoothstep(.12,.95,r2); s+=vec3(.30,.03,.008)*uFx.x*smoothstep(.16,.95,r2);
  float g=dot(s,vec3(.3,.55,.15)); s=mix(s,vec3(g)*vec3(.72,.95,1.18),uFx.y*.62); s*=1.-uFx.z;
  s=pow(aces(s),vec3(1./2.2)); s+=(fract(sin(dot(gl_FragCoord.xy+fract(uT)*61.,vec2(12.9898,78.233)))*43758.5453)-.5)*.016; o=vec4(s,1.); }`];

  AK.SHADERS = S;
})();
