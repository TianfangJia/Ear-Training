import { midiToHz } from '../audio/pitch.js';

export class RhythmModule{
  constructor({ canvas }){
    this.canvas = canvas; this.ctx=canvas.getContext('2d');
  }
  drawStaff({ measureBeats=4, beatDiv=4, width=this.canvas.width }){
    const ctx=this.ctx, h=this.canvas.height; ctx.clearRect(0,0,this.canvas.width,h);
    ctx.fillStyle='#FFE9C9'; ctx.fillRect(0,0,this.canvas.width,h);
    ctx.strokeStyle='#F9C87C';
    for(let i=0;i<5;i++){ const y=60+i*20; ctx.beginPath(); ctx.moveTo(40,y); ctx.lineTo(width-40,y); ctx.stroke(); }
    ctx.fillStyle='#6b4825'; ctx.fillText(`${measureBeats}/${beatDiv}`, 10, 90);
  }
  renderPattern(pattern, bpm){
    // pattern: array of { startBeat, durBeat }
    this.drawStaff({});
    const ctx=this.ctx; const w=this.canvas.width; const y=100; const laneY=200;
    const totalBeats = Math.max(...pattern.map(p=>p.startBeat+p.durBeat));
    for(let i=0;i<=totalBeats;i++){
      const x = 60 + (w-120) * (i/totalBeats);
      this.tick(x, laneY+40, i%1===0);
    }
    pattern.forEach(p=>{
      const x0=60 + (w-120)*(p.startBeat/totalBeats);
      const x1=60 + (w-120)*((p.startBeat+p.durBeat)/totalBeats);
      ctx.fillStyle='#FF7000'; ctx.fillRect(x0,laneY,x1-x0,16);
    });
  }
  tick(x,y,bold){ const ctx=this.ctx; ctx.strokeStyle=bold?'#F97432':'#F9C87C'; ctx.beginPath(); ctx.moveTo(x,y); ctx.lineTo(x,y+40); ctx.stroke(); }
  metronomeClick(audioCtx){
    const t=audioCtx.currentTime; const o=audioCtx.createOscillator(); const g=audioCtx.createGain();
    o.frequency.value=1000; g.gain.setValueAtTime(0.0001,t); g.gain.exponentialRampToValueAtTime(0.2,t+0.001); g.gain.exponentialRampToValueAtTime(0.0001,t+0.1);
    o.connect(g).connect(audioCtx.destination); o.start(t); o.stop(t+0.11);
  }
  async preview({ exercise, bpm }){
    const audioCtx = new (window.AudioContext||window.webkitAudioContext)();
    const beats = exercise.totalBeats || 4; const pattern = exercise.pattern;
    this.renderPattern(pattern, bpm);
    const secPerBeat = 60/bpm; let t0 = audioCtx.currentTime + 0.3;
    // Unlock/resume for mobile browsers
    try{
      await audioCtx.resume();
      const bs=audioCtx.createBufferSource(); bs.buffer=audioCtx.createBuffer(1,1,audioCtx.sampleRate); bs.connect(audioCtx.destination); bs.start(0);
    }catch{}
    // Count-in
    for(let i=0;i<4;i++){ this.scheduleClick(audioCtx, t0+i*secPerBeat, i===3); }
    t0 += 4*secPerBeat;
    // Pattern
    pattern.forEach(p=>{ this.scheduleDrum(audioCtx, t0 + p.startBeat*secPerBeat); });
    const closeAt = t0 + (beats*secPerBeat) + 0.5;
    setTimeout(()=> audioCtx.close().catch(()=>{}), Math.max(200, (closeAt-audioCtx.currentTime)*1000));
  }
  scheduleClick(ctx, t, strong){
    const o=ctx.createOscillator(); const g=ctx.createGain();
    o.frequency.value = strong? 1500: 1000; o.connect(g).connect(ctx.destination);
    g.gain.setValueAtTime(0.0001,t); g.gain.exponentialRampToValueAtTime(strong?0.25:0.15,t+0.002); g.gain.exponentialRampToValueAtTime(0.0001,t+0.08);
    o.start(t); o.stop(t+0.09);
  }
  scheduleDrum(ctx, t){
    const o=ctx.createOscillator(); const g=ctx.createGain();
    o.type='triangle'; o.frequency.setValueAtTime(180,t); o.frequency.exponentialRampToValueAtTime(60,t+0.12);
    o.connect(g).connect(ctx.destination);
    g.gain.setValueAtTime(0.0001,t); g.gain.exponentialRampToValueAtTime(0.3,t+0.003); g.gain.exponentialRampToValueAtTime(0.0001,t+0.12);
    o.start(t); o.stop(t+0.13);
  }
  practice({ exercise, bpm, getOnsets, tolerance, onDone }){
    this.renderPattern(exercise.pattern, bpm);
    // Capture onsets for a fixed window
    const secPerBeat = 60/bpm; const totalBeats = exercise.totalBeats || 4; const dur = totalBeats*secPerBeat + 2;
    const tStart = performance.now()/1000; const expOnsets = exercise.pattern.map(p=> tStart + 1 + p.startBeat*secPerBeat);
    // Simple loop to accumulate events
    const loop = () => {
      const now = performance.now()/1000; getOnsets();
      if(now - tStart < dur){ requestAnimationFrame(loop); } else { this.score(expOnsets, getOnsets(), tolerance, onDone); }
    };
    loop();
  }
  score(expectedTimes, onsetEvents, tolerance, onDone){
    const ev = onsetEvents.map(o=>o.t);
    const matches = expectedTimes.map(tExp=>{
      const seed = (typeof ev[0] !== 'undefined') ? ev[0] : tExp;
      const closest = ev.reduce((best,t)=> Math.abs(t-tExp) < Math.abs(best-tExp)? t: best, seed);
      const err = Math.abs(closest - tExp);
      return { tExp, t: closest, err };
    });
    const avgError = matches.reduce((s,m)=>s+m.err,0)/Math.max(1,matches.length);
    const greens = matches.filter(m=> m.err*1000 <= tolerance.green).length;
    const yellows = matches.filter(m=> m.err*1000 > tolerance.green && m.err*1000 <= tolerance.yellow).length;
    const reds = matches.length - greens - yellows;
    const baseDelta = (matches[1] && matches[0]) ? (matches[1].tExp - matches[0].tExp) : 0.6;
    const qpm = 60/(baseDelta || 0.6);
    const lastMatch = matches[matches.length-1];
    const firstMatch = matches[0];
    const estDen = (lastMatch && firstMatch && (matches.length-1)>0) ? ((lastMatch.t - firstMatch.t)/(matches.length-1)) : 0.6;
    const estQpm = 60/(estDen || 0.6);
    const drift = (estQpm - qpm)/qpm;
    this.drawMatches(matches, tolerance);
    if(onDone) onDone({ avgErrorMs: avgError*1000, tempoDriftPct: drift, greens, yellows, reds });
  }
  drawMatches(matches, tol){
    const ctx=this.ctx; const w=this.canvas.width; const laneY=200; const total = matches.length? matches[matches.length-1].tExp - matches[0].tExp : 1;
    const t0 = (matches[0] && matches[0].tExp) ? matches[0].tExp : 0;
    matches.forEach((m,i)=>{
      const x = 60 + (w-120)*((m.tExp - t0)/Math.max(0.001,total));
      const errMs = m.err*1000; let c = '#f85149'; if(errMs<=tol.green) c='#2ea043'; else if(errMs<=tol.yellow) c='#d29922';
      ctx.fillStyle=c; ctx.beginPath(); ctx.arc(x, laneY+8, 6, 0, Math.PI*2); ctx.fill();
    });
  }
}
