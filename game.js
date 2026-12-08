const W=960,H=540,cv=document.getElementById('c'),g=cv.getContext('2d');
const SHIP_SPEED=75;            // horizontal px/sec (one map = one screen)
const START_X=50,END_X=W-30;
const BAND_TOP=100,BAND_BOT=H-100;
const LEVELS=30;
const TYPES=['Sine Path','Zigzag','Stairs Up','Stairs Down','Narrowing','Moving Gates','Mine Field','Random Walk','Wave Tunnel','Mixed'];
const THEMES=[
  {name:'Nebula',  a:'#2b1b6b',b:'#0b3a6b',edge:'#5cf',fill1:'#1d4a86',fill2:'#0e2347',glow:'#4af'},
  {name:'Aurora',  a:'#0b4d4a',b:'#1f2a6b',edge:'#6fd',fill1:'#17695f',fill2:'#0b2b3a',glow:'#3fc'},
  {name:'Inferno', a:'#6b1b2b',b:'#4a2a0b',edge:'#fa6',fill1:'#8a3a22',fill2:'#3a1218',glow:'#f84'}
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

// ---------- background (pre-rendered nebula) ----------
const bg=document.createElement('canvas');bg.width=W;bg.height=H;
function buildBackground(){
  const b=bg.getContext('2d'),r=rng(level*131+5);
  const lg=b.createLinearGradient(0,0,0,H);lg.addColorStop(0,'#04050d');lg.addColorStop(1,'#080a1a');
  b.fillStyle=lg;b.fillRect(0,0,W,H);
  for(let i=0;i<7;i++){
    const x=r()*W,y=r()*H,rad=140+r()*220;
    const rg=b.createRadialGradient(x,y,0,x,y,rad);
    rg.addColorStop(0,(i%2?theme.a:theme.b)+'aa');rg.addColorStop(1,'#0000');
    b.fillStyle=rg;b.fillRect(0,0,W,H);
  }
}
buildBackground();
const stars=Array.from({length:130},()=>({x:Math.random()*W,y:Math.random()*H,z:Math.random()*.9+.1,tw:Math.random()*6}));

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
  state='dying';stateT=0;shake=18;
  burst(ship.x,ship.y,70,'#ffb347',320,1.2);burst(ship.x,ship.y,40,'#7df',220,1);burst(ship.x,ship.y,25,'#fff',380,.6);
  sfx('boom');
}
function update(dt){
  stateT+=dt;
  updateParticles(dt);
  if(shake>0)shake=Math.max(0,shake-40*dt);
  if(state==='dying'){if(stateT>1.1){state='lose';stateT=0;}return;}
  if(state==='win'){
    if(Math.random()<.5)burst(120+Math.random()*(W-240),80+Math.random()*200,12,['#4f8','#fd7','#7df','#f7a'][Math.floor(Math.random()*4)],160,1);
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
  // engine trail: bigger with louder voice
  if(Math.random()<.9){
    particles.push({x:ship.x-14,y:ship.y+(Math.random()-.5)*5,vx:-70-Math.random()*50-lv*80,vy:(Math.random()-.5)*20,
      life:.35+lv*.3,max:.6,size:2+lv*3.5,col:Math.random()<.5?'#ffb347':'#ff6a3d',grav:0});
  }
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

// ---------- draw ----------
function txt(s,x,y,size=24,col='#cfe',al='center',weight=''){g.fillStyle=col;g.font=`${weight} ${size}px system-ui,sans-serif`;g.textAlign=al;g.fillText(s,x,y)}
function glowText(s,x,y,size,col,glow){g.save();g.shadowColor=glow;g.shadowBlur=24;txt(s,x,y,size,col,'center','700');g.restore()}
function drawBackground(){
  g.drawImage(bg,0,0);
  const now=performance.now()/1000;
  for(const s of stars){
    const x=((s.x-now*s.z*14)%W+W)%W;
    g.globalAlpha=(.35+.65*s.z)*(.75+.25*Math.sin(now*2+s.tw));
    g.fillStyle='#fff';g.fillRect(x,s.y,s.z*2.2,s.z*2.2);
  }
  g.globalAlpha=1;
}
function drawGates(time){
  const rects=[];
  for(const o of obs)if(o.type==='gate')rects.push(...gateRects(o,time));
  for(const r of rects){
    const gr=g.createLinearGradient(r.x,0,r.x+r.w,0);
    gr.addColorStop(0,theme.fill1);gr.addColorStop(1,theme.fill2);
    g.fillStyle=gr;g.fillRect(r.x,r.y,r.w,r.h);
  }
  // panel lines
  g.strokeStyle='rgba(255,255,255,.07)';g.lineWidth=1;g.beginPath();
  for(const r of rects){const my=r.top?r.y+r.h:r.y;for(let k=1;k<6;k++){const yy=r.top?my-k*38:my+k*38;g.moveTo(r.x,yy);g.lineTo(r.x+r.w,yy);}}
  g.stroke();
  // glowing edge facing the gap
  g.save();g.shadowColor=theme.glow;g.shadowBlur=14;g.strokeStyle=theme.edge;g.lineWidth=2.5;g.beginPath();
  for(const r of rects){
    const ey=r.top?r.y+r.h:r.y;g.moveTo(r.x,ey);g.lineTo(r.x+r.w,ey);
    g.moveTo(r.x,r.y);g.lineTo(r.x,r.y+r.h);g.moveTo(r.x+r.w,r.y);g.lineTo(r.x+r.w,r.y+r.h);
  }
  g.stroke();g.restore();
}
function drawMine(o,now){
  g.save();g.translate(o.x,o.y);g.rotate(now*1.2);
  g.shadowColor='#f44';g.shadowBlur=18;
  g.strokeStyle='#f66';g.lineWidth=3;
  for(let k=0;k<8;k++){g.rotate(Math.PI/4);g.beginPath();g.moveTo(o.rad,0);g.lineTo(o.rad+7,0);g.stroke();}
  const rg=g.createRadialGradient(-3,-3,2,0,0,o.rad);rg.addColorStop(0,'#f88');rg.addColorStop(1,'#701822');
  g.fillStyle=rg;g.beginPath();g.arc(0,0,o.rad,0,6.28);g.fill();
  g.fillStyle=Math.sin(now*6)>0?'#fff':'#f55';g.beginPath();g.arc(0,0,3,0,6.28);g.fill();
  g.restore();
}
function drawShip(x,y,lv){
  g.save();g.translate(x,y);g.rotate(Math.max(-.45,Math.min(.45,ship.vy/650)));
  g.shadowColor='#6df';g.shadowBlur=16;
  // wings
  g.fillStyle='#3a7fb8';g.beginPath();g.moveTo(-2,-4);g.lineTo(-16,-17);g.lineTo(-10,-2);g.closePath();g.fill();
  g.beginPath();g.moveTo(-2,4);g.lineTo(-16,17);g.lineTo(-10,2);g.closePath();g.fill();
  // body
  const bg2=g.createLinearGradient(0,-10,0,10);bg2.addColorStop(0,'#e8fbff');bg2.addColorStop(.5,'#7fd8ff');bg2.addColorStop(1,'#2b7fb8');
  g.fillStyle=bg2;g.beginPath();g.moveTo(20,0);g.quadraticCurveTo(6,-11,-13,-7);g.lineTo(-13,7);g.quadraticCurveTo(6,11,20,0);g.fill();
  g.shadowBlur=0;
  g.fillStyle='rgba(20,40,80,.85)';g.beginPath();g.ellipse(5,0,6,3.4,0,0,6.28);g.fill();
  g.fillStyle='rgba(255,255,255,.7)';g.beginPath();g.ellipse(4,-1,3,1.2,0,0,6.28);g.fill();
  // flame
  const fl=10+lv*20+Math.random()*5;
  const fg=g.createLinearGradient(-13,0,-13-fl,0);fg.addColorStop(0,'#fff');fg.addColorStop(.3,'#ffb347');fg.addColorStop(1,'#f400');
  g.fillStyle=fg;g.beginPath();g.moveTo(-13,-4.5);g.lineTo(-13-fl,0);g.lineTo(-13,4.5);g.fill();
  g.restore();
}
function drawParticles(){
  g.save();g.globalCompositeOperation='lighter';
  for(const p of particles){
    g.globalAlpha=Math.max(0,p.life/p.max);g.fillStyle=p.col;
    g.beginPath();g.arc(p.x,p.y,p.size*(.4+.6*p.life/p.max),0,6.28);g.fill();
  }
  g.restore();g.globalAlpha=1;
}
function drawMeter(){
  const x=W-30,y=70,h=H-140;
  g.fillStyle='rgba(255,255,255,.08)';g.fillRect(x,y,12,h);
  const mh=h*level01,gr=g.createLinearGradient(0,y+h,0,y);gr.addColorStop(0,'#4af');gr.addColorStop(1,'#fd7');
  g.fillStyle=gr;g.fillRect(x,y+h-mh,12,mh);
  txt(useMouse||!micOK?'MOUSE':'VOICE',x+6,y+h+22,11,'#789');
}
function overlay(a){g.fillStyle=`rgba(3,4,12,${a})`;g.fillRect(0,0,W,H)}
function draw(){
  g.save();
  if(shake>0)g.translate((Math.random()-.5)*shake,(Math.random()-.5)*shake);
  drawBackground();
  if(state==='menu'||state==='asking'){
    glowText('DECIBEL DRIFT',W/2,185,70,'#dff','#4af');
    txt('Your voice is the thruster.',W/2,235,24,'#bde');
    txt('Louder = up   |   Quieter = down   |   Cross the screen without a crash',W/2,268,17,'#8ab');
    const busy=state==='asking';
    g.save();g.shadowColor='#4af';g.shadowBlur=busy?0:22;
    const bgr=g.createLinearGradient(0,BTN.y,0,BTN.y+BTN.h);bgr.addColorStop(0,busy?'#345':'#2a8fc0');bgr.addColorStop(1,busy?'#234':'#145a86');
    g.fillStyle=bgr;g.beginPath();g.roundRect(BTN.x,BTN.y,BTN.w,BTN.h,14);g.fill();
    g.strokeStyle='#8df';g.lineWidth=2;g.stroke();g.restore();
    txt(busy?'Allow microphone...':(unlocked>0?`PLAY  LEVEL ${selected+1}`:'START'),W/2,BTN.y+40,26,'#fff','center','700');
    // level selector
    if(unlocked>0){
      for(const [r,s,en] of [[ARR_L,'◀',selected>0],[ARR_R,'▶',selected<unlocked]]){
        g.fillStyle=en?'rgba(120,200,255,.2)':'rgba(255,255,255,.05)';g.beginPath();g.roundRect(r.x,r.y,r.w,r.h,10);g.fill();
        txt(s,r.x+r.w/2,r.y+30,20,en?'#bdf':'#456');
      }
      txt(`Level ${selected+1} / ${LEVELS}  -  ${TYPES[selected%10]}`,W/2,438,18,'#9bd');
    }
    txt('Mic is calibrated automatically. No mic: mouse height is used (M toggles).',W/2,H-30,14,'#678');
    g.restore();return;
  }
  const time=(performance.now()-t0)/1000,now=performance.now()/1000;
  g.fillStyle='rgba(140,210,255,.035)';g.fillRect(0,BAND_TOP,W,BAND_BOT-BAND_TOP);
  drawGates(time);
  for(const o of obs)if(o.type==='mine')drawMine(o,now);
  // finish line
  g.save();g.shadowColor='#4f8';g.shadowBlur=14;
  for(let y=0;y<H;y+=16){g.fillStyle=(y/16)%2?'#4f8':'#fff';g.fillRect(END_X,y,8,8);g.fillStyle=(y/16)%2?'#fff':'#4f8';g.fillRect(END_X+8,y,8,8);}
  g.restore();
  if(state==='play'||state==='win')drawShip(ship.x,ship.y,level01);
  drawParticles();
  // HUD
  const prog=Math.max(0,Math.min(1,(ship.x-START_X)/(END_X-START_X)));
  g.fillStyle='rgba(255,255,255,.1)';g.beginPath();g.roundRect(20,18,280,8,4);g.fill();
  const pg=g.createLinearGradient(20,0,300,0);pg.addColorStop(0,'#4af');pg.addColorStop(1,'#4f8');
  g.fillStyle=pg;g.beginPath();g.roundRect(20,18,Math.max(8,280*prog),8,4);g.fill();
  txt(`LEVEL ${level+1}/${LEVELS}`,20,52,18,'#cfe','left','700');
  txt(`${TYPES[level%10]}  ·  ${theme.name}`,20,72,13,'#89a','left');
  drawMeter();
  if(state==='play'&&introT<2.2){
    const a=Math.min(1,introT*3,(2.2-introT)*2);g.globalAlpha=Math.max(0,a);
    glowText(`LEVEL ${level+1}`,W/2,H/2-6,54,'#fff',theme.glow);txt(TYPES[level%10],W/2,H/2+30,22,'#cde');g.globalAlpha=1;
  }
  if(msg&&time<6)txt(msg,W/2,H-18,14,'#fd7');
  if(state==='win'){
    overlay(.45);
    glowText(level<LEVELS-1?'LEVEL CLEARED!':'ALL 30 LEVELS CLEARED!',W/2,235,54,'#6f9','#4f8');
    txt(level<LEVELS-1?'Click / Enter - next level':'Click / Enter - play again',W/2,295,22,'#fd7');
    drawParticles();
  }
  if(state==='lose'){
    overlay(Math.min(.6,stateT*1.5));
    glowText('CRASHED',W/2,230,60,'#f77','#f44');
    txt(`Reached ${Math.floor(prog*100)}%  ·  Level ${level+1}`,W/2,275,20,'#cde');
    txt('Click / Enter - retry',W/2,320,22,'#fd7');
  }
  g.restore();
}
function frame(t){
  const dt=Math.min(.05,(t-lastT)/1000||0);lastT=t;
  update(dt);draw();requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// test hook, only with #debug in the URL
if(location.hash==='#debug')window.__dd={buildLevel,startLevel,get obs(){return obs},get ship(){return ship},get state(){return state},
  setMouse(v){useMouse=true;mouseY=v},gateC(o){return o.center+Math.sin((performance.now()-t0)/1000*1.3+o.ph)*o.amp}};
