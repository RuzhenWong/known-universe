// How stars look close up. The pattern on any star but the Sun has never been photographed in this detail, so the shapes
// here are drawn from physics: what a star of this temperature, size and class must show, not a picture of its surface today.
import * as THREE from 'three';
import { blackbody, rng } from './astro.js';
import { NOISE, CELLS } from './noise.js';

/**
 * Which kind of surface a star has.
 * conv: convection reaches the surface (granules, spots, loops); hot: radiative envelope, smooth; giant: a few huge
 * convection cells; dwarf: white dwarf; brown: brown dwarf with cloud belts.
 */
export function starKind({ teff, radius = 1, whiteDwarf = false, cls = '' }) {
  if (whiteDwarf) return 'dwarf';
  if (cls === 'L' || teff < 2300) return 'brown';
  if (teff > 7300) return 'hot';
  if (radius > 6) return 'giant';
  return 'conv';
}

/**
 * Layers inside, as fractions of the radius, by mass (textbook structure; Sun: helioseismology, base of the convection
 * zone at 0.713 R). Thin layers are drawn thicker than they are, or they could not be seen.
 * [key, outer radius]
 */
export function starLayers(kind, mass) {
  if (kind === 'dwarf') return [['wdCore', 0.93], ['wdHe', 0.975], ['wdH', 1]];
  if (kind === 'brown') return [['bdCore', 0.86], ['bdH2', 0.96], ['bdCloud', 1]];
  if (kind === 'giant') return [['heCore', 0.1], ['hShell', 0.16], ['convection', 1]];
  if (mass < 0.35) return [['core', 0.3], ['convection', 1]];
  if (mass > 1.35) return [['convCore', 0.2], ['radiative', 1]];
  const base = mass <= 1 ? 0.55 + (mass - 0.35) / 0.65 * 0.163 : 0.713 + (mass - 1) / 0.35 * 0.2;   // the envelope thins out with mass
  return [['core', 0.25], ['radiative', +base.toFixed(3)], ['convection', 1]];
}

const VS = `#include <common>
#include <logdepthbuf_pars_vertex>
varying vec3 vN; varying vec3 vP; varying vec3 vV;
void main(){ vN=normalize(normalMatrix*normal); vP=position; vec4 mv=modelViewMatrix*vec4(position,1.0); vV=normalize(-mv.xyz); gl_Position=projectionMatrix*mv;
#include <logdepthbuf_vertex>
}`;

const MAX_SPOTS = 14;
const SURFACE_FS = `#include <logdepthbuf_pars_fragment>
${NOISE}
${CELLS}
uniform vec3 uColor; uniform float uTime; uniform float uSeed; uniform int uKind; uniform float uFlare; uniform vec3 uFlareDir;
uniform vec4 uSpot[${MAX_SPOTS}]; uniform int uSpotN; uniform float uSpotDark; uniform float uGrav; uniform float uCut; uniform mat3 uCutM;
varying vec3 vN; varying vec3 vP; varying vec3 vV;
// a level of detail fades out before its cells get smaller than about two pixels
float lod(float f,float fw){ return 1.0-smoothstep(0.22,0.5,f*fw); }
float granules(vec3 p,float f,float t){ vec3 x=p*f; x+=0.16*sin(x.yzx*1.9+vec3(0.0,2.1,4.2))+0.09*sin(x.zxy*4.3+vec3(1.0,3.3,5.1)); vec2 c=cells(x,t); return smoothstep(0.0,0.22,c.y-c.x)*(1.08-0.62*c.x); }
void main(){
  #include <logdepthbuf_fragment>
  vec3 p=normalize(vP);
  if(uCut>0.5){ vec3 q=uCutM*p; if(q.x>0.0&&q.y>0.0&&q.z>0.0) discard; }
  float mu=clamp(dot(normalize(vN),normalize(vV)),0.0,1.0);
  float fw=length(fwidth(p));
  vec3 s=p+vec3(uSeed);
  float b=1.0, act=0.0, dark=0.0, warm=0.0;
  if(uKind==0){                                   // convective: supergranules, granules, spots, bright plages
    vec3 w=p+0.03*sin(s.yzx*7.3+vec3(0.0,2.1,4.2))+0.02*sin(s.zxy*13.1);
    b+=0.11*fbm(s*3.2,3)+0.11*fbm(w*17.0,3)*lod(40.0,fw);
    float a2=lod(62.0,fw), a3=lod(230.0,fw), a4=lod(850.0,fw);   // the finest level has the true size of solar granules, about 1,000 km
    if(a2>0.0) b+=(granules(w+3.0,62.0,uTime*0.12)-0.6)*0.2*a2*(1.0-0.55*a3);
    if(a3>0.0) b+=(granules(w+5.0,230.0,uTime*0.2)-0.6)*0.32*a3*(1.0-0.5*a4);
    if(a4>0.0) b+=(granules(w+9.0,850.0,uTime*0.3)-0.6)*0.46*a4;
    float near=99.0; int hit=-1;                     // first find the spot that matters here, then draw only that one
    for(int k=0;k<${MAX_SPOTS};k++){
      if(k>=uSpotN) break;
      float r=uSpot[k].w; vec3 c=uSpot[k].xyz;
      float d=distance(p,c)/r;
      act=max(act,1.0-smoothstep(1.0,5.5,d));
      if(d<near){ near=d; hit=k; }
    }
    if(act>0.0) act*=0.55+0.75*fbm(s*11.0,3);
    if(near<1.6) for(int k=0;k<${MAX_SPOTS};k++){
      if(k!=hit) continue;
      float r=uSpot[k].w, d=near, wob=0.16*fbm(s*17.0,4); vec3 c=uSpot[k].xyz;
      vec3 e1=normalize(cross(c,vec3(0.13,1.0,0.21))), e2=cross(c,e1);
      vec3 q=p-c; float an=atan(dot(q,e2),dot(q,e1));
      float dd=d*(1.0+wob*1.4);
      float fil=snoise(vec3(cos(an)*9.0,sin(an)*9.0,d*1.3+uSeed+float(k)));       // filaments of the penumbra point to the centre
      float fil2=snoise(vec3(cos(an)*24.0,sin(an)*24.0,d*2.0+float(k)*3.0));
      float pen=1.0-smoothstep(0.86+0.1*fil,1.02+0.1*fil,dd);
      float um=1.0-smoothstep(0.36,0.5+0.07*fil,dd);
      dark=max(dark,pen*(0.34+0.13*fil+0.09*fil2*lod(24.0/r,fw*3.0))+um*0.55);
    }
    b*=1.0-min(dark,0.93)*uSpotDark;
    act*=1.0-min(1.0,dark*2.0);
    if(act>0.0){ float net=pow(1.0-abs(snoise(w*30.0)),3.0)*(0.6+0.4*snoise(w*75.0)); warm=act*(0.2+0.8*net); b+=warm*(0.22+0.45*(1.0-mu)); }
    // filaments: prominences seen from above, dark ribbons against the bright surface
    float where=smoothstep(0.3,0.62,snoise(s*2.4+31.0));
    if(where>0.0){ float fl=abs(snoise(s*1.1+vec3(0.0,s.y*0.7,0.0)))+0.035*snoise(w*30.0); b*=1.0-0.2*where*(1.0-smoothstep(0.0,0.06,fl)); }                 // plages stand out towards the limb
  } else if(uKind==1){                            // radiative envelope: almost featureless, darker at the equator when it spins fast
    b+=0.018*fbm(s*3.0,4);
  } else if(uKind==2){                            // giant: a handful of cells as big as a planetary orbit
    vec3 w=p+0.22*vec3(fbm(s*1.7,3),fbm(s*1.7+5.2,3),fbm(s*1.7+9.4,3));
    vec2 c=cells(w*2.6,uTime*0.03), c2=cells(w*7.0+4.0,uTime*0.05);
    b+=(0.75-c.x)*0.6+(0.62-c2.x)*0.24+0.09*fbm(w*9.0,4);
    float a3=lod(40.0,fw); if(a3>0.0) b+=(granules(w,40.0,uTime*0.06)-0.62)*0.14*a3;
    dark=0.3*smoothstep(0.25,0.7,fbm(s*1.3+20.0,3)); b*=1.0-dark;
  } else if(uKind==3){                            // white dwarf: gravity a hundred thousand times Earth's irons everything flat
    b+=0.006*snoise(s*2.0);
  } else {                                        // brown dwarf: silicate and iron clouds in belts, gaps glow from below
    float y=p.y+0.05*fbm(vec3(p.x*2.0,p.y*5.0,p.z*2.0)+uSeed,4);
    float band=0.5+0.5*snoise(vec3(uSeed,y*5.5,0.3)); band=mix(band,0.5+0.5*snoise(vec3(uSeed+4.0,y*13.0,0.7)),0.4);
    vec3 k=vec3(p.x*1.7,y*7.0,p.z*1.7)+uSeed; k+=0.5*vec3(fbm(k*1.3,3),0.4*fbm(k*1.3+8.0,3),fbm(k*1.3+15.0,3));
    float cl=fbm(k+uTime*0.004,6);
    float holes=smoothstep(0.1,0.62,fbm(k*1.6+30.0,5)+0.25*(band-0.5));
    b=0.34+0.55*band+0.42*cl+0.75*holes; warm=holes;
  }
  b*=1.0+uGrav*(p.y*p.y-0.3);      // von Zeipel: the bulging equator is cooler
  float u=uKind==3?0.28:uKind==2?0.85:uKind==4?0.75:0.62;
  float limb=1.0-u*(1.0-mu)-0.2*(1.0-mu)*(1.0-mu);
  vec3 deep=uColor*(uKind==1||uKind==3?vec3(0.62,0.74,0.96):vec3(0.94,0.5,0.24));   // the limb and the spots are cooler: redder
  vec3 hot=mix(uColor,vec3(1.0),uKind==0||uKind==2?0.12:0.45);
  vec3 col=mix(deep,hot,clamp(pow(mu,0.75)*1.02+1.3*(b-1.0),0.0,1.0));
  if(uKind==4) col=mix(uColor*vec3(0.75,0.5,0.5),uColor*vec3(1.1,1.0,0.8)+vec3(0.12,0.04,0.0),clamp(b-0.4,0.0,1.0));
  col=mix(col,mix(uColor,vec3(1.0,0.97,0.88),0.7),clamp(warm,0.0,1.0)*(uKind==0?0.4:0.1));
  col*=b*limb*(uKind==4?0.95:1.22);
  col=mix(col,1.0-exp(-col*1.9),0.55);                // soft shoulder: the bright centre keeps its texture
  // flares: a small, sudden, blue-white patch
  if(uFlare>0.0){ float d=distance(p,uFlareDir); col+=vec3(0.95,0.97,1.0)*uFlare*(exp(-d*d*260.0)*2.6+exp(-d*d*28.0)*0.5); }
  gl_FragColor=vec4(col,1.0);
}`;

// The inside, painted on the three faces of an octant cut out of the ball
const CUT_FS = `#include <logdepthbuf_pars_fragment>
${NOISE}
${CELLS}
uniform vec3 uColor; uniform float uTime; uniform float uSeed; uniform vec4 uEdge; uniform ivec4 uLayer; uniform int uLayerN;
varying vec3 vP; varying vec3 vN; varying vec3 vV;
vec3 layer(int id,float r,float r0,float r1,vec2 q){
  float f=(r-r0)/max(1e-4,r1-r0), a=atan(q.y,q.x);
  if(id==0){ float n=fbm(vec3(q*9.0,uTime*0.25),4); return mix(vec3(1.0,1.0,0.94),vec3(1.0,0.93,0.62),f)*(1.3+0.12*n); }                 // burning core
  if(id==1){ float n=fbm(vec3(q*34.0,uTime*0.1),4), ray=snoise(vec3(a*22.0,r*3.0-uTime*0.12,uSeed));                                        // radiation, scattered over and over
    return mix(vec3(1.0,0.86,0.45),vec3(1.0,0.6,0.2),f)*(0.92+0.13*n+0.07*ray); }
  if(id==2){                                                                                                                                // rolling convection
    float cellsN=max(5.0,floor(5.0/max(0.12,r1-r0))); vec2 w=q+0.035*vec2(fbm(vec3(q*7.0,uTime*0.12),3),fbm(vec3(q*7.0+9.0,uTime*0.12),3));
    float ang=atan(w.y,w.x)*cellsN, up=cos(ang*2.0+uTime*0.0), fr=clamp((length(w)-r0)/max(1e-4,r1-r0),0.0,1.0);
    float roll=sin(fr*3.1416); float eddy=fbm(vec3(ang*1.6,fr*3.5-uTime*0.16*sign(up),uSeed),5);
    float hotv=0.5+0.5*up*roll+0.45*eddy;
    vec3 c=mix(vec3(0.72,0.2,0.05),vec3(1.0,0.66,0.24),clamp(hotv,0.0,1.0)); return c*mix(1.05,0.86,f); }
  if(id==3) return mix(vec3(1.0,0.97,0.85),vec3(0.95,0.8,0.55),f)*(1.0+0.06*snoise(vec3(q*30.0,uSeed)));                                    // inert helium core
  if(id==4) return vec3(1.0,0.95,0.7)*(1.35+0.2*snoise(vec3(q*40.0,uTime*0.6)));                                                            // burning shell
  if(id==5){ float c=cells(vec3(q*16.0,uSeed),0.0).x; return mix(vec3(0.62,0.74,0.95),vec3(0.34,0.44,0.66),clamp(c*0.9+0.25*f,0.0,1.0)); }   // crystallising carbon and oxygen
  if(id==6) return vec3(0.98,0.9,0.66);
  if(id==7) return vec3(0.75,0.88,1.0)*1.1;
  if(id==8){ float n=fbm(vec3(q*6.0,uTime*0.06),5); return mix(vec3(0.95,0.5,0.2),vec3(0.55,0.17,0.08),clamp(f+0.45*n,0.0,1.0)); }           // metallic hydrogen
  if(id==9) return mix(vec3(0.5,0.16,0.09),vec3(0.36,0.11,0.09),f)*(1.0+0.15*fbm(vec3(q*20.0,uTime*0.1),3));
  return vec3(0.62,0.26,0.15)*(1.0+0.35*fbm(vec3(q*26.0,uTime*0.1),4));
}
void main(){
  #include <logdepthbuf_fragment>
  vec2 q=vP.xy; float r=length(q);
  if(r>1.0) discard;
  float r0=0.0; vec3 col=vec3(0.0);
  for(int k=0;k<4;k++){
    if(k>=uLayerN) break;
    float r1=uEdge[k];
    if(r<=r1||k==uLayerN-1){ col=layer(uLayer[k],r,r0,r1,q); float e=min(r-r0+(k==0?1.0:0.0),r1-r); col*=mix(0.72,1.0,smoothstep(0.0,0.006,e)); break; }
    r0=r1;
  }
  gl_FragColor=vec4(col*mix(1.0,0.84+0.2*dot(normalize(vN),vec3(0.27,0.8,0.53)),smoothstep(0.15,0.6,r)),1.0);   // each face a little different, so the notch reads as a solid
}`;

// Prominences: glowing hydrogen held up by magnetic loops (thin strands) or hanging in curtains over a neutral line
const PROM_VS = `#include <common>
#include <logdepthbuf_pars_vertex>
attribute vec3 aDir; attribute vec4 aInfo; varying vec4 vI; varying vec2 vUv; varying float vSide; varying vec3 vO; uniform float uPx;
void main(){ vI=aInfo; vO=position; vUv=uv; vec4 mv=modelViewMatrix*vec4(position,1.0); vSide=0.0;
  if(aInfo.w>0.0){                                 // strand: a ribbon turned to the camera, never thinner than a pixel
    vec3 d=normalize((modelViewMatrix*vec4(aDir,0.0)).xyz), side=normalize(cross(d,mv.xyz));
    float s=length((modelViewMatrix*vec4(1.0,0.0,0.0,0.0)).xyz), w=max(aInfo.w*s,uPx*length(mv.xyz)); mv.xyz+=side*(uv.y*2.0-1.0)*w; vSide=min(1.0,aInfo.w*s/w); }
  gl_Position=projectionMatrix*mv;
#include <logdepthbuf_vertex>
}`;
const PROM_FS = `#include <logdepthbuf_pars_fragment>
${NOISE}
uniform float uTime; uniform vec3 uTint; uniform float uCut; uniform mat3 uCutM; varying vec4 vI; varying vec2 vUv; varying float vSide; varying vec3 vO;
void main(){
  #include <logdepthbuf_fragment>
  if(uCut>0.5){ vec3 q=uCutM*vO; if(q.x>-0.02&&q.y>-0.02&&q.z>-0.02) discard; }    // nothing hangs over the opening
  float a; vec3 c;
  if(vI.w>0.0){
    float x=vUv.y*2.0-1.0, soft=1.0-x*x; float flow=0.5+0.5*snoise(vec3(vUv.x*7.0-uTime*0.12*vI.z,vI.x,vI.y));
    float top=sin(vUv.x*3.1416); a=soft*(0.35+0.65*flow)*mix(1.0,0.7,top)*mix(0.55,1.0,vSide)*0.85;
    c=mix(uTint,vec3(1.0,0.86,0.7),0.35*flow*(1.0-top));
  } else {                                         // curtain: vertical threads, ragged top, arched feet
    float u=vUv.x, h=vUv.y; float edge=sin(u*3.1416);
    float top=(0.55+0.45*snoise(vec3(u*4.0,vI.x,uTime*0.01)))*pow(max(edge,0.0),0.45);
    float th=fbm(vec3(u*46.0+1.6*snoise(vec3(u*6.0,h*2.2,vI.x)),h*3.2-uTime*0.02,vI.y),4);
    float blob=fbm(vec3(u*9.0,h*5.0,vI.x+3.0),4);
    float arch=smoothstep(0.0,0.4,h+0.45*abs(snoise(vec3(u*7.0,vI.y,1.0)))-0.16);
    a=smoothstep(-0.3,0.45,th+0.6*blob+0.16)*(1.0-smoothstep(top*0.55,top+0.04,h))*mix(0.4,1.0,arch)*0.85;
    c=mix(uTint*vec3(0.95,0.7,0.65),mix(uTint,vec3(1.0,0.8,0.62),0.45),clamp(th+0.5,0.0,1.0));
  }
  if(a<0.004) discard;
  gl_FragColor=vec4(c*a,a);
}`;

// The outer atmosphere, on one camera-facing square: chromosphere rim, corona with streamers
const HALO_VS = `#include <common>
#include <logdepthbuf_pars_vertex>
uniform float uSize; uniform float uFlat; varying vec2 vQ;
void main(){ vec4 mv=modelViewMatrix*vec4(0.0,0.0,0.0,1.0); float s=length((modelViewMatrix*vec4(1.0,0.0,0.0,0.0)).xyz);
  vec3 los=normalize(mv.xyz), ex=normalize(cross(vec3(0.0,1.0,0.0),-los)), ey=cross(-los,ex);
  // a flattened star has an elliptical outline: squeeze along the projected spin axis
  vec3 pole=normalize((modelViewMatrix*vec4(0.0,1.0,0.0,0.0)).xyz); float ci=dot(pole,los); vec2 pd=vec2(dot(pole,ex),dot(pole,ey)); float pl=length(pd); pd=pl>1e-4?pd/pl:vec2(0.0,1.0);
  float minor=sqrt(uFlat*uFlat*(1.0-ci*ci)+ci*ci); vec2 xy=position.xy*uSize; vQ=xy+pd*dot(xy,pd)*(1.0/minor-1.0);
  // the limb of a nearby ball is seen wider than its radius: follow it so the corona starts at the edge
  float d=length(mv.xyz), k=d>s*1.0005?d/sqrt(d*d-s*s):30.0;
  mv.xyz+=(ex*xy.x+ey*xy.y)*s*min(k,30.0); gl_Position=projectionMatrix*mv;
#include <logdepthbuf_vertex>
}`;
/** Streamers and spicules by direction (across) and height (up), computed once: waves with random phases, seamless all round. */
let rays = null;
function rayTexture() {
  if (rays) return rays;
  const W = 1024, H = 32, r = rng(987), px = new Uint8Array(W * H * 4);
  const waves = (n, lo, hi) => Array.from({ length: n }, () => [Math.round(lo + r() * (hi - lo)), r() * 6.283, (r() - 0.5) * 5, 0.5 + r()]);
  const sets = [waves(9, 2, 11), waves(16, 14, 60), waves(20, 60, 170), waves(24, 90, 320)];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const a = x / W * Math.PI * 2, h = y / H * 1.6;
    const v = sets.map((s) => { let t = 0, n = 0; for (const [k, p, c, m] of s) { t += m * Math.sin(k * a + p + c * h); n += m * m / 2; } return t / Math.sqrt(n) * 0.42; });
    v.forEach((q, i) => { px[(y * W + x) * 4 + i] = Math.max(0, Math.min(255, 127.5 + 127.5 * q)); });
  }
  rays = new THREE.DataTexture(px, W, H); rays.wrapS = THREE.RepeatWrapping; rays.magFilter = rays.minFilter = THREE.LinearFilter; rays.needsUpdate = true;
  return rays;
}
const HALO_FS = `#include <logdepthbuf_pars_fragment>
uniform sampler2D uTex; uniform vec3 uColor; uniform float uTime; uniform float uSeed; uniform float uRays; uniform float uAmp; uniform vec3 uRim; uniform float uSize; varying vec2 vQ;
void main(){
  #include <logdepthbuf_fragment>
  float r=length(vQ); if(r<0.985||r>uSize) discard;
  float h=r-1.0, a=atan(vQ.y,vQ.x)/6.28318, y=min(h/1.6,0.97);
  a+=vQ.x<0.0&&abs(vQ.y)<1e-6?0.0:uSeed*0.37;       // every star has its own turn of the same pattern; two copies drift apart slowly
  vec4 t1=texture2D(uTex,vec2(a,y))*2.0-1.0, t2=texture2D(uTex,vec2(-a+0.31+uTime*0.00012,y))*2.0-1.0;
  float n=0.6*(t1.x+t2.x), f=0.6*(t1.y+t2.y), f2=t1.z;
  float ray=1.0+uRays*(0.75*n+0.42*f+0.2*f2)*smoothstep(0.0,0.35,h);
  float glow=(0.62*exp(-h*6.5)+0.2*exp(-h*1.9))*max(0.12,ray);
  float spic=exp(-h*(95.0+55.0*t1.w));      // spicules: a hairy red rim
  vec3 c=mix(uColor,vec3(1.0),0.25)*glow*uAmp+uRim*spic;
  c*=1.0-smoothstep(uSize*0.55,uSize,r);
  gl_FragColor=vec4(c,1.0);
}`;

const NO_PICK = () => {};
const onSphere = (lat, lon) => new THREE.Vector3(Math.cos(lat) * Math.cos(lon), Math.sin(lat), Math.cos(lat) * Math.sin(lon));

/** Active regions: pairs of spots in belts either side of the equator (on fast-spinning red dwarfs also near the poles). */
function makeSpots(r, teff, kind) {
  if (kind !== 'conv') return [];
  const cool = Math.max(0, Math.min(1, (5600 - teff) / 2600));            // 0 = Sun, 1 = red dwarf
  const groups = teff > 6400 ? 2 : 4 + Math.round(cool * 2), out = [];
  for (let g = 0; g < groups; g++) {
    const lat = (r() < 0.5 ? -1 : 1) * (0.1 + r() * (0.42 + cool * 0.75)), lon = (g + r() * 0.7) / groups * Math.PI * 2;
    const size = (0.024 + r() * 0.026) * (1 + cool * 1.9);
    out.push([onSphere(lat, lon), size]);
    out.push([onSphere(lat + (lat > 0 ? 1 : -1) * size * 0.7, lon + size * (2.4 + r()) / Math.cos(lat)), size * (0.45 + r() * 0.3)]);
  }
  return out.slice(0, MAX_SPOTS);
}

function promGeometry(r, spots, kind, teff) {
  const P = [], D = [], I = [], UV = [], ix = [];
  const cool = Math.max(0, Math.min(1, (5600 - teff) / 2600));
  const strand = (a, b, h, lean, w, s1, s2, v) => {
    const N = 40, base = P.length / 3, mid = a.clone().add(b).normalize(), side = new THREE.Vector3().crossVectors(a, b).normalize();
    const pt = (t) => {
      const up = Math.sin(t * Math.PI), q = a.clone().lerp(b, t).normalize();
      return q.multiplyScalar(0.996 + h * Math.pow(up, 0.82)).addScaledVector(mid, h * 0.12 * up).addScaledVector(side, lean * h * up);
    };
    for (let k = 0; k <= N; k++) {
      const t = k / N, p = pt(t), d = pt(Math.min(1, t + 0.01)).sub(pt(Math.max(0, t - 0.01))).normalize();
      for (let e = 0; e < 2; e++) { P.push(p.x, p.y, p.z); D.push(d.x, d.y, d.z); I.push(s1, s2, v, w); UV.push(t, e); }
      if (k < N) { const o = base + k * 2; ix.push(o, o + 1, o + 2, o + 1, o + 3, o + 2); }
    }
  };
  const curtain = (c, dir, L, h, s1, s2) => {
    const N = 40, M = 6, base = P.length / 3, t2 = new THREE.Vector3().crossVectors(c, dir).normalize(), bend = (r() - 0.5) * L * 0.9;
    for (let k = 0; k <= N; k++) for (let m = 0; m <= M; m++) {
      const u = k / N, v = m / M, x = (u - 0.5) * L;
      const p = c.clone().addScaledVector(dir, x).addScaledVector(t2, bend * (x * x * 4 / (L * L)) + 0.012 * Math.sin(u * 19 + s1)).normalize().multiplyScalar(0.997 + h * v);
      P.push(p.x, p.y, p.z); D.push(0, 1, 0); I.push(s1, s2, 0, 0); UV.push(u, v);
      if (k < N && m < M) { const o = base + k * (M + 1) + m; ix.push(o, o + M + 1, o + 1, o + 1, o + M + 1, o + M + 2); }
    }
  };
  const tangent = (c) => { const t = new THREE.Vector3().crossVectors(c, new THREE.Vector3(0, 1, 0)).normalize(), u = new THREE.Vector3().crossVectors(c, t), a = r() * Math.PI; return t.multiplyScalar(Math.cos(a)).addScaledVector(u, Math.sin(a)).normalize(); };
  // loops arch over the active regions
  for (let g = 0; g + 1 < spots.length; g += 2) {
    const [a, sa] = spots[g], [b] = spots[g + 1], n = 9, big = 1 + cool * 0.7;
    for (let k = 0; k < n; k++) {
      const j = () => new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).multiplyScalar(sa * 1.1);
      const A = a.clone().add(j()).normalize(), B = b.clone().add(j()).normalize();
      strand(A, B, (0.035 + 0.1 * (k / n) + r() * 0.02) * big, (r() - 0.5) * 0.5, 0.0016 + r() * 0.002, r() * 50, r() * 50, r() < 0.5 ? 1 : -1);
    }
  }
  const curtains = kind === 'giant' ? 6 : 12, scale = kind === 'giant' ? 1.5 : 1 + cool * 0.4;
  for (let k = 0; k < curtains; k++) {
    const c = onSphere((r() - 0.5) * 2.3, (k + r() * 0.6) / curtains * Math.PI * 2);
    curtain(c, tangent(c), (0.2 + r() * 0.36) * scale, (0.07 + r() * 0.1) * scale, r() * 60, r() * 60);
  }
  // one or two great arches, larger than Earth many times over
  for (let g = 0; g < 2; g++) {
    const c = onSphere((r() - 0.5) * 1.5, r() * Math.PI * 2), d = tangent(c), L = 0.16 + r() * 0.1, H = 0.2 + r() * 0.12;
    for (let k = 0; k < 26; k++) {
      const o = new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).multiplyScalar(0.05);
      strand(c.clone().addScaledVector(d, -L).add(o).normalize(), c.clone().addScaledVector(d, L).sub(o).normalize(), H * (0.84 + r() * 0.24) * scale, 0.35 + (r() - 0.5) * 0.2, 0.0022 + r() * 0.004, r() * 50, r() * 50, 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); geo.setAttribute('aDir', new THREE.Float32BufferAttribute(D, 3));
  geo.setAttribute('aInfo', new THREE.Float32BufferAttribute(I, 4)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2)); geo.setIndex(ix);
  return geo;
}

const LAYER_ID = { core: 0, convCore: 2, radiative: 1, convection: 2, heCore: 3, hShell: 4, wdCore: 5, wdHe: 6, wdH: 7, bdCore: 8, bdH2: 9, bdCloud: 10 };

/** Measured flattening of fast rotators (interferometry): polar ÷ equatorial radius, darkening of the equator. */
export const FAST_ROTATORS = { Altair: [0.80, 0.34], Vega: [0.85, 0.28], Regulus: [0.76, 0.4], Alderamin: [0.8, 0.34], Rasalhague: [0.83, 0.3] };

/**
 * A star of radius 1. opts: seed, whiteDwarf, cls (spectral letter), radius and mass in solar units, name (catalogue).
 * userData: update(t seconds), kind, layers, setCut(true, directionToCamera in the parent's axes), cutLabels(), fx (parts that are not the ball)
 */
export function makeStar(teff, opts = {}) {
  const seed = (opts.seed || 1) % 9973, r = rng(seed * 7919 + 17), kind = starKind({ teff, ...opts });
  const tw = Math.max(0, Math.min(1, (teff - 3500) / 2000)) * Math.max(0, Math.min(1, (7300 - teff) / 1000));
  const c = blackbody(teff), warmStar = c[0] >= c[2];       // colours as a photographer would expose them: a little deeper than the eye sees
  const color = new THREE.Color(...(warmStar ? [1, Math.pow(c[1], 1.75 + 2.9 * tw), Math.pow(c[2], 2.5 + 7 * tw)] : [Math.pow(c[0], 1.6), Math.pow(c[1], 1.25), 1]));
  if (kind === 'brown') color.setRGB(...(teff > 1400 ? [0.95, 0.36, 0.17] : teff > 700 ? [0.72, 0.22, 0.3] : [0.34, 0.16, 0.3]));   // L red-orange, T magenta (sodium and potassium absorb the green), Y faint
  const spots = makeSpots(r, teff, kind), cool = Math.max(0, Math.min(1, (5600 - teff) / 2600));
  const u = {
    uColor: { value: color }, uTime: { value: 0 }, uSeed: { value: seed % 89 + 0.5 }, uKind: { value: { conv: 0, hot: 1, giant: 2, dwarf: 3, brown: 4 }[kind] },
    uSpot: { value: Array.from({ length: MAX_SPOTS }, (_, k) => (spots[k] ? new THREE.Vector4(spots[k][0].x, spots[k][0].y, spots[k][0].z, spots[k][1]) : new THREE.Vector4(0, 1, 0, 0.001))) },
    uSpotN: { value: spots.length }, uSpotDark: { value: 0.97 - 0.32 * cool }, uFlare: { value: 0 }, uFlareDir: { value: spots[0]?.[0].clone() || new THREE.Vector3(1, 0, 0) },
    uGrav: { value: 0 }, uCut: { value: 0 }, uCutM: { value: new THREE.Matrix3() },
  };
  const mat = new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: SURFACE_FS, uniforms: u });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 128, 96), mat);
  const fast = kind === 'hot' && FAST_ROTATORS[opts.name];
  if (fast) { mesh.geometry.scale(1, fast[0], 1); u.uGrav.value = fast[1]; } else if (kind === 'hot') u.uGrav.value = 0.05;

  const fx = [];
  const add = (m, order) => { m.raycast = NO_PICK; m.frustumCulled = false; m.renderOrder = order; mesh.add(m); fx.push(m); };
  // corona: streamers need magnetic activity; hot stars only have a smooth wind, white dwarfs almost nothing
  const amp = { conv: 0.8, hot: 0.95, giant: 0.5, dwarf: 0.55, brown: 0.12 }[kind], size = { conv: 4.2, hot: 4.6, giant: 3.4, dwarf: 3.4, brown: 2 }[kind];
  const rim = kind === 'conv' ? [0.95, 0.3, 0.2] : kind === 'giant' ? [0.5, 0.14, 0.08] : [0, 0, 0];
  const halo = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ vertexShader: HALO_VS, fragmentShader: HALO_FS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uTex: { value: rayTexture() }, uColor: { value: color }, uTime: u.uTime, uSeed: u.uSeed, uRays: { value: kind === 'conv' ? 1.15 : kind === 'giant' ? 0.5 : 0.1 }, uAmp: { value: amp }, uRim: { value: new THREE.Vector3(...rim) }, uSize: { value: size }, uFlat: { value: fast ? fast[0] : 1 } } }));
  add(halo, 1);
  if (kind === 'conv' || kind === 'giant') {
    const pm = new THREE.ShaderMaterial({ vertexShader: PROM_VS, fragmentShader: PROM_FS, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      uniforms: { uTime: u.uTime, uCut: u.uCut, uCutM: u.uCutM, uPx: { value: 0.0007 }, uTint: { value: new THREE.Vector3(...(kind === 'giant' ? [0.8, 0.26, 0.14] : [1.0, 0.34, 0.2])) } } });
    const prom = new THREE.Mesh(promGeometry(r, spots, kind, teff), pm);
    const px = new THREE.Vector2();
    prom.onBeforeRender = (rd, sc, cam) => { rd.getSize(px); pm.uniforms.uPx.value = Math.tan(cam.fov * Math.PI / 360) / Math.max(1, px.y / 2) * 0.8; };
    add(prom, 2);
  }

  // ---- cut-away
  const mass = opts.mass ?? 1, layers = starLayers(kind, mass);
  let cut = null;
  const setCut = (on, toCam) => {
    u.uCut.value = on ? 1 : 0;
    if (!on) { if (cut) cut.visible = false; return; }
    if (!cut) {
      const edge = [1, 1, 1, 1], ids = [0, 0, 0, 0];
      layers.forEach(([k, e], i) => { edge[i] = e; ids[i] = LAYER_ID[k]; });
      const m = new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: CUT_FS, side: THREE.DoubleSide,
        uniforms: { uColor: { value: color }, uTime: u.uTime, uSeed: u.uSeed, uEdge: { value: new THREE.Vector4(...edge) }, uLayer: { value: ids }, uLayerN: { value: layers.length } } });
      const g = new THREE.CircleGeometry(1, 64, 0, Math.PI / 2);
      cut = new THREE.Group();
      const f1 = new THREE.Mesh(g, m), f2 = new THREE.Mesh(g, m), f3 = new THREE.Mesh(g, m);
      f2.rotation.y = -Math.PI / 2; f3.rotation.x = Math.PI / 2;           // the planes z = 0, x = 0 and y = 0 of the octant
      [f1, f2, f3].forEach((f) => { f.raycast = NO_PICK; cut.add(f); });
      mesh.add(cut);
    }
    // the octant opens towards the camera: its diagonal (1,1,1) points there, its y edge stays as upright as possible
    const d = new THREE.Vector3(...toCam).normalize(), up = Math.abs(d.y) > 0.95 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0);
    const zA = d, xA = new THREE.Vector3().crossVectors(up, zA).normalize(), yA = new THREE.Vector3().crossVectors(zA, xA);
    const to = new THREE.Matrix4().makeBasis(xA, yA, zA);
    const dz = new THREE.Vector3(1, 1, 1).normalize(), dx = new THREE.Vector3(1, 0, -1).normalize(), dy = new THREE.Vector3().crossVectors(dz, dx);
    const from = new THREE.Matrix4().makeBasis(dx, dy, dz);
    const M = to.multiply(from.transpose());                               // octant axes → star axes
    cut.quaternion.setFromRotationMatrix(M);
    u.uCutM.value.setFromMatrix4(M.clone().transpose());
    cut.scale.set(1, 1, 1);
    cut.visible = true;
  };
  /** Where the names of the layers go, in the star's axes (radius 1), with the direction they can be read from. */
  const cutLabels = () => {
    if (!cut?.visible) return [];
    let r0 = 0;
    return layers.map(([k, e], i) => {
      const m = i === 0 ? e * 0.42 : (r0 + e) / 2; r0 = e;
      const a = (0.2 + 0.6 * (layers.length > 1 ? i / (layers.length - 1) : 0.5)) * Math.PI / 2;
      const p = new THREE.Vector3(Math.cos(a) * m, 0, Math.sin(a) * m).applyQuaternion(cut.quaternion), n = new THREE.Vector3(0, 1, 0).applyQuaternion(cut.quaternion);
      return { key: k, p, n };
    });
  };

  mesh.userData = {
    kind, layers, fx, setCut, cutLabels, color, flareStar: kind === 'conv' && teff < 3900,
    update: (t) => {
      u.uTime.value = t % 20000;
      if (mesh.userData.flareStar && spots.length) {
        // red dwarfs flare at random (Proxima Centauri does): short bright events over an active region
        const x = t * 0.13 + seed, ph = x % 5, n = Math.floor(x / 5);
        u.uFlare.value = ph < 0.5 ? Math.pow(1 - ph / 0.5, 2) * Math.min(1, ph * 30) : 0;
        u.uFlareDir.value.copy(spots[(n * 2) % spots.length][0]);
      }
    },
  };
  return mesh;
}
