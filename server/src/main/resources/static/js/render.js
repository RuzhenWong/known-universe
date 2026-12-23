// Materials and models for the system / planet views.
import * as THREE from 'three';
import { blackbody, rng, SOLAR } from './astro.js';

// 3D simplex noise (Ashima Arts / Stefan Gustavson, MIT) + fbm
const NOISE = `
vec3 mod289(vec3 x){return x-floor(x*(1.0/289.0))*289.0;}
vec4 mod289(vec4 x){return x-floor(x*(1.0/289.0))*289.0;}
vec4 permute(vec4 x){return mod289(((x*34.0)+1.0)*x);}
vec4 taylorInvSqrt(vec4 r){return 1.79284291400159-0.85373472095314*r;}
float snoise(vec3 v){
  const vec2 C=vec2(1.0/6.0,1.0/3.0); const vec4 D=vec4(0.0,0.5,1.0,2.0);
  vec3 i=floor(v+dot(v,C.yyy)); vec3 x0=v-i+dot(i,C.xxx);
  vec3 g=step(x0.yzx,x0.xyz); vec3 l=1.0-g; vec3 i1=min(g.xyz,l.zxy); vec3 i2=max(g.xyz,l.zxy);
  vec3 x1=x0-i1+C.xxx; vec3 x2=x0-i2+C.yyy; vec3 x3=x0-D.yyy;
  i=mod289(i);
  vec4 p=permute(permute(permute(i.z+vec4(0.0,i1.z,i2.z,1.0))+i.y+vec4(0.0,i1.y,i2.y,1.0))+i.x+vec4(0.0,i1.x,i2.x,1.0));
  float n_=0.142857142857; vec3 ns=n_*D.wyz-D.xzx;
  vec4 j=p-49.0*floor(p*ns.z*ns.z); vec4 x_=floor(j*ns.z); vec4 y_=floor(j-7.0*x_);
  vec4 x=x_*ns.x+ns.yyyy; vec4 y=y_*ns.x+ns.yyyy; vec4 h=1.0-abs(x)-abs(y);
  vec4 b0=vec4(x.xy,y.xy); vec4 b1=vec4(x.zw,y.zw);
  vec4 s0=floor(b0)*2.0+1.0; vec4 s1=floor(b1)*2.0+1.0; vec4 sh=-step(h,vec4(0.0));
  vec4 a0=b0.xzyw+s0.xzyw*sh.xxyy; vec4 a1=b1.xzyw+s1.xzyw*sh.zzww;
  vec3 p0=vec3(a0.xy,h.x); vec3 p1=vec3(a0.zw,h.y); vec3 p2=vec3(a1.xy,h.z); vec3 p3=vec3(a1.zw,h.w);
  vec4 norm=taylorInvSqrt(vec4(dot(p0,p0),dot(p1,p1),dot(p2,p2),dot(p3,p3)));
  p0*=norm.x;p1*=norm.y;p2*=norm.z;p3*=norm.w;
  vec4 m=max(0.6-vec4(dot(x0,x0),dot(x1,x1),dot(x2,x2),dot(x3,x3)),0.0); m=m*m;
  return 42.0*dot(m*m,vec4(dot(p0,x0),dot(p1,x1),dot(p2,x2),dot(p3,x3)));
}
float fbm(vec3 p, int oct){ float a=0.5, s=0.0; for(int i=0;i<7;i++){ if(i>=oct) break; s+=a*snoise(p); p*=2.03; a*=0.5; } return s; }
`;

// ---------------------------------------------------------------- star
const STAR_VS = `#include <common>
#include <logdepthbuf_pars_vertex>
varying vec3 vN; varying vec3 vP; varying vec3 vV;
void main(){ vN=normalize(normalMatrix*normal); vP=position; vec4 mv=modelViewMatrix*vec4(position,1.0); vV=normalize(-mv.xyz); gl_Position=projectionMatrix*mv; 
#include <logdepthbuf_vertex>
}`;
const STAR_FS = `#include <logdepthbuf_pars_fragment>
${NOISE}
uniform vec3 uColor; uniform float uTime; uniform float uGran; uniform float uSpots; uniform float uFlare; uniform float uSeed; uniform float uConv;
varying vec3 vN; varying vec3 vP; varying vec3 vV;
void main(){
  #include <logdepthbuf_fragment>

  vec3 p=normalize(vP);
  float mu=clamp(dot(normalize(vN),normalize(vV)),0.0,1.0);
  // quadratic limb darkening (solar-like coefficients u1=0.47, u2=0.23)
  float limb=1.0-0.47*(1.0-mu)-0.23*(1.0-mu)*(1.0-mu);
  // granulation: bright convective cells separated by dark intergranular lanes
  float cell=1.0-abs(snoise(p*uGran+vec3(uSeed,uTime*0.03,0.0)));
  float cell2=1.0-abs(snoise(p*uGran*2.1+vec3(uTime*0.05)));
  float gran=(pow(cell,3.0)*0.7+pow(cell2,3.0)*0.3)-0.35;
  float bright=1.0+gran*0.16*uConv;
  // starspots: confined to active-latitude belts, dark umbra + grey penumbra
  float lat=abs(p.y);
  float belt=smoothstep(0.05,0.15,lat)*(1.0-smoothstep(0.45,0.6,lat));
  float n=snoise(p*4.5+vec3(uSeed*1.7,0.0,uTime*0.003));
  float thr=0.82-uSpots*0.12;
  float pen=smoothstep(thr,thr+0.05,n)*belt*step(0.01,uSpots);
  float umb=smoothstep(thr+0.06,thr+0.1,n)*belt*step(0.01,uSpots);
  bright*=1.0-pen*0.3-umb*0.45;
  float fl=uFlare*smoothstep(0.85,0.97,snoise(p*3.0+vec3(uSeed,0.0,uTime*0.05)));
  // hotter, whiter centre; redder, darker limb
  vec3 hue=mix(uColor*vec3(1.0,0.78,0.6),mix(uColor,vec3(1.0),0.28),mu);
  vec3 col=hue*bright*limb*1.45+vec3(fl*2.0);
  gl_FragColor=vec4(col,1.0);
}`;

export function makeStar(teff, opts = {}) {
  const c = blackbody(teff);
  const radiative = teff > 7500;          // no surface convection zone → granulation not visible
  const white = opts.whiteDwarf;
  const mat = new THREE.ShaderMaterial({
    vertexShader: STAR_VS, fragmentShader: STAR_FS,
    uniforms: {
      uColor: { value: new THREE.Color(c[0], c[1], c[2]) }, uTime: { value: 0 },
      uGran: { value: opts.big ? 70 : 45 }, uConv: { value: white || radiative ? 0.15 : 1 },
      uSpots: { value: white || teff > 7500 ? 0 : teff < 4000 ? 1 : teff < 5300 ? 0.6 : 0.35 },
      uFlare: { value: 0 }, uSeed: { value: (opts.seed || 1) % 97 },
    },
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 64, 48), mat);
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: new THREE.Color(c[0], c[1], c[2]), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
  glow.scale.setScalar(4.2);
  glow.material.opacity = 0.75;
  mesh.add(glow);
  mesh.userData.flareStar = teff < 3900 && !white;
  mesh.userData.update = (t) => {
    mat.uniforms.uTime.value = t;
    if (mesh.userData.flareStar) {
      // M dwarfs flare stochastically (e.g. Proxima Centauri); short bright events
      const ph = (t * 0.13 + (opts.seed || 0)) % 9;
      mat.uniforms.uFlare.value = ph < 0.6 ? Math.sin(ph / 0.6 * Math.PI) : 0;
    }
  };
  return mesh;
}

let _glow;
export function glowTexture() {
  if (_glow) return _glow;
  const cv = document.createElement('canvas'); cv.width = cv.height = 128;
  const g = cv.getContext('2d');
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,255,255,0.9)'); gr.addColorStop(0.2, 'rgba(255,255,255,0.45)');
  gr.addColorStop(0.45, 'rgba(255,255,255,0.12)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  _glow = new THREE.CanvasTexture(cv);
  return _glow;
}

// ---------------------------------------------------------------- planets
const PL_VS = `#include <common>
#include <logdepthbuf_pars_vertex>
varying vec3 vN; varying vec3 vP; varying vec3 vW; varying vec2 vUv;
void main(){ vUv=uv; vP=position; vN=normalize(mat3(modelMatrix)*normal); vec4 w=modelMatrix*vec4(position,1.0); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; 
#include <logdepthbuf_vertex>
}`;

// Eclipses: fraction of the solar disk hidden by up to 8 nearby bodies, seen from this surface point.
// Occluders carry an "atmosphere" flag: inside Earth's umbra sunlight refracted by its atmosphere turns the Moon coppery.
const SHADOW = `
uniform vec4 uOcc[8]; uniform float uOccAtm[8]; uniform int uOccN; uniform vec4 uSun;
vec3 shadowFactor(vec3 P){
  vec3 m=vec3(1.0);
  if(uSun.w<=0.0) return m;
  vec3 toS=uSun.xyz-P; float ds=length(toS); vec3 sd=toS/ds; float as_=asin(min(1.0,uSun.w/ds));
  for(int k=0;k<8;k++){
    if(k>=uOccN) break;
    vec3 toO=uOcc[k].xyz-P; float dO=length(toO);
    if(dO<=uOcc[k].w*1.001 || dot(toO,sd)<=0.0 || dO>=ds) continue;
    float ao=asin(min(1.0,uOcc[k].w/dO));
    float sep=acos(clamp(dot(toO/dO,sd),-1.0,1.0));
    float full=min(1.0,(ao*ao)/(as_*as_));
    float cov = sep>=as_+ao ? 0.0 : sep<=abs(ao-as_) ? full : clamp((as_+ao-sep)/(2.0*min(as_,ao)),0.0,1.0)*full;
    vec3 shade=vec3(1.0-cov);
    if(uOccAtm[k]>0.5) shade=mix(shade, vec3(0.42,0.16,0.06), smoothstep(0.9,1.0,cov));
    m*=shade;
  }
  return m;
}
`;
export function shadowUniforms() {
  return { uOcc: { value: Array.from({ length: 8 }, () => new THREE.Vector4()) }, uOccAtm: { value: new Array(8).fill(0) },
    uOccN: { value: 0 }, uSun: { value: new THREE.Vector4(0, 0, 0, 0) } };
}

const PL_FS = `#include <logdepthbuf_pars_fragment>
${SHADOW}
${NOISE}
uniform int uKind; uniform float uSeed; uniform vec3 uA; uniform vec3 uB; uniform vec3 uC; uniform vec3 uD;
uniform float uSea; uniform float uDetail; uniform vec3 uLight; uniform float uTime; uniform float uBands; uniform float uMuted;
varying vec3 vN; varying vec3 vP; varying vec3 vW; varying vec2 vUv;
void main(){
  #include <logdepthbuf_fragment>

  vec3 p=normalize(vP);
  vec3 sp=p*1.6+vec3(uSeed);
  int oct=int(mix(2.0,7.0,uDetail));
  vec3 col; float emit=0.0;
  if(uKind==0){ // barren / airless rock: impact-cratered regolith
    float n=fbm(sp*2.0,oct); float cr=smoothstep(0.55,0.75,abs(snoise(sp*5.0)))*uDetail;
    col=mix(uA,uB,n*0.5+0.5); col=mix(col,uC,cr*0.35);
    col=mix(col,vec3(dot(col,vec3(0.33))),uMuted*0.6);
  } else if(uKind==1){ // lava world: dark basalt crust, molten cracks glowing (dayside hotter)
    float n=fbm(sp*2.5,oct); float cracks=1.0-smoothstep(0.0,0.06,abs(snoise(sp*4.0)));
    col=mix(uA,uB,n*0.5+0.5); emit=cracks*0.9+smoothstep(0.3,0.7,n)*0.3;
  } else if(uKind==2){ // terran (generated only): oceans, continents, polar ice
    float h=fbm(sp*1.4,oct); float lat=abs(p.y);
    if(h<uSea){ col=mix(uA*0.6,uA,smoothstep(uSea-0.4,uSea,h)); }
    else { float m=fbm(sp*4.0+3.0,oct); col=mix(uB,uC,smoothstep(-0.2,0.4,m)); col=mix(col,vec3(0.55,0.5,0.45),smoothstep(0.35,0.6,h)); }
    col=mix(col,vec3(0.93),smoothstep(0.78,0.86,lat+h*0.1));
  } else if(uKind==3){ // gas giant: zonal bands (differential rotation) + turbulence
    float t=fbm(vec3(p.x*3.0,p.y*8.0,p.z*3.0)+vec3(uSeed),oct)*0.035;
    float b=sin((p.y+t)*uBands*3.1416)*0.5+0.5;
    float storm=smoothstep(0.75,0.95,snoise(sp*1.2))*uDetail;
    col=mix(uA,uB,b); col=mix(col,uC,smoothstep(0.6,1.0,fbm(vec3(p.x*6.0,p.y*20.0,p.z*6.0),oct)*0.5+0.5)*0.4);
    col=mix(col,uD,storm*0.6);
  } else if(uKind==4){ // ice giant: methane-absorbed blue, faint banding
    float b=sin((p.y+fbm(sp,oct)*0.05)*6.0)*0.5+0.5;
    col=mix(uA,uB,b*0.35);
  } else if(uKind==5){ // icy body: water/nitrogen ice, cracked
    float n=fbm(sp*2.0,oct); float lines=1.0-smoothstep(0.0,0.03,abs(snoise(sp*3.0)));
    col=mix(uA,uB,n*0.5+0.5); col=mix(col,uC,lines*0.5*uDetail);
  } else if(uKind==6){ // venusian: thick sulfuric/CO2 cloud deck
    float n=fbm(vec3(p.x*1.5,p.y*3.0,p.z*1.5)+vec3(uSeed+uTime*0.01),oct);
    col=mix(uA,uB,n*0.5+0.5);
  } else if(uKind==7){ // hazy (Titan-like photochemical haze)
    float n=fbm(sp*0.8,max(oct-2,1));
    col=mix(uA,uB,n*0.3+0.5);
  } else { // arid: oxidised dust, dark basalt plains, thin caps
    float n=fbm(sp*2.0,oct); float lat=abs(p.y);
    col=mix(uA,uB,smoothstep(-0.3,0.4,n)); col=mix(col,uC,smoothstep(0.5,0.7,fbm(sp*6.0,oct))*0.3);
    col=mix(col,vec3(0.9),smoothstep(0.86,0.93,lat));
  }
  float d=dot(normalize(vN),normalize(uLight));
  float lit=smoothstep(-0.08,0.35,d)*(0.25+0.75*max(d,0.0));
  vec3 outc=col*(0.025+lit*shadowFactor(vW))+vec3(1.0,0.35,0.08)*emit*(0.4+0.6*smoothstep(-0.2,0.5,d));
  gl_FragColor=vec4(outc,1.0);
}`;

const TEX_FS = `#include <logdepthbuf_pars_fragment>
${SHADOW}
uniform sampler2D uMap; uniform vec3 uLight; uniform float uNight; varying vec3 vN; varying vec2 vUv; varying vec3 vW;
void main(){
  #include <logdepthbuf_fragment>
 vec3 c=texture2D(uMap,vUv).rgb; float d=dot(normalize(vN),normalize(uLight));
  float lit=smoothstep(-0.08,0.3,d)*(0.25+0.75*max(d,0.0)); gl_FragColor=vec4(c*(0.02+lit*shadowFactor(vW)),1.0); }`;
const CLOUD_FS = `#include <logdepthbuf_pars_fragment>
${SHADOW}
uniform sampler2D uMap; uniform vec3 uLight; varying vec3 vN; varying vec2 vUv; varying vec3 vW;
void main(){
  #include <logdepthbuf_fragment>
 float a=texture2D(uMap,vUv).r; float d=dot(normalize(vN),normalize(uLight));
  float lit=smoothstep(-0.1,0.3,d); gl_FragColor=vec4(vec3(lit)*shadowFactor(vW),a*0.85); }`;
const ATM_VS = `#include <common>
#include <logdepthbuf_pars_vertex>
varying vec3 vN; varying vec3 vW; void main(){ vN=normalize(mat3(modelMatrix)*normal); vec4 w=modelMatrix*vec4(position,1.0); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; 
#include <logdepthbuf_vertex>
}`;
const ATM_FS = `#include <logdepthbuf_pars_fragment>
uniform vec3 uColor; uniform vec3 uLight; uniform float uStrength; varying vec3 vN; varying vec3 vW;
void main(){
  #include <logdepthbuf_fragment>
 vec3 v=normalize(cameraPosition-vW); float rim=pow(1.0-abs(dot(normalize(vN),v)),2.5);
  float d=dot(normalize(vN),normalize(uLight)); float lit=smoothstep(-0.3,0.4,d);
  gl_FragColor=vec4(uColor,rim*lit*uStrength); }`;

const texLoader = new THREE.TextureLoader();
const texCache = new Map();
function tex(name) {
  if (!texCache.has(name)) {
    const t = texLoader.load(`tex/${name}`);
    t.colorSpace = THREE.NoColorSpace; // sampled raw and written raw by our shaders (no double conversion)
    t.anisotropy = 4;
    texCache.set(name, t);
  }
  return texCache.get(name);
}
const TEX = { mercury: '2k_mercury.jpg', venus: '2k_venus_atmosphere.jpg', earth: '2k_earth_daymap.jpg', mars: '2k_mars.jpg',
  jupiter: '2k_jupiter.jpg', saturn: '2k_saturn.jpg', uranus: '2k_uranus.jpg', neptune: '2k_neptune.jpg', moon: '2k_moon.jpg' };

const V = (a) => new THREE.Vector3(a[0], a[1], a[2]);
/** Physically-motivated palettes. Only *within* these ranges does the seed add variety. */
function palette(look, p, r) {
  const jitter = (c, k = 0.06) => c.map((x) => Math.max(0, Math.min(1, x + (r() - 0.5) * k)));
  switch (look.kind) {
    case 'lava': return { kind: 1, a: [0.08, 0.07, 0.07], b: [0.2, 0.17, 0.15], c: [0, 0, 0] };
    case 'terran': return { kind: 2, a: jitter([0.05, 0.16, 0.38]), b: jitter([0.42, 0.38, 0.25]), c: jitter([0.18, 0.32, 0.14]), sea: 0.05 + r() * 0.15, atm: [0.35, 0.6, 1.0] };
    case 'gas': {
      // Sudarsky class colours: I tan/ammonia, II white water clouds, III azure, IV dark alkali, V glowing silicate
      const P = {
        1: [[0.85, 0.75, 0.6], [0.65, 0.5, 0.38], [0.95, 0.9, 0.82], [0.75, 0.42, 0.3]],
        2: [[0.92, 0.92, 0.9], [0.8, 0.82, 0.85], [1, 1, 1], [0.85, 0.85, 0.9]],
        3: [[0.18, 0.35, 0.75], [0.12, 0.25, 0.6], [0.3, 0.5, 0.9], [0.2, 0.3, 0.7]],
        4: [[0.18, 0.17, 0.2], [0.1, 0.1, 0.14], [0.3, 0.2, 0.2], [0.35, 0.15, 0.1]],
        5: [[0.35, 0.18, 0.12], [0.2, 0.1, 0.08], [0.6, 0.3, 0.15], [0.9, 0.5, 0.2]],
      }[look.cls];
      const atm = { 1: [0.9, 0.8, 0.6], 2: [0.9, 0.9, 1], 3: [0.3, 0.5, 1], 4: [0.3, 0.3, 0.4], 5: [0.9, 0.4, 0.2] }[look.cls];
      return { kind: 3, a: jitter(P[0]), b: jitter(P[1]), c: P[2], d: P[3], bands: 6 + Math.floor(r() * 8), atm, strength: 0.5 };
    }
    case 'icegiant': return { kind: 4, a: jitter([0.45, 0.72, 0.85], 0.08), b: [0.35, 0.6, 0.8], atm: [0.55, 0.8, 1.0], strength: 0.6 };
    case 'icy': return { kind: 5, a: [0.82, 0.84, 0.88], b: jitter([0.7, 0.68, 0.66]), c: [0.55, 0.45, 0.4] };
    case 'venusian': return { kind: 6, a: [0.92, 0.85, 0.65], b: [0.8, 0.7, 0.5], atm: [0.95, 0.85, 0.6], strength: 0.8 };
    case 'hazy': return { kind: 7, a: [0.85, 0.6, 0.3], b: [0.7, 0.45, 0.2], atm: [0.9, 0.6, 0.3], strength: 0.9 };
    case 'arid': return { kind: 8, a: jitter([0.62, 0.38, 0.24]), b: jitter([0.4, 0.28, 0.2]), c: [0.25, 0.2, 0.18], atm: [0.95, 0.65, 0.5], strength: 0.25 };
    default: { // barren rock (Mercury/Moon-like greys and browns)
      const tones = [[0.45, 0.43, 0.41], [0.5, 0.42, 0.35], [0.38, 0.36, 0.36], [0.52, 0.4, 0.33]];
      const t = tones[Math.floor(r() * tones.length)];
      return { kind: 0, a: jitter(t), b: jitter(t.map((x) => x * 0.65)), c: [0.7, 0.68, 0.66] };
    }
  }
}

/**
 * Build a planet mesh. detail: 0..1 (L2 = coarse, L3/own = full).
 * Returns a THREE.Group whose userData.setLight(dirWorld) / userData.update(t) must be called.
 */
export function makePlanet(p, look, detail = 1) {
  const g = new THREE.Group();
  const body = new THREE.Group(); // rotates
  g.add(body);
  const light = new THREE.Vector3(1, 0, 0);
  const mats = [];
  const sh = shadowUniforms();
  g.userData.shadow = sh;
  let atmColor = null, atmStrength = 0.6;
  const r = rng(p.seed || 7);
  if (look.kind === 'texture') {
    const facts = SOLAR[p.texture] || {};
    const m = new THREE.ShaderMaterial({ vertexShader: PL_VS, fragmentShader: TEX_FS, uniforms: { uMap: { value: tex(TEX[p.texture]) }, uLight: { value: light }, uNight: { value: 0 }, ...sh } });
    mats.push(m);
    body.add(new THREE.Mesh(new THREE.SphereGeometry(1, 96, 64), m));
    if (facts.clouds) {
      const cm = new THREE.ShaderMaterial({ vertexShader: PL_VS, fragmentShader: CLOUD_FS, transparent: true, depthWrite: false, uniforms: { uMap: { value: tex('2k_earth_clouds.jpg') }, uLight: { value: light }, ...sh } });
      const clouds = new THREE.Mesh(new THREE.SphereGeometry(1.01, 96, 64), cm);
      clouds.userData.spin = 0.012;
      body.add(clouds);
    }
    atmColor = facts.atm; if (p.texture === 'venus') atmStrength = 0.9; if (p.texture === 'mars') atmStrength = 0.3;
    g.rotation.z = -(facts.tilt || 0) * Math.PI / 180;
    if (facts.ring) { const rg = makeRings(p.texture, facts.ring, light); g.add(rg); g.userData.ring = rg; }
    g.userData.spin = facts.rot ? Math.sign(facts.rot) * 0.05 : 0.05;
  } else if (look.kind === 'belt') {
    body.add(makeAsteroids(p.seed || 11, 1));
    g.userData.spin = 0.02;
  } else {
    const pal = palette(look, p, r);
    const m = new THREE.ShaderMaterial({
      vertexShader: PL_VS, fragmentShader: PL_FS,
      uniforms: {
        uKind: { value: pal.kind }, uSeed: { value: ((p.seed || 1) % 1000) / 37 }, uA: { value: V(pal.a) }, uB: { value: V(pal.b) },
        uC: { value: V(pal.c || pal.a) }, uD: { value: V(pal.d || pal.b) }, uSea: { value: pal.sea || 0 }, uDetail: { value: detail },
        uLight: { value: light }, uTime: { value: 0 }, uBands: { value: pal.bands || 8 }, uMuted: { value: look.muted ? 1 : 0 },
        ...sh,
      },
    });
    mats.push(m);
    body.add(new THREE.Mesh(new THREE.SphereGeometry(1, 96, 64), m));
    atmColor = pal.atm || null; atmStrength = pal.strength ?? 0.6;
    g.userData.spin = 0.04 + r() * 0.04;
  }
  if (atmColor) {
    const am = new THREE.ShaderMaterial({ vertexShader: ATM_VS, fragmentShader: ATM_FS, transparent: true, depthWrite: false, side: THREE.BackSide, blending: THREE.AdditiveBlending,
      uniforms: { uColor: { value: V(atmColor) }, uLight: { value: light }, uStrength: { value: atmStrength } } });
    g.add(new THREE.Mesh(new THREE.SphereGeometry(1.06, 64, 48), am));
  }
  g.userData.body = body;
  g.userData.setLight = (dir) => light.copy(dir).normalize();
  g.userData.update = (t, dt) => {
    if (g.userData.ring) {
      const u = g.userData.ring.userData.ringUniforms;
      g.getWorldPosition(u.uCenter.value);
      u.uR.value = g.getWorldScale(new THREE.Vector3()).x;
    }
    body.rotation.y += (g.userData.spin || 0) * dt;
    body.children.forEach((c) => { if (c.userData.spin) c.rotation.y += c.userData.spin * dt; });
    mats.forEach((m) => { if (m.uniforms.uTime) m.uniforms.uTime.value = t; });
  };
  return g;
}

function makeRings(key, [inner, outer, opacity], light) {
  // rings sampled radially; the planet's shadow (cylinder along the light direction) darkens them
  const uniforms = { uMap: { value: key === 'saturn' ? tex('2k_saturn_ring_alpha.png') : null }, uIn: { value: inner }, uOut: { value: outer },
    uLight: { value: light }, uCenter: { value: new THREE.Vector3() }, uR: { value: 1 }, uTex: { value: key === 'saturn' ? 1 : 0 }, uOpacity: { value: opacity } };
  const mat = new THREE.ShaderMaterial({
    transparent: true, side: THREE.DoubleSide, depthWrite: false, uniforms,
    vertexShader: '#include <common>\n#include <logdepthbuf_pars_vertex>\nvarying vec3 vP; varying vec3 vW; void main(){ vP=position; vec4 w=modelMatrix*vec4(position,1.0); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w;\n#include <logdepthbuf_vertex>\n}',
    fragmentShader: `#include <logdepthbuf_pars_fragment>
uniform sampler2D uMap; uniform float uIn; uniform float uOut; uniform vec3 uLight; uniform vec3 uCenter; uniform float uR; uniform float uTex; uniform float uOpacity;
      varying vec3 vP; varying vec3 vW;
      void main(){
        #include <logdepthbuf_fragment>
        float r=(length(vP.xy)-uIn)/(uOut-uIn);
        vec4 c = uTex > 0.5 ? texture2D(uMap,vec2(r,0.5)) : vec4(0.6,0.56,0.5,uOpacity);
        vec3 L=normalize(uLight); vec3 v=vW-uCenter; float d=dot(v,L);
        float shadow = (d<0.0 && length(v-d*L)<uR) ? 0.12 : 1.0;
        gl_FragColor=vec4(c.rgb*shadow,c.a*0.95);
      }`,
  });
  const ring = new THREE.Mesh(new THREE.RingGeometry(inner, outer, 160, 1), mat);
  ring.rotation.x = -Math.PI / 2;
  ring.userData.ringUniforms = uniforms;
  return ring;
}

/** Irregular rocks (displaced icosahedra) for belts and asteroid close-ups. */
export function makeAsteroids(seed, scale = 1, count = 18) {
  const r = rng(seed);
  const grp = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: 0x7d746b, roughness: 1, flatShading: true });
  for (let i = 0; i < count; i++) {
    const geo = new THREE.IcosahedronGeometry(1, i === 0 ? 3 : 1);
    const pos = geo.attributes.position;
    const sd = r() * 100;
    // displacement is a function of the vertex position, so shared corners stay welded (no shards)
    const bump = (x, y, z) => {
      const h = (a, b, c) => { const v = Math.sin(a * 12.9898 + b * 78.233 + c * 37.719 + sd) * 43758.5453; return v - Math.floor(v); };
      return 0.72 + 0.18 * Math.sin(x * 2.1 + sd) * Math.cos(y * 1.7 - sd) + 0.12 * h(Math.round(x * 50), Math.round(y * 50), Math.round(z * 50)) * (i === 0 ? 0.6 : 1);
    };
    for (let k = 0; k < pos.count; k++) {
      const x = pos.getX(k), y = pos.getY(k), z = pos.getZ(k), f = bump(x, y, z);
      pos.setXYZ(k, x * f, y * f * (i === 0 ? 0.8 : 1), z * f);
    }
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, mat);
    const big = i === 0;
    m.scale.setScalar(scale * (big ? 0.55 : 0.05 + r() * 0.16));
    if (!big) {
      const a = r() * Math.PI * 2, d = 0.8 + r() * 0.7;
      m.position.set(Math.cos(a) * d * scale, (r() - 0.5) * 0.3 * scale, Math.sin(a) * d * scale);
    }
    m.rotation.set(r() * 6, r() * 6, r() * 6);
    grp.add(m);
  }
  grp.userData.main = grp.children[0];
  return grp;
}

// ---------------------------------------------------------------- moons & dwarf planets (real maps)
const MOON_FS = `#include <logdepthbuf_pars_fragment>
${SHADOW}
uniform sampler2D uMap; uniform vec3 uLight; uniform float uNoData; uniform float uLonOff; varying vec3 vN; varying vec2 vUv; varying vec3 vW;
void main(){
  #include <logdepthbuf_fragment>
  vec2 uv=vec2(fract(vUv.x+uLonOff), vUv.y);
  vec3 c=texture2D(uMap,uv).rgb;
  float l=dot(c,vec3(0.333));
  // never-imaged regions (black fill in the source mosaic) are shown as an explicit "no data" hatch
  if(uNoData>0.5 && l<0.025){ float h=step(0.5,fract((uv.x*80.0+uv.y*40.0))); c=mix(vec3(0.10,0.12,0.18),vec3(0.16,0.19,0.27),h); }
  float d=dot(normalize(vN),normalize(uLight));
  float lit=smoothstep(-0.05,0.25,d)*(0.2+0.8*max(d,0.0));
  gl_FragColor=vec4(c*(0.015+lit*shadowFactor(vW)),1.0);
}`;
/** Maps whose unimaged areas are filled with black in the source; and maps centred on 180° instead of 0°. */
const MOON_NODATA = new Set(['ariel', 'miranda', 'oberon', 'titania', 'triton', 'umbriel', 'io']);
const MOON_LONOFF = { europa: 0.5 };

export function makeMoon(m) {
  const g = new THREE.Group();
  const light = new THREE.Vector3(1, 0, 0);
  if (m.tex === 'titan') {
    // In visible light Titan is an opaque orange photochemical haze (Voyager 1, Cassini ISS)
    const look = { kind: 'hazy', prov: 'imaged', basis: [] };
    const pl = makePlanet({ seed: 606, type: 'rocky', teq: 94 }, look, 1);
    pl.userData.spin = 0;
    g.add(pl);
    g.userData.shadow = pl.userData.shadow;
    g.userData.setLight = (d) => pl.userData.setLight(d);
    g.userData.update = (t, dt) => pl.userData.update(t, dt);
    return g;
  }
  const sh = shadowUniforms();
  g.userData.shadow = sh;
  const map = m.tex === 'moon' ? tex('2k_moon.jpg') : tex(`moons/${m.tex}.jpg`);
  const mat = new THREE.ShaderMaterial({
    vertexShader: PL_VS, fragmentShader: MOON_FS,
    uniforms: { uMap: { value: map }, uLight: { value: light }, uNoData: { value: MOON_NODATA.has(m.tex) ? 1 : 0 }, uLonOff: { value: MOON_LONOFF[m.tex] || 0 }, ...sh },
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 64, 48), mat);
  if (m.tri) mesh.scale.set(m.tri[0] / m.r, m.tri[2] / m.r, m.tri[1] / m.r); // a toward parent, c polar, b along-track
  g.add(mesh);
  g.userData.setLight = (d) => light.copy(d).normalize();
  g.userData.update = () => {};
  return g;
}
