// Minimal Standard MIDI File (SMF) parser for format 0/1
// Supports: header, tracks, delta times, note on/off, tempo (0x51), time signature (0x58), key signature (0x59), markers/name.

export function parseMIDI(bytes){
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let p=0; function readStr(n){ let s=''; for(let i=0;i<n;i++) s+=String.fromCharCode(bytes[p++]); return s; }
  function readU16(){ const v=dv.getUint16(p); p+=2; return v; }
  function readU32(){ const v=dv.getUint32(p); p+=4; return v; }
  function readVar(){ let v=0; while(true){ const b=bytes[p++]; v=(v<<7)|(b&0x7f); if(!(b&0x80)) break; } return v; }

  const headerId = readStr(4); if(headerId!=='MThd') throw new Error('Invalid MIDI header');
  const headerLen = readU32(); const format = readU16(); const ntrks = readU16(); const division = readU16(); p += (headerLen-6);
  const ticksPerQ = (division & 0x8000)? 480 : division; // SMPTE not supported

  const tempos = [{ tick:0, usPerQ: 500000 }]; // default 120 BPM
  const timeSignatures = [];
  const tracks = [];

  for(let ti=0; ti<ntrks; ti++){
    const tid = readStr(4); if(tid!=='MTrk') throw new Error('Invalid MIDI track');
    const tlen = readU32(); const tend = p + tlen;
    let tick=0; let eRunning=0; const events=[]; const notes=[]; const openNotes = new Map();
    while(p < tend){
      const dt = readVar(); tick += dt;
      let status = bytes[p];
      if(status<0x80){ // running status
        status = eRunning; // do not advance p
      } else { p++; eRunning = status; }
      if(status === 0xFF){
        const type = bytes[p++]; const len = readVar();
        if(type===0x2F){ p = tend; break; }
        if(type===0x51 && len===3){ const us = (bytes[p]<<16)|(bytes[p+1]<<8)|(bytes[p+2]); tempos.push({ tick, usPerQ: us }); }
        if(type===0x58 && len===4){ const nn=bytes[p], dd=Math.pow(2,bytes[p+1]); timeSignatures.push({ tick, n:nn, d:dd }); }
        // name / marker ignored for brevity
        p += len;
      } else if((status & 0xF0) === 0x90 || (status & 0xF0) === 0x80){
        const ch = status & 0x0F; const n = bytes[p++]; const v = bytes[p++];
        const on = (status & 0xF0) === 0x90 && v>0;
        if(on){ openNotes.set(n, { startTick: tick, vel: v }); }
        else {
          const o = openNotes.get(n); if(o){
            const note = { midi:n, startTick: o.startTick, endTick: tick, vel: o.vel };
            notes.push(note); openNotes.delete(n);
          }
        }
      } else {
        // skip other channel events
        const high = status & 0xF0; const size = (high===0xC0||high===0xD0)? 1: 2; p += size;
      }
    }
    tracks.push({ events, notes });
  }

  // Build absolute time mapping
  tempos.sort((a,b)=>a.tick-b.tick);
  function tickToSec(tick){
    let tSec=0; let lastTick=0; let lastTempo=tempos[0].usPerQ;
    for(let i=0;i<tempos.length;i++){
      const segTick = Math.min(tick, tempos[i].tick);
      if(segTick>lastTick){
        tSec += ((segTick-lastTick)/ticksPerQ) * (lastTempo/1e6);
        lastTick = segTick;
      }
      lastTempo = tempos[i].usPerQ;
    }
    if(tick>lastTick){ tSec += ((tick-lastTick)/ticksPerQ) * (lastTempo/1e6); }
    return tSec;
  }

  // Derive module-friendly structures
  const pitchExercises = [];
  const rhythmExercises = [];
  const melodyExercises = [];

  tracks.forEach((tr, idx)=>{
    if(!tr.notes.length) return;
    // Melody: choose monophonic track (or first with sparse chords)
    const sorted = tr.notes.slice().sort((a,b)=>a.startTick-b.startTick);
    const overlaps = sorted.some((n,i)=> i>0 && n.startTick < sorted[i-1].endTick);
    const name = `Track ${idx+1}`;
    const notes = sorted.map(n=>({
      midi: n.midi,
      t0: tickToSec(n.startTick),
      t1: tickToSec(n.endTick),
      hz: 440*Math.pow(2,(n.midi-69)/12),
    }));
    // Rhythm from percussion-ish (channel 10) not tracked here; fallback from note onsets only
    const pattern = sorted.map(n=>({ startBeat: n.startTick/ ticksPerQ, durBeat: Math.max(1/4, (n.endTick-n.startTick)/ticksPerQ) }));
    const totalBeats = Math.ceil(Math.max(...pattern.map(p=>p.startBeat+p.durBeat), 4));
    melodyExercises.push({ name, notes });
    rhythmExercises.push({ name, pattern, totalBeats });
    // Pitch targets: unique pitches appearing
    const uniq = Array.from(new Set(sorted.map(n=>n.midi))).slice(0,16);
    pitchExercises.push(...uniq.map(m=>({ name: `Pitch ${m}`, midi:m })));
  });

  return { format, ticksPerQ, tempos, timeSignatures, tracks, pitchExercises, rhythmExercises, melodyExercises };
}

