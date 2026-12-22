// WebGL2 の描画。ゲーム状態を読むだけで書き換えない。
(function (OG) {
  'use strict';
  const V = OG.V, M = OG.M;
  const SUN = V.norm([0.7, 0.35, 0.62]);

  const NOISE = `
float hash(vec3 p){p=fract(p*0.3183099+vec3(0.1,0.2,0.3));p*=17.0;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
float noise(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.0-2.0*f);
 return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
            mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z);}
float fbm(vec3 p){float s=0.0,a=0.5;for(int i=0;i<5;i++){s+=a*noise(p);p=p*2.03+vec3(1.7,9.2,3.1);a*=0.5;}return s;}
`;

  const SKY_VS = `#version 300 es
const vec2 P[3]=vec2[3](vec2(-1,-1),vec2(3,-1),vec2(-1,3));
out vec2 vN;
void main(){vN=P[gl_VertexID];gl_Position=vec4(vN,0.0,1.0);}`;
  const SKY_FS = `#version 300 es
precision highp float;
in vec2 vN;out vec4 o;
uniform vec3 uR,uU,uF,uSun;uniform vec2 uTan;
${NOISE}
void main(){
 vec3 d=normalize(uF+uR*vN.x*uTan.x+uU*vN.y*uTan.y);
 float n=fbm(d*2.2),m=fbm(d*4.5+7.0);
 vec3 c=vec3(0.008,0.012,0.028);
 c+=vec3(0.10,0.03,0.16)*smoothstep(0.45,0.8,n);
 c+=vec3(0.0,0.07,0.12)*smoothstep(0.5,0.85,m);
 float s=max(dot(d,uSun),0.0);
 c+=vec3(1.0,0.75,0.45)*(pow(s,900.0)*1.6+pow(s,40.0)*0.18);
 o=vec4(c,1.0);
}`;

  const MESH_VS = `#version 300 es
layout(location=0) in vec3 aPos;layout(location=1) in vec3 aNormal;layout(location=2) in vec3 aColor;layout(location=3) in float aEmit;
uniform mat4 uVP,uModel;
out vec3 vN,vW,vC;out float vE;
void main(){vec4 w=uModel*vec4(aPos,1.0);vW=w.xyz;vN=mat3(uModel)*aNormal;vC=aColor;vE=aEmit;gl_Position=uVP*w;}`;
  const MESH_FS = `#version 300 es
precision highp float;
in vec3 vN,vW,vC;in float vE;out vec4 o;
uniform vec3 uSun,uEye,uTint,uGlow;uniform float uFlash;
void main(){
 vec3 n=normalize(vN),v=normalize(uEye-vW);
 float d=max(dot(n,uSun),0.0);
 float fill=max(dot(n,-uSun),0.0);
 float rim=pow(1.0-max(dot(n,v),0.0),3.0);
 vec3 base=vC*uTint;
 vec3 c=base*(0.24+d*0.95)+base*vec3(0.15,0.3,0.6)*fill*0.5+vec3(0.25,0.4,0.7)*rim*0.45;
 c=mix(c,base*1.4,vE);
 c+=uGlow;
 c=mix(c,vec3(1.0),uFlash);
 o=vec4(c,1.0);
}`;

  const PLANET_FS = `#version 300 es
precision highp float;
in vec3 vN,vW,vC;in float vE;out vec4 o;
uniform vec3 uSun,uEye;uniform float uTime,uDamage;
${NOISE}
vec3 spin(vec3 p,float a){float c=cos(a),s=sin(a);return vec3(c*p.x+s*p.z,p.y,c*p.z-s*p.x);}
void main(){
 vec3 n=normalize(vN),v=normalize(uEye-vW);
 vec3 p=spin(n,uTime*0.025);
 float h=fbm(p*2.6+fbm(p*5.0)*0.6);
 float land=smoothstep(0.515,0.535,h);
 vec3 sea=mix(vec3(0.015,0.07,0.2),vec3(0.03,0.22,0.36),smoothstep(0.4,0.53,h));
 vec3 ground=mix(vec3(0.07,0.26,0.11),vec3(0.42,0.34,0.18),smoothstep(0.55,0.66,h));
 ground=mix(ground,vec3(0.4,0.36,0.33),smoothstep(0.66,0.74,h));
 float ice=smoothstep(0.78,0.88,abs(p.y)+noise(p*9.0)*0.12);
 vec3 base=mix(mix(sea,ground,land),vec3(0.82,0.88,0.95),ice);
 float cloud=smoothstep(0.5,0.75,fbm(spin(n,uTime*0.05)*4.0+vec3(3.0)));
 float ndl=dot(n,uSun);
 float day=smoothstep(-0.15,0.4,ndl);
 vec3 c=base*(0.07+max(ndl,0.0)*1.15);
 float spec=pow(max(dot(reflect(-uSun,n),v),0.0),40.0);
 c+=vec3(1.0,0.85,0.6)*spec*(1.0-land)*(1.0-cloud)*0.6;
 float city=step(0.73,noise(p*38.0))*smoothstep(0.45,0.6,fbm(p*9.0))*land*(1.0-ice);
 c+=vec3(1.0,0.7,0.3)*city*(1.0-day)*(1.0-cloud*0.8)*0.9;
 c=mix(c,vec3(0.95,0.97,1.0)*(0.08+max(ndl,0.0)),cloud*0.75);
 // 被害が大きいほど地表に燃える亀裂が出る
 float crack=smoothstep(0.035,0.0,abs(noise(p*7.0)-0.5))*smoothstep(1.0-uDamage*0.75,1.05-uDamage*0.6,fbm(p*3.0+11.0)+0.2);
 c+=vec3(1.0,0.3,0.05)*crack*(0.9+0.4*sin(uTime*3.0));
 float rim=pow(1.0-max(dot(n,v),0.0),2.5);
 c+=vec3(0.2,0.5,1.0)*rim*(0.15+day*0.85);
 o=vec4(c,1.0);
}`;

  const ATMO_FS = `#version 300 es
precision highp float;
in vec3 vN,vW,vC;in float vE;out vec4 o;
uniform vec3 uSun,uEye;
void main(){
 vec3 ray=normalize(vW-uEye);
 float d=length(cross(ray,-uEye));
 float g=pow(clamp((11.6-d)/1.7,0.0,1.0),2.0);
 vec3 closest=normalize(uEye+ray*dot(-uEye,ray));
 float lit=0.2+0.8*smoothstep(-0.4,0.6,dot(closest,uSun));
 o=vec4(vec3(0.22,0.52,1.0)*g*lit*1.1,1.0);
}`;

  const SHIELD_FS = `#version 300 es
precision highp float;
in vec3 vN,vW,vC;in float vE;out vec4 o;
uniform vec3 uEye;uniform float uTime,uStrength;uniform vec4 uHits[8];
float hexEdge(vec2 p){
 const vec2 s=vec2(1.0,1.732);
 vec2 a=mod(p,s)-s*0.5,b=mod(p-s*0.5,s)-s*0.5;
 vec2 g=dot(a,a)<dot(b,b)?a:b;g=abs(g);
 return smoothstep(0.42,0.5,max(dot(g,normalize(s)),g.x));
}
void main(){
 vec3 n=normalize(vN),v=normalize(uEye-vW);
 float facing=abs(dot(n,v));
 float fres=pow(1.0-facing,3.0);
 vec3 w=abs(n);w=pow(w,vec3(8.0));w/=w.x+w.y+w.z;
 float hex=hexEdge(n.yz*13.0)*w.x+hexEdge(n.zx*13.0)*w.y+hexEdge(n.xy*13.0)*w.z;
 float ripple=0.0;
 for(int i=0;i<8;i++){
  float age=uTime-uHits[i].w;
  if(age<0.0||age>1.1)continue;
  float a=acos(clamp(dot(n,uHits[i].xyz),-1.0,1.0));
  float ring=exp(-pow((a-age*1.3)*9.0,2.0))+exp(-a*a*20.0)*0.8;
  ripple+=ring*(1.0-age/1.1);
 }
 float a=uStrength*(fres*0.55+hex*(0.025+fres*0.2))+ripple*(0.55+hex*1.4);
 vec3 col=mix(vec3(1.0,0.35,0.25),vec3(0.25,0.7,1.0),smoothstep(0.1,0.6,uStrength));
 col=mix(col,vec3(0.8,0.95,1.0),clamp(ripple,0.0,1.0));
 o=vec4(col*a,1.0);
}`;

  const GLOW_VS = `#version 300 es
layout(location=0) in vec3 aPos;layout(location=1) in vec2 aUv;layout(location=2) in vec4 aColor;
uniform mat4 uVP;out vec2 vU;out vec4 vC;
void main(){vU=aUv;gl_Position=uVP*vec4(aPos,1.0);vC=vec4(aColor.rgb,aColor.a*mix(0.12,1.0,smoothstep(6.0,28.0,gl_Position.w)));}`;
  const GLOW_FS = `#version 300 es
precision mediump float;
in vec2 vU;in vec4 vC;out vec4 o;
void main(){
 float r=length(vU);
 float a=max(1.0-r,0.0);
 o=vec4((vC.rgb*a*a+vec3(a*a*a*a*0.35))*vC.a,1.0);
}`;

  function compile(gl, vs, fs) {
    const prog = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('shader: ' + gl.getShaderInfoLog(s));
      gl.attachShader(prog, s);
    }
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error('link: ' + gl.getProgramInfoLog(prog));
    const u = {};
    const n = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) {
      const name = gl.getActiveUniform(prog, i).name;
      u[name.replace('[0]', '')] = gl.getUniformLocation(prog, name);
    }
    return { prog, u };
  }

  // ---- メッシュ生成 --------------------------------------------------

  // 三角形の寄せ集め。面ごとに法線を持つ（フラットシェーディング）
  class Builder {
    constructor() { this.data = []; }
    tri(a, b, c, color, emit) {
      const n = V.norm(V.cross(V.sub(b, a), V.sub(c, a)));
      for (const p of [a, b, c]) this.data.push(p[0], p[1], p[2], n[0], n[1], n[2], color[0], color[1], color[2], emit || 0);
    }
    // 中心から外向きになるよう頂点順を直してから追加する
    face(a, b, c, center, color, emit) {
      const n = V.cross(V.sub(b, a), V.sub(c, a));
      const mid = V.scale(V.add(V.add(a, b), c), 1 / 3);
      if (V.dot(n, V.sub(mid, center)) < 0) this.tri(a, c, b, color, emit);
      else this.tri(a, b, c, color, emit);
    }
    box(c, h, color, emit) {
      const p = (x, y, z) => [c[0] + x * h[0], c[1] + y * h[1], c[2] + z * h[2]];
      const quads = [
        [p(1, -1, -1), p(1, 1, -1), p(1, 1, 1), p(1, -1, 1)], [p(-1, -1, -1), p(-1, -1, 1), p(-1, 1, 1), p(-1, 1, -1)],
        [p(-1, 1, -1), p(-1, 1, 1), p(1, 1, 1), p(1, 1, -1)], [p(-1, -1, -1), p(1, -1, -1), p(1, -1, 1), p(-1, -1, 1)],
        [p(-1, -1, 1), p(1, -1, 1), p(1, 1, 1), p(-1, 1, 1)], [p(-1, -1, -1), p(-1, 1, -1), p(1, 1, -1), p(1, -1, -1)],
      ];
      for (const q of quads) { this.face(q[0], q[1], q[2], c, color, emit); this.face(q[0], q[2], q[3], c, color, emit); }
    }
    // 底面の多角形と頂点からなる錐
    spike(base, tip, color, emit) {
      let center = [0, 0, 0];
      for (const p of base) center = V.add(center, p);
      center = V.scale(center, 1 / base.length);
      const inner = V.lerp(center, tip, 0.3);
      for (let i = 0; i < base.length; i++) {
        const a = base[i], b = base[(i + 1) % base.length];
        this.face(a, b, tip, inner, color, emit);
        this.face(a, b, center, inner, color, emit);
      }
    }
  }

  function icosphere(level) {
    const t = (1 + Math.sqrt(5)) / 2;
    const verts = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map(V.norm);
    let faces = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
    for (let l = 0; l < level; l++) {
      const cache = new Map();
      const mid = (a, b) => {
        const key = a < b ? a + '_' + b : b + '_' + a;
        if (!cache.has(key)) { cache.set(key, verts.length); verts.push(V.norm(V.add(verts[a], verts[b]))); }
        return cache.get(key);
      };
      const next = [];
      for (const [a, b, c] of faces) {
        const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a);
        next.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]);
      }
      faces = next;
    }
    return { verts, faces };
  }

  // 滑らかな法線の球（惑星・大気・シールド用）
  function smoothSphere(level, radius) {
    const s = icosphere(level), data = [];
    for (const f of s.faces) for (const i of f) {
      const p = s.verts[i];
      data.push(p[0] * radius, p[1] * radius, p[2] * radius, p[0], p[1], p[2], 1, 1, 1, 0);
    }
    return data;
  }

  function rockMesh(seed, color) {
    const s = icosphere(1), b = new Builder();
    let x = seed * 9301 + 49297;
    const rnd = () => ((x = (x * 9301 + 49297) % 233280) / 233280);
    const verts = s.verts.map((p) => V.scale(p, 0.72 + rnd() * 0.55));
    for (const [i, j, k] of s.faces) {
      const shade = 0.75 + rnd() * 0.45;
      const hot = rnd() < 0.1;
      b.tri(verts[i], verts[j], verts[k], hot ? [1.0, 0.42, 0.1] : V.scale(color, shade), hot ? 0.85 : 0);
    }
    return b.data;
  }

  function spiralMesh() {
    const b = new Builder(), hull = [0.6, 0.18, 0.75], wing = [0.34, 0.1, 0.5], glow = [1.0, 0.35, 0.95];
    const base = [[0.35, 0, -0.3], [0, 0.3, -0.3], [-0.35, 0, -0.3], [0, -0.3, -0.3]];
    b.spike(base, [0, 0, 1.2], hull);
    b.spike(base, [0, 0, -0.75], wing);
    for (const s of [-1, 1]) b.spike([[0.2 * s, 0.08, 0.2], [0.2 * s, -0.08, 0.2], [0.2 * s, 0, -0.5]], [1.35 * s, 0, -0.75], wing);
    b.box([0, 0, -0.72], [0.14, 0.14, 0.08], glow, 1);
    b.box([0, 0.24, 0.15], [0.09, 0.07, 0.22], glow, 1);
    return b.data;
  }

  function chargerMesh() {
    const b = new Builder(), hull = [0.85, 0.16, 0.12], dark = [0.35, 0.07, 0.07], glow = [1.0, 0.75, 0.2];
    const base = [[0.4, 0.4, -0.2], [-0.4, 0.4, -0.2], [-0.4, -0.4, -0.2], [0.4, -0.4, -0.2]];
    b.spike(base, [0, 0, 1.45], hull);
    b.spike(base, [0, 0, -0.7], dark);
    for (const [x, y] of [[1, 1], [-1, 1], [-1, -1], [1, -1]]) {
      b.spike([[0.2 * x, 0.4 * y, -0.2], [0.4 * x, 0.2 * y, -0.2], [0.2 * x, 0.2 * y, -0.5]], [0.95 * x, 0.95 * y, 0.45], dark);
    }
    b.box([0, 0, -0.72], [0.2, 0.2, 0.06], glow, 1);
    return b.data;
  }

  function gunshipMesh() {
    const b = new Builder(), hull = [0.42, 0.45, 0.5], dark = [0.22, 0.24, 0.3], glow = [1.0, 0.45, 0.2];
    b.box([0, 0, 0], [0.55, 0.32, 0.9], hull);
    b.box([0, 0.38, -0.2], [0.28, 0.14, 0.35], dark);
    for (const s of [-1, 1]) {
      b.box([0.85 * s, 0, -0.15], [0.18, 0.2, 0.75], dark);
      b.box([0.55 * s, 0, -0.1], [0.2, 0.06, 0.25], hull);
      b.box([0.85 * s, 0, -0.93], [0.11, 0.11, 0.04], glow, 1);
    }
    b.box([0, 0, 1.15], [0.1, 0.1, 0.35], dark);
    b.box([0, 0, 1.52], [0.13, 0.13, 0.04], glow, 1);
    b.box([0, 0.54, -0.1], [0.16, 0.03, 0.12], glow, 1);
    return b.data;
  }

  function bossMesh() {
    const b = new Builder(), hull = [0.3, 0.2, 0.38], plate = [0.45, 0.36, 0.5], glow = [1.0, 0.2, 0.5];
    const oct = [[0.55, 0, 0], [0, 0.34, 0], [-0.55, 0, 0], [0, -0.34, 0]];
    b.spike(oct, [0, 0, 1.15], hull);
    b.spike(oct, [0, 0, -0.85], hull);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2, x = Math.cos(a), y = Math.sin(a);
      b.box([x * 0.82, y * 0.82, -0.1], [0.13, 0.13, 0.2], i % 2 ? plate : hull);
      b.box([x * 0.82, y * 0.82, 0.12], [0.05, 0.05, 0.02], glow, 1);
      b.box([x * 0.55, y * 0.55, -0.18], [0.04 + Math.abs(x) * 0.18, 0.04 + Math.abs(y) * 0.18, 0.04], plate);
    }
    b.box([0, 0, 0.55], [0.2, 0.2, 0.12], glow, 1);
    for (const s of [-1, 1]) {
      b.spike([[0.3 * s, 0.1, -0.3], [0.3 * s, -0.1, -0.3], [0.3 * s, 0, 0.2]], [1.3 * s, 0, 0.75], plate);
      b.box([0.22 * s, 0, -0.82], [0.1, 0.1, 0.05], [0.6, 0.5, 1.0], 1);
    }
    return b.data;
  }

  function nodeMesh() {
    const b = new Builder(), glow = [0.35, 0.95, 1.0], frame = [0.4, 0.3, 0.5];
    const ring = [[0.55, 0, 0], [0, 0, 0.55], [-0.55, 0, 0], [0, 0, -0.55]];
    b.spike(ring, [0, 0.95, 0], glow, 0.8);
    b.spike(ring, [0, -0.95, 0], glow, 0.8);
    for (const s of [-1, 1]) { b.box([0.85 * s, 0, 0], [0.12, 0.3, 0.3], frame); b.box([0, 0, 0.85 * s], [0.3, 0.3, 0.12], frame); }
    return b.data;
  }

  function turretMesh() {
    const b = new Builder(), body = [0.75, 0.8, 0.88], panel = [0.12, 0.3, 0.65], glow = [0.35, 0.95, 1.0];
    b.box([0, 0, -0.1], [0.26, 0.26, 0.36], body);
    b.box([0, 0, 0.5], [0.08, 0.08, 0.34], body);
    b.box([0, 0, 0.86], [0.11, 0.11, 0.04], glow, 1);
    for (const s of [-1, 1]) {
      b.box([0.45 * s, 0, -0.15], [0.2, 0.025, 0.025], body);
      b.box([1.0 * s, 0, -0.15], [0.38, 0.02, 0.28], panel, 0.25);
    }
    b.box([0, 0.3, -0.25], [0.05, 0.05, 0.05], glow, 1);
    return b.data;
  }

  function crystalMesh() {
    const b = new Builder();
    const ring = [[0.6, 0, 0], [0, 0, 0.6], [-0.6, 0, 0], [0, 0, -0.6]];
    b.spike(ring, [0, 0.9, 0], [1, 1, 1], 0.55);
    b.spike(ring, [0, -0.9, 0], [1, 1, 1], 0.55);
    return b.data;
  }

  // ---- 描画本体 ------------------------------------------------------

  const COLORS = {
    meteor: [1.0, 0.5, 0.18], shard: [1.0, 0.55, 0.2], spiral: [0.95, 0.3, 1.0], charger: [1.0, 0.22, 0.15],
    gunship: [1.0, 0.55, 0.2], node: [0.3, 0.9, 1.0], boss: [1.0, 0.2, 0.55],
  };

  class Renderer {
    constructor(canvas) {
      const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'high-performance' });
      if (!gl) throw new Error('WebGL2 を利用できません');
      this.gl = gl;
      this.canvas = canvas;
      this.sun = SUN;
      this.particles = [];
      this.rings = [];
      this.hits = new Float32Array(32);
      for (let i = 0; i < 8; i++) this.hits[i * 4 + 3] = -99;
      this.hitIndex = 0;
      this.time = 0;
      this.glow = new Float32Array(9 * 6 * 9000);
      this.glowCount = 0;
      this.init();
    }

    // コンテキストが復帰したときも呼び直す
    init() {
      const gl = this.gl;
      this.sky = compile(gl, SKY_VS, SKY_FS);
      this.meshProg = compile(gl, MESH_VS, MESH_FS);
      this.planetProg = compile(gl, MESH_VS, PLANET_FS);
      this.atmoProg = compile(gl, MESH_VS, ATMO_FS);
      this.shieldProg = compile(gl, MESH_VS, SHIELD_FS);
      this.glowProg = compile(gl, GLOW_VS, GLOW_FS);
      this.emptyVao = gl.createVertexArray();
      this.meshes = {
        planet: this.upload(smoothSphere(5, OG.CFG.planetRadius)),
        atmo: this.upload(smoothSphere(4, 12)),
        shield: this.upload(smoothSphere(4, OG.CFG.shieldRadius)),
        meteor0: this.upload(rockMesh(3, [0.52, 0.4, 0.32])),
        meteor1: this.upload(rockMesh(11, [0.45, 0.38, 0.38])),
        meteor2: this.upload(rockMesh(27, [0.55, 0.44, 0.3])),
        spiral: this.upload(spiralMesh()),
        charger: this.upload(chargerMesh()),
        gunship: this.upload(gunshipMesh()),
        boss: this.upload(bossMesh()),
        node: this.upload(nodeMesh()),
        turret: this.upload(turretMesh()),
        crystal: this.upload(crystalMesh()),
      };
      this.glowVao = gl.createVertexArray();
      gl.bindVertexArray(this.glowVao);
      this.glowBuf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, this.glowBuf);
      gl.bufferData(gl.ARRAY_BUFFER, this.glow.byteLength, gl.DYNAMIC_DRAW);
      let off = 0;
      [[0, 3], [1, 2], [2, 4]].forEach(([loc, size]) => {
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 36, off);
        off += size * 4;
      });
      gl.bindVertexArray(null);

      // 星は固定位置の小さな点として持つ
      this.stars = [];
      let seed = 1234;
      const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
      for (let i = 0; i < 700; i++) {
        const y = rnd() * 2 - 1, a = rnd() * Math.PI * 2, r = Math.sqrt(1 - y * y);
        const warm = rnd();
        this.stars.push({
          pos: [r * Math.sin(a) * 260, y * 260, r * Math.cos(a) * 260],
          size: 0.35 + Math.pow(rnd(), 4) * 1.5,
          color: [0.7 + warm * 0.3, 0.8, 1.0 - warm * 0.35, 0.45 + rnd() * 0.55],
        });
      }
    }

    upload(data) {
      const gl = this.gl;
      const vao = gl.createVertexArray();
      gl.bindVertexArray(vao);
      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
      let off = 0;
      [3, 3, 3, 1].forEach((size, loc) => {
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 40, off);
        off += size * 4;
      });
      gl.bindVertexArray(null);
      return { vao, count: data.length / 10 };
    }

    resize(w, h, dpr) {
      this.canvas.width = Math.max(1, Math.round(w * dpr));
      this.canvas.height = Math.max(1, Math.round(h * dpr));
    }

    // ---- 演出 --------------------------------------------------------

    clearEffects() {
      this.particles.length = 0;
      this.rings.length = 0;
      for (let i = 0; i < 8; i++) this.hits[i * 4 + 3] = -99;
    }

    burst(pos, color, count, speed, size, life) {
      for (let i = 0; i < count && this.particles.length < 2200; i++) {
        const y = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2, r = Math.sqrt(1 - y * y);
        const s = speed * (0.25 + Math.random() * 0.75);
        this.particles.push({
          pos: pos.slice(), vel: [r * Math.cos(a) * s, y * s, r * Math.sin(a) * s],
          color, size: size * (0.5 + Math.random()), life: life * (0.5 + Math.random() * 0.7), age: 0,
        });
      }
    }

    explode(pos, radius, color) {
      this.burst(pos, color, Math.round(18 + radius * 18), 6 + radius * 4, 0.32 + radius * 0.12, 0.9);
      this.burst(pos, [1.0, 0.9, 0.6], Math.round(6 + radius * 5), 3 + radius * 2, 0.6 + radius * 0.25, 0.45);
      this.particles.push({ pos: pos.slice(), vel: [0, 0, 0], color, size: Math.min(12, radius * 2.8), life: 0.25, age: 0, flash: true });
      this.rings.push({ pos: pos.slice(), radius: radius, max: radius * 4.5, age: 0, life: 0.45, color });
    }

    shieldHit(pos) {
      const d = V.norm(pos), i = this.hitIndex * 4;
      this.hits[i] = d[0]; this.hits[i + 1] = d[1]; this.hits[i + 2] = d[2]; this.hits[i + 3] = this.time;
      this.hitIndex = (this.hitIndex + 1) % 8;
    }

    updateEffects(dt) {
      this.time += dt;
      let n = 0;
      for (const p of this.particles) {
        p.age += dt;
        if (p.age >= p.life) continue;
        p.pos = V.mad(p.pos, p.vel, dt);
        const drag = Math.max(0, 1 - dt * 2.2);
        p.vel = V.scale(p.vel, drag);
        this.particles[n++] = p;
      }
      this.particles.length = n;
      for (const r of this.rings) r.age += dt;
      this.rings = this.rings.filter((r) => r.age < r.life);
    }

    // ---- 光る板ポリ ----------------------------------------------------

    vert(p, u, v, c) {
      const d = this.glow, i = this.glowCount * 9;
      d[i] = p[0]; d[i + 1] = p[1]; d[i + 2] = p[2]; d[i + 3] = u; d[i + 4] = v;
      d[i + 5] = c[0]; d[i + 6] = c[1]; d[i + 7] = c[2]; d[i + 8] = c[3];
      this.glowCount++;
    }

    quad(a, b, c, d, uv, color) {
      if (this.glowCount + 6 > this.glow.length / 9) return;
      this.vert(a, uv[0], uv[1], color); this.vert(b, uv[2], uv[3], color); this.vert(c, uv[4], uv[5], color);
      this.vert(a, uv[0], uv[1], color); this.vert(c, uv[4], uv[5], color); this.vert(d, uv[6], uv[7], color);
    }

    sprite(pos, size, color, cam) {
      const r = V.scale(cam.right, size), u = V.scale(cam.up, size);
      this.quad(
        V.sub(V.sub(pos, r), u), V.sub(V.add(pos, r), u), V.add(V.add(pos, r), u), V.add(V.sub(pos, r), u),
        [-1, -1, 1, -1, 1, 1, -1, 1], color);
    }

    // a から b へ伸びる、カメラを向いた光の帯。capsule=true なら両端も丸く減衰する
    beam(a, b, width, color, cam, capsule) {
      const dir = V.sub(b, a);
      const side = V.scale(V.norm(V.cross(dir, V.sub(cam.eye, a))), width);
      const u = capsule ? 0.9 : 0;
      this.quad(V.sub(a, side), V.sub(b, side), V.add(b, side), V.add(a, side), [-u, -1, u, -1, u, 1, -u, 1], color);
    }

    // 隣り合う区間で端の頂点を共有し、継ぎ目のない輪にする
    circle(center, u, v, radius, width, color, cam, segments) {
      let prevA = null, prevB = null;
      for (let i = 0; i <= segments; i++) {
        const a = (i / segments) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
        const p = V.add(center, V.add(V.scale(u, c * radius), V.scale(v, s * radius)));
        const tangent = V.add(V.scale(u, -s), V.scale(v, c));
        const side = V.scale(V.norm(V.cross(tangent, V.sub(cam.eye, p))), width);
        const pa = V.sub(p, side), pb = V.add(p, side);
        if (prevA) this.quad(prevA, pa, pb, prevB, [0, -1, 0, -1, 0, 1, 0, 1], color);
        prevA = pa;
        prevB = pb;
      }
    }

    // ---- 描画 --------------------------------------------------------

    draw(mesh, prog, model) {
      const gl = this.gl;
      gl.uniformMatrix4fv(prog.u.uModel, false, model);
      gl.bindVertexArray(mesh.vao);
      gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
    }

    use(prog, cam) {
      const gl = this.gl;
      gl.useProgram(prog.prog);
      if (prog.u.uVP) gl.uniformMatrix4fv(prog.u.uVP, false, cam.viewProj);
      if (prog.u.uEye) gl.uniform3fv(prog.u.uEye, cam.eye);
      if (prog.u.uSun) gl.uniform3fv(prog.u.uSun, SUN);
    }

    mesh(name, model, tint, flash, glow) {
      const gl = this.gl, u = this.meshProg.u;
      gl.uniform3fv(u.uTint, tint || [1, 1, 1]);
      gl.uniform3fv(u.uGlow, glow || [0, 0, 0]);
      gl.uniform1f(u.uFlash, flash || 0);
      this.draw(this.meshes[name], this.meshProg, model);
    }

    render(game, cam) {
      const gl = this.gl;
      const t = this.time;
      const identity = M.basis([0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1], 1);
      gl.viewport(0, 0, this.canvas.width, this.canvas.height);
      gl.depthMask(true);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);
      gl.disable(gl.CULL_FACE);
      gl.useProgram(this.sky.prog);
      gl.uniform3fv(this.sky.u.uR, cam.right);
      gl.uniform3fv(this.sky.u.uU, cam.up);
      gl.uniform3fv(this.sky.u.uF, cam.fwd);
      gl.uniform3fv(this.sky.u.uSun, SUN);
      gl.uniform2f(this.sky.u.uTan, cam.tanX, cam.tanY);
      gl.bindVertexArray(this.emptyVao);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      // 不透明
      gl.enable(gl.DEPTH_TEST);
      this.use(this.planetProg, cam);
      gl.uniform1f(this.planetProg.u.uTime, t);
      gl.uniform1f(this.planetProg.u.uDamage, game ? 1 - game.hp / OG.CFG.maxHp : 0);
      this.draw(this.meshes.planet, this.planetProg, identity);

      this.use(this.meshProg, cam);
      if (game) this.drawObjects(game, t);

      // 加算合成
      gl.depthMask(false);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.enable(gl.CULL_FACE);
      gl.cullFace(gl.FRONT);
      this.use(this.atmoProg, cam);
      this.draw(this.meshes.atmo, this.atmoProg, identity);
      gl.cullFace(gl.BACK);
      const strength = game ? game.shield / OG.CFG.maxShield : 1;
      this.use(this.shieldProg, cam);
      gl.uniform1f(this.shieldProg.u.uTime, t);
      gl.uniform1f(this.shieldProg.u.uStrength, strength);
      gl.uniform4fv(this.shieldProg.u.uHits, this.hits);
      this.draw(this.meshes.shield, this.shieldProg, identity);
      gl.disable(gl.CULL_FACE);

      this.glowCount = 0;
      this.buildGlow(game, cam);
      this.use(this.glowProg, cam);
      gl.bindVertexArray(this.glowVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.glowBuf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.glow, 0, this.glowCount * 9);
      gl.drawArrays(gl.TRIANGLES, 0, this.glowCount);
      gl.bindVertexArray(null);
    }

    drawObjects(game, t) {
      for (const turret of game.turrets) {
        const flash = turret.flash > 0 ? [0.25, 0.5, 0.6] : null;
        this.mesh('turret', M.orient(turret.pos, turret.aim, 0.9), null, 0, flash);
      }
      for (const e of game.enemies) {
        const flash = e.hitFlash > 0 ? 0.35 : 0;
        const s = e.radius;
        if (e.type === 'meteor' || e.type === 'shard') {
          const r = V.perp(e.spinAxis);
          const right = V.rotate(r, e.spinAxis, e.age * 0.9 + e.phase);
          const fwd = V.cross(right, e.spinAxis);
          this.mesh('meteor' + e.variant, M.basis(e.pos, right, e.spinAxis, fwd, s), null, flash);
          continue;
        }
        const inward = V.scale(e.pos, -1);
        if (e.type === 'spiral') {
          this.mesh('spiral', M.orient(e.pos, V.len(e.vel) > 0.1 ? e.vel : inward, s, e.age * 2.5), null, flash);
        } else if (e.type === 'charger') {
          const blink = e.state === 'charge' && Math.sin(e.age * (26 - e.timer * 6)) > 0;
          this.mesh('charger', M.orient(e.pos, inward, s, e.state === 'dash' ? e.age * 9 : 0), null, flash, blink ? [0.7, 0.35, 0.0] : null);
        } else if (e.type === 'gunship') {
          this.mesh('gunship', M.orient(e.pos, inward, s), null, flash);
        } else if (e.type === 'node') {
          this.mesh('node', M.orient(e.pos, [Math.sin(t), 0.3, Math.cos(t)], s), null, flash);
        } else if (e.type === 'boss') {
          const tint = e.stage === 3 ? [1.3, 0.75, 0.7] : null;
          this.mesh('boss', M.orient(e.pos, inward, s * 1.05, t * 0.25), tint, flash * 0.6);
        }
      }
      for (const p of game.pickups) {
        if (p.life - p.age < 3.5 && Math.sin(p.age * 18) < -0.2) continue;
        const a = p.age * 2.2;
        this.mesh('crystal', M.basis(p.pos, [Math.cos(a), 0, -Math.sin(a)], [0, 1, 0], [Math.sin(a), 0, Math.cos(a)], 1.05), OG.POWERS[p.power].color);
      }
    }

    buildGlow(game, cam) {
      for (const s of this.stars) this.sprite(s.pos, s.size, s.color, cam);

      // 軌道リング
      OG.RINGS.forEach((ring) => {
        const u = V.perp(ring.axis), v = V.cross(ring.axis, u);
        this.circle([0, 0, 0], u, v, ring.radius, 0.09, [0.25, 0.7, 1.0, 0.55], cam, 140);
        for (let i = 0; i < 14; i++) {
          const a = this.time * ring.speed * 2.5 + (i / 14) * Math.PI * 2;
          const p = V.add(V.scale(u, Math.cos(a) * ring.radius), V.scale(v, Math.sin(a) * ring.radius));
          this.sprite(p, 0.22, [0.4, 0.85, 1.0, 0.7], cam);
        }
      });

      for (const r of this.rings) {
        const k = r.age / r.life;
        this.circle(r.pos, cam.right, cam.up, r.radius + (r.max - r.radius) * Math.sqrt(k), 0.3,
          [r.color[0], r.color[1], r.color[2], (1 - k) * 0.8], cam, 40);
      }
      for (const p of this.particles) {
        const k = 1 - p.age / p.life;
        this.sprite(p.pos, p.flash ? p.size * (1.3 - k * 0.3) : p.size * (0.4 + k * 0.6),
          [p.color[0], p.color[1], p.color[2], p.flash ? k * 0.7 : Math.min(1, k * 1.6)], cam);
      }
      if (!game) return;

      for (const turret of game.turrets) {
        if (turret.flash > 0) this.sprite(V.mad(turret.pos, turret.aim, 0.95), 1.1, [0.4, 0.95, 1.0, turret.flash * 10], cam);
      }
      for (const b of game.bolts) {
        const color = b.drone ? [0.3, 1.0, 0.45, 1] : b.pierce ? [0.8, 0.35, 1.0, 1] : [0.3, 0.85, 1.0, 1];
        const tail = V.mad(b.pos, b.dir, -2.6);
        this.beam(tail, b.pos, 0.32, color, cam, true);
        this.sprite(b.pos, 0.55, color, cam);
      }
      for (const s of game.shots) {
        const pulse = 1 + Math.sin(this.time * 20 + s.id) * 0.2;
        this.sprite(s.pos, 1.5 * pulse, [1.0, 0.3, 0.1, 1], cam);
        this.sprite(s.pos, 0.6, [1.0, 0.85, 0.5, 1], cam);
        this.beam(V.mad(s.pos, s.vel, -0.35), s.pos, 0.35, [1.0, 0.3, 0.1, 0.7], cam, true);
      }
      for (const e of game.enemies) {
        const c = COLORS[e.type];
        if (e.type === 'meteor' || e.type === 'shard') {
          // 大気圏外でも見つけやすいように尾を引かせる
          const tail = V.mad(e.pos, e.heading, -e.radius * 4.5);
          this.beam(tail, e.pos, e.radius * 0.7, [c[0], c[1], c[2], 0.55], cam, true);
        } else if (e.type === 'node') {
          this.beam(e.pos, e.parent.pos, 0.18, [0.3, 0.9, 1.0, 0.7], cam, false);
          this.sprite(e.pos, 2.4, [0.3, 0.9, 1.0, 0.45], cam);
        } else {
          const back = V.len(e.vel) > 0.3 ? V.norm(e.vel) : V.norm(V.scale(e.pos, -1));
          const size = e.type === 'boss' ? 4.5 : e.radius * 1.2;
          this.sprite(V.mad(e.pos, back, -e.radius * 0.9), size, [c[0], c[1], c[2], 0.65], cam);
          if (e.type === 'charger' && e.state === 'charge') {
            const k = 1 - Math.max(0, e.timer) / 2.6;
            this.sprite(e.pos, 1 + k * 3.5, [1.0, 0.55, 0.1, k], cam);
            this.beam(e.pos, V.scale(V.norm(e.pos), OG.CFG.shieldRadius), 0.1, [1.0, 0.25, 0.1, 0.25 + k * 0.5], cam, false);
          }
          if (e.type === 'charger' && e.state === 'dash') this.beam(V.mad(e.pos, back, -6), e.pos, 0.8, [1.0, 0.4, 0.1, 0.9], cam, true);
        }
        if (e.type === 'boss' && e.shielded) {
          const pulse = 0.55 + Math.sin(this.time * 4) * 0.15;
          this.circle(e.pos, cam.right, cam.up, e.radius * 1.3, 0.45, [0.3, 0.9, 1.0, pulse], cam, 48);
        }
      }
      for (const p of game.pickups) {
        const c = OG.POWERS[p.power].color;
        this.sprite(p.pos, 2.6, [c[0], c[1], c[2], 0.6], cam);
      }
      if (game.nova) {
        const k = Math.max(0, 1 - (game.nova.radius - 10) / 46);
        const color = [0.45, 0.85, 1.0, k];
        for (const [u, v] of [[[1, 0, 0], [0, 1, 0]], [[1, 0, 0], [0, 0, 1]], [[0, 1, 0], [0, 0, 1]], [cam.right, cam.up]]) {
          this.circle([0, 0, 0], u, v, game.nova.radius, 0.8, color, cam, 90);
        }
      }
    }
  }

  OG.Renderer = Renderer;
  OG.ENEMY_COLORS = COLORS;
})((globalThis.OG = globalThis.OG || {}));
