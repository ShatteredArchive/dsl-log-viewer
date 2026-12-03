// Step 2 of 2. node scripts/corpus-hp-analyse.mjs <out.tsv> <by-verb.json> [sanctuary 0|1]
// Tier ranges (A) from rounds with one damage line on you, flag damage (B1-B3) by least squares. See README.
import fs from 'node:fs';
const [hdr, ...rows] = fs.readFileSync(process.argv[2], 'utf8').trim().split('\n').map(l => l.split('\t'));
const col = Object.fromEntries(hdr.map((h, i) => [h, i]));
const FLAGS = ['unholyFlashYou', 'holyFlashYou', 'shocked', 'burned', 'frost', 'vamp', 'holyWrath', 'unholyWrath', 'poison', 'stunned', 'manaDrain'];
const R = rows.map(r => ({
  loss: +r[col.loss], V: +r[col.V], n: +r[col.nDmg], ticks: +r[col.ticks], heal: +r[col.heal], dot: +r[col.dot],
  sanc: +r[col.sanc], keys: r[col.keys] ? r[col.keys].split(',') : [], hpMax: +r[col.hpMax], f: Object.fromEntries(FLAGS.map(n => [n, +r[col[n]]])),
}));
const anyFlag = r => FLAGS.some(n => r.f[n] > 0);
const SANC = process.argv[4] === undefined ? null : +process.argv[4];
const clean = r => !r.ticks && !r.heal && !r.dot && (SANC === null || r.sanc === SANC);
const q = (a, p) => a[Math.min(a.length - 1, Math.floor(p * a.length))];
const mid = {}; // exported later

console.log(`sanctuary filter: ${SANC === null ? 'none' : SANC}`);
console.log(`rows ${R.length}, clean ${R.filter(clean).length}`);

// ── A. Tier ranges: rounds with exactly ONE damage line aimed at You and nothing else going on ──
const byKey = {};
for (const r of R) if (r.n === 1 && clean(r) && !anyFlag(r) && r.loss >= 0) (byKey[r.keys[0]] ??= []).push(r.loss);
const ORDER = ['misses','miss','scratches','scratch','grazes','graze','hits','hit','injures','injure','wounds','wound','mauls','maul','decimates','decimate','devastates','devastate','maims','maim','MUTILATES','MUTILATE','DISEMBOWELS','DISEMBOWEL','DISMEMBERS','DISMEMBER','MASSACRES','MASSACRE','MANGLES','MANGLE','DEMOLISHES','DEMOLISH','DEVASTATES','DEVASTATE','OBLITERATES','OBLITERATE','ANNIHILATES','ANNIHILATE','ERADICATES','ERADICATE','GHASTLY','HORRID','DREADFUL','HIDEOUS','INDESCRIBABLE','UNSPEAKABLE'];
console.log('\nA. HP lost in a round with ONE damage line on you, no flag/heal/tick/dot:');
console.log('verb'.padEnd(13), 'n'.padStart(6), 'min'.padStart(5), 'p2'.padStart(5), 'p10'.padStart(5), 'med'.padStart(5), 'p90'.padStart(5), 'p98'.padStart(5), 'max'.padStart(5), '  modal band(width 4 of p5..p95)');
const tierMed = {};
for (const k of ORDER) {
  const a = byKey[k]; if (!a) continue; a.sort((x, y) => x - y);
  tierMed[k] = q(a, 0.5);
  console.log(k.padEnd(13), String(a.length).padStart(6), String(a[0]).padStart(5), String(q(a, .02)).padStart(5), String(q(a, .1)).padStart(5), String(q(a, .5)).padStart(5), String(q(a, .9)).padStart(5), String(q(a, .98)).padStart(5), String(a[a.length - 1]).padStart(5));
}
fs.writeFileSync(process.argv[3], JSON.stringify(Object.fromEntries(Object.entries(byKey).map(([k, a]) => [k, a]))));

// ── B. Flags ──
// B1: rounds whose ONLY damage is the flag: nDmg=0, one flag type, count 1
console.log('\nB1. HP lost in rounds with the flag line and NO tier damage line on you (clean, loss>=0):');
for (const f of FLAGS) {
  const a = R.filter(r => clean(r) && r.f[f] === 1 && FLAGS.every(g => g === f || !r.f[g]) && r.n === 0 && r.loss >= 0).map(r => r.loss).sort((x, y) => x - y);
  if (a.length) console.log(f.padEnd(15), 'n', String(a.length).padStart(5), ' min', a[0], ' p10', q(a, .1), ' med', q(a, .5), ' p90', q(a, .9), ' max', a[a.length - 1]);
}
// B2: rounds with one tier hit + one flag: loss - (median loss of that verb) = flag contribution
console.log('\nB2. flag contribution = round loss - median loss of the same verb alone (1 tier hit + 1 flag line of one type):');
for (const f of FLAGS) {
  const d = [];
  for (const r of R) if (clean(r) && r.n === 1 && r.f[f] === 1 && FLAGS.every(g => g === f || !r.f[g]) && tierMed[r.keys[0]] !== undefined && r.keys[0] !== 'misses' && r.loss >= 0) d.push(r.loss - tierMed[r.keys[0]]);
  d.sort((x, y) => x - y);
  if (d.length >= 5) console.log(f.padEnd(15), 'n', String(d.length).padStart(5), ' p10', q(d, .1).toFixed(1), ' med', q(d, .5).toFixed(1), ' p90', q(d, .9).toFixed(1), ' mean', (d.reduce((s, x) => s + x, 0) / d.length).toFixed(1));
}
// B3: OLS: loss ~ sum_k c_k * count_k + sum_f b_f * flag_f  (clean rows, loss>=0)
const keys = ORDER.filter(k => (byKey[k]?.length ?? 0) >= 30 && k !== 'misses' && k !== 'miss');
const names = [...keys, ...FLAGS];
const X = [], y = [];
for (const r of R) {
  if (!clean(r) || r.loss < 0) continue;
  if (!keys.length) continue;
  const cnt = Object.fromEntries(keys.map(k => [k, 0]));
  let unmodeled = false;
  for (const k of r.keys) { if (k in cnt) cnt[k]++; else if (k !== 'misses' && k !== 'miss') unmodeled = true; }
  if (unmodeled) continue;
  X.push([...keys.map(k => cnt[k]), ...FLAGS.map(f => r.f[f])]); y.push(r.loss);
}
function solve(A, b) { const n = b.length; for (let i = 0; i < n; i++) { let p = i; for (let j = i + 1; j < n; j++) if (Math.abs(A[j][i]) > Math.abs(A[p][i])) p = j; [A[i], A[p]] = [A[p], A[i]]; [b[i], b[p]] = [b[p], b[i]]; if (Math.abs(A[i][i]) < 1e-9) A[i][i] = 1e-9; for (let j = i + 1; j < n; j++) { const f = A[j][i] / A[i][i]; for (let k = i; k < n; k++) A[j][k] -= f * A[i][k]; b[j] -= f * b[i]; } } const x = Array(n).fill(0); for (let i = n - 1; i >= 0; i--) { let s = b[i]; for (let k = i + 1; k < n; k++) s -= A[i][k] * x[k]; x[i] = s / A[i][i]; } return x; }
const m = names.length; const XtX = Array.from({ length: m }, () => Array(m).fill(0)), Xty = Array(m).fill(0);
for (let i = 0; i < X.length; i++) for (let a = 0; a < m; a++) { if (!X[i][a]) continue; Xty[a] += X[i][a] * y[i]; for (let b = 0; b < m; b++) XtX[a][b] += X[i][a] * X[i][b]; }
const beta = solve(XtX.map(r => r.slice()), Xty.slice());
let sse = 0; for (let i = 0; i < X.length; i++) { let p = 0; for (let a = 0; a < m; a++) p += X[i][a] * beta[a]; sse += (y[i] - p) ** 2; }
const s2 = sse / (X.length - m);
// diag of inverse for SE: solve unit vectors (only for flags)
console.log(`\nB3. least squares over ${X.length} rounds (loss = sum coef*count):`);
for (let a = 0; a < m; a++) {
  const isFlag = a >= keys.length; const nz = X.filter(r => r[a] > 0).length;
  if (!nz) continue;
  const e = Array(m).fill(0); e[a] = 1; const inv = solve(XtX.map(r => r.slice()), e);
  console.log(names[a].padEnd(15), (isFlag ? 'FLAG ' : 'tier ') + 'coef', beta[a].toFixed(1).padStart(7), ' ±', Math.sqrt(s2 * Math.max(inv[a], 0)).toFixed(1).padStart(5), ' rounds', nz);
}

console.log('\nHistograms (loss value: count) for single-line rounds:');
for (const k of ["hits","injures","wounds","mauls","devastates","DEVASTATES"]) {
  const a = byKey[k]; if (!a) continue; const h = {}; for (const v of a) h[v] = (h[v] || 0) + 1;
  const top = Object.entries(h).sort((x, y) => +x[0] - +y[0]).filter(([v]) => +v <= (tierMed[k] * 2 + 6)).map(([v, c]) => v + ":" + c);
  console.log(k.padEnd(11), top.join(" "));
}
