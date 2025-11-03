// Pitch helpers and YIN pitch detection (simplified)

const A4 = 440;

export function hzToMidi(hz){
  return 69 + 12*Math.log2(hz/440);
}
export function midiToHz(n){
  return 440*Math.pow(2,(n-69)/12);
}
export function hzToMidiName(hz){
  if(!hz) return '—';
  const n = Math.round(hzToMidi(hz));
  const names = ['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'];
  const name = names[((n%12)+12)%12];
  const oct = Math.floor(n/12)-1;
  return `${name}${oct}`;
}
export function centsFrom(measured, target){
  return 1200*Math.log2(measured/target);
}

// YIN algorithm (simplified CMND)
export function yinPitch(buf, sampleRate){
  // Broadened range so typical voices are reliably tracked
  const minF=60, maxF=1200;
  const minTau = Math.floor(sampleRate/maxF);
  const maxTau = Math.floor(sampleRate/minF);
  const N = Math.min(buf.length, 2048);
  const d = new Float32Array(maxTau+1);
  d[0]=0;
  for(let tau=1; tau<=maxTau; tau++){
    let sum=0;
    for(let i=0;i<N-tau;i++){
      const diff = buf[i]-buf[i+tau];
      sum += diff*diff;
    }
    d[tau]=sum;
  }
  const cmnd = new Float32Array(maxTau+1);
  cmnd[0]=1; let running=0;
  for(let tau=1; tau<=maxTau; tau++){
    running += d[tau];
    cmnd[tau] = d[tau] * tau / (running || 1);
  }
  let tau= minTau; let bestTau=-1; const thresh=0.1;
  while(tau<=maxTau){
    if(cmnd[tau] < thresh){
      // parabolic interpolation near minimum
      while(tau+1<=maxTau && cmnd[tau+1] < cmnd[tau]) tau++;
      bestTau = tau;
      break;
    }
    tau++;
  }
  if(bestTau<0){
    // take global minimum within range
    let min=1e9; let idx=-1;
    for(let t=minTau;t<=maxTau;t++){ if(cmnd[t]<min){min=cmnd[t]; idx=t;} }
    bestTau=idx;
  }
  if(bestTau>0){
    // refine with parabolic interpolation
    const x0 = bestTau>1? cmnd[bestTau-1] : cmnd[bestTau];
    const x1 = cmnd[bestTau];
    const x2 = bestTau+1<=maxTau? cmnd[bestTau+1] : cmnd[bestTau];
    const denom = (x0 - 2*x1 + x2);
    const shift = denom!==0? 0.5*(x0-x2)/denom : 0;
    const tauEst = bestTau + shift;
    const f = sampleRate / tauEst;
    if(f>=minF && f<=maxF) return f;
  }
  return null;
}

export function smoothPitchHz(series, { windowMs=200 }={}){
  if(!series.length) return null;
  const now = series[series.length-1].t;
  const w = windowMs/1000;
  const slice = series.filter(p=> now-p.t <= w && p.conf>0.005);
  if(!slice.length) return null;
  // Constant averaging in cents-space (log Hz) with light outlier rejection
  const logs = slice.map(p=>Math.log(p.hz)).sort((a,b)=>a-b);
  let start = 0, end = logs.length;
  if(logs.length >= 6){ // trim 10% from each side for robustness
    const trim = Math.floor(logs.length*0.1);
    start = trim; end = logs.length - trim;
  }
  let sum = 0; for(let i=start;i<end;i++) sum += logs[i];
  const mean = sum / Math.max(1, end-start);
  return Math.exp(mean);
}
