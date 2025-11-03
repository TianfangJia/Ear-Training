import { initAudioEngine, getLevel, getPitchHz, getOnsetEvents } from './audio/engine.js';
import { centsFrom, hzToMidiName } from './audio/pitch.js';
import { parseMIDI } from './midi/parser.js';
import { PitchGame } from './modules/pitch-game.js';
import { RhythmModule } from './modules/rhythm.js';
import { MelodyModule } from './modules/melody.js';
import { store } from './state/store.js';

// Tab nav
const tabs = document.querySelectorAll('.tab-btn');
const panels = {
  pitch: document.getElementById('tab-pitch'),
  rhythm: document.getElementById('tab-rhythm'),
  melody: document.getElementById('tab-melody'),
  admin: document.getElementById('tab-admin'),
};
tabs.forEach(btn => btn.addEventListener('click', () => {
  tabs.forEach(b => b.setAttribute('aria-selected', String(b===btn)));
  Object.values(panels).forEach(p => p.hidden = true);
  panels[btn.dataset.tab].hidden = false;
  // Module-specific on-show hooks
  if(btn.dataset.tab==='rhythm'){
    const ex = store.currentRhythm();
    if(ex){ rhythmModule.renderPattern(ex.pattern, Number(tempoSlider.value)); }
  }
}));

// Mic setup and level meter
const btnMic = document.getElementById('btn-mic');
const levelCanvas = document.getElementById('level-meter');
const calibLabel = document.getElementById('calib-label');
const noiseGate = document.getElementById('noise-gate');
const glideAssist = document.getElementById('glide-assist');
// Player profile elements
const playerNameEl = document.getElementById('player-name');
const recLowBtn = document.getElementById('rec-low');
const recHighBtn = document.getElementById('rec-high');
const lowNoteEl = document.getElementById('low-note');
const highNoteEl = document.getElementById('high-note');
const saveProfileBtn = document.getElementById('save-profile');
const profileStatus = document.getElementById('profile-status');

let audio = null;
let raf = null;

btnMic.addEventListener('click', async () => {
  btnMic.disabled = true;
  try {
    audio = await initAudioEngine({ sampleRate: 44100 });
    loopMeter();
    btnMic.textContent = 'Microphone Enabled';
    calibLabel.textContent = 'Mic active — sing to see the meter move';
    // Prompt for player name if not set
    if(!(store.player && store.player.name)){
      const n = prompt('Enter your name');
      if(n){ store.setPlayer({ name: n }); if(playerNameEl) playerNameEl.value = n; }
    }
  } catch (e) {
    console.error(e);
    alert((e && e.message) ? e.message : 'Mic permission failed. Use HTTPS or localhost.');
    calibLabel.textContent = 'Permission blocked or unavailable. See console for details.';
    btnMic.disabled = false;
  }
});

// Attempt to ask for microphone permission on first load
async function askMicOnLoad(){
  try{
    if(!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return;
    // If already granted, resolve immediately
    let perm = null;
    try{ if(navigator.permissions && navigator.permissions.query){ perm = await navigator.permissions.query({ name: 'microphone' }); } }catch(e){ perm = null; }
    if(perm && perm.state === 'granted'){
      // Initialize engine immediately
      audio = await initAudioEngine({ sampleRate: 44100 });
      loopMeter();
      btnMic.textContent = 'Microphone Enabled';
      return;
    }
    // Prompt user for mic access; stop tracks after prompt
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    stream.getTracks().forEach(t=>t.stop());
    // Now init engine with our normal settings
    audio = await initAudioEngine({ sampleRate: 44100 });
    loopMeter();
    btnMic.textContent = 'Microphone Enabled';
  } catch(e){
    // If user denies or browser blocks, leave UI as-is; they can click the button later
    try{ console.warn('Auto mic request failed or was denied:', (e && e.message)? e.message : e); }catch(_e){}
  }
}

function loopMeter(){
  const ctx = levelCanvas.getContext('2d');
  const w=levelCanvas.width, h=levelCanvas.height;
  const draw = () => {
    const lvl = getLevel();
    ctx.clearRect(0,0,w,h);
    ctx.fillStyle = '#ffe2c4';
    ctx.fillRect(0,0,w,h);
    const val = Math.min(1, lvl*1.5);
    const color = val>0.66? '#f85149' : val>0.33? '#d29922' : '#2ea043';
    ctx.fillStyle = color;
    ctx.fillRect(0,0,w*val,h);
    raf = requestAnimationFrame(draw);
  };
  draw();
}

// Tolerances and settings persistence
const tolIds = {
  pitchGreen: document.getElementById('tol-pitch-green'),
  pitchYellow: document.getElementById('tol-pitch-yellow'),
  rhythmGreen: document.getElementById('tol-rhythm-green'),
  rhythmYellow: document.getElementById('tol-rhythm-yellow'),
  melodyGreen: document.getElementById('tol-melody-green'),
  melodyYellow: document.getElementById('tol-melody-yellow'),
};
document.getElementById('save-tolerances').addEventListener('click', () => {
  store.tolerance.pitch.green = Number(tolIds.pitchGreen.value);
  store.tolerance.pitch.yellow = Number(tolIds.pitchYellow.value);
  store.tolerance.rhythm.green = Number(tolIds.rhythmGreen.value);
  store.tolerance.rhythm.yellow = Number(tolIds.rhythmYellow.value);
  store.tolerance.melody.green = Number(tolIds.melodyGreen.value);
  store.tolerance.melody.yellow = Number(tolIds.melodyYellow.value);
  store.persist();
  alert('Tolerances saved');
});

document.getElementById('font-size').addEventListener('input', (e)=>{
  document.body.style.fontSize = `${e.target.value}px`;
});
document.getElementById('colorblind').addEventListener('change', (e)=>{
  document.body.classList.toggle('cb', e.target.checked);
});

// MIDI upload
const midiUpload = document.getElementById('midi-upload');
const midiSummary = document.getElementById('midi-summary');
midiUpload.addEventListener('change', async (e)=>{
  const file = e.target.files && e.target.files[0];
  if(!file) return;
  const buf = await file.arrayBuffer();
  const parsed = parseMIDI(new Uint8Array(buf));
  store.setExercisesFromMIDI(parsed);
  midiSummary.textContent = `Tracks: ${parsed.tracks.length}, time sig: ${parsed.timeSignatures.map(t=>`${t.n}/${t.d}`).join(', ') || 'n/a'}, tempos: ${parsed.tempos.map(t=>Math.round(60e6/t.usPerQ)).join(', ') || 'n/a'}`;
  // no longer using legacy pitch target dropdown
  populateMelodyExercises();
});

// Pitch game wiring
const pitchCanvas = document.getElementById('pitch-canvas');
const pitchWrap = document.getElementById('pitch-wrap');
const pitchReadout = document.getElementById('pitch-readout');
const pitchScoreEl = document.getElementById('pitch-score');
const pitchComboEl = document.getElementById('pitch-combo');
const pitchSeqInput = document.getElementById('pitch-seq');
const pitchSeqFile = document.getElementById('pitch-seq-file');
const pitchSeqLoad = document.getElementById('pitch-seq-load');
const pitchDiffSel = document.getElementById('pitch-difficulty');
const tonalitySelect = document.getElementById('tonality-select');

let pitchGame = null;
let customPitchSeq = null; // array of MIDI ints

function parseMidiList(text){
  if(!text) return [];
  return text.split(/[\s,]+/).map(s=>parseInt(s,10)).filter(n=>Number.isFinite(n) && n>=0 && n<=127);
}

pitchSeqLoad.addEventListener('click', async ()=>{
  let seq = parseMidiList(pitchSeqInput.value);
  if(!seq.length && pitchSeqFile.files && pitchSeqFile.files[0]){
    const txt = await pitchSeqFile.files[0].text();
    seq = parseMidiList(txt);
  }
  if(!seq.length){ alert('Provide MIDI note numbers (0–127), separated by spaces or commas.'); return; }
  customPitchSeq = seq;
  alert(`Loaded ${seq.length} notes for Pitch game.`);
});

// Initialize UI with stored profile
if(store.player && store.player.name && playerNameEl) playerNameEl.value = store.player.name;
if(store.player && store.player.lowMidi!=null && lowNoteEl) lowNoteEl.textContent = `Low: ${midiToName(store.player.lowMidi)}`;
if(store.player && store.player.highMidi!=null && highNoteEl) highNoteEl.textContent = `High: ${midiToName(store.player.highMidi)}`;
// (puppy feature removed)

// Record helpers
async function capturePitch(seconds=2.0){
  return new Promise(resolve=>{
    const start = performance.now();
    const vals=[];
    function step(){
      const hz = getPitchHz({ glideAssist: true, noiseGate: false });
      if(hz){ vals.push(hz); }
      if((performance.now()-start)/1000 < seconds){ requestAnimationFrame(step); } else {
        if(!vals.length) return resolve(null);
        const logs = vals.map(x=>Math.log(x)).sort((a,b)=>a-b);
        const mean = logs.reduce((a,b)=>a+b,0)/logs.length;
        const hzAvg = Math.exp(mean);
        // convert to nearest MIDI
        const midi = Math.round(69 + 12*Math.log2(hzAvg/440));
        resolve(midi);
      }
    }
    step();
  });
}

if(recLowBtn){ recLowBtn.addEventListener('click', async ()=>{
  profileStatus.textContent = 'Recording low note… sing your lowest comfortable note';
  const m = await capturePitch(2.0);
  if(m!=null){ store.setPlayer({ lowMidi: m }); lowNoteEl.textContent = `Low: ${midiToName(m)}`; profileStatus.textContent = 'Low note recorded.'; }
  else { profileStatus.textContent = 'Could not detect pitch. Try again.'; }
}); }
if(recHighBtn){ recHighBtn.addEventListener('click', async ()=>{
  profileStatus.textContent = 'Recording high note… sing your highest comfortable note';
  const m = await capturePitch(2.0);
  if(m!=null){ store.setPlayer({ highMidi: m }); highNoteEl.textContent = `High: ${midiToName(m)}`; profileStatus.textContent = 'High note recorded.'; }
  else { profileStatus.textContent = 'Could not detect pitch. Try again.'; }
}); }
if(saveProfileBtn){ saveProfileBtn.addEventListener('click', ()=>{
  const name = playerNameEl && playerNameEl.value ? playerNameEl.value.trim() : '';
  if(name) store.setPlayer({ name });
  profileStatus.textContent = 'Profile saved.';
}); }

// Play tonality scale (up then down) on selection
if(tonalitySelect){ tonalitySelect.addEventListener('change', function(){
  playTonalityScale(tonalitySelect.value);
}); }

function startPitchGame(){
  if(!audio){ alert('Enable microphone first'); return; }
  // Require name and vocal range
  if(!(store.player && store.player.name) || store.player.lowMidi==null || store.player.highMidi==null){
    alert('Please enter your name and record your vocal range (lowest & highest notes) in Microphone Setup before starting.');
    return;
  }
  hideGameOver(); hideStartOverlay();
  const tol = store.tolerance.pitch;
  const key = tonalitySelect ? tonalitySelect.value : 'C:maj';
  const seq = (customPitchSeq && customPitchSeq.length) ? customPitchSeq : generateTonalitySequence(key, 20);
  pitchGame = new PitchGame({ canvas: pitchCanvas, tolerance: tol, difficulty: pitchDiffSel.value, sequence: seq, onComplete: showPassOverlay, tonality: key });
  pitchGame.start();
  loopPitch();
}

function loopPitch(){
  let last = performance.now();
  const frame = () => {
    if(!(pitchGame && pitchGame.running)) return;
    const now = performance.now();
    const dt = (now - last) / 1000;
    last = now;

    const hz = getPitchHz({ glideAssist: glideAssist.checked, noiseGate: noiseGate.checked });
    const target = pitchGame.getCurrentTargetHz();

    let devCents = null;
    if(hz && target){ devCents = centsFrom(hz, target); }

    pitchGame.update({ dt, hz, devCents });
    pitchReadout.textContent = hz ? `${hzToMidiName(hz)}, ${devCents>0?'+':''}${(devCents!=null?devCents.toFixed(0):'')} cents` : '—';
    pitchScoreEl.textContent = `Score: ${pitchGame.score}`;
    pitchComboEl.textContent = `Combo: ${pitchGame.combo}`;
    if(pitchGame.gameOver){ showGameOver(); }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

// Game Over overlay (DOM)
let pitchGO = null;
function showGameOver(){
  if(pitchGO){ pitchGO.style.display='flex'; return; }
  const div = document.createElement('div');
  div.className = 'gameover-overlay';
  // defensive inline styles for centering and coverage
  Object.assign(div.style, { position:'absolute', top:'0', left:'0', right:'0', bottom:'0', display:'flex', alignItems:'center', justifyContent:'center' });
  const card = document.createElement('div'); card.className = 'gameover-card';
  const title = document.createElement('div'); title.className='title'; title.textContent='Game Over';
  const btn = document.createElement('button'); btn.className='restart'; btn.textContent='Restart';
  // Always regenerate columns based on current key and settings
  btn.addEventListener('click', ()=>{ hideGameOver(); startPitchGame(); });
  card.appendChild(title); card.appendChild(btn); div.appendChild(card);
  pitchWrap.appendChild(div); pitchGO = div; div.style.display='flex';
}
function hideGameOver(){ if(pitchGO) pitchGO.style.display='none'; }

// Tonality-based random sequence generator (within G2..C6)
function generateTonalitySequence(key, count){
  const [rootStr, mode] = key.split(':');
  const rootPc = nameToPc(rootStr || 'C');
  // Harmonic minor for minor keys: raised 7th
  const scale = (mode==='min') ? [0,2,3,5,7,8,11] : [0,2,4,5,7,9,11];
  const pcs = scale.map(s => (rootPc + s) % 12);
  // Use player vocal range if available; else default C3..C5
  const vr = store.player || {};
  let minMidi = (vr.lowMidi!=null)? vr.lowMidi : 48;
  let maxMidi = (vr.highMidi!=null)? vr.highMidi : 72;
  // also clip to game mapping bounds (G2..C6)
  minMidi = Math.max(minMidi, 43); maxMidi = Math.min(maxMidi, 84);
  const cands = [];
  for(let m=minMidi; m<=maxMidi; m++){
    if(pcs.includes(((m%12)+12)%12)) cands.push(m);
  }
  // First note must be tonic between C3..B3
  let lowTonic = findLowTonicMidi(rootPc);
  // transpose tonic by octaves to fit vocal range
  while(lowTonic < minMidi) lowTonic += 12;
  while(lowTonic > maxMidi) lowTonic -= 12;
  if(lowTonic < minMidi || lowTonic > maxMidi){
    // fallback: pick closest tonic within range
    const candidates=[lowTonic-12, lowTonic, lowTonic+12].filter(m=>m>=minMidi&&m<=maxMidi);
    if(candidates.length) lowTonic = candidates.reduce((a,b)=> Math.abs(b-(minMidi+maxMidi)/2) < Math.abs(a-(minMidi+maxMidi)/2)? b:a, candidates[0]);
    else lowTonic = minMidi; // last resort
  }
  const seq = [lowTonic];
  let prev = lowTonic;
  for(let i=1;i<count;i++){
    // Restrict next pitch to be within an octave of previous
    let allowed = cands.filter(m => Math.abs(m - prev) <= 12);
    // Do not allow immediate repeats
    allowed = allowed.filter(m => m !== prev);
    let pool = allowed.length ? allowed : cands.filter(m=>m!==prev);
    if(!pool.length) pool = cands; // final fallback
    const next = pool[Math.floor(Math.random()*pool.length)];
    seq.push(next);
    prev = next;
  }
  return seq;
}
function nameToPc(name){
  const map = {C:0,'C#':1,Db:1,D:2,'D#':3,Eb:3,E:4,F:5,'F#':6,Gb:6,G:7,'G#':8,Ab:8,A:9,'A#':10,Bb:10,B:11};
  var key = (name||'C').trim();
  return typeof map[key] === 'number' ? map[key] : 0;
}

// --- Tonality demo player ---
let scaleAudio = null;
function playTonalityScale(key){
  try{
    const [rootStr, mode] = key.split(':');
    const rootPc = nameToPc(rootStr||'C');
    // choose tonic from player range if available; else C3..B3
    let lowTonic = findLowTonicMidi(rootPc);
    if(store.player && store.player.lowMidi!=null && store.player.highMidi!=null){
      let minMidi = Math.max(store.player.lowMidi, 43);
      let maxMidi = Math.min(store.player.highMidi, 84);
      while(lowTonic < minMidi) lowTonic += 12;
      while(lowTonic > maxMidi) lowTonic -= 12;
    }
    const steps = (mode==='min') ? [0,2,3,5,7,8,11,12] : [0,2,4,5,7,9,11,12]; // harmonic minor up
    const up = steps.map(s=> lowTonic + s);
    const down = steps.slice(0,-1).reverse().map(s=> lowTonic + s); // exclude top tonic duplicate
    // Play the high tonic twice before descending
    const highTonic = up[up.length-1];
    const seq = up.concat([highTonic], down);
    if(!scaleAudio){ scaleAudio = new (window.AudioContext||window.webkitAudioContext)(); }
    const ctx = scaleAudio; const t0 = ctx.currentTime + 0.05;
    // Legato timing: sustain duration equals onset interval
    const onsetInterval = 0.45; // time between note starts (attacks)
    const noteDur = onsetInterval + 0.1; // slightly longer sustain than onset interval
    seq.forEach((m, i)=>{
      const f = 440*Math.pow(2,(m-69)/12);
      scheduleBeep(ctx, t0 + i*onsetInterval, noteDur, f);
    });
  }catch(e){ try{ console.warn('Scale demo failed:', (e && e.message)? e.message : e); }catch(_e){} }
}
function scheduleBeep(ctx, t, dur, freq){
  const o=ctx.createOscillator(); const g=ctx.createGain();
  o.type='sine'; o.frequency.setValueAtTime(freq, t);
  o.connect(g).connect(ctx.destination);
  // ADSR envelope with a longer sustain
  const attack = 0.04;
  const release = 0.12;
  const sustainStart = t + attack;
  const sustainEnd = Math.max(t + attack, t + dur - release);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.22, sustainStart);
  g.gain.setValueAtTime(0.22, sustainStart);
  g.gain.setValueAtTime(0.22, sustainEnd);
  g.gain.exponentialRampToValueAtTime(0.0001, sustainEnd + release);
  o.start(t); o.stop(sustainEnd + release + 0.02);
}

function findLowTonicMidi(rootPc){
  // choose tonic between C3(48) and B3(59)
  for(let m=48;m<=59;m++){ if(((m%12)+12)%12 === ((rootPc%12)+12)%12) return m; }
  // fallback to closest within C3..B3
  return 48;
}

// Pass overlay (shown after completing randomized sequence)
let passOL = null;
function showPassOverlay(){
  if(customPitchSeq && customPitchSeq.length) return; // only for randomized runs
  if(passOL){ passOL.style.display='flex'; return; }
  const div = document.createElement('div'); div.className='gameover-overlay';
  Object.assign(div.style,{position:'absolute',top:'0',left:'0',right:'0',bottom:'0',display:'flex',alignItems:'center',justifyContent:'center'});
  const card = document.createElement('div'); card.className='gameover-card';
  const title = document.createElement('div'); title.className='title'; title.textContent='You Pass! 🎉';
  const btn = document.createElement('button'); btn.className='restart'; btn.textContent='Restart';
  btn.addEventListener('click', ()=>{ div.style.display='none'; startPitchGame(); });
  card.appendChild(title); card.appendChild(btn); div.appendChild(card); pitchWrap.appendChild(div); passOL = div; div.style.display='flex';
}

// Start overlay (DOM) — centered Start button same size as Restart
let pitchSO = null; let startOverlayShown = false;
function showStartOverlay(){
  if(startOverlayShown) return; // only on first load
  startOverlayShown = true;
  const div = document.createElement('div');
  div.className = 'gameover-overlay';
  Object.assign(div.style, { position:'absolute', top:'0', left:'0', right:'0', bottom:'0', display:'flex', alignItems:'center', justifyContent:'center' });
  const card = document.createElement('div'); card.className='gameover-card';
  const btn = document.createElement('button'); btn.className='restart'; btn.textContent='Start';
  btn.addEventListener('click', ()=>{ startPitchGame(); });
  card.appendChild(btn); div.appendChild(card);
  pitchWrap.appendChild(div); pitchSO = div; div.style.display='flex';
}
function hideStartOverlay(){ if(pitchSO) pitchSO.style.display='none'; }

// Rhythm wiring
const rhythmCanvas = document.getElementById('rhythm-canvas');
const tempoSlider = document.getElementById('rhythm-tempo');
const tempoVal = document.getElementById('tempo-val');
const btnRhythmPreview = document.getElementById('rhythm-preview');
const btnRhythmPractice = document.getElementById('rhythm-practice');
const rhythmAvg = document.getElementById('rhythm-avg');
const rhythmDrift = document.getElementById('rhythm-drift');
const rhythmModule = new RhythmModule({ canvas: rhythmCanvas });
tempoSlider.addEventListener('input', ()=>{
  tempoVal.textContent = `${tempoSlider.value} BPM`;
});
// Initialize tempo label and draw default pattern when app loads
tempoVal.textContent = `${tempoSlider.value} BPM`;
const _initRhythm = store.currentRhythm();
if(_initRhythm){ rhythmModule.renderPattern(_initRhythm.pattern, Number(tempoSlider.value)); }
btnRhythmPreview.addEventListener('click', ()=>{
  const ex = store.currentRhythm();
  if(!ex){ alert('Upload/select a rhythm (Admin)'); return; }
  rhythmModule.preview({ exercise: ex, bpm: Number(tempoSlider.value) });
});
btnRhythmPractice.addEventListener('click', ()=>{
  if(!audio){ alert('Enable microphone first'); return; }
  const ex = store.currentRhythm();
  if(!ex){ alert('Upload/select a rhythm (Admin)'); return; }
  rhythmModule.practice({
    exercise: ex,
    bpm: Number(tempoSlider.value),
    getOnsets: () => getOnsetEvents(),
    tolerance: store.tolerance.rhythm,
    onDone: (stats)=>{
      rhythmAvg.textContent = `Avg error: ${stats.avgErrorMs.toFixed(0)} ms`;
      rhythmDrift.textContent = `Tempo drift: ${(stats.tempoDriftPct*100).toFixed(1)}%`;
      store.addAnalytics({ type:'rhythm', ...stats });
    }
  });
});

// Melody wiring
const melodyCanvas = document.getElementById('melody-canvas');
const melodySel = document.getElementById('melody-exercise');
const btnMelodyStart = document.getElementById('melody-start');
const btnMelodyStop = document.getElementById('melody-stop');
const melodyBubble = document.getElementById('melody-bubble');
const melodyPhrase = document.getElementById('melody-phrase');
const melodyModule = new MelodyModule({ canvas: melodyCanvas, bubbleEl: melodyBubble });

function populateMelodyExercises(){
  melodySel.innerHTML = '';
  store.melodies().forEach((m,i)=>{
    const el = document.createElement('option');
    el.value=String(i); el.textContent = m.name;
    melodySel.appendChild(el);
  });
}
populateMelodyExercises();

btnMelodyStart.addEventListener('click', ()=>{
  if(!audio){ alert('Enable microphone first'); return; }
  const m = store.melodies()[Number(melodySel.value)] || store.melodies()[0];
  if(!m){ alert('Upload/select a melody (Admin)'); return; }
  btnMelodyStart.disabled = true; btnMelodyStop.disabled = false;
  melodyModule.start({ melody:m, tolerance: store.tolerance.melody });
  loopMelody(m);
});
btnMelodyStop.addEventListener('click', ()=>{
  btnMelodyStart.disabled = false; btnMelodyStop.disabled = true;
  const stats = melodyModule.stop();
  if(stats){
    melodyPhrase.textContent = `Phrase avg: ${stats.avgCents.toFixed(0)} cents`;
    store.addAnalytics({ type:'melody', ...stats });
  }
});

function loopMelody(melody){
  let last = performance.now();
  const frame = () => {
    if(!melodyModule.running) return;
    const now = performance.now();
    const dt = (now - last)/1000; last=now;
    const hz = getPitchHz({ glideAssist: glideAssist.checked, noiseGate: noiseGate.checked });
    melodyModule.update({ dt, hz });
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

// Analytics render (local only)
const analyticsEl = document.getElementById('analytics');
const profilesEl = document.getElementById('player-profiles');
function renderAnalytics(){
  const a = store.analytics;
  analyticsEl.innerHTML = a.slice(-10).map((x)=>{
    if(x.type==='rhythm') return `Rhythm avg ${x.avgErrorMs.toFixed(0)}ms drift ${(x.tempoDriftPct*100).toFixed(1)}%`;
    if(x.type==='melody') return `Melody avg ${x.avgCents.toFixed(0)}c`;
    if(x.type==='pitch') return `Pitch score ${x.score}`;
    return JSON.stringify(x);
  }).join('<br/>');
  if(profilesEl){
    const p = store.player || {};
    const range = (p.lowMidi!=null && p.highMidi!=null) ? `${midiToName(p.lowMidi)} - ${midiToName(p.highMidi)}` : '—';
    profilesEl.textContent = p.name ? `${p.name}: ${range}` : '—';
  }
}
setInterval(renderAnalytics, 1000);

// Initial tolerances UI load
tolIds.pitchGreen.value = store.tolerance.pitch.green;
tolIds.pitchYellow.value = store.tolerance.pitch.yellow;
tolIds.rhythmGreen.value = store.tolerance.rhythm.green;
tolIds.rhythmYellow.value = store.tolerance.rhythm.yellow;
tolIds.melodyGreen.value = store.tolerance.melody.green;
tolIds.melodyYellow.value = store.tolerance.melody.yellow;

// Signal boot success for diagnostics banner
window.__ETG_LOADED = true;
// Show centered Start overlay on first load
showStartOverlay();
// Ask for microphone access on load to streamline start
askMicOnLoad();

// Utility: MIDI -> name (sharps)
function midiToName(m){
  const names=['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'];
  const name=names[((m%12)+12)%12]; const oct=Math.floor(m/12)-1; return `${name}${oct}`;
}
