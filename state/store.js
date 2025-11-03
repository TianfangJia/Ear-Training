const LS_KEY = 'etg-store-v1';

const defaults = {
  tolerance: {
    pitch: { green:35, yellow:75 },
    rhythm: { green:30, yellow:80 },
    melody: { green:25, yellow:60 },
  },
  exercises: {
    pitch: [ { name:'C4', midi:60 }, { name:'E4', midi:64 }, { name:'G4', midi:67 } ],
    rhythm: [ { name:'Simple 4/4', pattern:[ {startBeat:0,durBeat:1},{startBeat:1,durBeat:1},{startBeat:2,durBeat:1},{startBeat:3,durBeat:1} ], totalBeats:4 } ],
    melody: [ { name:'C major 5-note', notes:[
      { midi:60, hz:261.63, t0:0, t1:0.6 },
      { midi:62, hz:293.66, t0:0.6, t1:1.2 },
      { midi:64, hz:329.63, t0:1.2, t1:1.8 },
      { midi:65, hz:349.23, t0:1.8, t1:2.4 },
      { midi:67, hz:392.00, t0:2.4, t1:3.0 },
    ] } ],
  },
  player: { name: "", lowMidi: null, highMidi: null },
  analytics: [],
};

function load(){
  try{ const raw = localStorage.getItem(LS_KEY); if(!raw) return JSON.parse(JSON.stringify(defaults)); return JSON.parse(raw); }catch{ return JSON.parse(JSON.stringify(defaults)); }
}
function save(state){ try{ localStorage.setItem(LS_KEY, JSON.stringify(state)); }catch{} }

export const store = {
  ...load(),
  persist(){ save(this); },
  setExercisesFromMIDI(parsed){
    if(parsed && parsed.pitchExercises && parsed.pitchExercises.length) this.exercises.pitch = parsed.pitchExercises.map(p=>({ name: p.name||`Pitch ${p.midi}`, midi: p.midi }));
    if(parsed && parsed.rhythmExercises && parsed.rhythmExercises.length) this.exercises.rhythm = parsed.rhythmExercises;
    if(parsed && parsed.melodyExercises && parsed.melodyExercises.length) this.exercises.melody = parsed.melodyExercises;
    this.persist();
  },
  pitchTargets(){ return this.exercises.pitch; },
  currentRhythm(){ return this.exercises.rhythm[0]; },
  melodies(){ return this.exercises.melody; },
  addAnalytics(entry){ this.analytics.push({ ts: Date.now(), ...entry }); if(this.analytics.length>200) this.analytics.shift(); this.persist(); },
  setPlayer(profile){ this.player = Object.assign({}, (this.player||{}), profile); this.persist(); },
};
