const W=960,H=540,cv=document.getElementById('c'),g=cv.getContext('2d');
// crisp rendering: backing store matches the displayed size in device pixels
function fitCanvas(){
  const r=cv.getBoundingClientRect(),k=Math.max(1,Math.min(3,window.devicePixelRatio||1));
  const w=Math.round(r.width*k),h=Math.round(r.height*k);
  if(cv.width!==w||cv.height!==h){cv.width=w;cv.height=h;}
  g.setTransform(cv.width/W,0,0,cv.height/H,0,0);
}
addEventListener('resize',fitCanvas);
const SHIP_SPEED=75;            // horizontal px/sec (one map = one screen)
const START_X=50,END_X=W-30;
const BAND_TOP=100,BAND_BOT=H-100;
const LEVELS=30;
const TYPES=['Sine Path','Zigzag','Stairs Up','Stairs Down','Narrowing','Moving Gates','Mine Field','Random Walk','Wave Tunnel','Mixed'];
const THEMES=[
  {name:'Blue',  fill:'#16315a',edge:'#4a9fe0'},
  {name:'Green', fill:'#124437',edge:'#3fbf95'},
  {name:'Red',   fill:'#4a1e22',edge:'#d9604f'}
];
const store={get(k,d){try{const v=localStorage.getItem(k);return v===null?d:+v}catch(e){return d}},set(k,v){try{localStorage.setItem(k,v)}catch(e){}}};

// ---------- audio ----------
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
function adapt(v,dt){
  floorV=v<floorV?floorV*.7+v*.3:floorV+(v-floorV)*.01*dt;
  floorV=Math.max(0.002,floorV);
  const minPeak=floorV*5+0.03;
  peakV=v>peakV?peakV+(v-peakV)*Math.min(1,6*dt):Math.max(minPeak,peakV-(peakV-minPeak)*.06*dt);
}
// SFX only at death/win (ship is not mic-controlled then, so no feedback)
function tone(f,t,d,type='sine',vol=.12){
  if(!actx)return;const o=actx.createOscillator(),gn=actx.createGain(),n=actx.currentTime+t;
  o.type=type;o.frequency.value=f;gn.gain.setValueAtTime(vol,n);gn.gain.exponentialRampToValueAtTime(.001,n+d);
  o.connect(gn).connect(actx.destination);o.start(n);o.stop(n+d);
}
function sfx(kind){
  if(!actx)return;
  if(kind==='win')[523,659,784,1047].forEach((f,i)=>tone(f,i*.1,.35,'triangle'));
  if(kind==='boom'){
    const len=actx.sampleRate*.6,b=actx.createBuffer(1,len,actx.sampleRate),d=b.getChannelData(0);
    for(let i=0;i<len;i++)d[i]=(Math.random()*2-1)*Math.pow(1-i/len,2.5);
    const s=actx.createBufferSource(),f=actx.createBiquadFilter(),gn=actx.createGain();
    f.type='lowpass';f.frequency.value=900;gn.gain.value=.5;s.buffer=b;s.connect(f).connect(gn).connect(actx.destination);s.start();
  }
}

// ---------- state ----------
let state='menu',msg='',level=0,ship,obs,t0,lastT=0,level01=0,theme=THEMES[0];
let unlocked=Math.min(LEVELS-1,store.get('dd_unlocked',0)),selected=unlocked;
let particles=[],shake=0,introT=0,stateT=0;

function rng(seed){let s=seed%2147483647;if(s<=0)s+=2147483646;return()=>{s=(s*16807)%2147483647;return(s-1)/2147483646}}
const clampC=c=>Math.max(150,Math.min(390,c));

function buildLevel(n){
  const type=n%10,tier=Math.floor(n/10),r=rng(n*9973+17);
  const o=[];
  const sp=130-tier*10;
  let gap=262-tier*42-type*2;
  const x0=210,x1=W-70;
  if(type===8){
    const amp=70+tier*8,fr=.045+r()*.02,ph=r()*6;
    gap=250-tier*38;
    for(let x=x0,i=0;x<x1;x+=26,i++)
      o.push({x,w:26,center:clampC(270+Math.sin(i*fr*6+ph)*amp),gap,amp:0,ph:0,type:'gate'});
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
      case 7:c+=(r()-.5)*(170+tier*25);c=clampC(c);break;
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
  level=n;obs=buildLevel(n);theme=THEMES[Math.floor(n/10)];
  ship={x:START_X,y:(BAND_TOP+BAND_BOT)/2,vy:0};
  particles=[];shake=0;introT=0;
  state='play';t0=performance.now();level01=0.5;
  buildBackground();
}
function gateRects(o,time){
  const c=o.center+Math.sin(time*1.3+o.ph)*o.amp;
  return [{x:o.x,y:-10,w:o.w,h:c-o.gap/2+10,top:true},{x:o.x,y:c+o.gap/2,w:o.w,h:H-(c+o.gap/2)+10,top:false}];
}
function hitRect(r,sx,sy,rad){
  const cx=Math.max(r.x,Math.min(sx,r.x+r.w)),cy=Math.max(r.y,Math.min(sy,r.y+r.h));
  return (sx-cx)**2+(sy-cy)**2<rad*rad;
}

// ---------- background (flat) ----------
const bg=document.createElement('canvas');bg.width=W;bg.height=H;
function buildBackground(){const b=bg.getContext('2d');b.fillStyle='#070912';b.fillRect(0,0,W,H);}
buildBackground();
const stars=Array.from({length:50},()=>({x:Math.random()*W,y:Math.random()*H,z:Math.random()*.9+.1,tw:Math.random()*6}));

// ---------- particles ----------
function burst(x,y,n,col,speed=200,life=.9){
  for(let i=0;i<n;i++){
    const a=Math.random()*6.28,s=Math.random()*speed;
    particles.push({x,y,vx:Math.cos(a)*s,vy:Math.sin(a)*s,life:life*(.4+Math.random()*.6),max:life,size:1.5+Math.random()*3.5,col,grav:0});
  }
}
function updateParticles(dt){
  for(const p of particles){p.life-=dt;p.x+=p.vx*dt;p.y+=p.vy*dt;p.vy+=p.grav*dt;}
  particles=particles.filter(p=>p.life>0);
}

// ---------- input ----------
const BTN={x:W/2-120,y:330,w:240,h:62};
const ARR_L={x:W/2-190,y:410,w:50,h:44},ARR_R={x:W/2+140,y:410,w:50,h:44};
const inRect=(p,r)=>p.x>=r.x&&p.x<=r.x+r.w&&p.y>=r.y&&p.y<=r.y+r.h;
function act(){
  if(state==='menu')begin();
  else if(state==='win')startLevel(level<LEVELS-1?level+1:0);
  else if(state==='lose'&&stateT>.4)startLevel(level);
}
addEventListener('keydown',e=>{
  if(e.code==='Enter'||e.code==='Space'){e.preventDefault();act();}
  if(e.key==='m'||e.key==='M')useMouse=!useMouse;
  if(state==='menu'){
    if(e.code==='ArrowLeft')selected=Math.max(0,selected-1);
    if(e.code==='ArrowRight')selected=Math.min(unlocked,selected+1);
  }
});
function pos(e){const r=cv.getBoundingClientRect();return{x:(e.clientX-r.left)*W/r.width,y:(e.clientY-r.top)*H/r.height}}
cv.addEventListener('mousemove',e=>{mouseY=1-pos(e).y/H});
cv.addEventListener('click',e=>{
  const p=pos(e);
  if(state==='menu'){
    if(inRect(p,BTN))begin();
    else if(inRect(p,ARR_L))selected=Math.max(0,selected-1);
    else if(inRect(p,ARR_R))selected=Math.min(unlocked,selected+1);
  }else act();
});
let starting=false;
async function begin(){
  if(starting)return;starting=true;state='asking';
  if(!micOK){
    const ok=await initMic();
    if(!ok){useMouse=true;msg='Mic unavailable - using mouse height (M toggles).';}
  }
  starting=false;startLevel(selected);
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
  const k=target>level01?7:3.5;
  level01+=(target-level01)*Math.min(1,k*dt);
  return level01;
}
function die(){
  state='dying';stateT=0;
  burst(ship.x,ship.y,24,'#ffb347',200,.8);burst(ship.x,ship.y,12,'#8df',160,.7);
  sfx('boom');
}
function update(dt){
  stateT+=dt;
  updateParticles(dt);
    if(state==='dying'){if(stateT>.8){state='lose';stateT=0;}return;}
  if(state==='win'){
    return;
  }
  if(state!=='play')return;
  introT+=dt;
  const lv=volumeLevel(dt);
  const targetY=BAND_BOT-lv*(BAND_BOT-BAND_TOP);
  ship.vy+=((targetY-ship.y)*14-ship.vy*7.5)*dt;
  ship.vy=Math.max(-260,Math.min(260,ship.vy));
  ship.y=Math.max(BAND_TOP-20,Math.min(BAND_BOT+20,ship.y+ship.vy*dt));
  ship.x+=SHIP_SPEED*dt;
  const time=(performance.now()-t0)/1000,rad=12;
  let hit=false;
  for(const o of obs){
    if(o.type==='gate'){
      if(o.x>ship.x+30||o.x+o.w<ship.x-30)continue;
      for(const r of gateRects(o,time))if(hitRect(r,ship.x,ship.y,rad)){hit=true;break}
    }else if((ship.x-o.x)**2+(ship.y-o.y)**2<(rad+o.rad)**2)hit=true;
    if(hit)break;
  }
  if(hit){die();return;}
  if(ship.x>=END_X){
    state='win';stateT=0;sfx('win');
    if(level>=unlocked&&level<LEVELS-1){unlocked=level+1;store.set('dd_unlocked',unlocked);}
    selected=Math.min(unlocked,level+1);
  }
}

// ---------- draw (simple, flat style) ----------
function txt(s,x,y,size=24,col='#cfe',al='center',weight=''){g.fillStyle=col;g.font=`${weight} ${size}px system-ui,sans-serif`;g.textAlign=al;g.fillText(s,x,y)}
function drawBackground(){
  g.fillStyle='#070912';g.fillRect(0,0,W,H);
  const now=performance.now()/1000;
  g.fillStyle='#fff';
  for(const s of stars){
    const x=((s.x-now*s.z*10)%W+W)%W;
    g.globalAlpha=.2+.5*s.z;g.fillRect(x,s.y,s.z*2,s.z*2);
  }
  g.globalAlpha=1;
}
// touching gates are merged into one solid shape
function drawGates(time){
  const gs=obs.filter(o=>o.type==='gate').sort((a,b)=>a.x-b.x);
  const groups=[];
  for(const o of gs){
    const last=groups[groups.length-1];
    if(last&&o.x<=last[last.length-1].x+last[last.length-1].w+.5)last.push(o);else groups.push([o]);
  }
  g.fillStyle=theme.fill;g.strokeStyle=theme.edge;g.lineWidth=2;g.lineJoin='round';
  for(const grp of groups){
    const rs=grp.map(o=>gateRects(o,time));
    for(const side of [0,1]){
      g.beginPath();
      const edge=side?H+10:-10;
      g.moveTo(rs[0][side].x,edge);
      for(const r of rs){
        const y=side?r[side].y:r[side].y+r[side].h;
        g.lineTo(r[side].x,y);g.lineTo(r[side].x+r[side].w,y);
      }
      const l=rs[rs.length-1][side];
      g.lineTo(l.x+l.w,edge);g.closePath();
      g.fill();g.stroke();
    }
  }
}
function drawMine(o){
  g.fillStyle='#c44';g.strokeStyle='#f88';g.lineWidth=2;
  g.beginPath();g.arc(o.x,o.y,o.rad,0,6.28);g.fill();g.stroke();
}
function drawShip(x,y){
  g.save();g.translate(x,y);g.rotate(Math.max(-.4,Math.min(.4,ship.vy/700)));
  g.fillStyle='#ffb347';g.beginPath();g.moveTo(-12,-4);g.lineTo(-12-6-level01*14,0);g.lineTo(-12,4);g.fill();
  g.fillStyle='#8df';g.beginPath();g.moveTo(18,0);g.lineTo(-13,-11);g.lineTo(-7,0);g.lineTo(-13,11);g.closePath();g.fill();
  g.restore();
}
function drawParticles(){
  for(const p of particles){
    g.globalAlpha=Math.max(0,p.life/p.max);g.fillStyle=p.col;
    g.fillRect(p.x-p.size/2,p.y-p.size/2,p.size,p.size);
  }
  g.globalAlpha=1;
}
function drawMeter(){
  const x=W-30,y=70,h=H-140;
  g.fillStyle='rgba(255,255,255,.1)';g.fillRect(x,y,10,h);
  g.fillStyle='#8df';g.fillRect(x,y+h*(1-level01),10,h*level01);
  txt(useMouse||!micOK?'MOUSE':'VOICE',x+5,y+h+20,11,'#789');
}
function overlay(a){g.fillStyle=`rgba(5,7,15,${a})`;g.fillRect(0,0,W,H)}
function draw(){
  fitCanvas();
  drawBackground();
  if(state==='menu'||state==='asking'){
    txt('DECIBEL DRIFT',W/2,190,64,'#fff','center','700');
    txt('Louder = up   ·   Quieter = down',W/2,240,22,'#9bd');
    txt('Cross the screen without a crash.',W/2,272,18,'#789');
    const busy=state==='asking';
    g.fillStyle=busy?'#334':'#2a7fb0';g.fillRect(BTN.x,BTN.y,BTN.w,BTN.h);
    txt(busy?'Allow microphone...':(unlocked>0?`PLAY  LEVEL ${selected+1}`:'START'),W/2,BTN.y+39,24,'#fff','center','700');
    if(unlocked>0){
      for(const [r,s,en] of [[ARR_L,'◀',selected>0],[ARR_R,'▶',selected<unlocked]]){
        g.fillStyle=en?'rgba(255,255,255,.15)':'rgba(255,255,255,.05)';g.fillRect(r.x,r.y,r.w,r.h);
        txt(s,r.x+r.w/2,r.y+29,18,en?'#bdf':'#456');
      }
      txt(`Level ${selected+1} / ${LEVELS}  ·  ${TYPES[selected%10]}`,W/2,438,17,'#89a');
    }
    txt('Mic is calibrated automatically. No mic: mouse height is used (M toggles).',W/2,H-30,13,'#567');
    return;
  }
  const time=(performance.now()-t0)/1000;
  drawGates(time);
  for(const o of obs)if(o.type==='mine')drawMine(o);
  g.fillStyle='#4f8';g.fillRect(END_X,0,4,H);
  if(state==='play'||state==='win')drawShip(ship.x,ship.y);
  drawParticles();
  const prog=Math.max(0,Math.min(1,(ship.x-START_X)/(END_X-START_X)));
  g.fillStyle='rgba(255,255,255,.1)';g.fillRect(20,18,280,6);
  g.fillStyle='#8df';g.fillRect(20,18,280*prog,6);
  txt(`LEVEL ${level+1}/${LEVELS}`,20,50,17,'#cde','left','700');
  txt(TYPES[level%10],20,70,13,'#789','left');
  drawMeter();
  if(state==='play'&&introT<1.6){
    g.globalAlpha=Math.max(0,Math.min(1,(1.6-introT)*2));
    txt(`LEVEL ${level+1}`,W/2,H/2,44,'#fff','center','700');g.globalAlpha=1;
  }
  if(msg&&time<6)txt(msg,W/2,H-18,14,'#fd7');
  if(state==='win'){
    overlay(.5);
    txt(level<LEVELS-1?'LEVEL CLEARED':'ALL 30 LEVELS CLEARED',W/2,240,44,'#6f9','center','700');
    txt(level<LEVELS-1?'Click / Enter - next level':'Click / Enter - play again',W/2,295,20,'#cde');
  }
  if(state==='lose'){
    overlay(.5);
    txt('CRASHED',W/2,235,48,'#f77','center','700');
    txt(`Reached ${Math.floor(prog*100)}%  ·  Level ${level+1}`,W/2,278,18,'#9ab');
    txt('Click / Enter - retry',W/2,320,20,'#cde');
  }
}
function frame(t){
  const dt=Math.min(.05,(t-lastT)/1000||0);lastT=t;
  update(dt);draw();requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// test hook, only with #debug in the URL
if(location.hash==='#debug')window.__dd={buildLevel,startLevel,get obs(){return obs},get ship(){return ship},get state(){return state},
  setMouse(v){useMouse=true;mouseY=v},gateC(o){return o.center+Math.sin((performance.now()-t0)/1000*1.3+o.ph)*o.amp}};
