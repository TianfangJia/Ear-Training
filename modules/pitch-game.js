import { midiToHz } from '../audio/pitch.js';

export class PitchGame{
  constructor({ canvas, tolerance, difficulty='normal', sequence=null, onComplete=null, tonality='C:maj' }){
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.tol = tolerance;
    this.difficulty = difficulty;
    this.running = false;
    this.gameOver = false;
    this.scrollX = 0;
    // Difficulty -> scroll speed (slow/easy, middle/normal, fast/hard)
    this.speed = { easy: 110, normal: 200, hard: 320 }[difficulty]; // px/s
    this.pipeGap = { easy: 140, normal: 110, hard: 80 }[difficulty];
    this.birdX = 60;
    this.birdY = canvas.height/2;
    this.birdVy = 0;
    this.gravity = 900; // px/s^2 when falling
    this.score = 0; this.combo = 0;
    this.sequence = sequence;
    this.targets = this.makeTargets();
    this.targetIdx = 0;
    this.onComplete = onComplete;
    this.tonality = tonality;
    // Fixed mapping to encompass G2 (~98 Hz) up to C6 (~1046 Hz)
    this.map = { minHz: midiToHz(43), maxHz: midiToHz(84) };
    // simple synth for cueing first pitch
    this._audio = null;
    this._cue = null;
  }
  makeTargets(){
    // Use provided sequence if available, else default
    const seq = Array.isArray(this.sequence) && this.sequence.length? this.sequence : [65,62,70,66,60,68,63,59,67];
    const SPACING = 400; // leave more time between columns
    // Spawn off the right edge so they scroll in smoothly
    const startX = this.canvas.width + 60;
    return seq.map((m,i)=>({ midi:m, hz: midiToHz(m), x: startX + i*SPACING }));
  }
  getCurrentTargetHz(){
    const cur = this.targets[this.targetIdx];
    return cur ? cur.hz : null;
  }
  start(){
    this.running = true; this.gameOver=false; this.scrollX = 0; this.score=0; this.combo=0; this.targetIdx=0; this.birdY=this.canvas.height/2; this.birdVy=0; this.draw(0);
    // play a short cue of the first pitch until first column reaches center
    const first = this.targets[0];
    if(first){
      const startX = this.canvas.width + 60; // same as makeTargets
      const midX = this.canvas.width/2;
      const timeToMid = Math.max(0.15, (startX - midX) / this.speed);
      this.playCue(first.hz, Math.min(timeToMid, 3.0));
    }
  }
  stop(){ this.running = false; }
  update({ dt, hz, devCents }){
    if(!this.running) return;
    this.scrollX += this.speed*dt;
    const yMid = this.canvas.height/2;
    if(!this.gameOver){
      // Map absolute pitch to Y
      if(hz){ this.birdY = this.hzToY(hz); }
      this.birdY = Math.max(20, Math.min(this.canvas.height-30, this.birdY));
    } else {
      // Falling animation after collision
      this.birdVy += this.gravity*dt;
      this.birdY += this.birdVy*dt;
      if(this.birdY >= this.canvas.height-24){ this.birdY = this.canvas.height-24; this.running=false; }
      this.draw(devCents);
      return;
    }

    // Collision / passing
    const cur = this.targets[this.targetIdx];
    if(cur){
      const screenX = cur.x - this.scrollX;
      if(screenX < this.birdX+10 && screenX > this.birdX-10){
        const yCenter = this.hzToY(cur.hz);
        const gapTop = yCenter - this.pipeGap/2;
        const gapBot = yCenter + this.pipeGap/2;
        let band = 'red';
        if(devCents!==null){
          const a=Math.abs(devCents);
          band = a<=this.tol.green? 'green' : a<=this.tol.yellow? 'yellow' : 'red';
        }
        const inside = this.birdY>gapTop && this.birdY<gapBot && band!=='red';
        if(inside){
          // Count a successful pass exactly once per column
          if(!cur._scored){
            cur._scored = true;
            this.score += 1;
            this.combo = (this.combo|0) + 1;
          }
        } else {
          this.combo=0; this.gameOver = true; this.birdVy = 0;
        }
      }
      if(screenX < -60){
        if(this.targetIdx >= this.targets.length-1){
          this.running = false;
          if(!this.gameOver){ try{ if(this.onComplete) this.onComplete(); }catch(_e){} }
        } else {
          this.targetIdx = this.targetIdx+1;
        }
      }
    }
    this.draw(devCents);
  }
  draw(devCents){
    const ctx = this.ctx; const w=this.canvas.width, h=this.canvas.height;
    ctx.clearRect(0,0,w,h);
    // background (orange theme)
    ctx.fillStyle = '#FFE9C9'; ctx.fillRect(0,0,w,h);
    // ground line
    ctx.strokeStyle = '#FFAC4A'; ctx.beginPath(); ctx.moveTo(0,h-24); ctx.lineTo(w,h-24); ctx.stroke();
    // pipes
    const gap = this.pipeGap; const tol=this.tol;
    this.targets.forEach(t=>{
      const x = t.x - this.scrollX; if(x<-60||x>w+60) return;
      const yCenter = this.hzToY(t.hz);
      ctx.fillStyle = '#F97432'; ctx.fillRect(x-20,0,40,Math.max(0,yCenter-gap/2));
      ctx.fillRect(x-20,Math.min(h,yCenter+gap/2),40,h);
      // tolerance bands
      const gPx = tol.green*1.2; const yPx = tol.yellow*1.2;
      ctx.globalAlpha=0.25; ctx.fillStyle = '#2ea043'; ctx.fillRect(x-20, yCenter-gPx, 40, gPx*2);
      ctx.fillStyle = '#d29922'; ctx.fillRect(x-20, yCenter-yPx, 40, yPx*2);
      ctx.globalAlpha=1;
      // Note label on upper half of lower column (near top)
      const label = midiToName(t.midi);
      ctx.font = 'bold 18px system-ui';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      const yLabel = Math.min(h-22, yCenter + gap/2 + 8);
      ctx.strokeStyle = 'rgba(0,0,0,0.45)'; ctx.lineWidth = 4; ctx.strokeText(label, x, yLabel);
      ctx.fillStyle = '#ffffff'; ctx.fillText(label, x, yLabel);
      // Scale degree label on lower part of upper column (near bottom)
      const deg = degreeInTonality(t.midi, this.tonality);
      if(deg){
        const yDeg = Math.max(24, yCenter - gap/2 - 26);
        ctx.font = 'bold 20px system-ui';
        ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
        ctx.strokeStyle = 'rgba(0,0,0,0.45)'; ctx.lineWidth = 4; ctx.strokeText(String(deg), x, yDeg);
        ctx.fillStyle = '#ffffff'; ctx.fillText(String(deg), x, yDeg);
      }
    });
    // bird (dot)
    ctx.fillStyle = '#FF7000';
    ctx.beginPath(); ctx.arc(this.birdX, this.birdY, 8, 0, Math.PI*2); ctx.fill();
    // devCents coloring
    if(devCents!==null){
      const a=Math.abs(devCents);
      ctx.fillStyle = a<=this.tol.green? '#2ea043' : a<=this.tol.yellow? '#d29922' : '#f85149';
      ctx.fillRect(20,10,6,6);
    }
    // Game Over overlay handled in DOM (app.js)
    // score text overlay drawn externally
  }
}

// Map Hz to vertical Y using log scale between detected min/max
// Top = higher pitch, bottom = lower pitch
PitchGame.prototype.hzToY = function(hz){
  const min=this.map.minHz, max=this.map.maxHz; const h=this.canvas.height;
  const clamped = Math.max(min, Math.min(max, hz));
  const ratio = (Math.log(clamped)-Math.log(min))/(Math.log(max)-Math.log(min));
  return (1-ratio)*(h-40)+20;
};

// --- simple WebAudio cue synth ---
PitchGame.prototype.playCue = function(freq, dur){
  try{
    if(!this._audio){ this._audio = new (window.AudioContext||window.webkitAudioContext)(); }
    const ctx = this._audio; const t = ctx.currentTime;
    // clean any previous
    this.stopCue();
    const o = ctx.createOscillator(); const g = ctx.createGain();
    o.type = 'triangle'; o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.2, t+0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t+dur);
    o.connect(g).connect(ctx.destination);
    o.start(t); o.stop(t+dur+0.02);
    this._cue = { o, g };
  }catch(e){ /* ignore audio errors */ }
};
PitchGame.prototype.stopCue = function(){
  try{
    try{ if(this._cue && this._cue.o){ this._cue.o.disconnect(); } }catch(_e){}
  }catch{}
  this._cue = null;
};

function midiToName(n){
  const names = ['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'];
  const name = names[((n%12)+12)%12];
  const oct = Math.floor(n/12)-1;
  return `${name}${oct}`;
}

function degreeInTonality(midi, keyStr){
  try{
    const [rootStr, mode] = (keyStr||'C:maj').split(':');
    const rootPc = nameToPc(rootStr||'C');
    const scale = (mode==='min') ? [0,2,3,5,7,8,11] : [0,2,4,5,7,9,11]; // harmonic minor for minors
    const pcs = scale.map(s=> (rootPc + s)%12);
    const pc = ((midi%12)+12)%12;
    const idx = pcs.indexOf(pc);
    return idx>=0? (idx+1) : null;
  }catch{ return null; }
}

function nameToPc(name){
  const map={C:0,'C#':1,Db:1,D:2,'D#':3,Eb:3,E:4,F:5,'F#':6,Gb:6,G:7,'G#':8,Ab:8,A:9,'A#':10,Bb:10,B:11};
  const key = (name||'C').trim();
  return typeof map[key] === 'number' ? map[key] : 0;
}
