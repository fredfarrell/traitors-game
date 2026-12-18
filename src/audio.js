// Music and sound, made in the browser with Web Audio: no sound files.
//
//   music.play("castle")      crossfade to a scene's track (see TRACKS)
//   sfx.bell(), sfx.banish()  one-shot effects
//   sfx.blip(speaker, ch)     the dialogue voice: a short beep per letter,
//                             pitched per speaker, as in Phoenix Wright
//   toggleSound()             M key; remembered in localStorage
//
// Browsers only allow sound after the player has pressed a key or clicked,
// so nothing plays until then; the track asked for so far starts at once.

const STORE = "traitors-sound";
const MUSIC_LEVEL = 0.6;  // the music sits under the dialogue
const SFX_LEVEL = 0.85;
let ctx = null;
let master, musicBus, sfxBus, noiseBuf;
let pulse = {};
let enabled = localStorage.getItem(STORE) !== "off";
let wanted = null;   // the track the game has asked for
let current = null;  // { name, gain, timer }

function init() {
  if (ctx) return true;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return false;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = enabled ? 0.9 : 0;
  master.connect(ctx.destination);
  musicBus = ctx.createGain(); musicBus.gain.value = MUSIC_LEVEL; musicBus.connect(master);
  sfxBus = ctx.createGain(); sfxBus.gain.value = SFX_LEVEL; sfxBus.connect(master);
  // white noise for drums and rustles
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  // pulse waves (the NES duty cycles) from their Fourier series
  for (const duty of [0.125, 0.25, 0.5]) {
    const n = 64, re = new Float32Array(n), im = new Float32Array(n);
    for (let k = 1; k < n; k++) im[k] = (2 / (k * Math.PI)) * Math.sin(k * Math.PI * duty);
    pulse[duty] = ctx.createPeriodicWave(re, im);
  }
  return true;
}

function unlock() {
  if (!init()) return;
  if (ctx.state === "suspended") ctx.resume();
  if (wanted && (!current || current.name !== wanted)) startTrack(wanted);
}
for (const ev of ["pointerdown", "keydown", "touchstart"]) window.addEventListener(ev, unlock, { capture: true });

export function soundOn() { return enabled; }
// What is playing, for tests: the context's state and the current track.
export function soundStatus() { return { context: ctx ? ctx.state : "none", track: current ? current.name : null, wanted, enabled }; }
export function toggleSound() {
  enabled = !enabled;
  localStorage.setItem(STORE, enabled ? "on" : "off");
  if (ctx) master.gain.setTargetAtTime(enabled ? 0.9 : 0, ctx.currentTime, 0.05);
  return enabled;
}
const live = () => ctx && ctx.state === "running" && enabled;

// ---- notes and instruments --------------------------------------------------

const SEMI = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
function freq(note) {
  const m = /^([A-G])([#b]?)(-?\d)$/.exec(note);
  if (!m) return 0;
  const n = SEMI[m[1]] + (m[2] === "#" ? 1 : m[2] === "b" ? -1 : 0) + (Number(m[3]) + 1) * 12;
  return 440 * Math.pow(2, (n - 69) / 12);
}

// One note through an envelope. `wave` is a pulse duty, or an oscillator type.
function tone(out, { f, t, dur, wave = 0.25, vol = 0.1, attack = 0.005, decay = 0.08, sustain = 0.6, release = 0.06, slideTo, filter }) {
  const o = ctx.createOscillator();
  if (typeof wave === "number") o.setPeriodicWave(pulse[wave]); else o.type = wave;
  o.frequency.setValueAtTime(f, t);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(vol, t + attack);
  g.gain.linearRampToValueAtTime(vol * sustain, t + attack + decay);
  g.gain.setValueAtTime(vol * sustain, t + Math.max(dur, attack + decay));
  g.gain.linearRampToValueAtTime(0, t + Math.max(dur, attack + decay) + release);
  let node = o;
  if (filter) { const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = filter; o.connect(lp); node = lp; }
  node.connect(g); g.connect(out);
  o.start(t); o.stop(t + Math.max(dur, attack + decay) + release + 0.02);
}

function noise(out, { t, dur = 0.05, vol = 0.05, band = 8000, q = 1, type = "bandpass" }) {
  const s = ctx.createBufferSource(); s.buffer = noiseBuf;
  const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = band; f.Q.value = q;
  const g = ctx.createGain();
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f); f.connect(g); g.connect(out);
  s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.02);
}

function kick(out, t, vol = 0.3) {
  tone(out, { f: 120, slideTo: 40, t, dur: 0.12, wave: "sine", vol, attack: 0.002, decay: 0.05, sustain: 0.4, release: 0.05 });
}

// The instruments the tracks are written for.
const INSTR = {
  lead:    (out, f, t, d) => tone(out, { f, t, dur: d * 0.92, wave: 0.25, vol: 0.10, decay: 0.12, sustain: 0.55 }),
  soft:    (out, f, t, d) => tone(out, { f, t, dur: d * 0.9, wave: 0.5, vol: 0.07, attack: 0.02, decay: 0.2, sustain: 0.5, filter: 2200 }),
  arp:     (out, f, t, d) => tone(out, { f, t, dur: d * 0.6, wave: 0.125, vol: 0.05, decay: 0.06, sustain: 0.35 }),
  bass:    (out, f, t, d) => tone(out, { f, t, dur: d * 0.95, wave: "triangle", vol: 0.22, decay: 0.1, sustain: 0.8 }),
  pad:     (out, f, t, d) => {
    tone(out, { f, t, dur: d, wave: "sawtooth", vol: 0.022, attack: 0.5, decay: 0.3, sustain: 0.8, release: 0.6, filter: 900 });
    tone(out, { f: f * 1.004, t, dur: d, wave: "sawtooth", vol: 0.022, attack: 0.5, decay: 0.3, sustain: 0.8, release: 0.6, filter: 900 });
  },
  bell:    (out, f, t) => {
    tone(out, { f, t, dur: 0.05, wave: "sine", vol: 0.09, attack: 0.003, decay: 0.9, sustain: 0.0, release: 0.3 });
    tone(out, { f: f * 3.01, t, dur: 0.02, wave: "sine", vol: 0.025, attack: 0.002, decay: 0.3, sustain: 0, release: 0.1 });
  },
  drone:   (out, f, t, d) => tone(out, { f, t, dur: d, wave: "sawtooth", vol: 0.05, attack: 1.2, decay: 0.5, sustain: 0.9, release: 1.0, filter: 380 }),
  hat:     (out, _f, t) => noise(out, { t, dur: 0.03, vol: 0.035, band: 9000 }),
  tick:    (out, _f, t) => noise(out, { t, dur: 0.02, vol: 0.05, band: 3500, q: 6 }),
  kick:    (out, _f, t) => kick(out, t, 0.28),
};

// ---- the tracks ---------------------------------------------------------------
//
// Each voice is a string of eighth-note steps: a note ("A4"), a chord
// ("A3+C4+E4"), "." for silence, "-" to hold the step before, or "x" for a
// drum hit. Bars are separated by "|" only for readability.

const bars = (s) => s.replace(/\|/g, " ").trim().split(/\s+/);
const rep = (s, n) => Array(n).fill(s).join(" | ");

const TRACKS = {
  // A storm outside; something is wrong at the table. A minor, slow.
  title: { bpm: 72, voices: {
    bass: bars("A2 - - - - - - - | F2 - - - - - - - | C3 - - - - - - - | E2 - - - - - - - | A2 - - - - - - - | D3 - - - - - - - | E2 - - - - - - - | E2 - - - B2 - G#2 -"),
    arp: bars("A3 C4 E4 A4 E4 C4 A3 C4 | F3 A3 C4 F4 C4 A3 F3 A3 | C4 E4 G4 C5 G4 E4 C4 E4 | E3 G#3 B3 E4 B3 G#3 E3 G#3 | A3 C4 E4 A4 E4 C4 A3 C4 | D4 F4 A4 D5 A4 F4 D4 F4 | E3 G#3 B3 E4 B3 G#3 E3 G#3 | E3 G#3 B3 D4 B3 G#3 E3 B2"),
    soft: bars("E5 - - - D5 - C5 - | C5 - - - A4 - - - | G4 - C5 - E5 - G5 - | F5 - E5 - - - - - | E5 - - - A5 - G5 - | F5 - - - D5 - - - | E5 - - - G#4 - B4 - | A4 - - - - - - -"),
  } },

  // Morning about the castle: curious, light on its feet. D dorian.
  castle: { bpm: 108, voices: {
    bass: bars("D3 . A2 . D3 . A2 . | G2 . D3 . G2 . D3 . | D3 . A2 . D3 . A2 . | G2 . D3 . G2 . D3 . | F2 . C3 . F2 . C3 . | C3 . G2 . C3 . G2 . | G2 . D3 . G2 . B2 . | A2 . E3 . A2 . C#3 ."),
    lead: bars("D5 . F5 . A5 - G5 F5 | G5 - - . B4 . D5 . | E5 F5 E5 D5 C5 . A4 . | B4 - - . . . . . | A4 . C5 . F5 - E5 D5 | E5 - - . G4 . C5 . | D5 . B4 . G4 . B4 . | C#5 - - . E5 . - ."),
    hat: bars(rep(". x . x . x . x", 8)),
  } },

  // The mission: a steady pulse under the vote. E minor.
  table: { bpm: 96, voices: {
    bass: bars("E2 . E2 . E2 . E2 . | E2 . E2 . E2 . E2 . | C2 . C2 . C2 . C2 . | B1 . B1 . B1 . B1 . | E2 . E2 . E2 . E2 . | E2 . E2 . E2 . E2 . | A1 . A1 . A1 . A1 . | B1 . B1 . B1 . D#2 ."),
    arp: bars("E4 B3 G4 B3 E4 B3 G4 B3 | E4 B3 G4 B3 E4 B3 G4 B3 | E4 C4 G4 C4 E4 C4 G4 C4 | D#4 B3 F#4 B3 D#4 B3 F#4 B3 | E4 B3 G4 B3 E4 B3 G4 B3 | E4 B3 G4 B3 E4 B3 G4 B3 | E4 C4 A4 C4 E4 C4 A4 C4 | D#4 B3 F#4 B3 D#4 B3 F#4 B3"),
    lead: bars(". . . . . . . . | . . . . . . . . | G5 - - - F#5 - - - | F#5 - - - - - - - | . . . . . . . . | B5 - - - A5 - G5 - | E5 - - - C5 - - - | D#5 - - - - - - -"),
    kick: bars(rep("x . . . x . . .", 8)),
  } },

  // The round table: accusations, a clock ticking. C minor.
  roundtable: { bpm: 84, voices: {
    bass: bars("C2 - - - C2 - - - | Ab1 - - - Ab1 - - - | F1 - - - F1 - - - | G1 - - - G1 - - - | C2 - - - C2 - - - | Ab1 - - - Ab1 - - - | Db2 - - - Db2 - - - | G1 - - - G1 - B1 -"),
    pad: bars("C4+Eb4+G4 - - - - - - - | Ab3+C4+Eb4 - - - - - - - | F3+Ab3+C4 - - - - - - - | G3+B3+D4 - - - - - - - | C4+Eb4+G4 - - - - - - - | Ab3+C4+Eb4 - - - - - - - | Db4+F4+Ab4 - - - - - - - | G3+B3+D4 - - - - - - -"),
    lead: bars("G4 - - - Ab4 - G4 - | Eb4 - - - - - - - | F4 - - - Ab4 - C5 - | B4 - - - - - - - | C5 - - - D5 - Eb5 - | C5 - - - - - Ab4 - | F4 - - - Ab4 - Db5 - | B4 - - - D5 - - -"),
    tick: bars(rep("x . x . x . x .", 8)),
  } },

  // Night: the castle asleep, a music box somewhere. A minor, slow.
  night: { bpm: 60, voices: {
    pad: bars("A3+C4+E4+B4 - - - - - - - | F3+A3+C4+E4 - - - - - - - | A3+C4+E4+G4 - - - - - - - | E3+G3+B3+D4 - - - - - - - | A3+C4+E4+B4 - - - - - - - | F3+A3+C4+E4 - - - - - - - | D3+F3+A3+C4 - - - - - - - | E3+G#3+B3+D4 - - - - - - -"),
    bass: bars("A2 - - - - - - - | F2 - - - - - - - | A2 - - - - - - - | E2 - - - - - - - | A2 - - - - - - - | F2 - - - - - - - | D2 - - - - - - - | E2 - - - - - - -"),
    bell: bars(". . E5 . . . B5 . | . . C6 . A5 . . . | . . E5 . G5 . . . | . . B5 . . . . . | . . E5 . . . C6 . | . . A5 . G5 . E5 . | . . C5 . . . E5 . | . . D5 . . . B4 ."),
  } },

  // The turret: a drone, a heartbeat, a semitone that will not resolve.
  turret: { bpm: 66, voices: {
    drone: bars("D2+A2 - - - - - - - | - - - - - - - - | - - - - - - - - | - - - - - - - -"),
    bass: bars("D3 . . . Eb3 . . . | D3 . . . C3 . . . | D3 . . . Eb3 . F3 . | Eb3 - - - D3 - - -"),
    soft: bars(". . . . . . . . | . . . . A4 - Bb4 - | . . . . . . . . | A4 - - - - - - -"),
    kick: bars(rep("x . x . . . . .", 4)),
  } },

  // Your side carried the day. C major.
  victory: { bpm: 112, voices: {
    bass: bars("C3 . G2 . C3 . G2 . | F2 . C3 . F2 . C3 . | G2 . D3 . G2 . D3 . | C3 . G2 . C3 - - -"),
    lead: bars("C5 E5 G5 C6 - - G5 - | A5 - F5 - C5 - A4 - | B4 D5 G5 B5 - - D6 - | C6 - - - G5 - C6 -"),
    arp: bars("E4 G4 C5 G4 E4 G4 C5 G4 | F4 A4 C5 A4 F4 A4 C5 A4 | G4 B4 D5 B4 G4 B4 D5 B4 | E4 G4 C5 G4 E4 G4 C5 G4"),
    hat: bars(rep(". x . x . x . x", 4)),
  } },

  // Your side was undone. A minor.
  defeat: { bpm: 64, voices: {
    bass: bars("A2 - - - - - - - | D3 - - - - - - - | E2 - - - - - - - | A2 - - - - - - -"),
    pad: bars("A3+C4+E4 - - - - - - - | D4+F4+A4 - - - - - - - | E3+G#3+B3 - - - - - - - | A3+C4+E4 - - - - - - -"),
    soft: bars("E5 - - - D5 - C5 - | F5 - - - E5 - D5 - | B4 - - - G#4 - B4 - | A4 - - - - - - -"),
  } },
};

// For checking the scores: each track's voice lengths in steps, and any note
// name that does not parse.
export function trackInfo() {
  return Object.fromEntries(Object.entries(TRACKS).map(([name, tr]) => [name, {
    lengths: Object.fromEntries(Object.entries(tr.voices).map(([v, s]) => [v, s.length])),
    bad: Object.values(tr.voices).flat().filter((t) => !/^[.\-x]$/.test(t)).flatMap((t) => t.split("+")).filter((n) => !freq(n)),
  }]));
}

// Turn a voice's steps into events: { step, notes, steps }.
function events(steps) {
  const out = [];
  steps.forEach((tok, i) => {
    if (tok === "." || tok === "-") return;
    let n = 1;
    while (steps[(i + n) % steps.length] === "-" && n < steps.length) n++;
    out.push({ step: i, notes: tok === "x" ? [null] : tok.split("+").map(freq), steps: n });
  });
  return out;
}
const compiled = {};
for (const [name, tr] of Object.entries(TRACKS)) {
  const len = Math.max(...Object.values(tr.voices).map((v) => v.length));
  const byStep = Array.from({ length: len }, () => []);
  for (const [instr, steps] of Object.entries(tr.voices)) {
    for (const ev of events(steps)) byStep[ev.step].push({ instr, ...ev });
  }
  compiled[name] = { stepDur: 60 / tr.bpm / 2, len, byStep };
}

function startTrack(name) {
  if (!ctx || ctx.state !== "running") return;
  const tr = compiled[name];
  if (!tr) return;
  stopTrack();
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0, ctx.currentTime);
  gain.gain.linearRampToValueAtTime(1, ctx.currentTime + 1.2);
  gain.connect(musicBus);
  let step = 0;
  let next = ctx.currentTime + 0.1;
  const timer = setInterval(() => {
    // After a stall (a hidden tab), skip ahead rather than play a burst.
    if (next < ctx.currentTime - 0.25) next = ctx.currentTime + 0.05;
    while (next < ctx.currentTime + 0.25) {
      for (const ev of tr.byStep[step % tr.len]) {
        for (const f of ev.notes) INSTR[ev.instr](gain, f, next, ev.steps * tr.stepDur);
      }
      step = (step + 1) % tr.len;
      next += tr.stepDur;
    }
  }, 40);
  current = { name, gain, timer };
}

function stopTrack() {
  if (!current) return;
  const { gain, timer } = current;
  clearInterval(timer);
  gain.gain.cancelScheduledValues(ctx.currentTime);
  gain.gain.setValueAtTime(gain.gain.value, ctx.currentTime);
  gain.gain.linearRampToValueAtTime(0, ctx.currentTime + 0.8);
  setTimeout(() => gain.disconnect(), 1500);
  current = null;
}

export const music = {
  play(name) {
    wanted = name;
    if (current && current.name === name) return;
    startTrack(name);
  },
  stop() { wanted = null; if (ctx) stopTrack(); },
};

// ---- the dialogue voice ---------------------------------------------------------
//
// Every speaker has their own pitch and timbre (fixed from their name), the
// narrator a low soft tick. Blips come at most every 55 ms, so fast text
// sounds like chatter rather than a buzz, and only on letters and digits.

const VOICES = {
  "": { f: 150, wave: 0.5, vol: 0.09 },
};
function voiceOf(name) {
  if (VOICES[name]) return VOICES[name];
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const f = 210 + (h % 17) * 22;              // 210 to 562 Hz
  const wave = [0.125, 0.25, 0.5, "triangle"][(h >> 5) % 4];
  return (VOICES[name] = { f, wave, vol: wave === "triangle" ? 0.24 : 0.12 });
}
let lastBlip = 0;
function blip(speaker, ch) {
  if (!live() || !/[\p{L}\p{N}]/u.test(ch || "")) return;
  const now = ctx.currentTime;
  if (now - lastBlip < 0.055) return;
  lastBlip = now;
  const v = voiceOf(speaker || "");
  const f = v.f * (1 + (Math.random() - 0.5) * 0.06);
  tone(sfxBus, { f, t: now, dur: 0.03, wave: v.wave, vol: v.vol, attack: 0.002, decay: 0.02, sustain: 0.7, release: 0.02 });
}

// ---- effects --------------------------------------------------------------------

const at = (dt = 0) => ctx.currentTime + dt;
function seq(notes, { step = 0.08, wave = 0.25, vol = 0.09, len = 0.07 } = {}) {
  notes.forEach((n, i) => n && tone(sfxBus, { f: freq(n), t: at(i * step), dur: len, wave, vol, decay: 0.05, sustain: 0.6 }));
}
function bellAt(f, t, vol = 0.12, length = 2.4) {
  for (const [ratio, v] of [[1, 1], [2.0, 0.5], [2.76, 0.35], [5.4, 0.15], [8.93, 0.06]]) {
    tone(sfxBus, { f: f * ratio, t, dur: 0.01, wave: "sine", vol: vol * v, attack: 0.002, decay: length / ratio, sustain: 0, release: 0.2 });
  }
}

const fx = {
  blip,
  // a menu click and a confirmation
  click: () => seq(["A5"], { len: 0.03, vol: 0.06, wave: 0.5 }),
  confirm: () => seq(["E5", "A5"], { step: 0.06, len: 0.05, vol: 0.07, wave: 0.5 }),
  // a notice slides in
  toast: () => seq(["B5", "E6"], { step: 0.07, len: 0.08, vol: 0.04, wave: "sine" }),
  // the journal's pages
  page: () => noise(sfxBus, { t: at(), dur: 0.12, vol: 0.06, band: 2500, q: 0.7 }),
  // a guest turns to talk to you
  greet: () => seq(["C5", "G5"], { step: 0.05, len: 0.05, vol: 0.05, wave: 0.25 }),
  // the castle bell, three strokes
  bell: () => { for (let i = 0; i < 3; i++) bellAt(freq("D4"), at(i * 0.9), 0.14, 3); },
  // a vote is shown
  vote: () => noise(sfxBus, { t: at(), dur: 0.04, vol: 0.08, band: 1800, q: 3 }),
  approve: () => seq(["G4", "C5", "E5"], { step: 0.07, vol: 0.07 }),
  reject: () => seq(["E4", "C4", "Ab3"], { step: 0.08, vol: 0.07, wave: 0.5 }),
  // a card turned over: success, or the sabotage
  card: () => { noise(sfxBus, { t: at(), dur: 0.05, vol: 0.09, band: 4000, q: 1.5 }); seq(["E6"], { len: 0.03, vol: 0.04, wave: "sine" }); },
  sabotage: () => { noise(sfxBus, { t: at(), dur: 0.05, vol: 0.09, band: 4000, q: 1.5 }); tone(sfxBus, { f: 110, slideTo: 70, t: at(), dur: 0.35, wave: "sawtooth", vol: 0.1, filter: 900 }); },
  success: () => seq(["C5", "E5", "G5", "C6", null, "G5", "C6"], { step: 0.09, len: 0.1, vol: 0.09 }),
  fail: () => { seq(["E4", "Eb4", "D4", "Db4"], { step: 0.16, len: 0.17, vol: 0.09, wave: 0.5 }); kick(sfxBus, at(0.64), 0.35); },
  // the table has spoken
  banish: () => { bellAt(freq("A2"), at(), 0.22, 3.5); kick(sfxBus, at(), 0.4); },
  // the role revealed: a traitor caught, or a loyal guest lost
  unmaskTraitor: () => { seq(["D5", "F5", "Ab5", "B5"], { step: 0.05, len: 0.4, vol: 0.06 }); },
  unmaskLoyal: () => seq(["A4", "F4", "D4"], { step: 0.22, len: 0.3, vol: 0.07, wave: "triangle" }),
  // found dead at dawn
  murder: () => {
    for (const n of ["C4", "Db4", "Gb4", "C5"]) tone(sfxBus, { f: freq(n), t: at(), dur: 0.5, wave: 0.25, vol: 0.05, decay: 0.3, sustain: 0.4, release: 0.8 });
    kick(sfxBus, at(), 0.45);
  },
  tie: () => seq(["F#4", "C5", "F#4", "C5"], { step: 0.1, vol: 0.06, wave: 0.5 }),
  // your role, on the title screen
  roleTraitor: () => { for (const n of ["D3", "Ab3", "D4"]) tone(sfxBus, { f: freq(n), t: at(), dur: 0.9, wave: "sawtooth", vol: 0.05, filter: 1200, release: 0.8 }); kick(sfxBus, at(), 0.35); },
  roleLoyal: () => seq(["C5", "E5", "G5", "C6"], { step: 0.1, len: 0.25, vol: 0.07, wave: "triangle" }),
};

// ---- rendering to a file (for checking the sound without speakers) --------------
//
// renderTrack("night", 20) plays a track into an offline context and
// returns a 16-bit WAV; renderSfx(["bell", "banish"]) does the same for
// effects, one after another. Used by scripts/audio-render.mjs.

async function offline(secs, fill) {
  const saved = { ctx, master, musicBus, sfxBus, noiseBuf, pulse };
  const rate = 44100;
  const off = new OfflineAudioContext(1, Math.ceil(secs * rate), rate);
  ctx = off;
  master = off.createGain(); master.gain.value = 0.9; master.connect(off.destination);
  musicBus = off.createGain(); musicBus.gain.value = MUSIC_LEVEL; musicBus.connect(master);
  sfxBus = off.createGain(); sfxBus.gain.value = SFX_LEVEL; sfxBus.connect(master);
  noiseBuf = off.createBuffer(1, rate, rate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  pulse = {};
  for (const duty of [0.125, 0.25, 0.5]) {
    const n = 64, re = new Float32Array(n), im = new Float32Array(n);
    for (let k = 1; k < n; k++) im[k] = (2 / (k * Math.PI)) * Math.sin(k * Math.PI * duty);
    pulse[duty] = off.createPeriodicWave(re, im);
  }
  try {
    fill(off);
    const buf = await off.startRendering();
    return wav(buf.getChannelData(0), rate);
  } finally {
    ({ ctx, master, musicBus, sfxBus, noiseBuf, pulse } = saved);
  }
}

function wav(data, rate) {
  const out = new DataView(new ArrayBuffer(44 + data.length * 2));
  const str = (o, s) => [...s].forEach((c, i) => out.setUint8(o + i, c.charCodeAt(0)));
  str(0, "RIFF"); out.setUint32(4, 36 + data.length * 2, true); str(8, "WAVE");
  str(12, "fmt "); out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, 1, true);
  out.setUint32(24, rate, true); out.setUint32(28, rate * 2, true); out.setUint16(32, 2, true); out.setUint16(34, 16, true);
  str(36, "data"); out.setUint32(40, data.length * 2, true);
  let peak = 0;
  for (let i = 0; i < data.length; i++) {
    const v = Math.max(-1, Math.min(1, data[i]));
    peak = Math.max(peak, Math.abs(data[i]));
    out.setInt16(44 + i * 2, v * 0x7fff, true);
  }
  return { bytes: new Uint8Array(out.buffer), peak };
}

export function renderTrack(name, secs = 20) {
  const tr = compiled[name];
  return offline(secs, (off) => {
    let step = 0;
    for (let t = 0.05; t < secs - 1; t += tr.stepDur) {
      for (const ev of tr.byStep[step % tr.len]) for (const f of ev.notes) INSTR[ev.instr](musicBus, f, t, ev.steps * tr.stepDur);
      step++;
    }
  });
}

export function renderSfx(names, gap = 1.6) {
  return offline(names.length * gap + 1, (off) => {
    // Effects schedule from ctx.currentTime, which an offline context keeps at 0,
    // so shift each one by scheduling through a delayed copy of the buses.
    names.forEach((n, i) => {
      const bus = sfxBus;
      const delay = off.createDelay(names.length * gap + 1);
      delay.delayTime.value = i * gap;
      delay.connect(bus);
      sfxBus = delay;
      if (n.startsWith("blip:")) {
        const [, who, text] = n.split(":");
        [...text].forEach((ch, j) => { lastBlip = -1; const t0 = j * 0.06; const v = voiceOf(who); if (/[\p{L}\p{N}]/u.test(ch)) tone(sfxBus, { f: v.f, t: t0, dur: 0.03, wave: v.wave, vol: v.vol, attack: 0.002, decay: 0.02, sustain: 0.7, release: 0.02 }); });
      } else fx[n]();
      sfxBus = bus;
    });
  });
}

// Every effect is silent until sound is unlocked and on.
export const sfx = Object.fromEntries(Object.entries(fx).map(([k, f]) => [k, (...a) => { if (live()) f(...a); }]));
