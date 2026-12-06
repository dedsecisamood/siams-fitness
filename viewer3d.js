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
      const fd=(P['footDir'+s]||P.footDir||V(fwd.x,0,fwd.z)).clone().normalize();const fu=perp(fd,P['footUp'+s]||P.footUp||UP);
      const lr=ik(Hip,A,LEN.th,LEN.sh,P['kneePole'+s]||P.kneePole||fwd);const K=lr.E,An=lr.H;
      setSeg(p['th'+s],K,Hip);setSeg(p['shortsLeg'+s],lerpV(Hip,K,.42),Hip.clone().addScaledVector(Hip.clone().sub(K).normalize(),.03));
      const tu=Hip.clone().sub(K).normalize();const tf=perp(tu,fd.clone().add(up.clone().multiplyScalar(.3)));const TB=[tu.clone().cross(tf).normalize(),tu,tf];
      setEll(p['quad'+s],lerpV(K,Hip,.38).addScaledVector(tf,.035),TB,.05,.13,.045);
      setEll(p['ham'+s],lerpV(K,Hip,.42).addScaledVector(tf,-.035),TB,.048,.12,.042);
      p['knee'+s].position.copy(K);p['knee'+s].scale.setScalar(.054);
      setSeg(p['shin'+s],An,K);const su=K.clone().sub(An).normalize();const sf=perp(su,fd);
      setEll(p['calf'+s],lerpV(An,K,.62).addScaledVector(sf,-.035),[su.clone().cross(sf).normalize(),su,sf],.042,.1,.04);
      p['ank'+s].position.copy(An);p['ank'+s].scale.setScalar(.038);
      const fs=fu.clone().cross(fd).normalize();
      const shoeC=An.clone().addScaledVector(fd,.07).addScaledVector(fu,-.035);
      setEll(p['shoe'+s],shoeC,[fs,fu,fd],1,1,1);setEll(p['sole'+s],shoeC.clone().addScaledVector(fu,-.045),[fs,fu,fd],1,1,1);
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
function cableTower(py=2.08,att=true){const m=mats(),g=new THREE.Group(),zf=.62,zb=1.0;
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
  pulley.position.set(0,py,zf-.05);g.add(pulley);const topPulley=pulley.clone();topPulley.position.set(0,2.15,.81);g.add(topPulley);
  g.userData={moving,pulleyPt:V(0,py,zf-.11)};return g}
/* world point of the tower pulley after the tower is moved/turned */
function pulleyWorld(t){t.updateMatrixWorld(true);return t.localToWorld(t.userData.pulleyPt.clone())}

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
/* ---------- more equipment ---------- */
function cyl(mat,r){const m=mesh(G.cyl,mat);m.userData.r=r;return m}
function link(m,a,b){setSeg(m,a,b);m.scale.x=m.scale.z=m.userData.r}
function roller(len,r=.055){const m=mats(),g=new THREE.Group();const c=mesh(new THREE.CylinderGeometry(r,r,len,28),m.pad);c.rotation.z=Math.PI/2;g.add(c);
  const ax=mesh(new THREE.CylinderGeometry(.012,.012,len+.08,12),m.chrome);ax.rotation.z=Math.PI/2;g.add(ax);return g}
function stackBox(N=12){const m=mats(),g=new THREE.Group(),moving=new THREE.Group(),h=.05,top=.1+N*h;
  for(const x of [-.25,.25]){const p=box(.07,top+.5,.07,m.frame,.006);p.position.set(x,(top+.5)/2,0);g.add(p)}
  const cap=box(.57,.07,.09,m.frame);cap.position.set(0,top+.5,0);g.add(cap);const base=box(.57,.06,.4,m.frame);base.position.set(0,.03,0);g.add(base);
  for(const x of [-.09,.09])g.add(tube(V(x,.06,0),V(x,top+.46,0),.01,m.chrome));
  for(let i=0;i<N;i++){const pl=box(.3,h-.006,.15,m.stack,.006);pl.position.set(0,.1+i*h,0);(i>=N-4?moving:g).add(pl)}
  moving.add(tube(V(0,top-.02,0),V(0,top+.1,0),.011,m.chrome));const tb=box(.3,.03,.15,m.steel);tb.position.set(0,top+.1,0);moving.add(tb);
  const pin=mesh(G.sph,m.accentRed);pin.scale.setScalar(.016);pin.position.set(0,.1+(N-4)*h,-.09);moving.add(pin);
  g.add(moving);g.userData={moving};return g}
function wheel(r=.06){const m=mats(),g=new THREE.Group();const w=mesh(new THREE.CylinderGeometry(r,r,.025,32),m.frame);w.rotation.z=Math.PI/2;g.add(w);const h=mesh(new THREE.CylinderGeometry(.018,.018,.03,16),m.chrome);h.rotation.z=Math.PI/2;g.add(h);return g}
function torsoPts(pelvis,neck,side){const up=neck.clone().sub(pelvis).normalize(),sd=perp(up,side),fwd=sd.clone().cross(up).normalize();
  const b=neck.clone().addScaledVector(up,-.045);return {up,side:sd,fwd,SL:b.clone().addScaledVector(sd,.185),SR:b.clone().addScaledVector(sd,-.185)}}
const deg=THREE.MathUtils.degToRad;
const mid=(a,b)=>a.clone().add(b).multiplyScalar(.5);
function ropeSet(S){const m=mats(),cable=cyl(m.cable,.004),clip=mesh(G.sph,m.chrome);clip.scale.setScalar(.022);S.add(cable,clip);
  const ropes=[0,1].map(()=>{const r=cyl(m.rope,.012),k=mesh(G.sph,m.rubber);k.scale.setScalar(.026);S.add(r,k);return {r,k}});
  return (HL,HR,pu)=>{const md=mid(HL,HR),c=md.clone().addScaledVector(pu.clone().sub(md).normalize(),.17);link(cable,c,pu);clip.position.copy(c);
    [[ropes[0],HL],[ropes[1],HR]].forEach(([o,H])=>{const e=H.clone().addScaledVector(H.clone().sub(c).normalize(),.06);link(o.r,c,e);o.k.position.copy(e)});return pu.distanceTo(c)}}
function stackFollow(moving,k=1){let base=null;return L=>{if(base===null)base=L;moving.position.y=Math.max(0,(L-base)*k)}}
function straightBar(len=.5){const m=mats(),g=new THREE.Group();const b=mesh(G.cyl,m.knurl);b.scale.set(.014,len,.014);b.rotation.z=Math.PI/2;g.add(b);
  for(const s of [-1,1]){const c=mesh(G.sph,m.rubber);c.scale.setScalar(.022);c.position.x=s*len/2;g.add(c)}const ring=mesh(new THREE.TorusGeometry(.02,.005,8,16),m.chrome);ring.position.y=.03;g.add(ring);return g}
function fixedBarbell(){const m=mats(),g=straightBar(1.25);for(const s of [-1,1]){const p=mesh(new THREE.CylinderGeometry(.115,.115,.045,40),m.rubber);p.rotation.z=Math.PI/2;p.position.x=s*.52;g.add(p);
  const c=mesh(new THREE.CylinderGeometry(.03,.03,.06,20),m.chrome);c.rotation.z=Math.PI/2;c.position.x=s*.57;g.add(c)}return g}
function seatAndBack(seatY=.47,seatZ=.08,backTilt=10,backZ=-.17){const m=mats(),g=new THREE.Group();
  const seat=box(.38,.075,.46,m.pad,.03);seat.position.set(0,seatY,seatZ);g.add(seat);
  const back=box(.36,.62,.075,m.pad,.03);back.position.set(0,seatY+.45,backZ);back.rotation.x=-deg(backTilt);g.add(back);
  const post=box(.08,seatY-.03,.08,m.frame);post.position.set(0,(seatY-.03)/2,seatZ);g.add(post);
  const bpost=box(.06,.5,.06,m.frame);bpost.position.set(0,seatY+.2,backZ-.08);bpost.rotation.x=-deg(backTilt);g.add(bpost);
  const base=box(.5,.05,.9,m.frame);base.position.set(0,.025,seatZ-.1);g.add(base);return g}
function handles(S,pts){const m=mats();pts.forEach(p=>{const h=tube(p.clone().add(V(0,0,-.08)),p.clone().add(V(0,0,.08)),.016,m.rubber);S.add(h);S.add(tube(p.clone().add(V(0,0,-.08)),V(p.x,.05,p.z-.08),.018,m.frame))})}

const SCENES2={
  'lat-pulldown':{cam:[2.5,1.85,2.3],target:[0,1.2,.15],phases:[['Pull',1],['Return',2]],conc:0,
    build(S){const m=mats();
      const seat=box(.36,.08,.38,m.pad,.03);seat.position.set(0,.44,.02);S.add(seat);const post=box(.08,.4,.08,m.frame);post.position.set(0,.2,.05);S.add(post);
      const rail=box(.09,.06,1.0,m.frame);rail.position.set(0,.03,.4);S.add(rail);
      const kp=roller(.44,.05);kp.position.set(0,.74,.27);S.add(kp);const kpp=box(.05,.36,.05,m.frame);kpp.position.set(0,.56,.36);S.add(kpp);
      const st=stackBox(12);st.position.set(0,0,.82);S.add(st);
      const col=box(.09,2.36,.09,m.frame);col.position.set(0,1.18,1.0);S.add(col);const beam=box(.09,.07,1.05,m.frame);beam.position.set(0,2.33,.5);S.add(beam);
      const w=wheel();w.position.set(0,2.25,.04);S.add(w);const w2=wheel();w2.position.set(0,2.25,.82);S.add(w2);
      const bar=new THREE.Group();const mb=mesh(G.cyl,m.knurl);mb.scale.set(.014,.86,.014);mb.rotation.z=Math.PI/2;bar.add(mb);
      for(const s of [-1,1]){bar.add(tube(V(s*.43,0,0),V(s*.6,-.09,.0),.014,m.chrome));const g=tube(V(s*.6,-.09,0),V(s*.66,-.12,0),.017,m.rubber);bar.add(g)}
      S.add(bar);const cable=cyl(m.cable,.004);S.add(cable);const pu=V(0,2.2,.04);const fol=stackFollow(st.userData.moving);
      return s=>({pelvis:V(0,.58,.02),neck:V(0,1.12,-.07),side:V(1,0,0),handL:lerpV(V(.39,1.66,.03),V(.36,1.18,.12),s),handR:lerpV(V(-.39,1.66,.03),V(-.36,1.18,.12),s),
        poleL:V(.6,-1,-.5),poleR:V(-.6,-1,-.5),ankleL:V(.2,.085,.5),ankleR:V(-.2,.085,.5),kneePole:V(0,1,1),
        after:f=>{const c=mid(f.HL,f.HR);bar.position.copy(c);link(cable,c.clone().add(V(0,.02,0)),pu);fol(pu.distanceTo(c))}})}},
  'seated-cable-row':{cam:[2.4,1.45,.7],target:[0,.75,.4],phases:[['Row',1],['Return',2]],conc:0,
    build(S){const m=mats();const pad=box(.3,.07,1.0,m.pad,.03);pad.position.set(0,.4,.05);S.add(pad);const rail=box(.1,.06,1.8,m.frame);rail.position.set(0,.03,.45);S.add(rail);
      for(const z of [-.35,.4]){const l=box(.07,.34,.07,m.frame);l.position.set(0,.2,z);S.add(l)}
      const n=V(0,.5,-.87);const plat=box(.46,.03,.34,m.steel,.01);plat.position.set(0,.29,.74);plat.quaternion.setFromUnitVectors(UP,n);S.add(plat);
      const ps=box(.07,.3,.07,m.frame);ps.position.set(0,.15,.8);S.add(ps);
      const st=stackBox(12);st.position.set(0,0,1.2);S.add(st);const w=wheel();w.position.set(0,.42,1.02);S.add(w);
      const vh=new THREE.Group();vh.add(tube(V(-.06,0,0),V(0,0,.12),.014,m.chrome),tube(V(.06,0,0),V(0,0,.12),.014,m.chrome));
      for(const s of [-1,1])vh.add(tube(V(s*.06,-.06,0),V(s*.06,.06,0),.017,m.rubber));S.add(vh);
      const cable=cyl(m.cable,.004);S.add(cable);const pu=V(0,.42,.96);const fol=stackFollow(st.userData.moving);
      return s=>({pelvis:V(0,.53,0),neck:V(0,1.075,.03),side:V(1,0,0),handL:lerpV(V(.06,.95,.6),V(.08,.85,.2),s),handR:lerpV(V(-.06,.95,.6),V(-.08,.85,.2),s),
        poleL:V(.35,-.4,-1),poleR:V(-.35,-.4,-1),palmL:V(0,1,0),palmR:V(0,1,0),ankleL:V(.13,.33,.66),ankleR:V(-.13,.33,.66),footDir:V(0,.87,.5),footUp:V(0,.5,-.87),kneePole:V(0,1,0),
        after:f=>{const c=mid(f.HL,f.HR);vh.position.copy(c);link(cable,c.clone().add(V(0,0,.12)),pu);fol(pu.distanceTo(c))}})}},
  'cs-db-row':{cam:[2.5,1.5,.9],target:[0,.7,-.1],phases:[['Row',1],['Lower',2]],conc:0,
    build(S){const b=adjBench(35);b.remove(b.children[0]);S.add(b);const dl=dumbbell(12),dr=dumbbell(12);S.add(dl,dr);
      const d=b.userData.d,n=b.userData.n;const surf=V(0,.44,.06).addScaledVector(n,.0375);
      const pel=surf.clone().addScaledVector(n,.115).addScaledVector(d,.33),nk=pel.clone().addScaledVector(d,.56);const T=torsoPts(pel,nk,V(-1,0,0));
      return s=>{const hl=lerpV(T.SL.clone().add(V(0,-.55,.04)),T.SL.clone().add(V(-.03,-.24,.27)),s),hr=lerpV(T.SR.clone().add(V(0,-.55,.04)),T.SR.clone().add(V(.03,-.24,.27)),s);
        return {pelvis:pel,neck:nk,side:V(-1,0,0),handL:hl,handR:hr,poleL:V(-.4,.6,.7),poleR:V(.4,.6,.7),palmL:V(0,0,1),palmR:V(0,0,1),
          ankleL:V(-.2,.085,.47),ankleR:V(.2,.085,.47),kneePole:V(0,-.3,-1),footDir:V(0,0,-1),
          after:f=>{holdDB(dl,f.HL,V(0,0,1));holdDB(dr,f.HR,V(0,0,1))}}}}},
  'face-pull':{cam:[2.5,1.7,-1.0],target:[0,1.35,.15],phases:[['Pull',1],['Return',2]],conc:0,
    build(S){const t=cableTower(1.62);S.add(t);const pu=t.userData.pulleyPt;const rope=ropeSet(S);const fol=stackFollow(t.userData.moving);
      return s=>({pelvis:V(0,.985,-.25),neck:V(0,1.535,-.27),side:V(1,0,0),handL:lerpV(V(.07,1.53,.31),V(.27,1.6,-.12),s),handR:lerpV(V(-.07,1.53,.31),V(-.27,1.6,-.12),s),
        poleL:V(1,.5,-.3),poleR:V(-1,.5,-.3),palmL:V(0,1,0),palmR:V(0,1,0),ankleL:V(.14,.085,-.22),ankleR:V(-.14,.085,-.26),kneePole:V(0,0,1),
        after:f=>fol(rope(f.HL,f.HR,pu))})}},
  'barbell-curl':{cam:[1.8,1.5,2.3],target:[0,1.05,0],phases:[['Curl',1],['Lower',2]],conc:0,
    build(S){const bar=fixedBarbell();S.add(bar);
      return s=>{const a=deg(8+127*ease(s));const eL=V(.2,1.18,.03),eR=V(-.2,1.18,.03),dir=V(0,-Math.cos(a),Math.sin(a));
        return {pelvis:V(0,.985,0),neck:V(0,1.535,-.01),side:V(1,0,0),elbowL:eL,elbowR:eR,handL:eL.clone().addScaledVector(dir,.3),handR:eR.clone().addScaledVector(dir,.3),
          ankleL:V(.13,.085,.02),ankleR:V(-.13,.085,.02),kneePole:V(0,0,1),after:f=>{bar.position.copy(mid(f.HL,f.HR)).addScaledVector(dir,.03)}}}}},
  'cable-lateral-raise':{cam:[1.1,1.55,2.7],target:[-.1,1.1,0],phases:[['Raise',1],['Lower',2]],conc:0,
    build(S){const m=mats();const t=cableTower(.22);t.rotation.y=-Math.PI/2;t.position.x=.02;S.add(t);const pw=pulleyWorld(t);
      const h=new THREE.Group();h.add(tube(V(-.05,0,0),V(.05,0,0),.016,m.rubber));const ring=mesh(new THREE.TorusGeometry(.06,.008,8,24,Math.PI),m.chrome);ring.rotation.z=Math.PI;h.add(ring);S.add(h);
      const cable=cyl(m.cable,.004);S.add(cable);const fol=stackFollow(t.userData.moving);
      return s=>{const th=deg(-25+110*s),SL=V(.185,1.49,0);const hl=V(SL.x+.56*Math.sin(th),SL.y-.56*Math.cos(th),.2);
        return {pelvis:V(0,.985,0),neck:V(0,1.535,0),side:V(1,0,0),handL:hl,handR:V(-.53,1.2,.28),poleL:V(.2,.5,-1),poleR:V(-.2,-1,0),palmL:V(0,-1,0),
          ankleL:V(.13,.085,.02),ankleR:V(-.13,.085,.02),kneePole:V(0,0,1),after:f=>{h.position.copy(f.HL);link(cable,f.HL,pw);fol(pw.distanceTo(f.HL))}}}}},
  'assisted-pullup':{cam:[2.8,1.9,2.2],target:[0,1.4,-.1],phases:[['Pull up',1],['Lower',2]],conc:0,
    build(S){const m=mats();for(const x of [-.45,.45]){const u=box(.08,2.35,.08,m.frame,.006);u.position.set(x,1.175,-.2);S.add(u);const f=box(.1,.06,.8,m.frame);f.position.set(x,.03,-.1);S.add(f)}
      const top=box(.98,.08,.08,m.frame);top.position.set(0,2.35,-.2);S.add(top);
      for(const x of [-.25,.25]){S.add(tube(V(x,2.33,-.2),V(x,2.08,-.12),.02,m.frame));S.add(tube(V(x,2.07,-.14),V(x,2.07,.14),.018,m.rubber))}
      for(const x of [-.32,.32]){const st=box(.2,.04,.18,m.steel);st.position.set(x,.48,-.05);S.add(st);S.add(tube(V(x>0?.45:-.45,.48,-.15),V(x,.48,-.05),.015,m.frame))}
      const pad=box(.44,.06,.32,m.pad,.025);S.add(pad);const arm=cyl(m.frame,.03);S.add(arm);
      const st=stackBox(10);st.position.set(0,0,-.75);S.add(st);
      return s=>{const py=1.0+.43*s,pel=V(0,py,-.03),nk=V(0,py+.545,0),ay=py-.49;
        return {pelvis:pel,neck:nk,side:V(1,0,0),handL:V(.25,2.07,.02),handR:V(-.25,2.07,.02),poleL:V(.4,-1,.3),poleR:V(-.4,-1,.3),palmL:V(0,0,1),palmR:V(0,0,1),
          ankleL:V(.11,ay,-.44),ankleR:V(-.11,ay,-.44),kneePole:V(0,-.2,1),footDir:V(0,-.2,-1),footUp:V(0,-1,.2),
          after:()=>{pad.position.set(0,ay-.07,-.22);link(arm,V(0,ay-.1,-.22),V(0,.6,-.62));st.userData.moving.position.y=.3*(1-s)}}}}},
  'single-arm-db-row':{cam:[2.2,1.6,1.7],target:[0,.75,.1],phases:[['Row',1],['Lower',2]],conc:0,
    build(S){const b=flatBench(1.16,-.55);b.position.x=-.15;S.add(b);const db=dumbbell(16);S.add(db);
      const pel=V(-.03,.9,.34),nk=V(-.03,.95,-.2),T=torsoPts(pel,nk,V(-1,0,0));
      return s=>({pelvis:pel,neck:nk,side:V(-1,0,0),handL:V(-.22,.47,-.2),handR:lerpV(T.SR.clone().add(V(0,-.54,.03)),T.SR.clone().add(V(.02,-.13,.3)),s),
        poleL:V(-.3,0,-1),poleR:V(.2,1,.2),palmR:V(0,0,1),ankleL:V(-.16,.5,.84),ankleR:V(.3,.085,.3),kneePoleL:V(0,-1,-.2),kneePoleR:V(0,.2,-1),
        footDirL:V(0,0,1),footUpL:V(0,-1,0),footDirR:V(.2,0,-1),after:f=>holdDB(db,f.HR,V(0,0,1))})}},
  'straight-arm-pulldown':{cam:[2.5,1.6,-.5],target:[0,1.2,.3],phases:[['Pull down',1],['Return',2]],conc:0,
    build(S){const m=mats();const t=cableTower(2.08);S.add(t);const pu=t.userData.pulleyPt;const bar=straightBar(.55);S.add(bar);const cable=cyl(m.cable,.004);S.add(cable);const fol=stackFollow(t.userData.moving);
      const pel=V(0,.96,-.2),a=deg(20),nk=pel.clone().add(V(0,.55*Math.cos(a),.55*Math.sin(a)));
      return s=>({pelvis:pel,neck:nk,side:V(1,0,0),handL:lerpV(V(.21,1.62,.48),V(.21,.92,.2),s),handR:lerpV(V(-.21,1.62,.48),V(-.21,.92,.2),s),poleL:V(.5,-1,0),poleR:V(-.5,-1,0),
        ankleL:V(.14,.085,-.18),ankleR:V(-.14,.085,-.18),kneePole:V(0,0,1),after:f=>{const c=mid(f.HL,f.HR);bar.position.copy(c);link(cable,c.clone().add(V(0,.03,0)),pu);fol(pu.distanceTo(c))}})}},
  'reverse-pec-deck':{cam:[-2.0,1.8,-1.9],target:[0,1.0,.2],phases:[['Open',1],['Return',2]],conc:0,
    build(S){const m=mats();const seat=box(.38,.075,.38,m.pad,.03);seat.position.set(0,.52,-.02);S.add(seat);const sp=box(.08,.48,.08,m.frame);sp.position.set(0,.25,0);S.add(sp);
      const cp=box(.32,.58,.075,m.pad,.03);cp.position.set(0,1.0,.27);S.add(cp);const cps=box(.07,.9,.07,m.frame);cps.position.set(0,.5,.36);S.add(cps);
      const base=box(.5,.05,1.3,m.frame);base.position.set(0,.025,.3);S.add(base);
      const st=stackBox(12);st.position.set(0,0,.82);S.add(st);const col=box(.09,1.95,.09,m.frame);col.position.set(0,.975,1.0);S.add(col);
      const beam=box(.09,.07,.62,m.frame);beam.position.set(0,1.92,.7);S.add(beam);const hub=mesh(new THREE.CylinderGeometry(.06,.06,.12,24),m.steel);hub.position.set(0,1.86,.42);S.add(hub);
      const arms=[1,-1].map(()=>{const a=cyl(m.frame,.022),g=cyl(m.rubber,.018);S.add(a,g);return {a,g}});
      const pel=V(0,.62,.0),nk=V(0,1.17,.1),T=torsoPts(pel,nk,V(1,0,0));
      return s=>{const th=deg(14+70*s);const hl=T.SL.clone().add(V(.57*Math.sin(th),-.03,.57*Math.cos(th)-.02)),hr=T.SR.clone().add(V(-.57*Math.sin(th),-.03,.57*Math.cos(th)-.02));
        return {pelvis:pel,neck:nk,side:V(1,0,0),handL:hl,handR:hr,poleL:V(1,.3,-.2),poleR:V(-1,.3,-.2),palmL:V(0,1,0),palmR:V(0,1,0),
          ankleL:V(.22,.085,.3),ankleR:V(-.22,.085,.3),kneePole:V(0,1,1),
          after:f=>{[[arms[0],f.HL],[arms[1],f.HR]].forEach(([o,H])=>{link(o.g,H.clone().add(V(0,-.09,0)),H.clone().add(V(0,.13,0)));link(o.a,V(Math.sign(H.x)*.04,1.86,.42),H.clone().add(V(0,.13,0)))});
            st.userData.moving.position.y=.22*s}}}}},
  'hammer-curl':{cam:[1.8,1.5,2.3],target:[0,1.05,0],phases:[['Curl',1],['Lower',2]],conc:0,
    build(S){const dl=dumbbell(10),dr=dumbbell(10);S.add(dl,dr);
      return s=>{const a=deg(8+122*ease(s));const eL=V(.2,1.18,.03),eR=V(-.2,1.18,.03),dir=V(0,-Math.cos(a),Math.sin(a));
        return {pelvis:V(0,.985,0),neck:V(0,1.535,-.01),side:V(1,0,0),elbowL:eL,elbowR:eR,handL:eL.clone().addScaledVector(dir,.3),handR:eR.clone().addScaledVector(dir,.3),palmL:V(0,0,1),palmR:V(0,0,1),
          ankleL:V(.13,.085,.02),ankleR:V(-.13,.085,.02),kneePole:V(0,0,1),after:f=>{const ax=V(1,0,0).cross(dir).normalize();holdDB(dl,f.HL,ax);holdDB(dr,f.HR,ax)}}}}},
  'goblet-squat':{cam:[2.2,1.55,2.8],target:[0,.85,0],phases:[['Squat',2],['Stand',1]],conc:1,
    build(S){const db=dumbbell(14);S.add(db);
      return s=>{const pel=lerpV(V(0,.985,0),V(0,.6,-.2),s),a=deg(28*s),up=V(0,Math.cos(a),Math.sin(a)),nk=pel.clone().addScaledVector(up,.55),T=torsoPts(pel,nk,V(1,0,0));
        const ch=pel.clone().addScaledVector(up,.36).addScaledVector(T.fwd,.2);
        return {pelvis:pel,neck:nk,side:V(1,0,0),handL:ch.clone().addScaledVector(T.side,.045),handR:ch.clone().addScaledVector(T.side,-.045),poleL:V(.25,-1,.3),poleR:V(-.25,-1,.3),palmL:V(0,0,1),palmR:V(0,0,-1),
          ankleL:V(.2,.085,.03),ankleR:V(-.2,.085,.03),footDirL:V(.3,0,1),footDirR:V(-.3,0,1),kneePoleL:V(.35,0,1),kneePoleR:V(-.35,0,1),
          after:f=>holdDB(db,mid(f.HL,f.HR).addScaledVector(up,-.07).addScaledVector(T.fwd,.02),up)}}}},
  'db-rdl':{cam:[2.8,1.5,1.4],target:[0,.85,0],phases:[['Hinge',2],['Stand',1]],conc:1,
    build(S){const dl=dumbbell(14),dr=dumbbell(14);S.add(dl,dr);
      return s=>{const pel=lerpV(V(0,.985,0),V(0,.92,-.2),s),a=deg(4+68*s),up=V(0,Math.cos(a),Math.sin(a)),nk=pel.clone().addScaledVector(up,.55),T=torsoPts(pel,nk,V(1,0,0));
        return {pelvis:pel,neck:nk,side:V(1,0,0),handL:T.SL.clone().add(V(-.02,-.56,0)),handR:T.SR.clone().add(V(.02,-.56,0)),poleL:V(0,0,-1),poleR:V(0,0,-1),
          ankleL:V(.12,.085,.02),ankleR:V(-.12,.085,.02),kneePole:V(0,0,1),after:f=>{holdDB(dl,f.HL,V(1,0,0));holdDB(dr,f.HR,V(1,0,0))}}}}},
  'leg-press':{cam:[2.3,2.1,2.1],target:[0,.65,.4],phases:[['Lower',2],['Press',1]],conc:1,
    build(S){const m=mats();const base=box(.7,.06,2.0,m.frame);base.position.set(0,.03,.45);S.add(base);
      const pel=V(0,.42,0),a=deg(50),up=V(0,Math.cos(a),-Math.sin(a)),nk=pel.clone().addScaledVector(up,.55),T=torsoPts(pel,nk,V(1,0,0));
      const back=box(.34,.075,.72,m.pad,.03);back.position.copy(pel.clone().addScaledVector(up,.3).addScaledVector(T.fwd,-.155));back.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(T.side,T.fwd,up));S.add(back);
      const seat=box(.36,.075,.36,m.pad,.03);seat.position.set(0,.27,.06);seat.rotation.x=-.25;S.add(seat);const sp=box(.1,.24,.1,m.frame);sp.position.set(0,.13,.0);S.add(sp);
      const bs=box(.08,.55,.08,m.frame);bs.position.set(0,.3,-.35);S.add(bs);
      const r=V(0,Math.sin(deg(45)),Math.cos(deg(45)));for(const x of [-.34,.34])S.add(tube(V(x,.22,.2),V(x,.22,.2).addScaledVector(r,1.65),.03,m.chrome));
      for(const x of [-.34,.34]){const p=box(.07,1.4,.07,m.frame);p.position.set(x,.7,1.42);S.add(p)}
      const sled=new THREE.Group();const plat=box(.6,.04,.42,m.steel,.01);sled.add(plat);
      for(const x of [-.34,.34]){const blk=box(.09,.12,.2,m.frame);blk.position.set(x,-.07,0);sled.add(blk)}
      for(const x of [-.47,.47]){const horn=mesh(G.cyl,m.chrome);horn.scale.set(.025,.2,.025);horn.rotation.z=Math.PI/2;horn.position.set(x*1.04,-.1,0);sled.add(horn);
        const pl=mesh(new THREE.CylinderGeometry(.16,.16,.045,40),m.plateBlue);pl.rotation.z=Math.PI/2;pl.position.set(x,-.1,0);sled.add(pl)}
      S.add(sled);handles(S,[V(.28,.42,.02),V(-.28,.42,.02)]);
      return s=>{const t=.83-.4*s,q=V(0,.42,.0).addScaledVector(r,t);
        return {pelvis:pel,neck:nk,side:V(1,0,0),handL:V(.28,.42,.02),handR:V(-.28,.42,.02),poleL:V(1,-.3,0),poleR:V(-1,-.3,0),palmL:V(0,0,1),palmR:V(0,0,1),
          ankleL:q.clone().add(V(.15,0,0)),ankleR:q.clone().add(V(-.15,0,0)),footDir:V(0,.707,-.707),footUp:r.clone().negate(),kneePole:V(0,1,-.5),
          after:()=>{sled.position.copy(q).addScaledVector(r,.105);sled.quaternion.setFromUnitVectors(UP,r.clone().negate())}}}}},
  'seated-leg-curl':{cam:[2.3,1.25,1.1],target:[0,.6,.3],phases:[['Curl',1],['Return',2]],conc:0,
    build(S){const m=mats();S.add(seatAndBack(.47,.08,15,-.2));const tp=roller(.44,.055);tp.position.set(0,.72,.3);S.add(tp);const tpp=box(.05,.3,.05,m.frame);tpp.position.set(.27,.72,.3);S.add(tpp);
      const lr=roller(.4,.05);S.add(lr);const arms=[1,-1].map(x=>{const a=cyl(m.frame,.022);S.add(a);return a});
      const hub=mesh(new THREE.CylinderGeometry(.05,.05,.07,20),m.steel);hub.rotation.z=Math.PI/2;hub.position.set(.3,.56,.42);S.add(hub);const st=stackBox(10);st.position.set(-.75,0,-.1);S.add(st);
      handles(S,[V(.27,.62,.12),V(-.27,.62,.12)]);
      return s=>{const a=deg(5+95*s),dir=V(0,-Math.sin(a),Math.cos(a)),back=V(0,-Math.cos(a),-Math.sin(a));const KL=V(.1,.56,.42),KR=V(-.1,.56,.42);
        const aL=KL.clone().addScaledVector(dir,.45),aR=KR.clone().addScaledVector(dir,.45);
        return {pelvis:V(0,.58,-.05),neck:V(0,1.1,-.19),side:V(1,0,0),handL:V(.27,.62,.12),handR:V(-.27,.62,.12),poleL:V(1,-.3,0),poleR:V(-1,-.3,0),palmL:V(0,0,1),palmR:V(0,0,1),
          ankleL:aL,ankleR:aR,kneePole:V(0,1,0),footDir:V(0,Math.cos(a),Math.sin(a)),footUp:V(0,Math.sin(a),-Math.cos(a)),
          after:()=>{const rc=mid(aL,aR).addScaledVector(back,.075);lr.position.copy(rc);arms.forEach((o,i)=>link(o,V(i?-.3:.3,.56,.42),V(i?-.24:.24,rc.y,rc.z)));st.userData.moving.position.y=.25*s}}}}},
  'standing-calf':{cam:[2.2,1.6,2.6],target:[0,1.05,0],phases:[['Rise',1],['Lower',2]],conc:0,
    build(S){const m=mats();const blk=box(.7,.12,.26,m.rubber,.02);blk.position.set(0,.06,.24);S.add(blk);const base=box(.8,.05,.9,m.frame);base.position.set(0,.025,0);S.add(base);
      const col=box(.1,2.0,.1,m.frame);col.position.set(0,1.0,-.42);S.add(col);const st=stackBox(10);st.position.set(0,0,-.7);S.add(st);
      const yoke=new THREE.Group();for(const x of [-.17,.17]){const pd=box(.13,.07,.2,m.pad,.03);pd.position.set(x,0,0);yoke.add(pd)}const yb=box(.6,.04,.05,m.frame);yb.position.set(0,.05,-.08);yoke.add(yb);
      for(const x of [-.3,.3])yoke.add(tube(V(x,.05,-.08),V(x,.05,.15),.016,m.rubber));S.add(yoke);const lev=cyl(m.frame,.03);S.add(lev);
      return s=>{const p=deg(18-48*s),fd=V(0,Math.sin(p),Math.cos(p)),fu=V(0,Math.cos(p),-Math.sin(p));const ball=V(0,.135,.2);
        const an=ball.clone().addScaledVector(fd,-.15).addScaledVector(fu,.065);const pel=V(0,an.y+.93,an.z+.02),nk=pel.clone().add(V(0,.545,-.01)),T=torsoPts(pel,nk,V(1,0,0));
        return {pelvis:pel,neck:nk,side:V(1,0,0),handL:T.SL.clone().add(V(.12,.07,.17)),handR:T.SR.clone().add(V(-.12,.07,.17)),poleL:V(.5,-1,0),poleR:V(-.5,-1,0),palmL:V(0,0,1),palmR:V(0,0,1),
          ankleL:an.clone().add(V(.12,0,0)),ankleR:an.clone().add(V(-.12,0,0)),footDir:fd,footUp:fu,kneePole:V(0,0,1),
          after:()=>{const y=T.SL.y+.08;yoke.position.set(0,y,T.SL.z);link(lev,V(0,y+.05,T.SL.z-.08),V(0,1.75,-.42));st.userData.moving.position.y=.15*s}}}}},
  'plank':{cam:[2.2,1.15,1.6],target:[0,.3,.45],phases:[['Brace',1.5],['Hold',2.5]],conc:0,
    build(S){const mat=box(.7,.012,2.0,new THREE.MeshStandardMaterial({color:0x2d6a86,roughness:.85}),.005);mat.position.set(0,.006,.45);S.add(mat);
      return s=>{const py=.36+.012*ease(s);return {pelvis:V(0,py,.33),neck:V(0,.38,-.21),side:V(-1,0,0),elbowL:V(-.17,.055,-.2),elbowR:V(.17,.055,-.2),handL:V(-.09,.045,-.48),handR:V(.09,.045,-.48),
        palmL:V(0,1,0),palmR:V(0,1,0),ankleL:V(-.11,.12,1.2),ankleR:V(.11,.12,1.2),kneePole:V(0,-1,0),footDir:V(0,-.8,.6),footUp:V(0,-.6,-.8)}}}},
  'walking-lunge':{cam:[2.8,1.5,1.0],target:[0,.85,0],phases:[['Step down',2],['Drive up',1]],conc:1,
    build(S){const dl=dumbbell(8),dr=dumbbell(8);S.add(dl,dr);
      return s=>{const pel=lerpV(V(0,.92,-.05),V(0,.56,-.05),s),nk=pel.clone().add(V(0,.55,.0)),T=torsoPts(pel,nk,V(1,0,0));
        return {pelvis:pel,neck:nk,side:V(1,0,0),handL:T.SL.clone().add(V(.03,-.56,0)),handR:T.SR.clone().add(V(-.03,-.56,0)),poleL:V(0,0,-1),poleR:V(0,0,-1),palmL:V(0,0,1),palmR:V(0,0,1),
          ankleL:V(.11,.085,.4),ankleR:V(-.11,.16,-.52),kneePoleL:V(0,0,1),kneePoleR:V(0,-.3,1),footDirR:V(0,-.45,.9),footUpR:V(0,.9,.45),
          after:f=>{holdDB(dl,f.HL,V(0,0,1));holdDB(dr,f.HR,V(0,0,1))}}}}},
  'leg-extension':{cam:[2.3,1.3,1.2],target:[0,.6,.3],phases:[['Extend',1],['Lower',2]],conc:0,
    build(S){const m=mats();S.add(seatAndBack(.47,.12,10,-.17));const lr=roller(.4,.05);S.add(lr);const arms=[1,-1].map(()=>{const a=cyl(m.frame,.022);S.add(a);return a});
      const hub=mesh(new THREE.CylinderGeometry(.05,.05,.07,20),m.steel);hub.rotation.z=Math.PI/2;hub.position.set(.3,.55,.42);S.add(hub);const st=stackBox(10);st.position.set(-.75,0,-.1);S.add(st);
      handles(S,[V(.27,.62,.12),V(-.27,.62,.12)]);
      return s=>{const a=deg(8+80*s),dir=V(0,-Math.cos(a),Math.sin(a)),fd=V(0,Math.sin(a),Math.cos(a));const KL=V(.1,.55,.42),KR=V(-.1,.55,.42);
        const aL=KL.clone().addScaledVector(dir,.45),aR=KR.clone().addScaledVector(dir,.45);
        return {pelvis:V(0,.58,.02),neck:V(0,1.12,-.08),side:V(1,0,0),handL:V(.27,.62,.12),handR:V(-.27,.62,.12),poleL:V(1,-.3,0),poleR:V(-1,-.3,0),palmL:V(0,0,1),palmR:V(0,0,1),
          ankleL:aL,ankleR:aR,kneePole:V(0,1,0),footDir:fd,footUp:dir.clone().negate(),
          after:()=>{const rc=mid(aL,aR).addScaledVector(fd,.075).addScaledVector(dir,-.03);lr.position.copy(rc);arms.forEach((o,i)=>link(o,V(i?-.3:.3,.55,.42),V(i?-.24:.24,rc.y,rc.z)));st.userData.moving.position.y=.25*s}}}}},
  'lying-leg-curl':{cam:[2.3,1.4,.9],target:[0,.6,.15],phases:[['Curl',1],['Lower',2]],conc:0,
    build(S){const m=mats();const pad=box(.34,.08,1.15,m.pad,.03);pad.position.set(0,.55,-.12);pad.rotation.x=.05;S.add(pad);const bp=box(.1,.5,.1,m.frame);bp.position.set(0,.27,-.1);S.add(bp);
      const base=box(.5,.05,1.8,m.frame);base.position.set(0,.025,0);S.add(base);handles(S,[V(.22,.5,-.66),V(-.22,.5,-.66)]);
      const lr=roller(.4,.05);S.add(lr);const arms=[1,-1].map(()=>{const a=cyl(m.frame,.022);S.add(a);return a});
      const hub=mesh(new THREE.CylinderGeometry(.05,.05,.07,20),m.steel);hub.rotation.z=Math.PI/2;hub.position.set(.3,.6,.62);S.add(hub);const hp=box(.06,.58,.06,m.frame);hp.position.set(.3,.3,.62);S.add(hp);
      const st=stackBox(10);st.position.set(0,0,-1.05);S.add(st);
      return s=>{const a=deg(5+110*s),dir=V(0,Math.sin(a),Math.cos(a)),n=V(0,Math.cos(a),-Math.sin(a));const KL=V(-.1,.6,.62),KR=V(.1,.6,.62);
        const aL=KL.clone().addScaledVector(dir,.45),aR=KR.clone().addScaledVector(dir,.45);
        return {pelvis:V(0,.66,.18),neck:V(0,.65,-.37),side:V(-1,0,0),handL:V(-.22,.5,-.66),handR:V(.22,.5,-.66),poleL:V(-.3,-1,0),poleR:V(.3,-1,0),palmL:V(0,0,1),palmR:V(0,0,1),
          ankleL:aL,ankleR:aR,kneePole:V(0,-1,0),footDir:dir,footUp:n.clone().negate(),
          after:()=>{const rc=mid(aL,aR).addScaledVector(n,.075);lr.position.copy(rc);arms.forEach((o,i)=>link(o,V(i?-.3:.3,.6,.62),V(i?-.24:.24,rc.y,rc.z)));st.userData.moving.position.y=.25*s}}}}},
  'hanging-knee-raise':{cam:[2.6,1.8,2.3],target:[0,1.15,.1],phases:[['Raise',1],['Lower',2]],conc:0,
    build(S){const m=mats();for(const x of [-.33,.33]){const u=box(.08,2.0,.08,m.frame,.006);u.position.set(x,1.0,-.12);S.add(u);const f=box(.1,.06,.8,m.frame);f.position.set(x,.03,.05);S.add(f);
        const ap=box(.1,.07,.4,m.pad,.03);ap.position.set(x*.76,1.3,.14);S.add(ap);S.add(tube(V(x*.76,1.36,.33),V(x*.76,1.42,.4),.02,m.rubber));const st=box(.16,.03,.14,m.steel);st.position.set(x*.76,.45,-.02);S.add(st)}
      const bp=box(.4,.7,.07,m.pad,.03);bp.position.set(0,1.22,-.1);S.add(bp);const top=box(.74,.07,.08,m.frame);top.position.set(0,2.0,-.12);S.add(top);
      return s=>{const e=ease(s);
        return {pelvis:V(0,1.145,.05),neck:V(0,1.69,.04),side:V(1,0,0),elbowL:V(.25,1.345,.0),elbowR:V(-.25,1.345,.0),handL:V(.25,1.39,.29),handR:V(-.25,1.39,.29),palmL:V(0,1,0),palmR:V(0,1,0),
          ankleL:lerpV(V(.1,.22,.07),V(.1,.72,.52),e),ankleR:lerpV(V(-.1,.22,.07),V(-.1,.72,.52),e),kneePole:V(0,0,1)}}}}
};
Object.assign(SCENES,SCENES2);

/* ---------- your own avatar: a rigged .glb (Mixamo / MetaPerson / Avaturn / Ready Player Me bone names) driven by the same correct-form poses ---------- */
const BONES=['Hips','Spine','Spine1','Spine2','Neck','Head','LeftShoulder','LeftArm','LeftForeArm','LeftHand','RightShoulder','RightArm','RightForeArm','RightHand','LeftUpLeg','LeftLeg','LeftFoot','LeftToeBase','RightUpLeg','RightLeg','RightFoot','RightToeBase'];
const alias=n=>String(n||'').replace(/^mixamorig[:_]?/i,'').replace(/^Armature[|_]/,'');
function basisQ(a,b){const x=a.clone().normalize(),y=perp(x,b),z=x.clone().cross(y);return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x,y,z))}
class SkinFigure{
  constructor(src){
    this.g=new THREE.Group();this.root=src;this.g.add(src);this.b={};
    src.traverse(o=>{if(o.isBone||o.type==='Bone'||o.isObject3D){const k=alias(o.name);if(BONES.includes(k)&&!this.b[k])this.b[k]=o}
      if(o.isMesh){o.castShadow=true;o.receiveShadow=true;o.frustumCulled=false;if(/headwear|hat|glasses/i.test(o.name))o.visible=false}});
    const miss=['Hips','Spine','Neck','Head','LeftArm','LeftForeArm','LeftHand','RightArm','RightForeArm','RightHand','LeftUpLeg','LeftLeg','LeftFoot','RightUpLeg','RightLeg','RightFoot'].filter(k=>!this.b[k]);
    if(miss.length)throw new Error('Avatar is missing bones: '+miss.join(', '));
    this.g.updateMatrixWorld(true);
    const wp=k=>this.b[k].getWorldPosition(new THREE.Vector3());
    /* face +z, stand on the floor, 1.84 m tall */
    const toe=(this.b.LeftToeBase?wp('LeftToeBase'):wp('LeftFoot').add(V(0,0,.1))).sub(wp('LeftFoot'));
    if(toe.z<0)src.rotation.y+=Math.PI;
    this.g.updateMatrixWorld(true);
    if(wp('LeftArm').x<wp('RightArm').x)src.scale.x*=-1;
    this.g.updateMatrixWorld(true);
    const box=new THREE.Box3().setFromObject(src);const h=box.max.y-box.min.y||1.8;const sc=1.84/h;this.g.scale.setScalar(sc);this.g.position.y=-box.min.y*sc;this.g.updateMatrixWorld(true);
    this.restQ={};this.restLQ={};for(const k in this.b){this.restQ[k]=this.b[k].getWorldQuaternion(new THREE.Quaternion());this.restLQ[k]=this.b[k].quaternion.clone()}
    const d=(a,c)=>wp(c).sub(wp(a));
    this.len={ua:d('LeftArm','LeftForeArm').length(),fa:d('LeftForeArm','LeftHand').length(),th:d('LeftUpLeg','LeftLeg').length(),sh:d('LeftLeg','LeftFoot').length()};
    this.restDir={};for(const s of ['Left','Right']){this.restDir[s+'Arm']=d(s+'Arm',s+'ForeArm').normalize();this.restDir[s+'ForeArm']=d(s+'ForeArm',s+'Hand').normalize();
      this.restDir[s+'UpLeg']=d(s+'UpLeg',s+'Leg').normalize();this.restDir[s+'Leg']=d(s+'Leg',s+'Foot').normalize();
      this.restDir[s+'Foot']=this.b[s+'ToeBase']?d(s+'Foot',s+'ToeBase').normalize():V(0,-.3,1).normalize()}
    this.hipsOff=wp('Hips').y-((wp('LeftUpLeg').y+wp('RightUpLeg').y)/2);
    /* curl the fingers into a grip */
    src.traverse(o=>{const k=alias(o.name);const m=k.match(/^(Left|Right)Hand(Index|Middle|Ring|Pinky|Thumb)([123])$/);if(!m)return;
      const sideSign=m[1]==='Left'?1:-1;const amt=m[2]==='Thumb'?.35:1.15;
      const qw=o.getWorldQuaternion(new THREE.Quaternion());const axisW=V(0,0,1).multiplyScalar(sideSign).applyQuaternion(new THREE.Quaternion());
      const local=axisW.clone().applyQuaternion(qw.clone().invert());o.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(local.normalize(),-amt))});
    this.restLQ.__fingers=true;
  }
  setMuscles(){}
  setW(k,q){const b=this.b[k];if(!b)return;const pq=b.parent.getWorldQuaternion(new THREE.Quaternion());b.quaternion.copy(pq.invert().multiply(q));b.updateMatrixWorld(true)}
  pose(P){
    const up=P.neck.clone().sub(P.pelvis).normalize(),side=perp(up,P.side),fwd=side.clone().cross(up).normalize();this.frame={up,side,fwd};
    const F=new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(side,up,fwd));
    const hips=this.b.Hips;const tgt=P.pelvis.clone().addScaledVector(up,-.03+this.hipsOff);hips.parent.updateMatrixWorld(true);hips.position.copy(hips.parent.worldToLocal(tgt));
    for(const k of ['Hips','Spine','Spine1','Spine2','Neck','Head'])if(this.b[k])this.setW(k,F.clone().multiply(this.restQ[k]));
    for(const k of ['LeftShoulder','RightShoulder'])if(this.b[k]){this.b[k].quaternion.copy(this.restLQ[k]);this.b[k].updateMatrixWorld(true)}
    const wp=k=>this.b[k].getWorldPosition(new THREE.Vector3());const L=this.len;
    for(const [s,sg] of [['Left',1],['Right',-1]]){const T=s==='Left'?'L':'R';
      /* arm */
      const S=wp(s+'Arm'),grip=P['hand'+T];let E,W;
      if(P['elbow'+T]){E=P['elbow'+T];W=E.clone().addScaledVector(grip.clone().sub(E).normalize(),L.fa)}
      else{const r=ik(S,grip,L.ua,L.fa+.075,P['pole'+T]||V(0,-1,0));E=r.E;W=E.clone().addScaledVector(r.H.clone().sub(E).normalize(),L.fa)}
      const d1=E.clone().sub(S).normalize(),d2=W.clone().sub(E).normalize();
      let s1=perp(d1,d2);if(Math.abs(d1.dot(d2))>.995)s1=perp(d1,P['pole'+T]?P['pole'+T].clone().negate():fwd);
      const ra=this.restDir[s+'Arm'];const qa=basisQ(d1,s1).multiply(basisQ(ra,V(0,0,1)).invert()).multiply(this.restQ[s+'Arm']);this.setW(s+'Arm',qa);
      const hinge=d1.clone().cross(s1).normalize(),s2=hinge.clone().cross(d2).normalize();
      const rf=this.restDir[s+'ForeArm'];const qf=basisQ(d2,s2).multiply(basisQ(rf,V(0,0,1)).invert()).multiply(this.restQ[s+'ForeArm']);this.setW(s+'ForeArm',qf);
      this.b[s+'Hand'].quaternion.copy(this.restLQ[s+'Hand']);this.b[s+'Hand'].updateMatrixWorld(true);
      this['S'+T]=S;this['E'+T]=E;this['H'+T]=W.clone().addScaledVector(d2,.075);
      /* leg */
      const Hp=wp(s+'UpLeg'),A=P['ankle'+T];const lr=ik(Hp,A,L.th,L.sh,P['kneePole'+T]||P.kneePole||fwd);const K=lr.E,An=lr.H;
      const t1=K.clone().sub(Hp).normalize(),t2=An.clone().sub(K).normalize();let k1=perp(t1,t2);if(Math.abs(t1.dot(t2))>.995)k1=perp(t1,(P['kneePole'+T]||P.kneePole||fwd).clone().negate());
      const qt=basisQ(t1,k1).multiply(basisQ(this.restDir[s+'UpLeg'],V(0,0,-1)).invert()).multiply(this.restQ[s+'UpLeg']);this.setW(s+'UpLeg',qt);
      const kh=t1.clone().cross(k1).normalize(),k2=kh.clone().cross(t2).normalize();
      const qs=basisQ(t2,k2).multiply(basisQ(this.restDir[s+'Leg'],V(0,0,-1)).invert()).multiply(this.restQ[s+'Leg']);this.setW(s+'Leg',qs);
      const fd=(P['footDir'+T]||P.footDir||V(fwd.x,0,fwd.z)).clone().normalize(),fu=P['footUp'+T]||P.footUp||UP;
      const qft=basisQ(fd,fu).multiply(basisQ(this.restDir[s+'Foot'],UP).invert()).multiply(this.restQ[s+'Foot']);this.setW(s+'Foot',qft);
      if(this.b[s+'ToeBase']){this.b[s+'ToeBase'].quaternion.copy(this.restLQ[s+'ToeBase']);this.b[s+'ToeBase'].updateMatrixWorld(true)}
    }
  }
}
/* the avatar file: your own (saved in this browser) or none */
let avatarP=null;
function idbGet(){return new Promise(res=>{try{const r=indexedDB.open('b1-avatar',1);r.onupgradeneeded=()=>r.result.createObjectStore('f');r.onsuccess=()=>{const tx=r.result.transaction('f','readonly').objectStore('f').get('glb');tx.onsuccess=()=>res(tx.result||null);tx.onerror=()=>res(null)};r.onerror=()=>res(null)}catch(e){res(null)}})}
async function loadAvatar(){
  if(avatarP)return avatarP;
  avatarP=(async()=>{const blob=window.B1_AVATAR_URL?await (await fetch(window.B1_AVATAR_URL)).blob():await idbGet();if(!blob)return null;
    const {GLTFLoader}=await import('three/addons/loaders/GLTFLoader.js');const gl=await new GLTFLoader().parseAsync(await blob.arrayBuffer(),'');return gl})().catch(e=>{console.warn('avatar failed',e);return null});
  return avatarP}
async function makeAvatarFigure(){const gl=await loadAvatar();if(!gl)return null;const {clone}=await import('three/addons/utils/SkeletonUtils.js');return new SkinFigure(clone(gl.scene))}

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
    this.fig=opts.avatar||new Figure();this.avatar=!!opts.avatar;sc.add(this.fig.g);this.update=this.spec.build(sc);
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
    ctl.innerHTML=`<button type="button" data-a="play" aria-pressed="${!this.playing}">${this.playing?'Pause':'Play'}</button><button type="button" data-a="slow" aria-pressed="false">Slow-mo</button>${this.avatar?'':'<button type="button" data-a="mus" aria-pressed="true">Muscles</button>'}<button type="button" data-a="spin" aria-pressed="false">Spin</button><button type="button" data-a="reset">Reset view</button>`;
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
  applyPose(s){const P=this.update(s);this.fig.pose(P);const f=this.fig;P.after&&P.after({HL:f.HL,HR:f.HR,EL:f.EL,ER:f.ER,fig:f})}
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
export async function mount(el){
  if(!ok||el.dataset.v3d==='1')return;const key=el.dataset.ex;if(!SCENES[key])return;el.dataset.v3d='1';let avatar=null;try{avatar=await makeAvatarFigure()}catch(e){console.warn('avatar',e)}
  if(!cssDone){const st=document.createElement('style');st.textContent=CSS;document.head.appendChild(st);cssDone=true}
  try{new Viewer(el,key,{pri:(el.dataset.pri||'').split(',').filter(Boolean),sec:(el.dataset.sec||'').split(',').filter(Boolean),name:el.dataset.name,avatar})}catch(e){console.warn('3D view failed',e);el.dataset.v3d='0'}
}
/* mount every .v3d once it scrolls near the screen */
const io=new IntersectionObserver(es=>es.forEach(e=>{if(e.isIntersecting){io.unobserve(e.target);mount(e.target)}}),{rootMargin:'200px'});
function scan(){document.querySelectorAll('.v3d[data-ex]:not([data-watch])').forEach(el=>{el.dataset.watch='1';io.observe(el)})}
new MutationObserver(scan).observe(document.body,{childList:true,subtree:true});scan();
window.B1_3D={KEYS,mount,_v:viewers,resetAvatar:()=>{avatarP=null}};
