const W=960,H=540,cv=document.getElementById('c'),g=cv.getContext('2d');
const SPEED=170;           // world px/sec
const LEVELS=3;

// ---------- audio ----------
let actx,analyser,buf,micOK=false,useMouse=false,mouseY=0.5;
async function initMic(){
  try{
    const s=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:false,noiseSuppression:false,autoGainControl:false}});
    actx=new (window.AudioContext||window.webkitAudioContext)();
    const src=actx.createMediaStreamSource(s);
    analyser=actx.createAnalyser();analyser.fftSize=1024;
    src.connect(analyser);buf=new Float32Array(analyser.fftSize);
    micOK=true;return true;
  }catch(e){return false;}
}
function rms(){
  analyser.getFloatTimeDomainData(buf);
  let s=0;for(let i=0;i<buf.length;i++)s+=buf[i]*buf[i];
  return Math.sqrt(s/buf.length);
}

// ---------- state ----------
let state='menu',msg='',floor=0.005,loud=0.1,calT=0,calSamples=[];
let level=0,world,ship,lives,camX,lvlLen,obs,t0,levelsCleared=0,lastT=0,rawLevel=0,lvl=0,flash=0;

function rng(seed){let s=seed;return()=>{s=(s*16807)%2147483647;return(s-1)/2147483646}}

function buildLevel(n){
  const r=rng(1234+n*77);
  lvlLen=5000+n*1800;
  obs=[];
  let center=H/2,gap=300-n*35,x=700;
  while(x<lvlLen-500){
    center+=(r()-.5)*(260+n*60);
    center=Math.max(gap/2+40,Math.min(H-gap/2-40,center));
    const moving=n>=1&&r()<0.4+n*.1;
    obs.push({x,w:46,center,gap,amp:moving?60+n*20:0,ph:r()*6.28,type:'gate'});
    if(n>=2&&r()<0.45){ // mine between gates
      obs.push({x:x+130,y:center+(r()<.5?-1:1)*gap*.2,rad:18,type:'mine'});
    }
    x+=300-n*20-r()*40;
    gap=Math.max(170,gap-4);
  }
}
function startLevel(n){
  level=n;buildLevel(n);
  ship={x:150,y:H/2,vy:0,inv:0};
  camX=0;lives=3;state='play';t0=performance.now();
}
function gateRects(o,time){
  const c=o.center+Math.sin(time*1.6+o.ph)*o.amp;
  return [{x:o.x,y:-10,w:o.w,h:c-o.gap/2+10},{x:o.x,y:c+o.gap/2,w:o.w,h:H-(c+o.gap/2)+10}];
}
function hitRect(r,sx,sy,rad){
  const cx=Math.max(r.x,Math.min(sx,r.x+r.w)),cy=Math.max(r.y,Math.min(sy,r.y+r.h));
  return (sx-cx)**2+(sy-cy)**2<rad*rad;
}

// ---------- input ----------
addEventListener('keydown',e=>{
  if(e.code==='Enter'||e.code==='Space'){
    if(state==='menu')begin();
    else if(state==='ready')calibrate();
    else if(state==='win'||state==='lose'){startLevel(state==='win'&&level<LEVELS-1?level+1:(state==='win'?0:level));}
  }
  if(e.key==='m'||e.key==='M'){useMouse=!useMouse;}
});
cv.addEventListener('mousemove',e=>{const r=cv.getBoundingClientRect();mouseY=1-(e.clientY-r.top)/r.height});
cv.addEventListener('click',()=>{
  if(state==='menu')begin();
  else if(state==='ready')calibrate();
  else if(state==='win'||state==='lose')startLevel(state==='win'&&level<LEVELS-1?level+1:(state==='win'?0:level));
});

async function begin(){
  state='asking';
  const ok=await initMic();
  if(!ok){useMouse=true;msg='Mic unavailable - using mouse height (press M to toggle).';startLevel(0);return;}
  state='ready';
}
function calibrate(){state='cal1';calT=0;calSamples=[];if(actx.state==='suspended')actx.resume();}

// ---------- loop ----------
let level01=0;
function volumeLevel(dt){
  let target;
  if(useMouse||!micOK){target=mouseY;}
  else{
    const v=rms();rawLevel=v;
    target=Math.max(0,Math.min(1,(v-floor*1.4)/Math.max(0.001,(loud*0.8-floor*1.4))));
  }
  // smooth: fast rise, slower fall
  const k=target>level01?14:6;
  level01+=(target-level01)*Math.min(1,k*dt);
  return level01;
}

function update(dt){
  if(state==='cal1'||state==='cal2'){
    calT+=dt;calSamples.push(rms());
    if(state==='cal1'&&calT>1.8){
      calSamples.sort((a,b)=>a-b);floor=calSamples[Math.floor(calSamples.length*.9)]||0.005;
      state='cal2';calT=0;calSamples=[];
    }else if(state==='cal2'&&calT>2.5){
      calSamples.sort((a,b)=>a-b);
      loud=Math.max(floor*3,calSamples[Math.floor(calSamples.length*.9)]||0.1);
      startLevel(0);
    }
    return;
  }
  if(state!=='play')return;
  const lv=volumeLevel(dt);
  const targetY=H-40-lv*(H-80);
  // spring toward target
  const dy=targetY-ship.y;
  ship.vy+=(dy*40-ship.vy*9)*dt;
  ship.y+=ship.vy*dt;
  ship.y=Math.max(20,Math.min(H-20,ship.y));
  camX+=SPEED*(1+level*.12)*dt;
  if(ship.inv>0)ship.inv-=dt;
  const time=(performance.now()-t0)/1000;
  const sx=camX+ship.x,rad=13;
  if(ship.inv<=0){
    let hit=false;
    for(const o of obs){
      if(o.x>sx+200)break;
      if(o.type==='gate'){for(const r of gateRects(o,time))if(hitRect(r,sx,ship.y,rad)){hit=true;break}}
      else if((sx-o.x)**2+(ship.y-o.y)**2<(rad+o.rad)**2)hit=true;
      if(hit)break;
    }
    if(hit){lives--;ship.inv=1.5;flash=.3;if(lives<=0)state='lose';}
  }
  if(camX+ship.x>=lvlLen){state='win';}
}

// ---------- draw ----------
const stars=Array.from({length:90},(_,i)=>({x:Math.random()*W,y:Math.random()*H,z:Math.random()*.8+.2}));
function txt(s,x,y,size=24,col='#cfe',al='center'){g.fillStyle=col;g.font=`${size}px system-ui,sans-serif`;g.textAlign=al;g.fillText(s,x,y)}
function drawShip(x,y,inv,lv){
  g.save();g.translate(x,y);g.rotate(Math.max(-.5,Math.min(.5,ship.vy/900)));
  if(inv>0&&Math.floor(inv*12)%2)g.globalAlpha=.35;
  // flame scales with volume
  g.fillStyle='#ffb347';g.beginPath();g.moveTo(-14,-5);g.lineTo(-14-8-lv*26,0);g.lineTo(-14,5);g.fill();
  g.fillStyle='#7df';g.beginPath();g.moveTo(18,0);g.lineTo(-14,-12);g.lineTo(-8,0);g.lineTo(-14,12);g.closePath();g.fill();
  g.fillStyle='#fff';g.beginPath();g.arc(4,0,3,0,6.28);g.fill();
  g.restore();
}
function draw(){
  g.fillStyle='#05060f';g.fillRect(0,0,W,H);
  for(const s of stars){
    const x=((s.x-camX*s.z*.3)%W+W)%W;g.fillStyle=`rgba(255,255,255,${s.z})`;g.fillRect(x,s.y,s.z*2,s.z*2);
  }
  if(state==='menu'){
    txt('DECIBEL DRIFT',W/2,200,64,'#7df');
    txt('Louder voice = fly higher. Quiet = sink.',W/2,260,24);
    txt('Fly through the gates to reach the end of each map.',W/2,295,20,'#9bd');
    txt('Click or press Enter to start (allow the microphone)',W/2,370,22,'#fd7');
    txt('No mic? It falls back to mouse height. M toggles mouse mode.',W/2,410,16,'#789');
    return;
  }
  if(state==='asking'){txt('Waiting for microphone permission...',W/2,H/2,26);return;}
  if(state==='ready'){
    txt('Calibration',W/2,190,44,'#7df');
    txt('1) Stay quiet for 2 seconds   2) Then speak LOUD for 2.5 seconds',W/2,250,22);
    txt('Click or press Enter to begin',W/2,320,24,'#fd7');
    return;
  }
  if(state==='cal1'||state==='cal2'){
    const quiet=state==='cal1';
    txt(quiet?'Stay QUIET...':'Now speak LOUD! (say "AAAH")',W/2,240,46,quiet?'#9bd':'#fd7');
    const v=Math.min(1,rms()*8);
    g.fillStyle='#234';g.fillRect(W/2-200,300,400,24);g.fillStyle=quiet?'#7df':'#fd7';g.fillRect(W/2-200,300,400*v,24);
    return;
  }
  // world
  const time=(performance.now()-t0)/1000;
  for(const o of obs){
    if(o.x<camX-100||o.x>camX+W+100)continue;
    if(o.type==='gate'){
      for(const r of gateRects(o,time)){
        g.fillStyle='#1b3a66';g.fillRect(r.x-camX,r.y,r.w,r.h);
        g.strokeStyle='#4af';g.lineWidth=2;g.strokeRect(r.x-camX,r.y,r.w,r.h);
      }
    }else{
      g.fillStyle='#a33';g.beginPath();g.arc(o.x-camX,o.y,o.rad,0,6.28);g.fill();
      g.strokeStyle='#f77';g.lineWidth=3;g.beginPath();g.arc(o.x-camX,o.y,o.rad+4,0,6.28);g.stroke();
    }
  }
  // finish line
  const fx=lvlLen-camX;
  if(fx<W+50){g.fillStyle='#4f8';for(let y=0;y<H;y+=20){g.fillRect(fx,y,10,10);g.fillRect(fx+10,y+10,10,10)}}
  drawShip(ship.x,ship.y,ship.inv,level01);
  // HUD
  const prog=Math.min(1,(camX+ship.x)/lvlLen);
  g.fillStyle='#234';g.fillRect(20,16,300,10);g.fillStyle='#4f8';g.fillRect(20,16,300*prog,10);
  txt(`MAP ${level+1}/${LEVELS}`,20,50,18,'#9bd','left');
  txt('♥'.repeat(Math.max(0,lives)),W-20,40,28,'#f66','right');
  // volume meter
  g.fillStyle='#234';g.fillRect(W-30,70,12,H-110);
  g.fillStyle='#7df';const mh=(H-110)*level01;g.fillRect(W-30,70+(H-110)-mh,12,mh);
  txt(useMouse||!micOK?'MOUSE':'MIC',W-24,H-24,12,'#789');
  if(flash>0){g.fillStyle=`rgba(255,60,60,${flash})`;g.fillRect(0,0,W,H);flash-=.02}
  if(msg&&time<6)txt(msg,W/2,H-20,16,'#fd7');
  if(state==='win'){
    g.fillStyle='rgba(0,0,0,.6)';g.fillRect(0,0,W,H);
    txt('MAP CLEARED!',W/2,230,56,'#4f8');
    txt(level<LEVELS-1?'Click / Enter for next map':'All maps cleared! Click / Enter to replay',W/2,300,24,'#fd7');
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
