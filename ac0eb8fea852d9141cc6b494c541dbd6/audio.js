// Synthesized choir pad + bells. No audio files; starts only from a user tap.
let ctx = null, master, verb, choirBus, chordTimer = null, voices = [];
const CHORDS = [ // D minor modal: Dm, Bb, F, C, Gm, Dm(sus)
  [50, 57, 62, 65, 69], [46, 53, 58, 62, 65], [41, 53, 57, 60, 65], [48, 55, 60, 64, 67], [43, 55, 58, 62, 67], [50, 57, 62, 64, 69]];
const mtof = m => 440 * Math.pow(2, (m - 69) / 12);
function impulse(sec, decay) {
  const len = ctx.sampleRate * sec, buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let c = 0; c < 2; c++) { const d = buf.getChannelData(c);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay); }
  return buf;
}
function makeVoice(i) {
  // two detuned saws -> "ah" formants -> gain
  const g = ctx.createGain(); g.gain.value = 0;
  const f1 = ctx.createBiquadFilter(), f2 = ctx.createBiquadFilter(), f3 = ctx.createBiquadFilter();
  f1.type = f2.type = f3.type = "bandpass";
  f1.frequency.value = 730; f2.frequency.value = 1090; f3.frequency.value = 2440;
  f1.Q.value = 9; f2.Q.value = 11; f3.Q.value = 14;
  const mix = ctx.createGain(); mix.gain.value = 1;
  const oscs = [-7, 6].map(det => { const o = ctx.createOscillator(); o.type = "sawtooth"; o.detune.value = det + (i * 3 % 5); o.connect(mix); o.start(); return o; });
  const vib = ctx.createOscillator(), vg = ctx.createGain(); vib.frequency.value = 4.6 + i * .37; vg.gain.value = 4; vib.connect(vg); oscs.forEach(o => vg.connect(o.detune)); vib.start();
  [f1, f2, f3].forEach((f, k) => { mix.connect(f); const fg = ctx.createGain(); fg.gain.value = [1, .55, .22][k]; f.connect(fg); fg.connect(g); });
  g.connect(choirBus);
  return { g, oscs };
}
function setChord(n, t) {
  const ch = CHORDS[n % CHORDS.length];
  voices.forEach((v, i) => { const f = mtof(ch[i]);
    v.oscs.forEach(o => o.frequency.setTargetAtTime(f, t, 0.9));
    v.g.gain.cancelScheduledValues(t); v.g.gain.setTargetAtTime(i === 0 ? .2 : .13, t, 1.6); });
}
export function startAudio() {
  if (ctx) { ctx.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
  ctx = new AC();
  master = ctx.createGain(); master.gain.value = 0; master.connect(ctx.destination);
  verb = ctx.createConvolver(); verb.buffer = impulse(5.5, 2.6);
  const wet = ctx.createGain(); wet.gain.value = .85; verb.connect(wet); wet.connect(master);
  choirBus = ctx.createGain(); choirBus.gain.value = .12;
  const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 2600;
  choirBus.connect(lp); lp.connect(verb); const dry = ctx.createGain(); dry.gain.value = .25; lp.connect(dry); dry.connect(master);
  // slow breathing swell
  const lfo = ctx.createOscillator(), lg = ctx.createGain(); lfo.frequency.value = .07; lg.gain.value = .045; lfo.connect(lg); lg.connect(choirBus.gain); lfo.start();
  voices = [0, 1, 2, 3, 4].map(makeVoice);
  let n = 0; setChord(n, ctx.currentTime);
  chordTimer = setInterval(() => setChord(++n, ctx.currentTime), 9000);
  master.gain.setTargetAtTime(.9, ctx.currentTime, 2.5);
}
export function setMuted(m) {
  if (!ctx) return;
  master.gain.cancelScheduledValues(ctx.currentTime);
  master.gain.setTargetAtTime(m ? 0 : .9, ctx.currentTime, m ? .25 : 1.2);
  if (!m) ctx.resume();
}
export function bell(pitch = 1, vol = .5) {
  if (!ctx) return;
  const t = ctx.currentTime, base = 196 * pitch, out = ctx.createGain(); out.gain.value = vol; out.connect(verb);
  const dry = ctx.createGain(); dry.gain.value = .35; out.connect(dry); dry.connect(master);
  [[.5, 1, 7], [1, .7, 5], [1.19, .45, 3.5], [1.5, .4, 3], [2, .32, 2.4], [2.51, .2, 1.8], [2.66, .16, 1.6], [3.01, .12, 1.2], [4.1, .07, .8]].forEach(([r, a, d]) => {
    const o = ctx.createOscillator(), g = ctx.createGain(); o.type = "sine"; o.frequency.value = base * r * (1 + (Math.random() - .5) * .002);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(a, t + .004); g.gain.exponentialRampToValueAtTime(.0001, t + d * (pitch < 1 ? 1.6 : 1));
    o.connect(g); g.connect(out); o.start(t); o.stop(t + d * 1.7);
  });
}
export const audioReady = () => !!ctx;
