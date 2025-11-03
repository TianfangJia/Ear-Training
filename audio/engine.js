import { yinPitch, smoothPitchHz } from './pitch.js';
import { onsetFlux } from './onset.js';

let audioCtx = null;
let micNode = null;
let analyser = null;
let freqAnalyser = null;
let timeBuf = null;
let procBuf = null; // processed buffer with pre-gain
let freqBuf = null;

let lastPitches = [];
let lastFlux = [];
let onsetEvents = [];
let lastOnsetTime = 0;

export async function initAudioEngine({ sampleRate }={}){
  if(!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia){
    throw new Error('getUserMedia is not available. Use HTTPS or localhost.');
  }
  // Create AudioContext on user gesture and resume to satisfy autoplay policies
  const Ctx = window.AudioContext || window.webkitAudioContext;
  audioCtx = sampleRate ? new Ctx({ sampleRate }) : new Ctx();
  // iOS/Safari unlock: play a tiny silent buffer
  try{
    const unlock = audioCtx.createBufferSource();
    unlock.buffer = audioCtx.createBuffer(1, 1, audioCtx.sampleRate);
    unlock.connect(audioCtx.destination); unlock.start(0);
  }catch{}
  await audioCtx.resume();

  const constraints = { audio: { echoCancellation:false, noiseSuppression:true, autoGainControl:false }, video:false };
  let stream;
  try{ stream = await navigator.mediaDevices.getUserMedia(constraints); }
  catch(e){
    // retry with relaxed constraints
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  }
  micNode = audioCtx.createMediaStreamSource(stream);
  analyser = audioCtx.createAnalyser();
  analyser.fftSize = 2048;
  analyser.smoothingTimeConstant = 0.0; // raw for pitch
  timeBuf = new Float32Array(analyser.fftSize);
  micNode.connect(analyser);

  freqAnalyser = audioCtx.createAnalyser();
  freqAnalyser.fftSize = 2048;
  freqAnalyser.smoothingTimeConstant = 0.5; // smoother for flux
  freqBuf = new Uint8Array(freqAnalyser.frequencyBinCount);
  micNode.connect(freqAnalyser);
  return { audioCtx };
}

export function getLevel(){
  if(!analyser) return 0;
  analyser.getFloatTimeDomainData(timeBuf);
  let sum=0; for(let i=0;i<timeBuf.length;i++){ const v=timeBuf[i]; sum += v*v; }
  const rms = Math.sqrt(sum/timeBuf.length);
  return rms;
}

export function getPitchHz({ glideAssist=true, noiseGate=false }={}){
  if(!analyser) return null;
  analyser.getFloatTimeDomainData(timeBuf);
  const rms = getRms(timeBuf);
  if(noiseGate && rms<0.01){ lastPitches.length=0; return null; }
  // Apply pre-gain (~1.5x) to aid low notes; clamp to [-1,1]
  if(!procBuf || procBuf.length!==timeBuf.length) procBuf = new Float32Array(timeBuf.length);
  const preGain = 1.5;
  for(let i=0;i<timeBuf.length;i++){
    const v = timeBuf[i]*preGain; procBuf[i] = v>1?1: v<-1? -1: v;
  }
  const hz = yinPitch(procBuf, getSampleRate());
  const t = audioTime();
  const conf = rms;
  if(hz){ lastPitches.push({ t, hz, conf }); if(lastPitches.length>60) lastPitches.shift(); }
  const sm = smoothPitchHz(lastPitches, { windowMs: glideAssist? 220: 80 });
  // Fallback to the most recent detected pitch so UI keeps following
  if(sm) return sm;
  return lastPitches.length? lastPitches[lastPitches.length-1].hz : null;
}

export function getOnsetEvents(){
  if(!freqAnalyser) return onsetEvents;
  freqAnalyser.getByteFrequencyData(freqBuf);
  const t = audioTime();
  const fluxVal = onsetFlux(freqBuf);
  lastFlux.push({ t, flux: fluxVal });
  if(lastFlux.length>64) lastFlux.shift();
  const thr = movingMedian(lastFlux.map(x=>x.flux)) + movingStd(lastFlux.map(x=>x.flux))*1.5;
  const lastObj = lastFlux[lastFlux.length-1];
  const last = lastObj && typeof lastObj.flux !== 'undefined' ? lastObj.flux : 0;
  if(last>thr && (t-lastOnsetTime)>0.08){ // 80ms refractory
    lastOnsetTime = t;
    onsetEvents.push({ t });
    if(onsetEvents.length>512) onsetEvents.shift();
  }
  return onsetEvents;
}

export function clearOnsets(){ onsetEvents.length=0; }

export function getSampleRate(){ return (audioCtx && audioCtx.sampleRate) ? audioCtx.sampleRate : 44100; }
export function audioTime(){ return (audioCtx && audioCtx.currentTime) ? audioCtx.currentTime : performance.now()/1000; }

function getRms(buf){ let s=0; for(let i=0;i<buf.length;i++){ s+=buf[i]*buf[i]; } return Math.sqrt(s/buf.length); }
function movingMedian(arr){ const a=[...arr].sort((x,y)=>x-y); const n=a.length; if(!n) return 0; const mid=Math.floor(n/2); return n%2? a[mid] : (a[mid-1]+a[mid])/2; }
function movingStd(arr){ if(arr.length<2) return 0; const m = arr.reduce((a,b)=>a+b,0)/arr.length; const v = arr.reduce((a,b)=>a+(b-m)*(b-m),0)/(arr.length-1); return Math.sqrt(v); }
