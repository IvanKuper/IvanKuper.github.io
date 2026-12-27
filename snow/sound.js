// Sound, off until the visitor turns it on. Nothing is downloaded: the music is composed while it plays
// (slow chords, a few soft plucked notes, a long echo), and wind, carving, landings and chimes are shaped from noise and plain tones.
const hz = (midi) => 440 * 2 ** ((midi - 69) / 12);
// Four chords in D major, one every seven seconds or so, and the five notes the melody may use
const CHORDS = [[38, 50, 57, 61, 66], [35, 47, 54, 57, 62], [31, 43, 50, 54, 59], [33, 45, 52, 57, 61]];
const NOTES = [62, 64, 66, 69, 71, 74, 76, 78, 81];
const STEP = 0.43;

export function makeSound() {
  const ctx = new AudioContext();
  let vol = { music: 0.55, fx: 0.75 };
  try {
    vol = { ...vol, ...JSON.parse(localStorage.getItem("snow-vol")) };
  } catch {}
  const node = (make, set, to) => {
    const n = make.call(ctx);
    set?.(n);
    if (to) n.connect(to);
    return n;
  };
  const gain = (v, to) => node(ctx.createGain, (g) => (g.gain.value = v), to);
  const limit = node(ctx.createDynamicsCompressor, (c) => ((c.threshold.value = -14), (c.ratio.value = 6)), ctx.destination);
  const master = gain(0, limit);
  const music = gain(vol.music, master);
  const fx = gain(vol.fx, master);
  // A long soft room, made from fading noise
  const room = node(ctx.createConvolver, (c) => {
    const len = ctx.sampleRate * 3.2, buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 3.2;
    }
    c.buffer = buf;
  }, gain(0.5, music));
  const echo = node(ctx.createDelay, (d) => (d.delayTime.value = STEP * 1.5), room);
  gain(0.34, echo).connect(echo); // feedback
  echo.connect(gain(0.5, music));
  const warm = node(ctx.createBiquadFilter, (f) => ((f.type = "lowpass"), (f.frequency.value = 1100)), music);
  warm.connect(room);

  // One note: an oscillator with its own fade in and out, then it is gone
  const tone = (type, freq, at, attack, peak, hold, release, to, detune = 0) => {
    const g = gain(0, to);
    const o = node(ctx.createOscillator, (osc) => ((osc.type = type), (osc.frequency.value = freq), (osc.detune.value = detune)), g);
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(peak, at + attack);
    g.gain.setValueAtTime(peak, at + attack + hold);
    g.gain.exponentialRampToValueAtTime(0.0001, at + attack + hold + release);
    o.start(at);
    o.stop(at + attack + hold + release + 0.05);
  };
  let nextAt = 0, step = 0, night = 0, playing = false, lastNote = 4;
  const compose = () => {
    if (!playing) return;
    if (nextAt < ctx.currentTime) nextAt = ctx.currentTime + 0.1;
    while (nextAt < ctx.currentTime + 0.4) {
      const chord = CHORDS[Math.floor(step / 16) % CHORDS.length];
      if (step % 16 === 0) {
        // Pad: every voice twice, a little out of tune with itself, swelling in slowly
        chord.forEach((m, i) => {
          for (const cents of [-5, 6]) tone(i ? "triangle" : "sine", hz(m), nextAt, 2.4, i ? 0.028 : 0.07, STEP * 16 - 3.2, 3.6, warm, cents);
        });
      }
      // Plucked notes now and then, walking by small steps; fewer of them in the evening
      if (Math.random() < (step % 2 ? 0.16 : 0.42) * (1 - night * 0.45)) {
        lastNote = Math.max(0, Math.min(NOTES.length - 1, lastNote + Math.round((Math.random() - 0.5) * 4)));
        const m = NOTES[lastNote] - (night > 0.6 && lastNote > 5 ? 12 : 0);
        tone("triangle", hz(m), nextAt, 0.012, 0.085, 0.02, 1.7, echo);
        tone("sine", hz(m) * 2, nextAt, 0.008, 0.02, 0, 0.6, echo);
      }
      nextAt += STEP;
      step++;
    }
  };
  let composer = 0;

  // Noise for wind, the hiss of an edge in the snow, the scrape of a rail
  const noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const ch = noise.getChannelData(0);
  for (let i = 0; i < ch.length; i++) ch[i] = Math.random() * 2 - 1;
  const loop = (type, freq, q) => {
    const g = gain(0, fx);
    const filter = node(ctx.createBiquadFilter, (f) => ((f.type = type), (f.frequency.value = freq), (f.Q.value = q)), g);
    node(ctx.createBufferSource, (src) => ((src.buffer = noise), (src.loop = true), src.start()), filter);
    return { filter, gain: g };
  };
  const wind = loop("lowpass", 420, 0.7);
  const carve = loop("bandpass", 1500, 0.8);
  const set = (param, v, slow = 0.08) => param.setTargetAtTime(v, ctx.currentTime, slow);
  const burst = (freq, peak, len, type = "lowpass") => {
    const g = gain(0, fx);
    const filter = node(ctx.createBiquadFilter, (f) => ((f.type = type), (f.frequency.value = freq)), g);
    const src = node(ctx.createBufferSource, (b) => (b.buffer = noise), filter);
    g.gain.setValueAtTime(peak, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + len);
    src.start(ctx.currentTime, Math.random());
    src.stop(ctx.currentTime + len + 0.05);
  };
  const bell = (notes, gap = 0.09, peak = 0.11) => notes.forEach((m, i) => {
    tone("sine", hz(m), ctx.currentTime + i * gap, 0.005, peak, 0.02, 0.9, fx);
    tone("sine", hz(m) * 2.01, ctx.currentTime + i * gap, 0.005, peak * 0.3, 0, 0.4, fx);
  });
  let streak = 0, streakAt = 0, sleepAt = 0;
  // The engine runs only while there is something to hear: not after "Sound off", and not in a tab nobody is looking at
  const wake = () => {
    clearTimeout(sleepAt);
    clearInterval(composer);
    if (playing && !document.hidden) {
      ctx.resume();
      set(master.gain, 1, 0.15);
      composer = setInterval(compose, 120);
    } else {
      set(master.gain, 0, document.hidden ? 0.04 : 0.15);
      sleepAt = setTimeout(() => ctx.suspend(), document.hidden ? 200 : 900);
    }
  };
  document.addEventListener("visibilitychange", wake);

  return {
    on(yes) {
      playing = yes;
      wake();
    },
    // volume("music") reads, volume("music", 0.4) sets and remembers
    volume(kind, v) {
      if (v === undefined) return vol[kind];
      vol[kind] = v;
      set((kind === "music" ? music : fx).gain, v, 0.03);
      try {
        localStorage.setItem("snow-vol", JSON.stringify(vol));
      } catch {}
    },
    update(s, time, mood) {
      night = mood.night;
      set(warm.frequency, (1200 - night * 500) * (s.airborne && s.airT > 0.25 ? 0.4 : 1), s.airborne ? 0.25 : 0.12); // in the air the music holds its breath
      const v = Math.min(s.speed / 24, 1.2);
      set(wind.gain.gain, 0.035 + v * 0.11 + (s.airborne ? 0.05 : 0) + Math.sin(time * 0.37) * 0.012);
      set(wind.filter.frequency, 340 + v * 620);
      const bite = Math.min(1, Math.abs(s.edge) * 1.2 + s.skid);
      set(carve.gain.gain, s.airborne ? 0 : s.rail ? 0.1 : Math.min(0.2, v * (0.03 + bite * 0.16)));
      set(carve.filter.frequency, s.rail ? 3600 : 1100 + bite * 900 + v * 500);
      set(carve.filter.Q, s.rail ? 6 : 0.7);
    },
    event(e) {
      if (!playing) return;
      if (e.type === "land") {
        burst(300, 0.25 + e.power * 0.5, 0.35);
        tone("sine", 95, ctx.currentTime, 0.004, 0.25 + e.power * 0.3, 0, 0.22, fx);
        if (e.grade === 2) bell([81, 88], 0.07, 0.07); // a perfect landing rings
      } else if (e.type === "flow") bell([NOTES[Math.min(e.link + 2, NOTES.length - 1)]], 0, 0.035); // each linked carve a step higher, very softly
      else if (e.type === "star") {
        // Stars caught one after another climb the scale
        streak = ctx.currentTime - streakAt < 4 ? Math.min(streak + 1, NOTES.length - 1) : 0;
        streakAt = ctx.currentTime;
        bell([NOTES[streak] + 12, NOTES[streak] + 19], 0.07, 0.09);
      } else if (e.type === "trick") bell([74, 78, 81]);
      else if (e.type === "bank") bell([69, 74, 78, 86], 0.07);
      else if (e.type === "flag") bell([81], 0, 0.07);
      else if (e.type === "checkpoint") bell([66, 73], 0.16, 0.12);
      else if (e.type === "finish") bell([62, 66, 69, 74, 78], 0.14, 0.12);
      else if (e.type === "fall") burst(700, 0.4, 0.6);
      else if (e.type === "launch") burst(e.hero ? 900 : 1800, e.hero ? 0.22 : 0.12, e.hero ? 0.7 : 0.25, "bandpass");
      else if (e.type === "pump") burst(2600, 0.05 + e.power * 0.07, 0.22, "bandpass"); // the swish of an edge change
      else if (e.type === "lamp") bell([NOTES[e.i % NOTES.length] + 12], 0, 0.03); // each lamp that comes on rings once, climbing
    },
  };
}
