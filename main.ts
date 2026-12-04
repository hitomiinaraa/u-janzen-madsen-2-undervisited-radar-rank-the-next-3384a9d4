import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

// Ranker for one snapshot: estimate each eligible game's breakout chance from its
// recent level, sustained growth, staying power and spike shape, then pick the
// list length with the best expected pass value for the week's drift class.
// Deterministic by construction: no clocks, no dice.

type Game = {
  id?: unknown;
  visits?: unknown;
  favorites?: unknown;
  avg_session_min?: unknown;
  days_since_release?: unknown;
  daily_visits?: unknown;
};

type Scored = { id: string; p: number };

const clamp = (x: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, x));
const mean = (a: number[]): number => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);

function median(a: number[]): number {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function num(x: unknown): number {
  const v = Number(x);
  return Number.isFinite(v) ? v : 0;
}

function dailyOf(g: Game): number[] {
  if (!Array.isArray(g.daily_visits)) return [];
  return g.daily_visits.map((x) => Math.max(0, num(x)));
}

function activeOf(g: Game): number[] {
  const d = dailyOf(g);
  if (!d.length) return [0];
  const age = num(g.days_since_release) || d.length;
  if (age >= d.length) return d;
  return d.slice(d.length - Math.max(1, Math.floor(age)));
}

function linfit(d: number[]): { slope: number; r2: number } {
  const pts: [number, number][] = [];
  d.forEach((y, x) => {
    const ly = Math.log1p(Math.max(0, y));
    if (ly > 0) pts.push([x, ly]);
  });
  if (pts.length < 2) return { slope: 0, r2: 0 };
  const mx = mean(pts.map((p) => p[0]));
  const my = mean(pts.map((p) => p[1]));
  let n = 0;
  let dn = 0;
  for (const [x, y] of pts) {
    n += (x - mx) * (y - my);
    dn += (x - mx) * (x - mx);
  }
  const slope = dn ? n / dn : 0;
  const b = my - slope * mx;
  let ssT = 0;
  let ssR = 0;
  for (const [x, y] of pts) {
    ssT += (y - my) * (y - my);
    const r = y - (b + slope * x);
    ssR += r * r;
  }
  return { slope, r2: ssT > 0 ? clamp(1 - ssR / ssT, 0, 1) : 0 };
}

function weekDrift(games: Game[]): number {
  const established = games.filter((g) => num(g.days_since_release) >= 14 && dailyOf(g).length >= 7);
  const base = established.length >= 1 ? established : games;
  return median(base.map((g) => linfit(dailyOf(g)).slope));
}

function kindOf(ms: number): string {
  if (ms <= -0.014) return 'none';
  if (ms <= -0.0015) return 'quiet';
  if (ms <= 0.015) return 'normal';
  return 'viral';
}

function breakoutChance(g: Game, ms: number): number {
  const a = activeOf(g);
  const n = a.length;
  const visits = num(g.visits);
  const need = Math.max(1, (100000 - visits) / 30);
  const last3 = mean(a.slice(-3));
  const max = Math.max(...a, 0);
  const mi = a.indexOf(max);
  const preMed = mi > 0 ? median(a.slice(0, mi)) : median(a);
  const peakRatio = max / Math.max(1, preMed);
  const recentJump = n >= 6 ? mean(a.slice(-3)) / Math.max(1, mean(a.slice(-6, -3))) : 1;

  let spike = 0;
  if (n >= 4) {
    spike += clamp(Math.log(Math.max(1, peakRatio / 6)), 0, 2);
    spike += clamp(Math.log(Math.max(1, recentJump / 3)), 0, 1.5);
  }
  const after = a.slice(mi + 1);
  if (n >= 5 && after.length >= 1 && max > 0 && peakRatio > 4) {
    const post = mean(after) / max;
    if (post < 0.6) spike += (0.6 - post) * 2;
  }

  let level = last3;
  if (spike > 0.8 && n >= 4) {
    const preLevel = median(a.slice(0, Math.max(1, n - 3)));
    level = Math.max(preLevel, last3 * Math.exp(-spike));
  }

  const fit = linfit(a);
  const sPre = n >= 7 ? linfit(a.slice(0, n - 3)).slope : fit.slope;
  let growth = n <= 2 ? fit.slope * 0.3 : clamp(0.55 * fit.slope + 0.45 * sPre, -0.1, 0.32);
  if (spike > 0.8) growth = Math.min(growth, sPre + 0.03);

  const favShare = (num(g.favorites) + 40) / (visits + 800);
  const sess = 14 + (clamp(num(g.avg_session_min), 0, 34) - 14) * (visits / (visits + 1200));
  const staying = 8 * (favShare - 0.05) + 0.06 * (sess - 14);
  const age = num(g.days_since_release) || n;

  let up = 0;
  let pairs = 0;
  for (let i = 1; i < n; i++) {
    pairs++;
    if (a[i] >= a[i - 1]) up++;
  }
  const upFrac = pairs ? up / pairs : 0.5;

  const rel = n >= 14 ? 1 : n / (n + 4);
  const gEff = clamp(growth * rel, -0.08, 0.26);
  const horizon = clamp(10 + 12 * clamp(staying, -1, 2), 2, 26);
  let mult: number;
  if (Math.abs(gEff) < 1e-4) mult = 1;
  else if (gEff > 0) {
    const e = Math.exp(gEff * horizon);
    mult = (e - 1) / (30 * gEff) + (e * (30 - horizon)) / 30;
  } else mult = (Math.exp(30 * gEff) - 1) / (30 * gEff);
  const projLog = Math.log((Math.max(1, level) * Math.max(0.02, mult)) / need);

  const n1 = n === 1 ? 1 : 0;
  const n2 = n === 2 ? 1 : 0;
  const gCons = clamp(growth * fit.r2, -0.05, 0.08);
  const ageLog = Math.log1p(Math.min(age, 90));
  const levelLog = Math.log(Math.max(1, level));

  const logit =
    -5.448965 +
    0.61464 * projLog -
    0.584018 * spike +
    9.365944 * gCons +
    1.365133 * upFrac +
    27.100677 * ms +
    0.895666 * n1 -
    1.235219 * n2 +
    7.049856 * (n1 * ms * 10) +
    4.794025 * (n2 * ms * 10) +
    0.109016 * ageLog +
    0.345876 * levelLog;
  return 1 / (1 + Math.exp(-logit));
}

const W = (i: number): number => 1 / Math.log2(i + 2);
const IDEAL: number[] = [0];
for (let i = 0; i < 10; i++) IDEAL.push(IDEAL[i] + W(i));

function choose(ranked: Scored[], kind: string): string[] {
  if (kind === 'none' || !ranked.length) return [];
  const range: [number, number] =
    kind === 'quiet' ? [2, 4] : kind === 'normal' ? [4, 8] : kind === 'viral' ? [11, 18] : [1, 10];
  const cap = Math.min(10, range[1], ranked.length);
  const bars = [0.2, 0.4, 0.6];
  let bestL = 0;
  let bestVal = -1;
  for (let L = 0; L <= cap; L++) {
    const top = ranked.slice(0, L);
    let val = 0;
    for (let mask = 0; mask < 1 << L; mask++) {
      let prob = 1;
      let gain = 0;
      let correct = 0;
      for (let i = 0; i < L; i++) {
        if ((mask >> i) & 1) {
          prob *= top[i].p;
          gain += W(i);
          correct++;
        } else prob *= 1 - top[i].p;
      }
      if (prob < 1e-12) continue;
      const lo = Math.max(range[0], correct);
      const hi = range[1];
      let passAvg = 0;
      for (let t = lo; t <= hi; t++) {
        const sc = L === 0 ? 0 : gain / IDEAL[Math.max(L, Math.min(t, 10))];
        let pass = 0;
        for (const b of bars) if (sc >= b - 1e-9) pass++;
        passAvg += pass / bars.length;
      }
      passAvg /= Math.max(1, hi - lo + 1);
      val += prob * passAvg;
    }
    if (val > bestVal + 1e-9) {
      bestVal = val;
      bestL = L;
    }
  }
  return ranked.slice(0, bestL).map((r) => r.id);
}

function solve(text: string): string[] {
  const clean = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const snap = JSON.parse(clean) as { games?: unknown };
  const games: Game[] = Array.isArray(snap.games) ? (snap.games as Game[]) : [];
  const ms = weekDrift(games);
  const kind = kindOf(ms);
  const ranked: Scored[] = [];
  for (const g of games) {
    if (typeof g.id !== 'string') continue;
    if (!(num(g.visits) < 25000)) continue;
    ranked.push({ id: g.id, p: breakoutChance(g, ms) });
  }
  ranked.sort((x, y) => y.p - x.p || (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
  return choose(ranked, kind);
}

function runJob(inputPath: string, outputPath: string): void {
  let ranked: string[] = [];
  try {
    ranked = solve(readFileSync(inputPath, 'utf8'));
  } catch {
    ranked = [];
  }
  mkdirSync(dirname(outputPath), { recursive: true });
  writeFileSync(outputPath, `${JSON.stringify({ ranked })}\n`);
}

const args = process.argv.slice(2);
if (args.length >= 2) {
  runJob(args[0], args[1]);
} else if (args.length === 1) {
  runJob(args[0], join('/output', basename(args[0]).replace(/\.in$/, '.out')));
} else {
  const names = readdirSync('/input')
    .filter((f) => f.endsWith('.in'))
    .sort();
  for (const name of names) runJob(join('/input', name), join('/output', name.replace(/\.in$/, '.out')));
}
