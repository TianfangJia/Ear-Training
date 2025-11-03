// Simple spectral flux onset detection on byte magnitude spectrum

let lastSpec = null;
export function onsetFlux(byteMag){
  if(!lastSpec){ lastSpec = new Uint8Array(byteMag); return 0; }
  let flux = 0;
  for(let i=0;i<byteMag.length;i++){
    const diff = byteMag[i] - lastSpec[i];
    if(diff>0) flux += diff;
  }
  lastSpec.set(byteMag);
  return flux / (byteMag.length*255);
}

