/* Jamandu: music that follows the traffic, plus sound effects. */
var SND = (() => {
'use strict';
let ac = null, info = null, bufs = {}, src = {}, gain = {}, bus, filt, sfxBus, ambBus, master, started = false, want = {}, duck = 1, loading = null, muted = false;
const set = { music: 1, sfx: 1, buzz: 1 };
try { Object.assign(set, JSON.parse(localStorage.getItem('jamSound') || '{}')); } catch { }
const LAY = ['bed', 'flute', 'drums', 'rush', 'convoy'], get = async f => { const r = await fetch('audio/' + f); if (!r.ok) throw f; return r; };
async function dec(f) { return ac.decodeAudioData(await (await get(f)).arrayBuffer()); }
function wake() {
  try {
    if (!ac) { try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch { } // iPhone: play even with the silent switch on
      const A = window.AudioContext || window.webkitAudioContext; try { ac = new A({ sampleRate: 32000, latencyHint: 'interactive' }); } catch { ac = new A(); }
      master = ac.createGain(); const comp = ac.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 3; master.connect(comp).connect(ac.destination); master.gain.value = .95;
      filt = ac.createBiquadFilter(); filt.type = 'lowpass'; filt.frequency.value = 14000; bus = ac.createGain(); bus.gain.value = set.music * .62; bus.connect(filt).connect(master); sfxBus = ac.createGain(); sfxBus.gain.value = set.sfx; sfxBus.connect(master); ambBus = ac.createGain(); ambBus.gain.value = set.sfx; ambBus.connect(master); loading = load(); }
    if (ac.state !== 'running' && !muted) ac.resume();
  } catch (e) { ac = null; }
}
async function load() { try { info = await (await get('loop.json')).json(); const w = [dec('sfx.wav').then(b => bufs.sfx = b)]; for (const l of LAY) w.push(dec(l + '.mp3').then(b => bufs[l] = b)); await Promise.all(w); start(); for (const l of ['street', 'rain', 'day', 'win', 'lose']) dec(l + '.mp3').then(b => { bufs[l] = b; if (l === 'street' || l === 'rain') loop(l, info.amb, ambBus, ac.currentTime + .05); }).catch(() => { }); } catch (e) { } }
function loop(l, dur, out, at) { const s = ac.createBufferSource(), g = ac.createGain(); s.buffer = bufs[l]; s.loop = true; s.loopStart = info.pad; s.loopEnd = info.pad + dur; g.gain.value = 0; s.connect(g).connect(out); s.start(at, info.pad); src[l] = s; gain[l] = g; if (want[l]) g.gain.setTargetAtTime(want[l], at, .8); }
function start() { if (started) return; started = true; const at = ac.currentTime + .12; for (const l of LAY) loop(l, info.dur, bus, at); }
/* volumes for each layer; changes glide so nothing pops in */
function mix(m, t = .9) { for (const k in m) { if (Math.abs((want[k] ?? -1) - m[k]) < .02) continue; want[k] = m[k]; if (gain[k]) gain[k].gain.setTargetAtTime(m[k], ac.currentTime, t); } }
function muffle(on) { if (filt) filt.frequency.setTargetAtTime(on ? 850 : 14000, ac.currentTime, .18); }
function play(n, o = {}) { if (!ac || !bufs.sfx || !set.sfx || ac.state !== 'running') return; const q = info.sfx[n]; if (!q) return; const s = ac.createBufferSource(), g = ac.createGain(); s.buffer = bufs.sfx; s.playbackRate.value = (o.rate || 1) * (o.vary === 0 ? 1 : .97 + Math.random() * .06); g.gain.value = o.vol ?? 1; s.connect(g); if (o.pan && ac.createStereoPanner) { const p = ac.createStereoPanner(); p.pan.value = Math.max(-.8, Math.min(.8, o.pan)); g.connect(p).connect(sfxBus); } else g.connect(sfxBus); s.start(0, q[0], q[1] + .02); }
function sting(n) { if (!ac || !bufs[n] || !set.music) return; const s = ac.createBufferSource(), g = ac.createGain(); s.buffer = bufs[n]; g.gain.value = .75; s.connect(g).connect(master); s.start(); const t = ac.currentTime; bus.gain.cancelScheduledValues(t); bus.gain.setTargetAtTime(set.music * .1, t, .12); bus.gain.setTargetAtTime(set.music * .62, t + s.buffer.duration * .8, .9); }
function toggle(k) { set[k] = set[k] ? 0 : 1; try { localStorage.setItem('jamSound', JSON.stringify(set)); } catch { } if (ac) { const t = ac.currentTime; bus.gain.cancelScheduledValues(t); bus.gain.setTargetAtTime(set.music * .62, t, .1); sfxBus.gain.setTargetAtTime(set.sfx, t, .05); ambBus.gain.setTargetAtTime(set.sfx, t, .05); } return set[k]; }
const buzz = ms => { if (set.buzz) try { navigator.vibrate && navigator.vibrate(ms); } catch { } };
document.addEventListener('visibilitychange', () => { muted = document.hidden; if (ac) document.hidden ? ac.suspend() : ac.resume(); });
return { wake, mix, muffle, play, sting, toggle, set, buzz, get ready() { return started; }, get state() { return ac && ac.state; }, get ac() { return ac; } };
})();
