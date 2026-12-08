const W=960,H=540,cv=document.getElementById('c'),g=cv.getContext('2d');
const SHIP_SPEED=75;            // horizontal px/sec (one map = one screen)
const START_X=50,END_X=W-30;
const BAND_TOP=100,BAND_BOT=H-100; // ship vertical range (reduced scale)
const LEVELS=30;
const TYPES=['Sine Path','Zigzag','Stairs Up','Stairs Down','Narrowing','Moving Gates','Mine Field','Random Walk','Wave Tunnel','Mixed'];

// ---------- audio (auto-calibrating, no setup screen) ----------
let actx,analyser,buf,micOK=false,useMouse=false,mouseY=0.5;
let floorV=0.01,peakV=0.15;
async function initMic(){
  try{
    const s=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:false,noiseSuppression:false,autoGainControl:false}});
    actx=new (window.AudioContext||window.webkitAudioContext)();
    const src=actx.createMediaStreamSource(s);
    analyser=actx.createAnalyser();analyser.fftSize=1024;
    src.connect(analyser);buf=new Float32Array(analyser.fftSize);
    if(actx.state==='suspended')actx.resume();
    micOK=true;return true;
  }catch(e){return false;}
}
function rms(){
  analyser.getFloatTimeDomainData(buf);
  let s=0;for(let i=0;i<buf.length;i++)s+=buf[i]*buf[i];
  return Math.sqrt(s/buf.length);
}
// floor tracks background noise (min), peak tracks loud voice (decays slowly)
function adapt(v,dt){
  floorV=v<floorV?floorV*.7+v*.3:floorV+(v-floorV)*.01*dt;
  floorV=Math.max(0.002,floorV);
  const minPeak=floorV*5+0.03;
  peakV=v>peakV?peakV+(v-peakV)*Math.min(1,6*dt):Math.max(minPeak,peakV-(peakV-minPeak)*.06*dt);
}

// ---------- state ----------
let state='menu',msg='',level=0,ship,lives,obs,t0,flash=0,lastT=0,level01=0,shipT=0;

function rng(seed){let s=seed%2147483647;if(s<=0)s+=2147483646;return()=>{s=(s*16807)%2147483647;return(s-1)/2147483646}}
const clampC=(c,gap)=>Math.max(150,Math.min(390,c));

// 30 unique levels: 10 patterns x 3 difficulty tiers, each with its own seed
function buildLevel(n){
  const type=n%10,tier=Math.floor(n/10),r=rng(n*9973+17);
  const o=[];
  const sp=130-tier*10-(type===8?0:0);
  let gap=262-tier*42-type*2;
  const x0=210,x1=W-70;
  if(type===8){ // wave tunnel: dense thin gates
    const amp=70+tier*8,fr=.045+r()*.02,ph=r()*6;
    gap=250-tier*38;
    for(let x=x0,i=0;x<x1;x+=26,i++){
      o.push({x,w:26,center:clampC(270+Math.sin(i*fr*6+ph)*amp),gap,amp:0,ph:0,type:'gate'});
    }
    return o;
  }
  let c=270,i=0;
  const n_=Math.floor((x1-x0)/sp);
  for(let x=x0;x<x1;x+=sp,i++){
    let amp=0,gp=gap,ph=r()*6.28;
    switch(type){
      case 0:c=270+Math.sin(i*.9+n*.7)*(90+tier*25);break;
      case 1:gp=gap+30;c=(i%2?355:185)+(r()-.5)*20;break;
      case 2:c=380-i*(220/Math.max(1,n_-1))+(r()-.5)*20;break;
      case 3:c=160+i*(220/Math.max(1,n_-1))+(r()-.5)*20;break;
      case 4:c=270+(r()-.5)*80;gp=Math.max(150,gap+90-i*(100/Math.max(1,n_-1))*(1+tier*.3));break;
      case 5:c=270+(r()-.5)*60;amp=45+tier*12+r()*15;break;
      case 6:c=270;gp=300-tier*30;break;
      case 7:c+=(r()-.5)*(230+tier*40);c=clampC(c);break;
      case 9:c=270+(r()-.5)*200;if(i%2)amp=40+tier*10;break;
    }
    o.push({x,w:40,center:clampC(c),gap:Math.max(150,gp),amp,ph,type:'gate'});
    if(type===6||(type===9&&i%2===0&&i>0)){
      const my=150+r()*240;
      o.push({x:x+sp/2+20,y:my,rad:16+tier*2,type:'mine'});
      if(type===6&&tier>=1)o.push({x:x+sp/2+20,y:Math.max(110,Math.min(430,my+(r()<.5?-1:1)*(110+r()*30))),rad:15,type:'mine'});
    }
  }
  return o;
}
function startLevel(n){
  level=n;obs=buildLevel(n);
  ship={x:START_X,y:(BAND_TOP+BAND_BOT)/2,vy:0,inv:0};
  lives=3;state='play';t0=performance.now();level01=0.5;
}
function gateRects(o,time){
  const c=o.center+Math.sin(time*1.3+o.ph)*o.amp;
  return [{x:o.x,y:-10,w:o.w,h:c-o.gap/2+10},{x:o.x,y:c+o.gap/2,w:o.w,h:H-(c+o.gap/2)+10}];
}
function hitRect(r,sx,sy,rad){
  const cx=Math.max(r.x,Math.min(sx,r.x+r.w)),cy=Math.max(r.y,Math.min(sy,r.y+r.h));
  return (sx-cx)**2+(sy-cy)**2<rad*rad;
}

// ---------- input ----------
const BTN={x:W/2-110,y:330,w:220,h:64};
function act(){
  if(state==='menu')begin();
  else if(state==='win')startLevel(level<LEVELS-1?level+1:0);
  else if(state==='lose')startLevel(level);
}
addEventListener('keydown',e=>{
  if(e.code==='Enter'||e.code==='Space'){e.preventDefault();act();}
  if(e.key==='m'||e.key==='M')useMouse=!useMouse;
});
function pos(e){const r=cv.getBoundingClientRect();return{x:(e.clientX-r.left)*W/r.width,y:(e.clientY-r.top)*H/r.height}}
cv.addEventListener('mousemove',e=>{mouseY=1-pos(e).y/H});
cv.addEventListener('click',e=>{
  if(state==='menu'){const p=pos(e);if(p.x>=BTN.x&&p.x<=BTN.x+BTN.w&&p.y>=BTN.y&&p.y<=BTN.y+BTN.h)begin();}
  else act();
});
async function begin(){
  state='asking';
  const ok=await initMic();
  if(!ok){useMouse=true;msg='Mic unavailable - using mouse height (M toggles).';}
  startLevel(0);
}

// ---------- loop ----------
function volumeLevel(dt){
  let target;
  if(useMouse||!micOK)target=mouseY;
  else{
    const v=rms();adapt(v,dt);
    const lo=floorV*1.5+0.002;
    target=Math.max(0,Math.min(1,(v-lo)/Math.max(0.01,peakV*.75-lo)));
  }
  const k=target>level01?7:3.5;  // slower rise/fall
  level01+=(target-level01)*Math.min(1,k*dt);
  return level01;
}
function update(dt){
  if(state!=='play')return;
  const lv=volumeLevel(dt);
  const targetY=BAND_BOT-lv*(BAND_BOT-BAND_TOP);
  ship.vy+=((targetY-ship.y)*14-ship.vy*7.5)*dt;   // softer spring
  ship.vy=Math.max(-260,Math.min(260,ship.vy));    // speed cap
  ship.y=Math.max(BAND_TOP-20,Math.min(BAND_BOT+20,ship.y+ship.vy*dt));
  ship.x+=SHIP_SPEED*dt;
  if(ship.inv>0)ship.inv-=dt;
  const time=(performance.now()-t0)/1000,rad=12;
  if(ship.inv<=0){
    let hit=false;
    for(const o of obs){
      if(o.type==='gate'){
        if(o.x>ship.x+30||o.x+o.w<ship.x-30)continue;
        for(const r of gateRects(o,time))if(hitRect(r,ship.x,ship.y,rad)){hit=true;break}
      }else if((ship.x-o.x)**2+(ship.y-o.y)**2<(rad+o.rad)**2)hit=true;
      if(hit)break;
    }
    if(hit){lives--;ship.inv=1.5;flash=.3;if(lives<=0)state='lose';}
  }
  if(ship.x>=END_X)state='win';
}

// ---------- draw ----------
const stars=Array.from({length:90},()=>({x:Math.random()*W,y:Math.random()*H,z:Math.random()*.8+.2}));
function txt(s,x,y,size=24,col='#cfe',al='center'){g.fillStyle=col;g.font=`${size}px system-ui,sans-serif`;g.textAlign=al;g.fillText(s,x,y)}
function drawShip(x,y,inv,lv){
  g.save();g.translate(x,y);g.rotate(Math.max(-.5,Math.min(.5,ship.vy/700)));
  if(inv>0&&Math.floor(inv*12)%2)g.globalAlpha=.35;
  g.fillStyle='#ffb347';g.beginPath();g.moveTo(-14,-5);g.lineTo(-22-lv*22,0);g.lineTo(-14,5);g.fill();
  g.fillStyle='#7df';g.beginPath();g.moveTo(18,0);g.lineTo(-14,-12);g.lineTo(-8,0);g.lineTo(-14,12);g.closePath();g.fill();
  g.fillStyle='#fff';g.beginPath();g.arc(4,0,3,0,6.28);g.fill();
  g.restore();
}
function draw(){
  g.fillStyle='#05060f';g.fillRect(0,0,W,H);
  const now=performance.now()/1000;
  for(const s of stars){
    const x=((s.x-now*s.z*12)%W+W)%W;g.fillStyle=`rgba(255,255,255,${s.z})`;g.fillRect(x,s.y,s.z*2,s.z*2);
  }
  if(state==='menu'||state==='asking'){
    txt('DECIBEL DRIFT',W/2,190,64,'#7df');
    txt('Louder voice = fly higher. Quiet = sink.',W/2,250,24);
    txt('30 maps. Cross each screen without crashing.',W/2,285,20,'#9bd');
    g.fillStyle=state==='asking'?'#345':'#1b6a8a';g.fillRect(BTN.x,BTN.y,BTN.w,BTN.h);
    g.strokeStyle='#7df';g.lineWidth=3;g.strokeRect(BTN.x,BTN.y,BTN.w,BTN.h);
    txt(state==='asking'?'Allow microphone...':'START',W/2,BTN.y+42,28,'#fff');
    txt('Mic is calibrated automatically. No mic? Mouse height is used (M toggles).',W/2,450,16,'#789');
    return;
  }
  const time=(performance.now()-t0)/1000;
  // flight band hint
  g.fillStyle='rgba(120,200,255,.04)';g.fillRect(0,BAND_TOP,W,BAND_BOT-BAND_TOP);
  for(const o of obs){
    if(o.type==='gate'){
      for(const r of gateRects(o,time)){
        g.fillStyle='#1b3a66';g.fillRect(r.x,r.y,r.w,r.h);
        g.strokeStyle='#4af';g.lineWidth=2;g.strokeRect(r.x,r.y,r.w,r.h);
      }
    }else{
      g.fillStyle='#a33';g.beginPath();g.arc(o.x,o.y,o.rad,0,6.28);g.fill();
      g.strokeStyle='#f77';g.lineWidth=3;g.beginPath();g.arc(o.x,o.y,o.rad+4,0,6.28);g.stroke();
    }
  }
  g.fillStyle='#4f8';for(let y=0;y<H;y+=20){g.fillRect(END_X,y,10,10);g.fillRect(END_X+10,y+10,10,10)}
  drawShip(ship.x,ship.y,ship.inv,level01);
  // HUD
  const prog=Math.max(0,Math.min(1,(ship.x-START_X)/(END_X-START_X)));
  g.fillStyle='#234';g.fillRect(20,16,300,10);g.fillStyle='#4f8';g.fillRect(20,16,300*prog,10);
  txt(`LEVEL ${level+1}/${LEVELS} - ${TYPES[level%10]} (T${Math.floor(level/10)+1})`,20,50,18,'#9bd','left');
  txt('♥'.repeat(Math.max(0,lives)),W-20,40,28,'#f66','right');
  g.fillStyle='#234';g.fillRect(W-30,70,12,H-110);
  g.fillStyle='#7df';const mh=(H-110)*level01;g.fillRect(W-30,70+(H-110)-mh,12,mh);
  txt(useMouse||!micOK?'MOUSE':'MIC',W-24,H-24,12,'#789');
  if(flash>0){g.fillStyle=`rgba(255,60,60,${flash})`;g.fillRect(0,0,W,H);flash-=.02}
  if(msg&&time<6)txt(msg,W/2,H-20,16,'#fd7');
  if(state==='win'){
    g.fillStyle='rgba(0,0,0,.6)';g.fillRect(0,0,W,H);
    txt(level<LEVELS-1?'LEVEL CLEARED!':'ALL 30 LEVELS CLEARED!',W/2,230,52,'#4f8');
    txt(level<LEVELS-1?'Click / Enter for next level':'Click / Enter to play again',W/2,300,24,'#fd7');
  }
  if(state==='lose'){
    g.fillStyle='rgba(0,0,0,.6)';g.fillRect(0,0,W,H);
    txt('SHIP DESTROYED',W/2,230,56,'#f66');
    txt(`Reached ${Math.floor(prog*100)}%  -  Click / Enter to retry`,W/2,300,24,'#fd7');
  }
}
function frame(t){
  const dt=Math.min(.05,(t-lastT)/1000||0);lastT=t;
  update(dt);draw();requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// debug hook for automated tests
window.__dd={buildLevel,startLevel,get obs(){return obs},get ship(){return ship},get state(){return state},get lives(){return lives},setMouse(v){useMouse=true;mouseY=v},gateC(o){return o.center+Math.sin((performance.now()-t0)/1000*1.3+o.ph)*o.amp}};
