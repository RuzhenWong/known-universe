// Materials and models for the system / planet views.
import * as THREE from 'three';
import { blackbody, rng, SOLAR } from './astro.js';
import { NOISE, CELLS } from './noise.js';
export { makeStar } from './starlook.js';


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
varying vec3 vN; varying vec3 vP; varying vec3 vW; varying vec2 vUv; varying mat3 vM;
void main(){ vUv=uv; vP=position; vM=mat3(modelMatrix)/length(modelMatrix[0].xyz); vN=normalize(mat3(modelMatrix)*normal); vec4 w=modelMatrix*vec4(position,1.0); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; 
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
${CELLS}
uniform int uKind; uniform float uSeed; uniform vec3 uA; uniform vec3 uB; uniform vec3 uC; uniform vec3 uD;
uniform float uSea; uniform float uDetail; uniform vec3 uLight; uniform float uTime; uniform float uBands; uniform float uHeat; uniform vec3 uGlow;
uniform vec4 uStorm[4]; uniform float uTurb;
varying vec3 vN; varying vec3 vP; varying vec3 vW; varying vec2 vUv; varying mat3 vM;
float lodAt(float f,float fw){ return 1.0-smoothstep(0.3,0.7,f*fw); }
// impact craters at one scale: x height (bowl, raised rim, ejecta), y brightness of young rays
vec2 craters(vec3 p,float f,float amount){
  vec3 x=p*f, i=floor(x), q=x-i; float h=0.0, ray=0.0;
  for(int a=-1;a<=1;a++) for(int b=-1;b<=1;b++) for(int c=-1;c<=1;c++){
    vec3 g=vec3(float(a),float(b),float(c)), r=hash33(i+g+vec3(400.0)); if(r.x>amount) continue;
    vec3 v=g+0.15+0.7*vec3(r.y,r.z,fract(r.y*7.3+r.z*3.1))-q; float R=0.14+0.36*fract(r.x*37.0)*fract(r.z*11.0), d=length(v)/R; if(d>2.6) continue;
    float bowl=d<1.0?mix(-1.0,0.32,smoothstep(0.35,1.0,d))+0.35*exp(-d*d*30.0)*step(0.3,R):0.32*exp(-(d-1.0)*3.2);
    h+=bowl*R; if(fract(r.y*13.0)>0.86) ray+=exp(-(d-1.0)*1.3)*step(1.0,d)*(0.5+0.5*snoise(normalize(v)*7.0+r*9.0));
  }
  return vec2(h/f,ray);
}
// voronoi crack distance
float crack(vec3 x){ vec2 c=cells(x,0.0); return c.y-c.x; }
void main(){
  #include <logdepthbuf_fragment>
  vec3 p=normalize(vP), sp=p*1.6+vec3(uSeed), L=normalize(uLight), N=normalize(vN);
  float fw=length(fwidth(p)); int oct=int(mix(2.0,7.0,uDetail));
  float d0=dot(N,L);                                            // height of the star above this place (sine)
  vec3 col=vec3(0.5), emit=vec3(0.0); float h=0.0, bump=0.0, soft=0.05, gloss=0.0;
  if(uKind==0||uKind==5){                                       // airless rock; ice shell
    bool ice=uKind==5;
    float base=fbm(sp*1.3,oct), fine=fbm(sp*7.0,oct);
    vec2 c1=craters(p+uSeed,ice?3.0:2.6,ice?0.35:0.75), c2=craters(p+uSeed+3.0,7.5,ice?0.3:0.8), c3=craters(p+uSeed+7.0,21.0,ice?0.25:0.85), c4=vec2(0.0);
    if(lodAt(60.0,fw)>0.0) c4=craters(p+uSeed+11.0,60.0,0.85)*lodAt(60.0,fw);
    float mare=smoothstep(0.05,0.35,base+0.1*fine)*(ice?0.0:1.0);        // smooth dark lava plains drown the old craters
    h=(c1.x+c2.x+c3.x*lodAt(21.0,fw)+c4.x)*(1.0-0.75*mare)+0.018*base+0.0035*fine; bump=1.0;
    col=mix(uA,uB,clamp(0.5+0.75*fbm(sp*2.6+4.0,oct),0.0,1.0)); col=mix(col,uB*0.55,mare*0.75);
    col+=0.16*(c1.y+c2.y)*(1.0-0.5*mare); col*=0.92+0.35*fine+9.0*min(0.0,c1.x+c2.x);
    if(ice){ float l1=crack(sp*2.1+0.3*fbm(sp*2.0,3)), l2=abs(snoise(sp*2.4+0.4*fbm(sp*3.0,3)));
      float lines=(1.0-smoothstep(0.0,0.035,l1))*0.7+(1.0-smoothstep(0.0,0.03,l2)); col=mix(col,uC,clamp(lines,0.0,1.0)*0.75); h-=0.004*clamp(lines,0.0,1.0); gloss=0.25; }
  } else if(uKind==1){                                          // lava world, one side always facing the star
    float sub=clamp(d0,0.0,1.0), melt=smoothstep(mix(1.05,0.35,uHeat),mix(1.3,0.75,uHeat),sub+0.12*fbm(sp*2.0,4));
    float n=fbm(sp*2.4,oct), k=crack(sp*(3.2)+0.35*vec3(n,fbm(sp*2.4+5.0,4),0.0)), k2=crack(sp*11.0+n);
    float fis=(1.0-smoothstep(0.0,0.05+0.05*uHeat,k))+0.55*(1.0-smoothstep(0.0,0.07,k2))*smoothstep(-0.1,0.35,n);
    h=0.02*n+0.012*smoothstep(0.0,0.2,k)+0.004*fbm(sp*14.0,4); bump=1.0-melt;
    col=mix(uA,uB,clamp(0.5+0.8*n,0.0,1.0));
    float plate=crack(sp*5.0+0.4*n+uTime*0.002);                // magma ocean: thin dark rafts drifting on the melt
    vec3 sea=mix(vec3(1.0,0.72,0.26),vec3(0.75,0.13,0.03),smoothstep(0.02,0.32,plate)*(0.75+0.25*snoise(sp*9.0)));
    float day=smoothstep(-0.5,0.7,d0);
    emit=vec3(1.0,0.36,0.07)*fis*(0.2+1.0*day)*(0.45+0.8*uHeat); emit=mix(emit,sea*1.05,melt); col*=1.0-melt;
  } else if(uKind==2||uKind==9){                                // a temperate world as models draw it: 2 turning, 9 locked to its star
    float land=fbm(sp*1.15+0.25*fbm(sp*2.3,4),oct), up=land-uSea, lat=abs(p.y);
    float ocean=smoothstep(0.012,-0.012,up), shelf=smoothstep(-0.16,0.0,up);
    vec3 water=mix(uA*0.45,uA*1.25,shelf), soil=mix(uB,uC,smoothstep(-0.25,0.3,fbm(sp*3.6+3.0,oct)));
    col=mix(soil*(0.85+0.4*fbm(sp*10.0,4)),water,ocean); h=max(up,0.0)*0.05+0.006*fbm(sp*8.0,oct)*(1.0-ocean); bump=1.0-ocean; gloss=ocean*0.9;
    float cold=uKind==9?smoothstep(0.62,0.22,d0+0.1*fbm(sp*3.0,4)):smoothstep(0.72,0.86,lat+0.12*land);
    vec3 ice=vec3(0.84,0.9,0.96)*(0.85+0.18*fbm(sp*6.0,5)); float cr=1.0-smoothstep(0.0,0.04,crack(sp*4.0+land));
    col=mix(col,ice-0.16*cr*vec3(1.0,0.75,0.5),cold); gloss*=1.0-cold; bump=mix(bump,0.6,cold);
    vec3 cp=uKind==9?p:vec3(p.x*1.1,p.y*2.6,p.z*1.1);           // clouds: belts on a turning world, a storm bank under the star on a locked one
    float cl=fbm(cp*2.2+uSeed*1.7+0.5*vec3(fbm(cp*2.0+uTime*0.003,4),fbm(cp*2.0+9.0,4),0.0),6)+(uKind==9?0.6*smoothstep(0.55,1.0,d0)-0.28:0.0);
    float cloud=smoothstep(0.02,0.42,cl); col=mix(col,vec3(0.95),cloud*0.85); bump*=1.0-cloud; gloss*=1.0-cloud; soft=0.12;
  } else if(uKind==3){                                          // gas giant: jets, sheared eddies, oval storms
    vec3 q=p; float eye=0.0, ringS=0.0;
    for(int k=0;k<4;k++){ float r=uStorm[k].w; if(r<=0.0) continue; vec3 c=uStorm[k].xyz; vec3 v=q-c; v.y*=1.9; float d=length(v)/r;
      if(d<3.0&&dot(p,c)>0.0){ float an=2.6*exp(-d*d*0.9); vec3 x=q-c; vec3 e=cross(c,x); q=normalize(c+x*cos(an)+e*sin(an)); eye=max(eye,1.0-smoothstep(0.55,1.0,d)); ringS=max(ringS,exp(-pow((d-1.05)*4.0,2.0))); } }
    vec3 w=vec3(q.x*1.6,q.y*5.0,q.z*1.6)+uSeed; float e1=fbm(w,4), e2=fbm(w*1.9+2.0*e1+7.0,oct), e3=fbm(vec3(q.x*5.0,q.y*22.0,q.z*5.0)+uSeed+1.6*e2,oct);
    float y=q.y+uTurb*(0.055*e2+0.02*e3);
    float zone=0.5+0.5*snoise(vec3(uSeed*1.3,y*uBands*0.42,2.0)), fine=0.5+0.5*snoise(vec3(uSeed*2.1,y*uBands*1.5,5.0)), hair=snoise(vec3(uSeed*3.0,y*uBands*5.0,8.0));
    float t=clamp(zone*0.72+fine*0.3+hair*0.07-0.02,0.0,1.0); float edge=1.0-abs(2.0*t-1.0);
    col=mix(uA,uB,smoothstep(0.22,0.78,t+0.16*e2*edge)); col=mix(col,uC,smoothstep(0.12,0.75,e3+0.35*edge-0.12)*0.42);
    col*=0.93+0.16*e3; col=mix(col,uD,smoothstep(0.62,0.98,fine)*0.32);
    col=mix(col,mix(uD,uC,0.25+0.5*e3),eye*0.85); col=mix(col,uC,ringS*0.4);
    col=mix(col,mix(uA,uB,0.6)*0.8,smoothstep(0.72,0.98,abs(p.y))*0.7); soft=0.16;
    if(uHeat>0.0){                                              // very hot: the wind carries the hottest spot east of noon; the night side glows on its own
      vec3 east=normalize(cross(vec3(0.0,1.0,0.0),L)); float hs=dot(N,normalize(L+0.55*east)); float T=mix(0.32,1.0,smoothstep(-0.55,0.95,hs))+0.13*e2+0.08*(t-0.5);
      emit=uGlow*pow(clamp(T,0.0,1.15),4.2)*uHeat*0.95; col*=mix(1.0,0.6,uHeat); }
  } else if(uKind==4||uKind==7){                                // ice giant or sub-Neptune: haze over faint belts, a few bright methane clouds
    vec3 w=vec3(p.x*1.3,p.y*4.5,p.z*1.3)+uSeed; float e1=fbm(w+0.7*fbm(w*1.4,3),oct); float y=p.y+0.03*e1;
    float t=0.5+0.5*snoise(vec3(uSeed*1.7,y*uBands*0.4,1.0)), t2=0.5+0.5*snoise(vec3(uSeed,y*uBands*1.3,3.0));
    col=mix(uA,uB,clamp(0.62*t+0.3*t2+0.22*e1,0.0,1.0)); col=mix(col,uC,smoothstep(0.35,0.95,abs(p.y))*0.28);
    float st=fbm(vec3(p.x*3.0,p.y*26.0,p.z*3.0)+uSeed*2.0+0.8*e1,5), gate=smoothstep(0.12,0.4,snoise(vec3(p.x*1.4,p.y*3.0,p.z*1.4)+uSeed*3.0));
    col=mix(col,uD,smoothstep(0.22,0.6,st)*gate*uTurb); soft=0.2;
    if(uStorm[0].w>0.0){ vec3 v=p-uStorm[0].xyz; v.y*=2.0; float d=length(v)/uStorm[0].w; col=mix(col,uB*0.5,(1.0-smoothstep(0.5,1.0,d+0.2*e1))*0.6); col=mix(col,uD,exp(-pow((d-1.1)*4.0,2.0))*smoothstep(0.0,0.3,-v.y)*0.55); }
    if(uHeat>0.0){ emit=uGlow*uHeat*(0.35+0.65*smoothstep(-0.6,0.9,d0))*(0.75+0.5*e1); }
  } else if(uKind==6){                                          // unbroken cloud deck, swept into a sideways Y like Venus in ultraviolet
    float lon=atan(p.z,p.x); vec3 w=vec3(p.x*1.5,p.y*3.2+0.9*abs(p.y)*cos(lon+uSeed),p.z*1.5)+uSeed; float n=fbm(w+0.8*fbm(w*1.6+uTime*0.004,4),oct), f=fbm(w*4.0+n,oct);
    col=mix(uA,uB,clamp(0.5+0.95*n+0.22*f,0.0,1.0)); soft=0.2;
  } else {                                                      // dry, thin air: dust plains, dark sand, canyons, frost at the poles
    float n=fbm(sp*1.4+0.3*fbm(sp*2.7,4),oct), f=fbm(sp*8.0,oct), lat=abs(p.y); vec2 c1=craters(p+uSeed,4.0,0.6), c2=craters(p+uSeed+3.0,13.0,0.7);
    float can=1.0-smoothstep(0.0,0.05,abs(snoise(sp*0.9+0.18*fbm(sp*3.0,4)))); can*=smoothstep(0.0,0.3,n+0.15);
    h=0.022*n+0.004*f+(c1.x+c2.x*lodAt(13.0,fw))*0.6-0.011*can; bump=1.0;
    col=mix(uB,uA,smoothstep(-0.28,0.22,n)); col=mix(col,uC,smoothstep(0.08,0.4,fbm(sp*3.0+11.0,oct))*0.55); col*=0.9+0.3*f-0.25*can;
    col=mix(col,vec3(0.9,0.92,0.95),smoothstep(0.88,0.93,lat+0.05*n)); soft=0.08;
  }
  // relief from the height field (screen-space derivatives on the unit ball)
  vec3 Nb=N;
  if(bump>0.01){ vec3 dx=dFdx(p), dy=dFdy(p), r1=cross(dy,p), r2=cross(p,dx); float det=dot(dx,r1); vec3 g=sign(det)*(dFdx(h)*r1+dFdy(h)*r2);
    vec3 m=normalize(abs(det)*p-g*bump*1.15*(1.0-smoothstep(0.018,0.06,fw))); Nb=normalize(mix(N,normalize(vM*m),0.9)); }
  float d=dot(Nb,L), term=smoothstep(-soft,soft*2.2+0.05,d0);
  float lit=term*(0.06+0.94*pow(max(d,0.0),0.8));
  vec3 V=normalize(cameraPosition-vW); vec3 H=normalize(L+V);
  float spec=gloss*pow(max(dot(N,H),0.0),70.0)*term;
  float mu=max(dot(N,V),0.0); if(soft>0.1) lit*=0.62+0.38*pow(mu,0.55);          // gas and cloud fade at the edge
  vec3 outc=col*(0.012+1.12*lit*shadowFactor(vW))+vec3(1.0,0.95,0.85)*spec*0.7+emit*(soft>0.1?0.55+0.45*mu:1.0);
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
 vec3 v=normalize(cameraPosition-vW); float c=abs(dot(normalize(vN),v)), high=clamp((sqrt(max(0.0,1.0-c*c))*1.06-1.0)/0.06,0.0,1.0);   // height of the line of sight above the ground
  float rim=exp(-high*4.2)*(1.0-high)*0.9;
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
/** Colour of glowing matter at T kelvin, scaled so that 1000 K is a dull red and 2500 K a bright orange. */
const glowOf = (T) => { const c = blackbody(T); return [c[0], Math.pow(c[1], 1.5) * 0.85, Math.pow(c[2], 2.2) * 0.8]; };
/** Physically-motivated palettes. Only *within* these ranges does the seed add variety. */
function palette(look, p, r) {
  const jitter = (c, k = 0.06) => c.map((x) => Math.max(0, Math.min(1, x + (r() - 0.5) * k)));
  const pick = (list) => list[Math.floor(r() * list.length)];
  const T = p.teq || 300, heat = Math.max(0, Math.min(1, (T - 900) / 1300));
  const storms = (n, lo, hi) => Array.from({ length: n }, () => { const lat = (0.2 + r() * 0.75) * (r() < 0.5 ? -1 : 1), lon = r() * Math.PI * 2; return [Math.cos(lat) * Math.cos(lon), Math.sin(lat), Math.cos(lat) * Math.sin(lon), lo + r() * (hi - lo)]; });
  switch (look.kind) {
    case 'lava': return { kind: 1, a: jitter([0.09, 0.075, 0.07], 0.03), b: jitter([0.24, 0.2, 0.175], 0.05), heat: Math.max(0, Math.min(1, (T - 800) / 1100)), atm: T > 1500 ? [1, 0.45, 0.15] : null, strength: 0.35 };
    case 'terran': return { kind: 2, a: jitter([0.05, 0.17, 0.36]), b: jitter([0.46, 0.38, 0.25]), c: jitter([0.3, 0.28, 0.2]), sea: -0.05 + r() * 0.3, atm: [0.4, 0.62, 1.0], strength: 0.7 };
    case 'eyeball': return { kind: 9, a: jitter([0.06, 0.2, 0.34]), b: jitter([0.4, 0.3, 0.2]), c: jitter([0.28, 0.22, 0.17]), sea: 0.12 + r() * 0.35, atm: [0.55, 0.7, 0.95], strength: 0.55 };
    case 'gas': {
      // Sudarsky class colours: I tan/ammonia, II white water clouds, III azure, IV dark alkali, V glowing silicate
      const P = {
        1: pick([[[0.88, 0.78, 0.62], [0.62, 0.43, 0.29], [0.97, 0.92, 0.83], [0.72, 0.35, 0.22]], [[0.9, 0.82, 0.62], [0.74, 0.6, 0.4], [0.97, 0.94, 0.82], [0.62, 0.45, 0.3]], [[0.8, 0.72, 0.62], [0.5, 0.4, 0.34], [0.93, 0.9, 0.86], [0.66, 0.32, 0.24]]]),
        2: pick([[[0.93, 0.94, 0.95], [0.72, 0.76, 0.82], [1, 1, 1], [0.6, 0.66, 0.76]], [[0.94, 0.92, 0.88], [0.78, 0.76, 0.74], [1, 1, 0.98], [0.62, 0.62, 0.66]]]),
        3: pick([[[0.2, 0.38, 0.74], [0.09, 0.2, 0.5], [0.42, 0.6, 0.92], [0.13, 0.24, 0.55]], [[0.24, 0.45, 0.7], [0.1, 0.26, 0.48], [0.5, 0.7, 0.9], [0.16, 0.3, 0.5]], [[0.27, 0.36, 0.66], [0.13, 0.17, 0.42], [0.48, 0.56, 0.84], [0.2, 0.2, 0.5]]]),
        4: [[0.2, 0.18, 0.2], [0.085, 0.08, 0.11], [0.34, 0.24, 0.22], [0.3, 0.14, 0.1]],
        5: [[0.34, 0.2, 0.15], [0.16, 0.09, 0.08], [0.56, 0.36, 0.24], [0.5, 0.24, 0.12]],
      }[look.cls].map((c) => jitter(c, 0.05));
      const atm = { 1: [0.9, 0.8, 0.6], 2: [0.85, 0.9, 1], 3: [0.3, 0.5, 1], 4: [0.4, 0.35, 0.45], 5: [1, 0.45, 0.2] }[look.cls];
      return { kind: 3, a: P[0], b: P[1], c: P[2], d: P[3], bands: 8 + r() * 12, turb: 0.7 + r() * 0.9, storms: storms(1 + Math.floor(r() * 4), 0.05, 0.17), heat: look.cls >= 4 ? 0.25 + 0.75 * heat : 0, glow: glowOf(Math.max(1000, T * 1.25)), atm, strength: 0.5 };
    }
    case 'icegiant': { const c = pick([[[0.5, 0.76, 0.84], [0.38, 0.64, 0.78]], [[0.3, 0.5, 0.86], [0.2, 0.36, 0.74]], [[0.44, 0.68, 0.88], [0.3, 0.54, 0.8]]]); return { kind: 4, a: jitter(c[0]), b: jitter(c[1]), c: [0.72, 0.88, 0.95], d: [0.95, 0.98, 1], bands: 7 + r() * 6, turb: 0.35 + r() * 0.6, storms: r() < 0.6 ? storms(1, 0.1, 0.2) : [], atm: [0.55, 0.8, 1.0], strength: 0.6 }; }
    case 'subneptune': {
      // photochemical haze makes these flat and pale (GJ 1214 b); cooler ones may show methane blue, hot ones glow
      const c = T > 900 ? [[0.42, 0.3, 0.26], [0.28, 0.18, 0.17]] : T > 450 ? pick([[[0.72, 0.62, 0.52], [0.58, 0.47, 0.4]], [[0.66, 0.6, 0.66], [0.5, 0.44, 0.54]], [[0.74, 0.68, 0.54], [0.6, 0.52, 0.4]]]) : T > 200 ? pick([[[0.6, 0.72, 0.8], [0.42, 0.55, 0.68]], [[0.72, 0.76, 0.76], [0.54, 0.6, 0.64]], [[0.52, 0.66, 0.72], [0.36, 0.5, 0.6]]]) : [[0.45, 0.68, 0.84], [0.32, 0.54, 0.76]];
      return { kind: 7, a: jitter(c[0]), b: jitter(c[1]), c: jitter(c[0]).map((x) => Math.min(1, x * 1.18)), d: [0.95, 0.94, 0.92], bands: 6 + r() * 7, turb: T > 700 ? 0.12 : 0.2 + r() * 0.5, storms: r() < 0.3 ? storms(1, 0.08, 0.16) : [], heat: heat * 0.8, glow: glowOf(Math.max(1000, T * 1.15)), atm: T > 900 ? [1, 0.6, 0.4] : c[0], strength: 0.75 };
    }
    case 'icy': return { kind: 5, a: jitter([0.84, 0.87, 0.9]), b: jitter([0.68, 0.68, 0.68]), c: jitter([0.5, 0.36, 0.28]) };
    case 'venusian': return { kind: 6, a: [0.95, 0.88, 0.7], b: jitter([0.72, 0.57, 0.36]), atm: [0.95, 0.85, 0.6], strength: 0.8 };
    case 'hazy': return { kind: 7, a: [0.88, 0.62, 0.3], b: [0.76, 0.5, 0.22], c: [0.8, 0.55, 0.3], d: [0.9, 0.7, 0.4], bands: 4, turb: 0, atm: [0.75, 0.55, 0.75], strength: 0.9 };
    case 'arid': return { kind: 8, a: jitter([0.72, 0.44, 0.26]), b: jitter([0.36, 0.23, 0.17]), c: jitter([0.55, 0.36, 0.24]), atm: [0.95, 0.65, 0.5], strength: 0.25 };
    default: { // barren rock (Mercury/Moon-like greys and browns)
      const t = pick([[0.52, 0.5, 0.47], [0.56, 0.47, 0.39], [0.44, 0.42, 0.42], [0.58, 0.45, 0.36], [0.47, 0.44, 0.38]]);
      return { kind: 0, a: jitter(t), b: jitter(t.map((x) => x * 0.62)) };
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
        uLight: { value: light }, uTime: { value: 0 }, uBands: { value: pal.bands || 8 }, uHeat: { value: pal.heat || 0 }, uGlow: { value: V(pal.glow || [0, 0, 0]) }, uTurb: { value: pal.turb ?? 1 },
        uStorm: { value: [0, 1, 2, 3].map((k) => new THREE.Vector4(...(pal.storms?.[k] || [0, 1, 0, 0]))) },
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
