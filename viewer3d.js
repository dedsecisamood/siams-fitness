/* Better 1% · 3D exercise viewer
   A realistic gym scene per exercise: a figure doing the rep on the real equipment,
   drag to turn, play/pause, slow motion, and the working muscles light up. */
import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js';
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js';

const V=(x=0,y=0,z=0)=>new THREE.Vector3(x,y,z);
const UP=V(0,1,0);
const ease=t=>0.5-0.5*Math.cos(Math.PI*Math.min(1,Math.max(0,t)));
const lerpV=(a,b,t)=>a.clone().lerp(b,t);

/* ---------- materials (shared, created once) ---------- */
let M=null;
function mats(){
  if(M)return M;
  const rubberTex=(()=>{const c=document.createElement('canvas');c.width=c.height=512;const g=c.getContext('2d');g.fillStyle='#2a2b2f';g.fillRect(0,0,512,512);
    for(let i=0;i<9000;i++){const v=40+Math.random()*40|0;g.fillStyle=`rgba(${v},${v},${v+4},${Math.random()*.55})`;g.fillRect(Math.random()*512,Math.random()*512,1.6,1.6)}
    g.strokeStyle='rgba(0,0,0,.45)';g.lineWidth=3;for(let i=0;i<=512;i+=256){g.beginPath();g.moveTo(i,0);g.lineTo(i,512);g.stroke();g.beginPath();g.moveTo(0,i);g.lineTo(512,i);g.stroke()}
    const t=new THREE.CanvasTexture(c);t.wrapS=t.wrapT=THREE.RepeatWrapping;t.repeat.set(4,4);t.colorSpace=THREE.SRGBColorSpace;t.anisotropy=4;return t})();
  const knurl=(()=>{const c=document.createElement('canvas');c.width=64;c.height=64;const g=c.getContext('2d');g.fillStyle='#9aa0a8';g.fillRect(0,0,64,64);g.strokeStyle='#6d727a';g.lineWidth=2;
    for(let i=-64;i<128;i+=8){g.beginPath();g.moveTo(i,0);g.lineTo(i+64,64);g.stroke();g.beginPath();g.moveTo(i,64);g.lineTo(i+64,0);g.stroke()}
    const t=new THREE.CanvasTexture(c);t.wrapS=t.wrapT=THREE.RepeatWrapping;t.repeat.set(1,30);t.colorSpace=THREE.SRGBColorSpace;return t})();
  M={
    skin:new THREE.MeshPhysicalMaterial({color:0x9aa4b4,roughness:.42,metalness:0,clearcoat:.35,clearcoatRoughness:.5,sheen:.4,sheenColor:new THREE.Color(0xdfe6f2)}),
    shorts:new THREE.MeshStandardMaterial({color:0x17181c,roughness:.92}),
    shoe:new THREE.MeshStandardMaterial({color:0xf3f3f1,roughness:.6}),
    sole:new THREE.MeshStandardMaterial({color:0x2b2b2e,roughness:.8}),
    frame:new THREE.MeshStandardMaterial({color:0x1f2125,roughness:.38,metalness:.75}),
    steel:new THREE.MeshStandardMaterial({color:0x8a9099,roughness:.3,metalness:.9}),
    chrome:new THREE.MeshStandardMaterial({color:0xe4e7ec,roughness:.12,metalness:1}),
    knurl:new THREE.MeshStandardMaterial({color:0xffffff,map:knurl,roughness:.35,metalness:.95}),
    pad:new THREE.MeshPhysicalMaterial({color:0x121316,roughness:.55,clearcoat:.25,clearcoatRoughness:.6,sheen:.3}),
    rubber:new THREE.MeshStandardMaterial({color:0x151517,roughness:.82}),
    floor:new THREE.MeshStandardMaterial({color:0xffffff,map:rubberTex,roughness:.9}),
    accentRed:new THREE.MeshStandardMaterial({color:0xd7263d,roughness:.45,metalness:.3}),
    plateBlue:new THREE.MeshStandardMaterial({color:0x1d5fd1,roughness:.55}),
    plateGreen:new THREE.MeshStandardMaterial({color:0x1f9d55,roughness:.55}),
    stack:new THREE.MeshStandardMaterial({color:0x3a3d43,roughness:.42,metalness:.7}),
    cable:new THREE.MeshStandardMaterial({color:0x101012,roughness:.5,metalness:.4}),
    rope:new THREE.MeshStandardMaterial({color:0x1a1c22,roughness:.95}),
    label:new THREE.MeshStandardMaterial({color:0xf2104d,roughness:.5})
  };
  return M;
}

/* ---------- geometry helpers ---------- */
const G={cyl:new THREE.CylinderGeometry(1,1,1,24),sph:new THREE.SphereGeometry(1,32,20),hex:new THREE.CylinderGeometry(1,1,1,6)};
function mesh(geo,mat,cast=true){const m=new THREE.Mesh(geo,mat);m.castShadow=cast;m.receiveShadow=true;return m}
function box(w,h,d,mat,r=0.012){return mesh(new RoundedBoxGeometry(w,h,d,3,Math.min(r,w/2-1e-3,h/2-1e-3,d/2-1e-3)),mat)}
/* a cylinder (radius r) from a to b */
function tube(a,b,r,mat,seg=16){const m=mesh(new THREE.CylinderGeometry(r,r,1,seg),mat);setSeg(m,a,b);return m}
function setSeg(m,a,b){const d=b.clone().sub(a),L=d.length()||1e-4;m.position.copy(a).addScaledVector(d,.5);m.quaternion.setFromUnitVectors(UP,d.divideScalar(L));m.scale.y=L}
/* oriented ellipsoid */
function setEll(m,c,basis,sx,sy,sz){m.position.copy(c);m.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(basis[0],basis[1],basis[2]));m.scale.set(sx,sy,sz)}
function perp(u,hint){let n=hint.clone().addScaledVector(u,-hint.dot(u));if(n.lengthSq()<1e-6)n=V(1,0,0).addScaledVector(u,-u.x);return n.normalize()}

/* analytic two-bone IK: shoulder S, target T, lengths a,b, pole direction */
function ik(S,T,a,b,pole){
  const d=T.clone().sub(S);let L=d.length();const u=d.divideScalar(L||1e-4);
  L=Math.min(Math.max(L,Math.abs(a-b)+1e-3),a+b-1e-3);
  const cA=(a*a+L*L-b*b)/(2*a*L),sA=Math.sqrt(Math.max(0,1-cA*cA));
  const n=perp(u,pole);
  return {E:S.clone().addScaledVector(u,a*cA).addScaledVector(n,a*sA),H:S.clone().addScaledVector(u,L)};
}

/* ---------- the figure ---------- */
const MUSCLE_PARTS={chest:['pecL','pecR'],'delt-front':['deltL','deltR'],'delt-side':['deltL','deltR'],'delt-rear':['deltL','deltR'],triceps:['triL','triR'],biceps:['biL','biR'],
  forearms:['foreL','foreR'],abs:['abs'],obliques:['abs'],lats:['latL','latR'],'upper-back':['latL','latR'],traps:['trapL','trapR'],quads:['quadL','quadR'],hamstrings:['hamL','hamR'],calves:['calfL','calfR'],glutes:['pelvis'],'lower-back':['abs']};
const LEN={ua:.30,fa:.29,th:.46,sh:.45};
class Figure{
  constructor(){
    const m=mats();this.g=new THREE.Group();this.p={};this.mus={};
    const add=(k,geo,mat)=>{const x=mesh(geo,mat);this.g.add(x);this.p[k]=x;return x};
    const mus=(k,geo)=>{const mat=m.skin.clone();mat.emissive=new THREE.Color(0xff2d55);mat.emissiveIntensity=0;const x=add(k,geo,mat);this.mus[k]=x;return x};
    add('head',G.sph,m.skin);add('neck',new THREE.CylinderGeometry(.052,.058,1,20),m.skin);
    add('chest',G.sph,m.skin);add('abdomen',G.sph,m.skin);mus('pelvis',G.sph).material=m.shorts.clone();this.mus.pelvis.material.emissive=new THREE.Color(0xff2d55);this.mus.pelvis.material.emissiveIntensity=0;
    ['pecL','pecR','abs','latL','latR','trapL','trapR'].forEach(k=>mus(k,G.sph));
    for(const s of ['L','R']){
      mus('delt'+s,G.sph);add('ua'+s,new THREE.CylinderGeometry(.045,.054,1,20),m.skin);mus('tri'+s,G.sph);mus('bi'+s,G.sph);add('elb'+s,G.sph,m.skin);
      mus('fore'+s,new THREE.CylinderGeometry(.033,.045,1,20));add('hand'+s,G.sph,m.skin);
      add('shortsLeg'+s,new THREE.CylinderGeometry(.078,.094,1,20),m.shorts);add('th'+s,new THREE.CylinderGeometry(.056,.08,1,20),m.skin);mus('quad'+s,G.sph);mus('ham'+s,G.sph);add('knee'+s,G.sph,m.skin);
      add('shin'+s,new THREE.CylinderGeometry(.038,.054,1,20),m.skin);mus('calf'+s,G.sph);add('ank'+s,G.sph,m.skin);
      add('shoe'+s,new RoundedBoxGeometry(.105,.085,.28,3,.035),m.shoe);add('sole'+s,new RoundedBoxGeometry(.11,.025,.29,2,.01),m.sole);
    }
  }
  setMuscles(pri,sec,level){
    for(const k in this.mus){const mt=this.mus[k].material;mt.emissiveIntensity=0}
    const set=(list,c,v)=>list.forEach(n=>(MUSCLE_PARTS[n]||[]).forEach(k=>{const mt=this.mus[k].material;if(mt.emissiveIntensity<v){mt.emissive.set(c);mt.emissiveIntensity=v}}));
    set(sec,0xff9f0a,level*.45);set(pri,0xff2d55,level);
  }
  /* pose: pelvis, neck, side (person's left), hands, elbow poles, ankles, knee pole, foot dir */
  pose(P){
    const p=this.p,up=P.neck.clone().sub(P.pelvis).normalize(),side=perp(up,P.side),fwd=side.clone().cross(up).normalize(),B=[side,up,fwd];
    this.frame={up,side,fwd};
    const at=(o,s,u,f)=>P.pelvis.clone().addScaledVector(side,s).addScaledVector(up,u).addScaledVector(fwd,f);
    setEll(p.pelvis,at(0,0,.02,0),B,.165,.12,.115);
    setEll(p.abdomen,at(0,0,.2,0),B,.145,.17,.105);
    const cc=at(0,0,.39,0);setEll(p.chest,cc,B,.175,.165,.112);
    setEll(p.pecL,at(0,.072,.42,.07),B,.082,.066,.05);setEll(p.pecR,at(0,-.072,.42,.07),B,.082,.066,.05);
    setEll(p.abs,at(0,0,.2,.072),B,.085,.13,.04);
    setEll(p.latL,at(0,.115,.33,-.045),B,.055,.13,.07);setEll(p.latR,at(0,-.115,.33,-.045),B,.055,.13,.07);
    const nb=P.neck.clone();const hc=nb.clone().addScaledVector(up,.17).addScaledVector(fwd,P.headFwd||0);
    setSeg(p.neck,nb.clone().addScaledVector(up,-.04),nb.clone().addScaledVector(up,.09));
    setEll(p.head,hc,B,.092,.112,.103);
    setEll(p.trapL,nb.clone().addScaledVector(side,.08).addScaledVector(up,-.035).addScaledVector(fwd,-.02),B,.07,.035,.05);
    setEll(p.trapR,nb.clone().addScaledVector(side,-.08).addScaledVector(up,-.035).addScaledVector(fwd,-.02),B,.07,.035,.05);
    for(const [s,sg] of [['L',1],['R',-1]]){
      const S=nb.clone().addScaledVector(up,-.045).addScaledVector(side,sg*.185);
      let E,H;if(P['elbow'+s]){E=P['elbow'+s];H=E.clone().add(P['hand'+s].clone().sub(E).normalize().multiplyScalar(LEN.fa))}
      else{const r=ik(S,P['hand'+s],LEN.ua,LEN.fa,P['pole'+s]||V(0,-1,0));E=r.E;H=r.H}
      this['S'+s]=S;this['E'+s]=E;this['H'+s]=H;
      const ua=E.clone().sub(S).normalize(),fa=H.clone().sub(E).normalize();
      const back=perp(ua,fa.clone().negate().lengthSq()>0&&Math.abs(fa.dot(ua))<.97?fa.clone().negate():fwd.clone().negate());
      const lat=ua.clone().cross(back).normalize();const AB=[lat,ua,back];
      setEll(p['delt'+s],S.clone().addScaledVector(side,sg*.012).addScaledVector(up,.005),B,.064,.06,.066);
      setSeg(p['ua'+s],E,S);setEll(p['tri'+s],lerpV(S,E,.45).addScaledVector(back,.026),AB,.036,.115,.032);
      setEll(p['bi'+s],lerpV(S,E,.55).addScaledVector(back,-.024),AB,.032,.09,.03);
      p['elb'+s].position.copy(E);p['elb'+s].scale.setScalar(.041);
      setSeg(p['fore'+s],H,E);
      const hd=H.clone().addScaledVector(fa,.035);const hb=[perp(fa,P['palm'+s]||side),fa,null];hb[2]=hb[0].clone().cross(fa).normalize();
      setEll(p['hand'+s],hd,hb,.026,.06,.042);
      /* legs */
      const Hip=at(0,sg*.095,-.03,0);const A=P['ankle'+s];
      const lr=ik(Hip,A,LEN.th,LEN.sh,P.kneePole||fwd);const K=lr.E,An=lr.H;
      setSeg(p['th'+s],K,Hip);setSeg(p['shortsLeg'+s],lerpV(Hip,K,.42),Hip.clone().addScaledVector(Hip.clone().sub(K).normalize(),.03));
      const tu=Hip.clone().sub(K).normalize();const tf=perp(tu,(P.footDir||fwd).clone().add(up.clone().multiplyScalar(.3)));const TB=[tu.clone().cross(tf).normalize(),tu,tf];
      setEll(p['quad'+s],lerpV(K,Hip,.38).addScaledVector(tf,.035),TB,.05,.13,.045);
      setEll(p['ham'+s],lerpV(K,Hip,.42).addScaledVector(tf,-.035),TB,.048,.12,.042);
      p['knee'+s].position.copy(K);p['knee'+s].scale.setScalar(.054);
      setSeg(p['shin'+s],An,K);const su=K.clone().sub(An).normalize();const sf=perp(su,P.footDir||fwd);
      setEll(p['calf'+s],lerpV(An,K,.62).addScaledVector(sf,-.035),[su.clone().cross(sf).normalize(),su,sf],.042,.1,.04);
      p['ank'+s].position.copy(An);p['ank'+s].scale.setScalar(.038);
      const fd=(P.footDir||V(fwd.x,0,fwd.z)).clone().normalize();const fs=UP.clone().cross(fd).normalize();
      const shoeC=An.clone().addScaledVector(fd,.07);shoeC.y=Math.max(.045,An.y-.035);
      setEll(p['shoe'+s],shoeC,[fs,UP,fd],1,1,1);const sc=shoeC.clone();sc.y-=.045;setEll(p['sole'+s],sc,[fs,UP,fd],1,1,1);
    }
  }
}

/* ---------- equipment ---------- */
function dumbbell(kg=12){const m=mats(),g=new THREE.Group(),r=.055+kg*.0016,w=.07+kg*.0025;
  const h=mesh(G.cyl,m.knurl);h.scale.set(.016,.15,.016);h.rotation.z=Math.PI/2;g.add(h);
  for(const s of [-1,1]){const head=mesh(G.hex,m.rubber);head.scale.set(r,w,r);head.rotation.z=Math.PI/2;head.position.x=s*(.075+w/2);g.add(head);
    const cap=mesh(G.cyl,m.chrome);cap.scale.set(r*.45,.006,r*.45);cap.rotation.z=Math.PI/2;cap.position.x=s*(.075+w+.003);g.add(cap);
    const ring=mesh(G.cyl,m.steel);ring.scale.set(.024,.012,.024);ring.rotation.z=Math.PI/2;ring.position.x=s*.081;g.add(ring)}
  return g}
function holdDB(db,H,axis){db.position.copy(H);db.quaternion.setFromUnitVectors(V(1,0,0),axis.clone().normalize())}
function barbell(){const m=mats(),g=new THREE.Group();
  const shaft=mesh(G.cyl,m.knurl);shaft.scale.set(.0145,1.31,.0145);shaft.rotation.z=Math.PI/2;g.add(shaft);
  for(const s of [-1,1]){const col=mesh(G.cyl,m.chrome);col.scale.set(.026,.03,.026);col.rotation.z=Math.PI/2;col.position.x=s*.67;g.add(col);
    const sl=mesh(G.cyl,m.chrome);sl.scale.set(.025,.42,.025);sl.rotation.z=Math.PI/2;sl.position.x=s*.895;g.add(sl);
    const pl=mesh(new THREE.CylinderGeometry(.225,.225,.045,48),m.plateGreen);pl.rotation.z=Math.PI/2;pl.position.x=s*.72;g.add(pl);
    const face=mesh(new THREE.CylinderGeometry(.19,.19,.047,48),m.rubber);face.rotation.z=Math.PI/2;face.position.x=s*.72;g.add(face);
    const hub=mesh(new THREE.CylinderGeometry(.045,.045,.05,24),m.chrome);hub.rotation.z=Math.PI/2;hub.position.x=s*.72;g.add(hub);
    const clip=mesh(new THREE.TorusGeometry(.03,.007,8,24),m.accentRed);clip.rotation.y=Math.PI/2;clip.position.x=s*.765;g.add(clip)}
  return g}
function flatBench(len=1.16,z0=-.52){const m=mats(),g=new THREE.Group(),zc=z0+len/2;
  const pad=box(.29,.075,len,m.pad,.03);pad.position.set(0,.41,zc);g.add(pad);
  const rail=box(.08,.05,len-.16,m.frame);rail.position.set(0,.35,zc);g.add(rail);
  for(const z of [z0+.12,z0+len-.12]){const leg=box(.07,.33,.07,m.frame);leg.position.set(0,.17,z);g.add(leg);const foot=box(.36,.05,.08,m.frame);foot.position.set(0,.025,z);g.add(foot);
    for(const x of [-.17,.17]){const c=mesh(G.cyl,m.rubber);c.scale.set(.025,.02,.025);c.position.set(x,.01,z);g.add(c)}}
  return g}
function adjBench(angleDeg){const m=mats(),g=new THREE.Group(),a=THREE.MathUtils.degToRad(angleDeg);
  const seat=box(.3,.075,.36,m.pad,.03);seat.position.set(0,.43,.25);seat.rotation.x=-.08;g.add(seat);
  const d=V(0,Math.sin(a),-Math.cos(a)),n=V(0,Math.cos(a),Math.sin(a)),L=1.0;
  const back=box(.29,.075,L,m.pad,.03);const c=V(0,.44,.06).addScaledVector(d,L/2+.02).addScaledVector(n,.0);back.position.copy(c);back.quaternion.setFromUnitVectors(V(0,0,-1),d);g.add(back);
  const spine=box(.08,.05,L*.8,m.frame);spine.position.copy(c.clone().addScaledVector(n,-.065));spine.quaternion.copy(back.quaternion);g.add(spine);
  const rail=box(.08,.06,1.25,m.frame);rail.position.set(0,.1,-.05);g.add(rail);
  const post=box(.07,.33,.07,m.frame);post.position.set(0,.25,.25);g.add(post);
  const strut=tube(V(0,.13,-.45),c.clone().addScaledVector(n,-.08).addScaledVector(d,-.05),.022,m.frame);g.add(strut);
  const ladder=box(.06,.03,.5,m.steel);ladder.position.set(0,.14,-.3);g.add(ladder);
  for(const z of [.52,-.62]){const foot=box(.42,.05,.08,m.frame);foot.position.set(0,.025,z);g.add(foot)}
  const wheel=mesh(new THREE.CylinderGeometry(.04,.04,.04,20),m.rubber);wheel.rotation.z=Math.PI/2;wheel.position.set(.19,.04,.55);g.add(wheel);const w2=wheel.clone();w2.position.x=-.19;g.add(w2);
  const handle=tube(V(0,.06,-.62),V(0,.12,-.78),.018,m.chrome);g.add(handle);
  g.userData={d,n};return g}
function benchRack(){const m=mats(),g=new THREE.Group();
  for(const x of [-.56,.56]){const up=box(.075,1.32,.075,m.frame,.006);up.position.set(x,.66,-.36);g.add(up);
    for(let y=.5;y<1.3;y+=.06){const hole=mesh(G.cyl,m.rubber,false);hole.scale.set(.009,.08,.009);hole.rotation.x=Math.PI/2;hole.position.set(x,y,-.36);g.add(hole)}
    const hook=box(.05,.05,.11,m.steel);hook.position.set(x,1.06,-.29);g.add(hook);const lip=box(.05,.06,.02,m.steel);lip.position.set(x,1.1,-.24);g.add(lip);
    const foot=box(.09,.06,.62,m.frame);foot.position.set(x,.03,-.36);g.add(foot);
    const safety=box(.05,.05,.7,m.steel);safety.position.set(x,.6,-.06);g.add(safety);const sp=box(.06,.11,.06,m.frame);sp.position.set(x,.55,.27);g.add(sp);const sp2=box(.06,.6,.06,m.frame);sp2.position.set(x,.3,.27);g.add(sp2)}
  const brace=box(1.12,.06,.06,m.frame);brace.position.set(0,.06,-.62);g.add(brace);
  const top=box(1.19,.06,.075,m.frame);top.position.set(0,1.31,-.36);g.add(top);
  const logo=box(.22,.04,.005,m.label);logo.position.set(0,1.31,-.32);g.add(logo);
  return g}
function cableTower(){const m=mats(),g=new THREE.Group(),zf=.62,zb=1.0;
  for(const x of [-.32,.32])for(const z of [zf,zb]){const p=box(.07,2.25,.07,m.frame,.006);p.position.set(x,1.125,z);g.add(p)}
  for(const z of [zf,zb]){const t=box(.71,.07,.07,m.frame);t.position.set(0,2.22,z);g.add(t)}
  for(const x of [-.32,.32]){const t=box(.07,.07,.45,m.frame);t.position.set(x,2.22,(zf+zb)/2);g.add(t);const b=box(.07,.06,.6,m.frame);b.position.set(x,.03,(zf+zb)/2);g.add(b)}
  const base=box(.6,.06,.34,m.frame);base.position.set(0,.03,(zf+zb)/2);g.add(base);
  const shroud=box(.5,1.6,.02,m.frame);shroud.position.set(0,1.1,zb-.02);g.add(shroud);
  for(const x of [-.12,.12]){const r=tube(V(x,.06,.81),V(x,2.18,.81),.011,m.chrome);g.add(r)}
  const stack=new THREE.Group(),moving=new THREE.Group();const N=14,h=.05;
  for(let i=0;i<N;i++){const pl=box(.34,h-.006,.16,m.stack,.006);pl.position.set(0,.1+i*h,.81);(i>=N-5?moving:stack).add(pl);
    const num=box(.035,.016,.003,m.steel);num.position.set(-.12,.1+i*h,.892);(i>=N-5?moving:stack).add(num)}
  const pin=tube(V(0,.1+(N-5)*h,.88),V(0,.1+(N-5)*h,.95),.007,m.accentRed);moving.add(pin);const knob=mesh(G.sph,m.accentRed);knob.scale.setScalar(.018);knob.position.set(0,.1+(N-5)*h,.96);moving.add(knob);
  const rod=tube(V(0,.1+N*h-.02,.81),V(0,.1+N*h+.12,.81),.012,m.chrome);moving.add(rod);
  const topBar=box(.34,.03,.16,m.steel);topBar.position.set(0,.1+N*h+.12,.81);moving.add(topBar);
  g.add(stack,moving);
  const pulley=new THREE.Group();const wheel=mesh(new THREE.CylinderGeometry(.06,.06,.025,32),m.frame);wheel.rotation.z=Math.PI/2;pulley.add(wheel);const hubc=mesh(new THREE.CylinderGeometry(.018,.018,.03,16),m.chrome);hubc.rotation.z=Math.PI/2;pulley.add(hubc);
  const bracket=box(.05,.12,.09,m.steel);bracket.position.set(0,.06,-.02);pulley.add(bracket);
  pulley.position.set(0,2.08,zf-.05);g.add(pulley);const topPulley=pulley.clone();topPulley.position.set(0,2.15,.81);g.add(topPulley);
  g.userData={moving,pulleyPt:V(0,2.08,zf-.11)};return g}

/* ---------- scenes ---------- */
const SCENES={
  'barbell-bench':{cam:[1.7,2.0,2.3],target:[0,.6,-.08],phases:[['Lower',2],['Press',1]],conc:1,
    build(S){S.add(flatBench(1.16,-.56));S.add(benchRack());const bar=barbell();S.add(bar);
      return s=>{const hy=1.13-(1.13-.725)*s,hz=-.16+(.14)*s;const hl=V(.3,hy,hz),hr=V(-.3,hy,hz);bar.position.set(0,hy+.005,hz);
        return {pelvis:V(0,.55,.36),neck:V(0,.56,-.2),side:V(1,0,0),handL:hl,handR:hr,poleL:V(1,-1.1,.35),poleR:V(-1,-1.1,.35),palmL:V(0,0,1),palmR:V(0,0,1),
          ankleL:V(.3,.085,.7),ankleR:V(-.3,.085,.7),kneePole:V(0,1,.4),footDir:V(.1,0,1).normalize()}}}},
  'seated-db-shoulder-press':{cam:[2.0,1.7,2.7],target:[0,.9,.15],phases:[['Lower',2],['Press',1]],conc:1,
    build(S){S.add(adjBench(88));const dl=dumbbell(10),dr=dumbbell(10);S.add(dl,dr);
      return s=>{const t=s;const hl=V(.17+.19*t,1.64-.47*t,.08+.06*t),hr=V(-hl.x,hl.y,hl.z);
        const P={pelvis:V(0,.58,.18),neck:V(0,1.14,.11),side:V(1,0,0),handL:hl,handR:hr,poleL:V(1,-.7,.1),poleR:V(-1,-.7,.1),palmL:V(0,0,1),palmR:V(0,0,1),
          ankleL:V(.24,.085,.6),ankleR:V(-.24,.085,.6),kneePole:V(0,.6,1)};
        return Object.assign(P,{after:f=>{holdDB(dl,f.HL,V(1,0,0));holdDB(dr,f.HR,V(1,0,0))}})}}},
  'incline-db-press':{cam:[2.25,1.75,2.25],target:[0,.75,-.05],phases:[['Lower',2],['Press',1]],conc:1,
    build(S){const b=adjBench(30);S.add(b);const dl=dumbbell(12),dr=dumbbell(12);S.add(dl,dr);
      const d=b.userData.d,n=b.userData.n,P0=V(0,.47,.07);const pel=P0.clone().addScaledVector(n,.115).addScaledVector(d,.06),nk=P0.clone().addScaledVector(n,.115).addScaledVector(d,.62);
      return s=>{const sh=nk.clone().addScaledVector(d,-.045);const top=V(.15,sh.y+.555,sh.z-.02),bot=V(.36,sh.y+.09,sh.z+.1);const hl=lerpV(top,bot,s),hr=V(-hl.x,hl.y,hl.z);
        return {pelvis:pel,neck:nk,side:V(1,0,0),handL:hl,handR:hr,poleL:V(1,-1.3,.25),poleR:V(-1,-1.3,.25),palmL:V(0,0,1),palmR:V(0,0,1),
          ankleL:V(.27,.085,.66),ankleR:V(-.27,.085,.66),kneePole:V(0,.6,1),after:f=>{holdDB(dl,f.HL,V(1,0,0));holdDB(dr,f.HR,V(1,0,0))}}}}},
  'db-lateral-raise':{cam:[1.25,1.45,2.25],target:[0,1.05,0],phases:[['Raise',1],['Lower',2]],conc:0,
    build(S){const dl=dumbbell(5),dr=dumbbell(5);S.add(dl,dr);
      return s=>{const th=THREE.MathUtils.degToRad(12+76*s),R=.565;const sy=1.485;
        const hl=V(.185+R*Math.sin(th),sy-R*Math.cos(th),.07+.02*s),hr=V(-hl.x,hl.y,hl.z);
        return {pelvis:V(0,.985,0),neck:V(0,1.53,.015),side:V(1,0,0),handL:hl,handR:hr,poleL:V(.2,.45,-1),poleR:V(-.2,.45,-1),palmL:V(0,-1,0),palmR:V(0,-1,0),
          ankleL:V(.13,.085,.02),ankleR:V(-.13,.085,.02),kneePole:V(0,0,1),after:f=>{holdDB(dl,f.HL,V(0,0,1));holdDB(dr,f.HR,V(0,0,1))}}}}},
  'rope-pushdown':{cam:[2.2,1.75,-2.0],target:[0,1.05,.35],phases:[['Push down',1],['Return',2]],conc:0,
    build(S){const t=cableTower();S.add(t);const m=mats(),pu=t.userData.pulleyPt;
      const cable=mesh(G.cyl,m.cable);cable.scale.set(.004,1,.004);S.add(cable);const clip=mesh(G.sph,m.chrome);clip.scale.setScalar(.022);S.add(clip);
      const ropes=[0,1].map(()=>{const r=mesh(G.cyl,m.rope);r.scale.set(.012,1,.012);S.add(r);const k=mesh(G.sph,m.rubber);k.scale.setScalar(.026);S.add(k);return {r,k}});
      let base=null;
      return s=>{const eL=V(.165,1.17,.12),eR=V(-.165,1.17,.12);
        const a=THREE.MathUtils.degToRad(20-110*s),spread=.02+.13*s;
        const dir=sg=>V(sg*spread,Math.sin(a),Math.cos(a)).normalize();
        const hl=eL.clone().addScaledVector(dir(1),LEN.fa),hr=eR.clone().addScaledVector(dir(-1),LEN.fa);
        return {pelvis:V(0,.98,0),neck:V(0,1.52,.08),side:V(1,0,0),elbowL:eL,elbowR:eR,handL:hl,handR:hr,palmL:V(1,0,0),palmR:V(-1,0,0),
          ankleL:V(.15,.085,-.03),ankleR:V(-.15,.085,-.03),kneePole:V(0,0,1),
          after:f=>{const mid=f.HL.clone().add(f.HR).multiplyScalar(.5);const c=mid.clone().addScaledVector(pu.clone().sub(mid).normalize(),.17);
            setSeg(cable,c,pu);cable.scale.x=cable.scale.z=.004;clip.position.copy(c);
            [[ropes[0],f.HL],[ropes[1],f.HR]].forEach(([o,H])=>{const e=H.clone().addScaledVector(H.clone().sub(c).normalize(),.06);setSeg(o.r,c,e);o.r.scale.x=o.r.scale.z=.012;o.k.position.copy(e)});
            const L=pu.distanceTo(c);if(base===null)base=L;t.userData.moving.position.y=Math.max(0,(L-base)*.9)}}}}}
};
export const KEYS=Object.keys(SCENES);

/* ---------- viewer ---------- */
const CSS=`.v3d{position:relative;width:100%;aspect-ratio:4/3;min-height:240px;border-radius:16px;overflow:hidden;background:var(--surface-2);touch-action:pan-y;user-select:none;-webkit-user-select:none}
.v3d>svg{position:absolute;inset:0;width:100%;height:100%;padding:12%;box-sizing:border-box;transition:opacity .4s}
.v3d.on>svg{opacity:0;pointer-events:none}
.v3d canvas{position:absolute;inset:0;width:100%!important;height:100%!important;display:block;outline:none;cursor:grab}
.v3d canvas:active{cursor:grabbing}
.v3d .hud{position:absolute;left:10px;top:10px;display:flex;gap:6px;align-items:center;pointer-events:none}
.v3d .ph{background:rgba(0,0,0,.62);color:#fff;font:600 12px/1 var(--font);padding:7px 10px;border-radius:999px;display:flex;gap:8px;align-items:center;backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px)}
.v3d .ph i{display:block;width:44px;height:4px;border-radius:2px;background:rgba(255,255,255,.25);overflow:hidden}
.v3d .ph i b{display:block;height:100%;width:0;background:#ff375f;border-radius:2px}
.v3d .rep{background:rgba(255,255,255,.85);color:#1d1d1f;font:600 12px/1 var(--font);padding:7px 10px;border-radius:999px;font-variant-numeric:tabular-nums}
.v3d .ctl{position:absolute;left:10px;right:10px;bottom:10px;display:flex;gap:6px;flex-wrap:wrap;justify-content:center}
.v3d .ctl button{appearance:none;border:0;background:rgba(255,255,255,.9);color:#1d1d1f;font:600 12px/1 var(--font);padding:8px 11px;border-radius:999px;cursor:pointer;box-shadow:0 1px 4px rgba(0,0,0,.15);display:flex;gap:5px;align-items:center}
.v3d .ctl button[aria-pressed="true"]{background:#1d1d1f;color:#fff}
.v3d .ctl button:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.v3d .hint{position:absolute;right:12px;top:12px;font:500 11px/1 var(--font);color:var(--muted);pointer-events:none;transition:opacity .6s}
.v3d .load{position:absolute;inset:auto 0 50% 0;text-align:center;font:500 12px var(--font);color:var(--muted)}
.v3d.on .load{display:none}`;
let cssDone=false;
const viewers=new Set();let raf=0;
function loop(t){raf=requestAnimationFrame(loop);for(const v of viewers)v.tick(t)}
function ensureLoop(){if(!raf)raf=requestAnimationFrame(loop)}
let envTex=null;

class Viewer{
  constructor(el,key,opts){
    this.el=el;this.key=key;this.spec=SCENES[key];this.pri=opts.pri||[];this.sec=opts.sec||[];
    this.playing=!matchMedia('(prefers-reduced-motion: reduce)').matches;this.speed=1;this.showMus=true;this.clock=0;this.last=0;this.reps=0;this.visible=true;
    const R=this.renderer=new THREE.WebGLRenderer({antialias:true,alpha:false,powerPreference:'low-power'});
    R.setPixelRatio(Math.min(devicePixelRatio||1,2));R.shadowMap.enabled=true;R.shadowMap.type=THREE.PCFSoftShadowMap;R.toneMapping=THREE.ACESFilmicToneMapping;R.toneMappingExposure=1.05;R.outputColorSpace=THREE.SRGBColorSpace;
    el.appendChild(R.domElement);R.domElement.setAttribute('aria-label','3D view of '+(opts.name||key)+'. Drag to turn.');R.domElement.setAttribute('role','img');
    const sc=this.scene=new THREE.Scene();const bg=new THREE.Color(getComputedStyle(el).backgroundColor||'#f2f2f5');sc.background=bg;sc.fog=new THREE.Fog(bg,5,9);
    if(!envTex){const pm=new THREE.PMREMGenerator(R);envTex=pm.fromScene(new RoomEnvironment(),.04).texture;pm.dispose()}
    sc.environment=envTex;sc.environmentIntensity=.55;
    sc.add(new THREE.HemisphereLight(0xffffff,0x444450,.9));
    const key_=new THREE.DirectionalLight(0xffffff,2.1);key_.position.set(2.2,4.2,2.6);key_.castShadow=true;key_.shadow.mapSize.set(1024,1024);key_.shadow.camera.left=-2;key_.shadow.camera.right=2;key_.shadow.camera.top=2.5;key_.shadow.camera.bottom=-1.5;key_.shadow.bias=-.0004;key_.shadow.normalBias=.02;key_.shadow.radius=4;sc.add(key_);
    const rim=new THREE.DirectionalLight(0xbfd4ff,1.1);rim.position.set(-3,2.5,-2.5);sc.add(rim);
    const floor=mesh(new THREE.CircleGeometry(2.6,64),mats().floor,false);floor.rotation.x=-Math.PI/2;floor.receiveShadow=true;sc.add(floor);
    const edge=mesh(new THREE.RingGeometry(2.6,2.66,64),new THREE.MeshStandardMaterial({color:0x111113,roughness:.7}),false);edge.rotation.x=-Math.PI/2;edge.position.y=.001;sc.add(edge);
    this.fig=new Figure();sc.add(this.fig.g);this.update=this.spec.build(sc);
    const cam=this.cam=new THREE.PerspectiveCamera(36,4/3,.05,30);cam.position.set(...this.spec.cam);
    const C=this.controls=new OrbitControls(cam,R.domElement);C.target.set(...this.spec.target);C.enableDamping=true;C.dampingFactor=.08;C.enablePan=false;C.minDistance=1.4;C.maxDistance=4.2;C.minPolarAngle=.25;C.maxPolarAngle=Math.PI/2-.04;C.rotateSpeed=.8;C.update();
    R.domElement.style.touchAction='pan-y';
    C.addEventListener('start',()=>{this.hint&&(this.hint.style.opacity=0)});
    this.home={pos:cam.position.clone(),tgt:C.target.clone()};
    this.ui();this.resize();this.ro=new ResizeObserver(()=>this.resize());this.ro.observe(el);
    this.io=new IntersectionObserver(es=>{this.visible=es[0].isIntersecting},{rootMargin:'120px'});this.io.observe(el);
    this.applyPose(0);el.classList.add('on');viewers.add(this);ensureLoop();
  }
  ui(){
    const el=this.el,ph=this.spec.phases;
    const hud=document.createElement('div');hud.className='hud';hud.innerHTML=`<span class="ph"><span class="pl">${ph[0][0]}</span><i><b></b></i></span><span class="rep">Rep 1</span>`;el.appendChild(hud);
    this.phEl=hud.querySelector('.pl');this.barEl=hud.querySelector('b');this.repEl=hud.querySelector('.rep');
    const hint=this.hint=document.createElement('span');hint.className='hint';hint.textContent='Drag to turn';el.appendChild(hint);
    const ctl=document.createElement('div');ctl.className='ctl';
    ctl.innerHTML=`<button type="button" data-a="play" aria-pressed="${!this.playing}">${this.playing?'Pause':'Play'}</button><button type="button" data-a="slow" aria-pressed="false">Slow-mo</button><button type="button" data-a="mus" aria-pressed="true">Muscles</button><button type="button" data-a="spin" aria-pressed="false">Spin</button><button type="button" data-a="reset">Reset view</button>`;
    el.appendChild(ctl);
    ctl.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;e.preventDefault();e.stopPropagation();const a=b.dataset.a;
      if(a==='play'){this.playing=!this.playing;b.textContent=this.playing?'Pause':'Play';b.setAttribute('aria-pressed',String(!this.playing))}
      if(a==='slow'){this.speed=this.speed===1?.4:1;b.setAttribute('aria-pressed',String(this.speed!==1))}
      if(a==='mus'){this.showMus=!this.showMus;b.setAttribute('aria-pressed',String(this.showMus))}
      if(a==='spin'){this.controls.autoRotate=!this.controls.autoRotate;this.controls.autoRotateSpeed=1.6;b.setAttribute('aria-pressed',String(this.controls.autoRotate))}
      if(a==='reset'){this.cam.position.copy(this.home.pos);this.controls.target.copy(this.home.tgt);this.controls.update()}
      this.dirty=true});
  }
  resize(){const w=this.el.clientWidth,h=this.el.clientHeight;if(!w||!h)return;this.renderer.setSize(w,h,false);this.cam.aspect=w/h;this.cam.updateProjectionMatrix();this.dirty=true}
  applyPose(s){const P=this.update(s);this.fig.pose(P);P.after&&P.after({HL:this.fig.HL,HR:this.fig.HR})}
  tick(t){
    if(!this.el.isConnected){this.dispose();return}
    const dt=this.last?Math.min(.05,(t-this.last)/1000):0;this.last=t;
    if(!this.visible)return;
    const ph=this.spec.phases,hold=[.35,.45],total=ph[0][1]+hold[0]+ph[1][1]+hold[1];
    if(this.playing){this.clock+=dt*this.speed;if(this.clock>=total){this.clock-=total;this.reps++;this.repEl.textContent='Rep '+(this.reps%12+1)}}
    let c=this.clock,s,idx,prog;
    if(c<ph[0][1]){idx=0;prog=c/ph[0][1];s=ease(prog)}
    else if((c-=ph[0][1])<hold[0]){idx=0;prog=1;s=1}
    else if((c-=hold[0])<ph[1][1]){idx=1;prog=c/ph[1][1];s=1-ease(prog)}
    else{idx=1;prog=1;s=0}
    this.applyPose(s);
    const conc=idx===this.spec.conc&&prog<1;const lvl=this.showMus?(conc?.55+.45*Math.sin(prog*Math.PI):.38):0;
    this.fig.setMuscles(this.pri,this.sec,lvl);
    const lab=ph[idx][0]+' · '+ph[idx][1]+' s';if(this.phEl.textContent!==lab)this.phEl.textContent=lab;
    this.barEl.style.width=(prog*100).toFixed(1)+'%';
    this.controls.update();this.renderer.render(this.scene,this.cam);
  }
  dispose(){viewers.delete(this);this.ro.disconnect();this.io.disconnect();this.controls.dispose();
    this.scene.traverse(o=>{if(o.isMesh&&o.geometry&&!Object.values(G).includes(o.geometry))o.geometry.dispose()});
    this.renderer.dispose();this.renderer.forceContextLoss?.();}
}

function supported(){try{const c=document.createElement('canvas');return !!(window.WebGLRenderingContext&&(c.getContext('webgl2')||c.getContext('webgl')))}catch(e){return false}}
const ok=supported();
export function mount(el){
  if(!ok||el.dataset.v3d==='1')return;const key=el.dataset.ex;if(!SCENES[key])return;el.dataset.v3d='1';
  if(!cssDone){const st=document.createElement('style');st.textContent=CSS;document.head.appendChild(st);cssDone=true}
  try{new Viewer(el,key,{pri:(el.dataset.pri||'').split(',').filter(Boolean),sec:(el.dataset.sec||'').split(',').filter(Boolean),name:el.dataset.name})}catch(e){console.warn('3D view failed',e);el.dataset.v3d='0'}
}
/* mount every .v3d once it scrolls near the screen */
const io=new IntersectionObserver(es=>es.forEach(e=>{if(e.isIntersecting){io.unobserve(e.target);mount(e.target)}}),{rootMargin:'200px'});
function scan(){document.querySelectorAll('.v3d[data-ex]:not([data-watch])').forEach(el=>{el.dataset.watch='1';io.observe(el)})}
new MutationObserver(scan).observe(document.body,{childList:true,subtree:true});scan();
window.B1_3D={KEYS,mount,_v:viewers};
