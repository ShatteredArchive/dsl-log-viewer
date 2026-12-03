// Step 1 of 2. node scripts/corpus-hp-rounds.mjs <out.tsv>   (about 10 min over the 4 GB server-log corpus)
// Walks the Docker game-server corpus, rebuilds text lines from the raw stream, and cuts the stream into rounds at
// every char_data (DSL sends one before each prompt). For each round that has damage aimed at You or a weapon-flag
// line, writes one TSV row: HP lost, summed tier value of the damage lines aimed at You, and a count per flag line.
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { parseDmgLine, dmgSource, dmgTarget, stripAnsi, parseDefenceLine } from '../src/damageParser.ts';

const ROOT = 'C:/Projects/DSL/GameLogs/ShatteredArchive/Docker/game-server';
const OUT = process.argv[2];
const files = [];
(function walk(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); e.isDirectory() ? walk(p) : p.endsWith('.jsonl') && files.push(p); } })(ROOT);
files.sort();

const FLAGS = {
  unholyFlashYou: /^A flash of unholy power erupts from .* and hits you!$/i,
  holyFlashYou: /^A flash of holy power erupts from .* and hits you!$/i,
  flashOther: /^A flash of (?:un)?holy power erupts from .* and hits (?!you!)/i,
  shocked: /^You are shocked by /,
  burned: /sears your flesh/,
  frost: /surrounds you with ice/,
  vamp: /drawing your life away/,
  holyWrath: /^You feel a surge of .*'s holy wrath/,
  unholyWrath: /^You feel a surge of .*'s unholy wrath/,
  poison: /^You (?:shiver|shivers) and suffer/,
  stunned: /^You are knocked to the ground by /,
  manaDrain: /drawing your energy away/,
};
const HEAL = /(feel better|heals you|You feel (?:refreshed|healthier)|quaff|recite|regenerat|lay hands|You are no longer|You feel less|cure|restore|devour|You eat|You drink)/i;
const DOT = /(BLEEDING|poison|You are burning|on fire|starv|You are thirsty|You are hungry|drown|plague|disease|You (?:fall|plunge)|lava|acid)/i;
const names = Object.keys(FLAGS);
const out = fs.createWriteStream(OUT);
out.write(['loss', 'V', 'nDmg', ...names, 'ticks', 'heal', 'dot', 'sanc', 'keys', 'hpMax', 'file'].join('\t') + '\n');

let rounds = 0, written = 0; let sancState = 0;
for (const f of files) {
  let buf = '', lines = [], hpPrev = null, ticks = 0, hpMax = 0;
  const rl = readline.createInterface({ input: fs.createReadStream(f), crlfDelay: Infinity });
  for await (const raw of rl) {
    if (raw.includes('"game:remote-server:raw"')) {
      let rec; try { rec = JSON.parse(raw); } catch { continue; }
      buf += rec.payload?.data ?? '';
      let i;
      while ((i = buf.indexOf('\n')) >= 0) { lines.push(stripAnsi(buf.slice(0, i)).replace(/\r/g, '').trim()); buf = buf.slice(i + 1); }
    } else if (raw.includes('"game:remote-server:gmcp"')) {
      if (raw.includes('char_data {')) {
        let rec; try { rec = JSON.parse(raw); } catch { continue; }
        const d = rec.payload?.data ?? '';
        const hp = /"hp":\s*(-?\d+)/.exec(d); const mx = /"max_hp":\s*(\d+)/.exec(d);
        if (!hp) continue;
        const now = +hp[1]; hpMax = mx ? +mx[1] : hpMax;
        if (hpPrev !== null) {
          rounds++;
          let sancStart = sancState, sancChanged = 0; let V = 0, nDmg = 0, dot = 0, heal = 0; const keys = []; const c = Object.fromEntries(names.map(n => [n, 0]));
          for (const l of lines) {
            if (!l) continue;
            if (HEAL.test(l)) heal = 1;
            if (DOT.test(l)) dot = 1;
            if (l === 'You are surrounded by a white aura.') { sancState = 1; sancChanged = 1; }
            else if (l === 'The white aura around your body fades.') { sancState = 0; sancChanged = 1; }
            let matched = false;
            for (const n of names) if (FLAGS[n].test(l)) { c[n]++; matched = true; }
            const d1 = parseDmgLine(l);
            if (d1) {
              const tgt = dmgTarget(l.slice(d1.plainIndex + d1.key.length)); const src = dmgSource(l, d1.plainIndex);
              if (tgt === 'you' && src !== 'You') {
                if (/\berupts from\b/.test(l)) continue;           // counted as a flag, never as tier damage
                V += d1.value; nDmg++; keys.push(d1.key);
              }
            }
          }
          if (nDmg > 0 || names.some(n => c[n] > 0 && n !== 'flashOther')) {
            written++;
            out.write([hpPrev - now, V, nDmg, ...names.map(n => c[n]), ticks, heal, dot, sancChanged ? 2 : sancStart, keys.join(','), hpMax, path.basename(f)].join('\t') + '\n');
          }
        }
        hpPrev = now; lines = []; ticks = 0;
      } else if (raw.includes('tick {')) ticks++;
    }
  }
  console.error(`${path.basename(f)} rounds=${rounds} rows=${written}`);
}
out.end();
console.error('DONE', rounds, written);
