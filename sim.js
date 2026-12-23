/* Jamandu: the traffic and money engine. No drawing in here, so it can be tested on its own. */
var SIM = (() => {
'use strict';
const R = Math.random, pick = a => a[R() * a.length | 0], clampN = (v, a, b) => Math.max(a, Math.min(b, v));

/* ---------- tuning: change these numbers to change how the game feels ---------- */
const T = {
  days: 10, dayLen: 75, start: 500e3, pay: 200e3, payEvery: 2, interest: .10, maxInterest: .5, strikes: 3,
  rate: [1.35, 1.65, 1.8, 2, 2.2, 2.35, 2.45, 2.65, 2.85, 3],      // vehicles entering the city per second
  fineRed: 5e3, finePark: 4e3, parkEvery: 7.5, parkGrace: 6, patience: 22,
  cityPay: { busy: 15e3, quiet: 8e3 },                               // per junction per day, scaled by mood
  hire: 40e3, train: [0, 60e3, 100e3, 150e3], xpCut: .4, maxOff: 14,
  area: [250e3, 300e3, 350e3, 220e3],
  toll: 180e3, tollPrice: [1000, 2500, 5000], tollShare: [.6, .38, .16],
  asphalt: [60e3, 110e3], signals: 80e3, tow: 70e3,
  flowGoal: 40, flowPay: 6e3, vipEvery: 24
};
const KINDS = {
  car: { L: 28, W: 13, v: 92, c: .06 }, taxi: { L: 25, W: 13, v: 95, c: .09 }, micro: { L: 32, W: 14, v: 88, c: .1 },
  bus: { L: 48, W: 16, v: 76, c: .02 }, truck: { L: 42, W: 16, v: 72, c: .03 }, tempo: { L: 20, W: 12, v: 70, c: .05 },
  bike: { L: 16, W: 7, v: 104, c: .13 }, vip: { L: 30, W: 14, v: 104, c: 0 }, jatra: { L: 66, W: 28, v: 25, c: 0 }, cow: { L: 32, W: 14, v: 0, c: 0 }
};
const AREAS = [
  { name: 'Budhani Hills', busy: 0, col: 0 }, { name: 'Ason Bazaar', busy: 1, col: 1 },
  { name: 'New Sadak', busy: 1, col: 2 }, { name: 'Bhaktapond', busy: 0, col: 3 }];
const DAYS = [
  { t: 'New bosses take the lights', s: 'A calm first day. Learn the junctions.' },
  { t: 'Cows spotted on main road', s: 'Touch a cow three times to move it.' },
  { t: 'Monsoon rain all day', s: 'Wet roads. Everyone drives slower.', rain: 1 },
  { t: 'Market day in the bazaar', s: 'Busy areas get much busier.', market: 1 },
  { t: 'Film festival comes to town', s: 'VIPs pay almost double today.', vip: 1.8 },
  { t: 'Cup final at five o\'clock', s: 'Everyone drives home at the same time.', surge: 1 },
  { t: 'Power cuts expected', s: 'Lights go dark where no officer stands.', dark: 1 },
  { t: 'Rain, and fuel is cheap', s: 'More cars on wet roads.', rain: 1 },
  { t: 'Holiday shopping begins', s: 'Bazaars fill up. Keep them moving.', market: 1 },
  { t: 'The great Jatra', s: 'The chariot rolls through the city. Clear the way.', jatra: 1 }];
const TRAITS = {
  quick: { n: 'Quick hands', d: 'Changes the lights faster' },
  eagle: { n: 'Eagle eye', d: 'Catches far more rule breakers' },
  kind: { n: 'Kind heart', d: 'Keeps people happier' }
};
const LV = ['', 'Slow timer, easily distracted', 'Steady timer, fines some people', 'Watches the queues', 'Runs the junction alone'];

/* ---------- the map: 4 columns of 3 junctions, plus where roads leave the city ---------- */
const DIR = [[0, 1], [-1, 0], [0, -1], [1, 0]], RW = 40, SW = 56, STOP = 62, A0 = 48, OUT = 58;
const X = [0, 360, 690, 1050], Y = [0, 300, 600], EX = 330, EN = 270, ES = 240;
const B = { x0: -EX, x1: X[3] + EX, y0: -EN, y1: Y[2] + ES };
const NAMES = ['Basundhar', 'Thamelo', 'Lazimpa', 'Chaba', 'Balajoo', 'Ratno', 'Maiti', 'Banesh', 'Kalank', 'Tripure', 'Thapa', 'Kotesh'];
const N = [];
for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) N.push({ i: N.length, x: X[c], y: Y[r], c, r, area: c, busy: AREAS[c].busy, real: 1, name: NAMES[N.length], nb: [], len: [] });
const link = (a, b, d) => { const L = Math.hypot(a.x - b.x, a.y - b.y); a.nb[d] = b; b.nb[(d + 2) % 4] = a; b.len[d] = L; a.len[(d + 2) % 4] = L; };
const J = N.slice(), at = (c, r) => J.find(m => m.c === c && m.r === r);
for (const n of J) { if (n.c < 3) link(n, at(n.c + 1, n.r), 3); if (n.r < 2) link(n, at(n.c, n.r + 1), 0); }
const EDGE = [];
for (const n of J) for (let d = 0; d < 4; d++) if (!n.nb[d]) {
  const m = { i: N.length, x: d === 3 ? B.x1 : d === 1 ? B.x0 : n.x, y: d === 0 ? B.y1 : d === 2 ? B.y0 : n.y, nb: [], len: [] };
  N.push(m); link(n, m, d); EDGE.push({ n, a: (d + 2) % 4, m, w: d % 2 ? 1.25 : n.busy ? 1.7 : .75, busy: d % 2 ? .5 : n.busy });
}

/* ---------- state ---------- */
let S, D, cars = [], parks = [], peds = [], tolls = [], time = 0, t = 0, running = false;
let spawnT = 0, parkT = 5, pedT = 0, cowT = 20, vipT = 14, tollT = 1, darkT = 12, jatraT = 12, offer = null, vip = null, lanes = [], box = [], uid = 1;
const api = { on: () => {} }, emit = (k, d) => api.on(k, d);
const ON = ['Hari', 'Sita', 'Gopal', 'Maya', 'Bikash', 'Anju', 'Ramesh', 'Laxmi', 'Suman', 'Kiran', 'Prakash', 'Deepa', 'Nabin', 'Rita', 'Umesh', 'Sarita', 'Milan', 'Puja', 'Dipak', 'Asha'];
const newOfficer = (lv = 1, trait = null) => { const used = S ? S.off.map(o => o.name) : [], f = ON.map((n, i) => i).filter(i => !used.includes(ON[i])), i = f.length ? pick(f) : R() * 20 | 0;
  return { id: uid++, name: ON[i], w: i % 2, look: R() * 1e6 | 0, lv, trait, xp: 0, at: -1 }; };
function candidates() { const tr = Object.keys(TRAITS).sort(() => R() - .5);
  return [[1, null, T.hire], [1, tr[0], T.hire + 25e3], [2, tr[1], T.hire + 85e3]].map(([l, k, c]) => ({ ...newOfficer(l, k), cost: c })); }
function fresh() {
  S = null; const s = { v: 3, day: 0, cash: T.start, strikes: 0, free: 0, due: Array(5).fill(T.pay), own: [1, 1, 0, 0], off: [], mood: Array(12).fill(60), toll: 0, tollP: 1, asphalt: 0, signals: 0, tow: 0, flow: 0, best: 0,
    tot: { fines: 0, vips: 0, city: 0, toll: 0, flow: 0, cars: 0 } };
  S = s; const o = newOfficer(1, null); s.off.push(o); s.cand = candidates(); return s; }
const clearD = () => D = { fines: 0, vips: 0, city: 0, toll: 0, flow: 0, cars: 0, nf: 0, nv: 0, crash: 0, jam: '', jamT: 0, vipSay: '' };
const mine = n => n.real && !!S.own[n.area];
const sync = () => { for (const n of J) n.off = null; for (const o of S.off) if (o.at >= 0) { if (mine(J[o.at])) J[o.at].off = o; else o.at = -1; } };
const mood = (n, d) => { if (mine(n)) S.mood[n.i] = clampN(S.mood[n.i] + d, 0, 100); };
const areaMood = a => { const l = J.filter(n => n.area === a); return l.reduce((s, n) => s + S.mood[n.i], 0) / l.length; };
const earn = (v, k) => { S.cash += v; if (k) { D[k] += v; S.tot[k] += v; } };
const owed = () => S.due.reduce((a, b) => a + b, 0), nextDue = () => S.due.findIndex(x => x > 0);
const day = () => DAYS[S.day % DAYS.length];
const trainCost = o => o.lv > 3 ? 0 : Math.round(T.train[o.lv] * (1 - T.xpCut * o.xp) / 1e3) * 1e3;

/* ---------- vehicles: s is the distance along the road to junction n, 0 at its centre. Nepal drives on the left ---------- */
const turnLen = o => (A0 - o) * 1.62, turnK = v => v.turn ? 2 * A0 - turnLen(v.bo) : 0, left = a => (a + 3) % 4;
function place(v) {
  const n = v.n, d = DIR[v.a], lx = d[1], ly = -d[0], o = v.o, s = v.s;
  if (!v.turn || s < -A0) { v.x = n.x + d[0] * s + lx * o; v.y = n.y + d[1] * s + ly * o; v.hx = d[0]; v.hy = d[1]; return; }
  const len = turnLen(o), u = (s + A0) / len;
  if (u < 1) { const p = 1 - u, f = -p * p * A0 - 2 * p * u * o - u * u * o, q = p * p * o + 2 * p * u * o + u * u * A0;
    let hf = p, hq = u; const m = Math.hypot(hf, hq) || 1; hf /= m; hq /= m;
    v.x = n.x + d[0] * f + lx * q; v.y = n.y + d[1] * f + ly * q; v.hx = d[0] * hf + lx * hq; v.hy = d[1] * hf + ly * hq; }
  else { const q = s + 2 * A0 - len; v.x = n.x - d[0] * o + lx * q; v.y = n.y - d[1] * o + ly * q; v.hx = lx; v.hy = ly; }
}
const key = (n, a, b) => n.i * 8 + a * 2 + b;
function index() { lanes = []; box = J.map(() => []); for (const v of cars) { const k = key(v.n, v.a, v.b); (lanes[k] ??= []).push(v); if (v.n.real && v.s + v.L / 2 > -STOP + 8) box[v.n.i].push(v); } for (const l of lanes) if (l) l.sort((a, b) => b.s - a.s); }
const wantTurn = v => v.k !== 'vip' && v.k !== 'bus' && v.k !== 'truck' && v.k !== 'jatra' && v.tn < 2 && R() < .24;
function make(k, n, a, s) {
  const K = KINDS[k], b = k === 'bike' ? 1 : 0, o = b ? 32 : 16;
  const v = { id: uid++, n, a, b, k, L: K.L, W: K.W, o, bo: o, s, v: K.v * .8, mx: K.v * (.92 + R() * .16), tn: 0, w: 0, cheek: R() < K.c, col: R() * 7 | 0, viol: null, vt: 0, stuck: 0, cr: 0, gh: 0, brake: 0 };
  v.turn = wantTurn(v); if (v.turn) v.tn++; place(v); cars.push(v); return v; }
function spawn() {
  const m = day().market ? 1.5 : 1; let tot = 0; for (const e of EDGE) tot += e.w * (e.busy === 1 ? m : 1); let r = R() * tot, e; for (e of EDGE) { r -= e.w * (e.busy === 1 ? m : 1); if (r < 0) break; }
  const q = R(), busy = e.busy === 1, k = busy ? (q < .4 ? 'bike' : q < .58 ? 'car' : q < .72 ? 'taxi' : q < .89 ? 'micro' : q < .96 ? 'tempo' : 'bus') : (q < .27 ? 'bike' : q < .57 ? 'car' : q < .66 ? 'taxi' : q < .78 ? 'micro' : q < .82 ? 'tempo' : q < .91 ? 'bus' : 'truck');
  if (S.toll && e.a % 2 && (k === 'car' || k === 'taxi') && R() < T.tollShare[S.tollP] * (1 + Math.min(1, J.reduce((a, n) => a + n.q, 0) / 60))) { tollCar(e.a, k); return true; }
  const s = -e.n.len[e.a], l = lanes[key(e.n, e.a, k === 'bike' ? 1 : 0)], z = l && l[l.length - 1];
  if (z && z.s - z.L / 2 < s + KINDS[k].L / 2 + 10) return false; make(k, e.n, e.a, s); return true; }
function tollCar(a, k) { tolls.push({ id: uid++, k: k || pick(['car', 'car', 'taxi']), a, x: a === 3 ? B.x0 - 30 : B.x1 + 30, v: 120 + R() * 30, col: R() * 7 | 0, paid: 0 }); }

/* ---------- signals ---------- */
const green = (n, ax) => n.sig.ph === 'g' && n.sig.ax === ax;
const reset = () => { for (const n of J) { n.sig = { ax: (n.c + n.r) % 2, ph: 'g', t: R() * 3, hold: 0, lag: 0 }; n.q = 0; n.jt = 0; n.jam = 0; n.want = 0; n.dark = 0; n.off = n.off || null; } };
function go(n) { n.sig.ph = 'y'; n.sig.t = 0; n.want = 0; }
/* one touch always counts: if the lights are mid-change, the touch is remembered */
function touch(n) {
  if (!mine(n)) return 'city'; if (n.dark > 0 && !n.off) return 'dark';
  n.sig.hold = 9; if (n.sig.ph === 'g' && n.sig.t > .3) { go(n); return 'ok'; } n.want ^= 1; return 'ok'; }
function fine(v, by) { const red = v.viol === 'red', a = red ? T.fineRed : T.finePark; v.viol = null; v.paid = 1; if (v.park) v.leave = 1; const n = v.from || v.n; earn(a, 'fines'); D.nf++; mood(n, -1.2); emit('fine', { v, a, by }); }

/* ---------- one step ---------- */
function step(dt) {
  t += dt; index(); const dd = day(), wet = dd.rain ? .86 : 1, frac = time / T.dayLen;
  if (running) {
    time += dt; const rate = T.rate[Math.min(9, S.day)] * (.75 + .45 * Math.sin(Math.PI * Math.min(1, frac * 1.1)) ** 2 + (dd.surge && frac > .62 && frac < .9 ? .55 : 0));
    spawnT -= dt; if (spawnT < 0) spawnT = spawn() ? (.5 + R()) / rate : .12;
    if (S.toll) { tollT -= dt; if (tollT < 0) { tollT = [2.6, 4, 7.5][S.tollP] * (.6 + R() * .8); tollCar(R() < .5 ? 3 : 1); } }
    parkT -= dt; if (parkT < 0) { parkT = .4;
      const c = cars.filter(v => (v.k === 'car' || v.k === 'taxi' || v.k === 'micro') && v.n.real && mine(v.n) && !v.viol && v.s < -135 && v.s > -v.n.len[v.a] + 85 && !parks.some(p => p.n === v.n && p.a === v.a) && (v.n.busy || R() < .4));
      if (c.length && parks.length < 5) { const v = pick(c); cars.splice(cars.indexOf(v), 1); Object.assign(v, { park: 1, t: 0, leave: 0, done: 0, viol: null, v: 0 }); parks.push(v); parkT = T.parkEvery * (.6 + R() * .8) / (1 + S.day * .05); } }
    cowT -= dt; if (S.day > 0 && cowT < 0 && !cars.some(v => v.k === 'cow')) { const n = pick(J), a = R() * 4 | 0, s = -115 - R() * 40;
      if (mine(n) && !(lanes[key(n, a, 0)] || []).some(v => Math.abs(v.s - s) < 52)) { const v = make('cow', n, a, s); Object.assign(v, { v: 0, mx: 0, taps: 3, t: 0, turn: false, cheek: false }); place(v); emit('cow', v); cowT = 38 + R() * 30; } else cowT = 1; }
    if (!offer && !vip) { vipT -= dt; if (vipT < 0 && time < T.dayLen - 22) ask(); }
    if (offer && (offer.t -= dt) < 0) answer(false);
    if (dd.dark) { darkT -= dt; if (darkT < 0) { darkT = 17; const l = J.filter(mine).sort(() => R() - .5).slice(0, 4), h = l.filter(n => !n.off); for (const n of l) n.dark = 11; emit('dark', h.length); } }
    if (dd.jatra) { jatraT -= dt; if (jatraT < 0) { jatraT = 1e9; const e = EDGE.find(e => e.a === 0 && e.n.c === 1), v = make('jatra', e.n, e.a, -e.n.len[e.a] - 40); v.turn = false; emit('jatra', v); } }
    if (time >= T.dayLen) return endDay();
  } else { spawnT -= dt; if (spawnT < 0 && cars.length < 80) { spawn(); spawnT = .55; } }

  const yel = S.signals ? .6 : .9, red = S.signals ? .45 : .75;
  for (const n of J) { const q = n.sig, m = mine(n), o = m ? n.off : null, lv = m ? (o ? o.lv : 0) : 1; q.t += dt; q.hold -= dt; if (n.dark > 0) n.dark -= dt;
    if (q.ph === 'y' && q.t > yel) { q.ph = 'r'; q.t = 0; } if (q.ph === 'r' && q.t > red) { q.ph = 'g'; q.t = 0; q.ax ^= 1; q.lag = R() < .35 ? R() * 6 : 0; }
    if (n.want && q.ph === 'g' && q.t > .3) go(n);
    const w = [0, 0]; let st = 0, vp = -1;
    for (let a = 0; a < 4; a++) for (let b = 0; b < 2; b++) for (const v of lanes[key(n, a, b)] || []) { if (v.s > -STOP + 4) continue; if (v.v < 12 && v.k !== 'cow') st += b ? .6 : 1; if (v.s > -190 && (v.v < 25 || a % 2 === q.ax)) w[a % 2] += b ? .5 : 1; if (v.k === 'vip' && v.s > -200) vp = a % 2; }
    n.q = st; n.w = w; n.jt = st >= 8 ? (n.jt || 0) + dt : st < 4.5 ? 0 : n.jt || 0;
    if (n.jt > 3 && !n.jam && running && m) { n.jam = 1; emit('jam', n); } if (!n.jt) n.jam = 0;
    if (running) mood(n, (50 - S.mood[n.i]) * .0045 * dt); if (n.jam && running) { mood(n, -.4 * dt); if (n.jt > D.jamT) { D.jamT = n.jt; D.jam = n.name; } }
    if (o && running) { o.xp = Math.min(1, o.xp + dt / 130); if (o.trait === 'kind') mood(n, .13 * dt); }
    if (q.ph === 'g' && q.hold < 0) { const me = w[q.ax], ot = w[q.ax ^ 1], k = o && o.trait === 'quick' ? 1.6 : 0;
      if (lv === 4 && vp >= 0) { if (vp !== q.ax && q.t > 1.2) go(n); }
      else if (!running && !lv) { if (q.t > 7) go(n); }
      else if (lv === 1) { if (q.t > 10 - k * 1.4 + q.lag) go(n); } else if (lv === 2) { if (q.t > 7.5 - k) go(n); }
      else if (lv === 3) { if (q.t > 5 - k && (ot > me + 1 || (ot > 0 && q.t > 11 - k))) go(n); }
      else if (lv === 4) { if (q.t > 3.4 - k * .5 && (ot > me + .5 || (ot > 0 && q.t > 8 - k))) go(n); } }
    if (running && o && (lv > 1 || o.trait === 'eagle')) { n.ft = (n.ft ?? 0) - dt; if (n.ft < 0) { const e = o.trait === 'eagle'; n.ft = [0, 5, 5, 3, 1.2][lv] * (e ? .6 : 1); const p = [0, 0, .35, .7, 1][lv] + (e ? .45 : 0);
      const v = cars.concat(parks).find(v => v.viol && !v.skip && (v.from || v.n) === n); if (v) { if (R() < p) fine(v, o); else v.skip = 1; }
      if (lv === 4) { const c = cars.find(c => c.k === 'cow' && c.n === n && c.taps > 0); if (c && c.t > 5) c.taps = 0; for (const c of box[n.i]) if (c.cr > 0 && c.cr < 10) c.cr = .01; } } }
  }

  // people crossing
  pedT -= dt; if (pedT < 0 && peds.length < 26) { pedT = .75 * (.5 + R()); const n = R() < .72 ? pick(J.filter(n => n.busy)) : pick(J); peds.push({ id: uid++, n, arm: R() * 4 | 0, sd: R() < .5 ? -1 : 1, p: -1, j: R() * 8 - 4, z: R() * 9, col: R() * 7 | 0, sp: .9 + R() * .3 }); }
  const occ = J.map(() => [0, 0, 0, 0]);
  for (const p of peds) { if (p.p < 0) { const q = p.n.sig; if (!(q.ax === p.arm % 2 && q.ph !== 'r')) p.p = 0; } else { p.p += dt * 42 * p.sp; if (p.p < 86) occ[p.n.i][p.arm] = 1; } pedXY(p); }
  peds = peds.filter(p => p.p < 118);

  const boxed = J.map((n, i) => { const r = [0, 0]; for (const o of box[i]) if (o.v < 14 && !o.cr && o.s > -46) r[Math.abs(o.hx) > .7 ? 0 : 1] = 1; return r; });
  const spd = [.9, 1.03, 1.16][S.asphalt] * wet;
  for (const l of lanes) if (l) for (let i = 0; i < l.length; i++) { const v = l[i], n = v.n;
    if (v.k === 'cow') { v.t += dt; if (v.taps <= 0 || v.t > 40) { v.o += dt * 34; if (v.o > 62) v.dead = 1; } place(v); continue; }
    if (v.cr > 0) { v.cr -= dt * (S.tow ? 3.4 : 1); v.v = 0; if (v.cr <= 0) v.dead = 1; continue; }
    let gap = 1e3; const nose = v.s + v.L / 2, ld = l[i - 1], ax = v.a % 2;
    if (ld && !(v.gh > 0 && ld.s > -52 && !ld.cr)) gap = ld.s - v.s - (ld.L + v.L) / 2 - 5;
    if (n.real) {
      const xd = v.turn ? left(v.a) : v.a, xn = n.nb[xd], k = turnK(v), xl = lanes[key(xn, xd, v.b)], z = xl && xl[xl.length - 1];
      if (nose <= -STOP + 3) { const d = -STOP - nose;
        if (d < 150) { const g = green(n, ax) || (n.sig.ph === 'y' && n.sig.ax === ax && d < v.v * v.v / 460); let hold = !g || occ[n.i][v.a] || boxed[n.i][ax];
          if (!hold && z && z.v < 25) { let need = v.L + 9; for (const o of box[n.i]) if (o !== v && o.b === v.b && (o.turn ? left(o.a) : o.a) === xd && o.s + o.L / 2 > -STOP + 3) need += o.L + 6;
            if (z.s - z.L / 2 + xn.len[xd] - OUT < need) { hold = 1; if (d < 8 && v.k !== 'vip' && v.k !== 'jatra' && (v.bl = (v.bl || 0) + dt) > 8) { v.bl = 0; if (v.turn) v.turn = false; else if (v.k !== 'bus' && v.k !== 'truck') v.turn = true; } } }
          if (v.cheek && !g && running && mine(n) && d < 15 && v.w > 1.4 && !occ[n.i][v.a] && !boxed[n.i][ax] && !v.run) { v.run = 1; v.viol = 'red'; v.vt = 11; v.from = n; emit('viol', v); }
          if (hold && !v.run) gap = Math.min(gap, d); } }
      else {
        if (z) gap = Math.min(gap, z.s - z.L / 2 - (v.s + k - xn.len[xd]) - v.L / 2 - 5);
        if (v.stuck > 2.5) v.gh = 1.6; v.gh -= dt;
        for (const o of box[n.i]) { if (o === v || o.a === v.a) continue; const rx = o.x - v.x, ry = o.y - v.y, f = rx * v.hx + ry * v.hy; if (f <= 0 || f > 90) continue;
          const same = Math.abs(o.hx * v.hx + o.hy * v.hy), lt = Math.abs(rx * v.hy - ry * v.hx), ow = same * o.W + (1 - same) * o.L, ol = same * o.L + (1 - same) * o.W;
          if (lt < (v.W + ow) / 2 + 1) { if (v.run && same < .5 && v.s < 55) continue; if (v.gh > 0 && !o.cr) continue; gap = Math.min(gap, f - (v.L + ol) / 2 - 4); } }
        for (const p of peds) if (p.n === n && p.p >= 0) { const rx = p.x - v.x, ry = p.y - v.y, f = rx * v.hx + ry * v.hy, lt = Math.abs(rx * v.hy - ry * v.hx); if (f > 0 && f < 75 && lt < v.W / 2 + 5) gap = Math.min(gap, f - v.L / 2 - 6); } } }
    let mx = v.mx * (n.real && mine(n) ? spd : wet), ot = v.bo;
    for (const p of parks) if (p.n === n && p.a === v.a) { const q = p.s - v.s; if (q > -32 && q < 56) { ot = v.b ? 19 : 8; mx = Math.min(mx, q > 28 ? 50 : 25); } }
    if (Math.abs(ot - v.o) > .2) v.o += Math.sign(ot - v.o) * Math.min(30 * dt, Math.abs(ot - v.o));
    if (v.viol === 'red') { if (v.s > 32 || v.n !== v.from) mx *= .62; v.vt -= dt; if (v.vt < 0) { v.viol = null; } }
    if (v.turn && v.s > -72 && v.s < 8) mx *= .6;
    const want = gap < 2 ? 0 : Math.min(mx, Math.sqrt(440 * Math.max(0, gap - 1)));
    v.brake = want < v.v - 1 || want === 0; v.v = v.v < want ? Math.min(want, v.v + 115 * dt) : Math.max(want, v.v - 420 * dt);
    v.s += v.v * dt; v.stuck = v.v < 4 ? v.stuck + dt : 0;
    if (v.v < 14 && n.real) { v.w += dt; v.mad = v.w > T.patience; if (v.mad && running) mood(n, -.03 * dt); }
    if (n.real) { const k = turnK(v); if (v.s + k > OUT + 2) { const xd = v.turn ? left(v.a) : v.a;
      if (running && v.k !== 'vip' && mine(n)) { mood(n, v.w < 8 ? .3 : v.w < T.patience ? .04 : -.8); D.cars++; S.tot.cars++; S.flow = v.w < 9 ? S.flow + 1 : v.w > T.patience ? 0 : S.flow; if (S.flow >= T.flowGoal) { S.flow = 0; S.best++; earn(T.flowPay, 'flow'); emit('flow', n); } }
      v.o = v.bo; v.s = v.s + k - n.nb[xd].len[xd]; v.n = n.nb[xd]; v.a = xd; v.w = 0; v.mad = 0; v.run = 0; v.turn = false; v.bl = 0;
      if (v.k === 'vip' && vip) v.turn = vip.turnAt === v.n; else if (v.n.real && wantTurn(v)) { v.turn = true; v.tn++; } } }
    else if (v.s > v.L) v.dead = 1;
    place(v); }

  for (let i = parks.length; i--;) { const p = parks[i]; p.t += dt; p.v = 0;
    if (!p.leave) { p.o = Math.min(31, p.o + dt * 18); if (!p.viol && !p.done && p.t > T.parkGrace) { p.viol = 'park'; p.done = 1; emit('viol', p); } if (p.t > 38 || !mine(p.n)) { p.viol = null; p.leave = 1; } }
    else if (!(lanes[key(p.n, p.a, 0)] || []).some(v => Math.abs(v.s - p.s) < 44) && !(lanes[key(p.n, p.a, 1)] || []).some(v => Math.abs(v.s - p.s) < 24)) { parks.splice(i, 1); Object.assign(p, { park: 0, v: 28, stuck: 0, w: 0 }); cars.push(p); }
    place(p); }
  if (running) for (const n of J) for (const v of box[n.i]) if (v.run && !v.cr) for (const o of box[n.i]) if (o !== v && !o.cr && o.k !== 'vip' && o.k !== 'jatra' && Math.abs(o.hx * v.hx + o.hy * v.hy) < .5 && Math.hypot(o.x - v.x, o.y - v.y) < (v.W + o.L) / 2.4) { v.cr = o.cr = 14; v.viol = null; mood(n, -6); D.crash++; emit('crash', v); break; }
  if (cars.some(v => v.dead)) cars = cars.filter(v => !v.dead);
  for (const c of tolls) { c.x += (c.a === 3 ? 1 : -1) * c.v * dt; if (!c.paid && (c.a === 3 ? c.x > 160 : c.x < 890)) { c.paid = 1; if (running) { earn(T.tollPrice[S.tollP], 'toll'); emit('toll', c); } } }
  tolls = tolls.filter(c => c.x > B.x0 - 60 && c.x < B.x1 + 60);
  if (vip) stepVip(dt);
}
function pedXY(p) { const q = p.p < 0 ? -47 - Math.abs(p.j) * .8 : -47 + p.p, a = q * p.sd, b = 51 + p.j * .7, c = [[a, -b], [b, a], [a, b], [-b, a]][p.arm]; p.x = p.n.x + c[0]; p.y = p.n.y + c[1]; const s = p.sd * (p.p < 0 ? 0 : 1); p.hx = p.arm % 2 ? 0 : s; p.hy = p.arm % 2 ? s : 0; }

/* ---------- VIP convoys: a start, an end and a clock ---------- */
const WHO = ['A film star', 'A wedding party', 'A foreign guest', 'A business tycoon', 'A minister', 'A cricket team', 'A famous singer'];
function route() { for (let k = 0; k < 60; k++) { const e = pick(EDGE), js = []; let n = e.n, a = e.a, turned = R() < .4, turnAt = null; const pts = [{ x: e.m.x, y: e.m.y }];
  while (n.real && js.length < 8) { if (!mine(n)) break; js.push(n); if (!turned && js.length > 1 && R() < .45) { turned = 1; turnAt = n; a = left(a); pts.push({ x: n.x, y: n.y }); } n = n.nb[a]; }
  if (n.real || js.length < 3) continue; pts.push({ x: n.x, y: n.y }); let L = 0; for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y); return { e, js, pts, turnAt, L, end: n, endA: a }; } return null; }
function ask() { const r = route(); if (!r) { vipT = 8; return; } const cheap = R() < .33, pay = Math.round((cheap ? 5e3 + R() * 5e3 : 15e3 + R() * 9e3) * r.js.length * (day().vip || 1) / 1e3) * 1e3;
  offer = { ...r, pay, who: pick(WHO), limit: Math.round(r.L / 84 + 5), t: 13, max: 13 }; emit('offer', offer); }
function answer(yes) { if (!offer) return; const o = offer; offer = null; if (!yes) { vipT = T.vipEvery * (.5 + R() * .5); emit('offerEnd', 0); return; }
  vip = { ...o, el: 0, now: o.pay, cars: [], arrived: 0 }; const e = o.e; for (let i = 0; i < 3; i++) { const v = make('vip', e.n, e.a, -e.n.len[e.a] - 14 - i * 40); v.turn = o.turnAt === e.n; v.lead = i === 0; vip.cars.push(v); } emit('offerEnd', 1); }
function stepVip(dt) { const lead = vip.cars[0]; if (!vip.arrived) { vip.el += dt; vip.now = Math.round(vip.pay * clampN(1 - Math.max(0, vip.el - vip.limit) * .05, 0, 1) / 500) * 500; vip.x = lead.x; vip.y = lead.y; }
  if (!vip.arrived && (lead.dead || (lead.n === vip.end && lead.s > -90))) { vip.arrived = 1; earn(vip.now, 'vips'); if (vip.now) D.nv++; D.vipSay = vip.now === vip.pay ? `${vip.who} arrives on time and smiles` : `${vip.who} sits in traffic, unhappy`; emit('vipDone', vip); }
  else if (!vip.arrived && !vip.now) { vip.arrived = 1; D.vipSay = `${vip.who} gives up and walks`; emit('vipDone', vip); }
  if (vip.arrived && (vip.cars.every(v => v.dead) || !vip.now)) { for (const v of vip.cars) v.lead = false; vip = null; vipT = T.vipEvery * (.6 + R() * .6); } }

/* ---------- days and payments ---------- */
function begin() { clearD(); time = 0; running = true; darkT = 12; jatraT = 14; vipT = S.day ? Math.min(vipT, 14) : 30; if (offer) offer = null; sync(); emit('day', S.day); }
function pay() { const i = nextDue(); if (i < 0) return 'done'; if (S.cash < S.due[i]) return 'short'; S.cash -= S.due[i]; S.due[i] = 0; emit('paid', i); return 'ok'; }
function endDay() {
  running = false; offer = null; let c = 0; for (const n of J) if (mine(n)) c += (n.busy ? T.cityPay.busy : T.cityPay.quiet) * clampN(S.mood[n.i] / 60, .2, 1.5); c = Math.round(c / 500) * 500; earn(c, 'city');
  const r = { day: S.day, D, msg: '', hit: 0, miss: 0, lost: -1, deadline: 0 };
  if (!S.free && (S.day + 1) % T.payEvery === 0) { r.deadline = 1; const k = (S.day + 1) / T.payEvery - 1;
    for (let i = 0; i <= k; i++) if (S.due[i] && S.cash >= S.due[i]) { S.cash -= S.due[i]; S.due[i] = 0; r.took = i + 1; }
    if (S.due.slice(0, k + 1).some(x => x)) { S.strikes++; r.miss = 1; for (let i = 0; i <= k; i++) if (S.due[i]) S.due[i] = Math.min(T.pay * (1 + T.maxInterest), Math.round(S.due[i] * (1 + T.interest) / 500) * 500);
      if (S.strikes === T.strikes) { const own = [0, 1, 2, 3].filter(a => S.own[a]); if (own.length > 1) { const a = own.sort((p, q) => areaMood(p) - areaMood(q))[0]; S.own[a] = 0; S.due = S.due.map(x => Math.round(x * (1 - 1 / own.length) / 500) * 500); r.lost = a; for (const p of parks) if (!mine(p.n)) p.leave = 1; } } } }
  S.day++; S.cand = candidates(); sync();
  if (!S.free && S.day >= T.days) { r.end = owed() ? 'lost' : 'won'; r.stars = r.end === 'won' ? 1 + (S.own.every(x => x) ? 1 : 0) + (S.mood.reduce((a, b, i) => a + (S.own[J[i].area] ? b : 40), 0) / 12 >= 72 ? 1 : 0) : 0; if (r.end === 'won') S.free = 1; }
  emit('dayEnd', r); }

/* ---------- things you can buy ---------- */
const spend = c => { if (S.cash < c) { emit('short', c - S.cash); return false; } S.cash -= c; return true; };
const buy = {
  hire(i) { const o = S.cand[i]; if (!o || S.off.length >= T.maxOff || !spend(o.cost)) return null; S.cand[i] = null; const { cost, ...p } = o; S.off.push(p); return p; },
  train(o) { if (o.lv > 3 || !spend(trainCost(o))) return false; o.lv++; o.xp = 0; return true; },
  area(a) { if (S.own[a] || !spend(T.area[a])) return false; S.own[a] = 1; for (const n of J) if (n.area === a) S.mood[n.i] = Math.max(55, S.mood[n.i]); sync(); return true; },
  toll() { if (S.toll || !spend(T.toll)) return false; S.toll = 1; return true; },
  asphalt() { if (S.asphalt > 1 || !spend(T.asphalt[S.asphalt])) return false; S.asphalt++; return true; },
  signals() { if (S.signals || !spend(T.signals)) return false; S.signals = 1; return true; },
  tow() { if (S.tow || !spend(T.tow)) return false; S.tow = 1; return true; }
};
/* put an officer on a junction; whoever stood there swaps places */
function assign(o, i) { if (i >= 0 && !mine(J[i])) return false; const other = i >= 0 ? S.off.find(p => p.at === i && p !== o) : null; if (other) other.at = o.at; o.at = i; sync(); return true; }
function load(s) { S = s; uid = 1000 + S.off.length; for (const o of S.off) uid = Math.max(uid, o.id + 1); S.cand ??= candidates(); sync(); }
function restart() { cars = []; parks = []; peds = []; tolls = []; vip = offer = null; vipT = 30; cowT = 20; time = 0; for (const n of J) n.off = null; reset(); fresh(); sync(); clearD(); }
restart();
return Object.defineProperties(api, Object.getOwnPropertyDescriptors({ T, KINDS, AREAS, DAYS, TRAITS, LV, X, Y, B, DIR, RW, SW, STOP, J, N, EDGE, step, touch, green, fine, answer, begin, pay, buy, assign, sync, mine, areaMood, owed, nextDue, trainCost, load, restart, day, ask, route, emit,
  get S() { return S; }, get D() { return D; }, get cars() { return cars; }, get parks() { return parks; }, get peds() { return peds; }, get tolls() { return tolls; }, get time() { return time; }, get offer() { return offer; }, get vip() { return vip; }, get running() { return running; }, set running(v) { running = v; }, set vipT(v) { vipT = v; } }));
})();
if (typeof module !== 'undefined') module.exports = SIM;
