import { centsFrom, hzToMidiName } from '../audio/pitch.js';

export class MelodyModule{
  constructor({ canvas, bubbleEl }){
    this.canvas=canvas; this.ctx=canvas.getContext('2d');
    this.bubbleEl=bubbleEl; this.running=false; this.t=0; this.stats=[];
    this.melody=null; this.window=[]; // last 100ms pitch
    this.tol={ green:25, yellow:60 };
  }
  start({ melody, tolerance }){
    this.melody = melody; this.t=0; this.running=true; this.stats=[]; this.window=[]; this.tol=tolerance;
    this.drawBase();
  }
  stop(){ this.running=false; const avg = this.stats.length? this.stats.reduce((s,x)=>s+Math.abs(x),0)/this.stats.length : 0; return { avgCents: avg } }
  update({ dt, hz }){
    if(!this.running) return; this.t += dt;
    const seg = this.currentSegment(this.t);
    this.drawBase();
    if(hz && seg){
      const cents = centsFrom(hz, seg.hz);
      const a=Math.abs(cents); let color='#f85149'; if(a<=this.tol.green) color='#2ea043'; else if(a<=this.tol.yellow) color='#d29922';
      this.plotPoint(this.t, hz, color);
      // status effect
      if(a<=this.tol.green){ /* sparkles could be added */ }
      else if(a>this.tol.yellow){ this.bubbleEl.textContent = cents<0? 'Higher!':'Lower!'; }
      else this.bubbleEl.textContent = '';
      // dwell to avoid flicker
      this.window.push({ t:this.t, cents }); while(this.window.length && this.t - this.window[0].t > 0.12) this.window.shift();
      const stable = this.window.length>3;
      if(stable) this.stats.push(cents);
    } else {
      this.bubbleEl.textContent = 'We’re not hearing you—check mic distance.';
    }
  }
  currentSegment(t){
    if(!this.melody) return null;
    return this.melody.notes.find(n=> t>=n.t0 && t<=n.t1) || null;
  }
  drawBase(){
    const ctx=this.ctx, w=this.canvas.width, h=this.canvas.height; ctx.clearRect(0,0,w,h);
    ctx.fillStyle='#071018'; ctx.fillRect(0,0,w,h);
    if(!this.melody) return;
    // reference lines
    ctx.strokeStyle='#1f2f44';
    for(let i=0;i<6;i++){ const y=40+i*50; ctx.beginPath(); ctx.moveTo(0,y); ctx.lineTo(w,y); ctx.stroke(); }
    // midi segments
    const T = this.melody.notes[this.melody.notes.length-1].t1;
    this.melody.notes.forEach(n=>{
      const x0 = (n.t0/T)*w, x1=(n.t1/T)*w; const y = this.hzToY(n.hz);
      this.ctx.strokeStyle='#345'; this.ctx.lineWidth=2; this.ctx.beginPath(); this.ctx.moveTo(x0,y); this.ctx.lineTo(x1,y); this.ctx.stroke();
    });
  }
  hzToY(hz){
    const min=160, max=880; // visual span
    const clamped = Math.max(min, Math.min(max, hz));
    const ratio = (Math.log(clamped)-Math.log(min))/(Math.log(max)-Math.log(min));
    return (1-ratio)*(this.canvas.height-40)+20;
  }
  plotPoint(t, hz, color){
    const w=this.canvas.width; const T=this.melody.notes[this.melody.notes.length-1].t1;
    const x=(t/T)*w; const y=this.hzToY(hz);
    const ctx=this.ctx; ctx.fillStyle=color; ctx.beginPath(); ctx.arc(x,y,2.5,0,Math.PI*2); ctx.fill();
  }
}

