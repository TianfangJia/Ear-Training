Ear Training Game (Web Prototype)

Overview
- Single-page web prototype for Pitch, Rhythm, and Melody modules.
- Local-only processing: Web Audio API for mic input and analysis, Canvas for visuals.
- Admin can upload MIDI to seed exercises and adjust tolerances.

Run Locally
- Use a local HTTP server (required for getUserMedia microphone):
  - Python 3: `cd web && python3 -m http.server 5173`
  - Node (serve): `npx serve web -l 5173`
- Open `http://localhost:5173/` (or the printed URL).
- Click “Enable Microphone”, then try each module.

Latency Notes
- Analysis window 2048 @ 44.1 kHz (~46 ms) with zero smoothing; glide assist (120 ms) improves stability. End-to-end typical < 50–60 ms on modern browsers.
- For stricter latency, reduce `analyser.fftSize` to 1024 and adjust thresholds.

Modules
Pitch (Flappy-Pitch)
- Real-time YIN-based pitch; bird y-position maps to cents deviation.
- Tolerance bands (default): Green ≤ 20c, Yellow ≤ 50c, Red > 50c.
- Score: time in Green/Yellow while passing pipes; combo increments on sustained Green.

Rhythm (Metronome + Imitation)
- Preview: count-in + synthesized drum line from exercise pattern.
- Practice: spectral-flux onset detection; events matched to expected onsets.
- Tolerance (default): Green ≤ 30 ms, Yellow ≤ 80 ms.
- Post-take: average timing error, estimated tempo drift, colored hits.

Melody (Contour vs MIDI)
- Continuous pitch contour over MIDI reference lines; color per instantaneous cents band.
- Dwell logic (~120 ms) reduces flicker; bubble hints for too high/low.
- Post-take: phrase average cents error.

MIDI Ingestion (Admin)
- Minimal SMF parser (format 0/1): header, tempo 0x51, time signature 0x58, note on/off.
- Converts to:
  - Pitch exercises: unique note set per track.
  - Rhythm: onset grid (startBeat + durBeat) from notes.
  - Melody: monophonic note list with t0/t1 in seconds.

Accuracy & Smoothing
- Pitch: YIN CMND + median log-hz smoothing (100–150 ms glide assist optional).
- Rhythm: spectral flux with adaptive threshold (median + 1.5σ) and 80 ms refractory.
- Melody: sliding 120 ms window dwell before counting toward stats.

Accessibility
- Adjustable font size; color-blind accent option.
- Status colors and captions near visuals.

Data Privacy
- No raw audio recorded or uploaded; only analysis features held in memory. LocalStorage holds tolerances, exercises, and analytics summaries.

Data Schema (Simplified)
- Pitch exercises: `{ name, midi }[]`
- Rhythm: `{ name, pattern:[{ startBeat, durBeat }], totalBeats }[]`
- Melody: `{ name, notes:[{ midi, hz, t0, t1 }] }[]`
- Tolerances: `{ pitch:{green,yellow}, rhythm:{green,yellow}, melody:{green,yellow} }`

Dev Tips
- Tweak FFT size and smoothing in `audio/engine.js`.
- Adjust pitch sensitivity mapping in `modules/pitch-game.js` (`pxPerCent`).
- Expand MIDI parsing in `midi/parser.js` (markers, channels, track names).

