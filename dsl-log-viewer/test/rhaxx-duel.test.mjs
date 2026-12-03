// The owner's plain-text duel, Bronson (Yinn pugilist) vs Rhaxx (ogre armsman), 2026-12-02: 1,628 lines with prompts,
// typed commands and notes (test/fixtures/rhaxx-duel-plain.txt). Pinned here because it has
//  - a trailing "  V" marker on 104 damage lines ("Your pierce hits Rhaxx.  V") that used to split the target into
//    "Rhaxx" and "Rhaxx.  V" (so Rhaxx's hits vanished from his row and he read as 100% defended),
//  - "You get hit by Rhaxx's concealed dagger!", which was credited to You as damage dealt,
//  - shield blocks, the second pit-guard forearm, and slip.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  parseDmgLine, parseDefenceEvent, dmgSource, dmgTarget, stripAnsi,
  computeDefenceStats, buildFightSummaryLines,
} from '../src/damageParser.ts';

const lines = fs.readFileSync(new URL('./fixtures/rhaxx-duel-plain.txt', import.meta.url), 'utf8').split(/\r?\n/);
const count = (re) => lines.filter(l => re.test(l)).length;

const events = [];
for (const l of lines) {
  const dmg = parseDmgLine(l);
  if (dmg) {
    const plain = stripAnsi(l);
    events.push({ source: dmgSource(plain, dmg.plainIndex), target: dmgTarget(plain.slice(dmg.plainIndex + dmg.key.length)), key: dmg.key, value: dmg.value });
  } else {
    const d = parseDefenceEvent(l);
    if (d) events.push(d);
  }
}
const rows = computeDefenceStats(events);
const pair = (defender, attacker) => rows.find(r => r.defender === defender && r.attacker === attacker);

test('the "  V" marker is not part of any name: only You and Rhaxx exist', () => {
  assert.ok(count(/[.!]  V$/) > 100);
  const names = new Set(events.flatMap(e => [e.source, e.target]).map(n => n.toLowerCase()));
  assert.deepEqual([...names].sort(), ['rhaxx', 'you']);
});

test('every individual defence matches an independent count of the lines in the file', () => {
  const rhaxx = pair('Rhaxx', 'You');
  assert.equal(rhaxx.byKind.dodge, count(/^Rhaxx dodges your [a-z ]+\.$/));                            // 72
  assert.equal(rhaxx.byKind.parry, count(/^Rhaxx parries your [a-z ]+\.$/));                           // 76
  assert.equal(rhaxx.byKind['shield block'], count(/^Rhaxx blocks your [a-z ]+ with a shield\.$/));    // 91
  assert.equal(rhaxx.defended, 72 + 76 + 91);

  const you = pair('You', 'Rhaxx');
  assert.equal(you.byKind.dodge, count(/^You dodge Rhaxx's [a-z ]+\.$/));                               // 141
  assert.equal(you.byKind.slip, count(/^You step clear of Rhaxx's swing\.$/));                          // 3
  const first = count(/^You catch Rhaxx's blow on your forearms\.$/);                                    // 24
  const second = count(/^You turn aside another blow from Rhaxx with your other forearm\.$/);           // 2
  assert.equal(you.byKind['pit guard'], first + second);
  assert.equal(you.secondArm, second);
  assert.equal(you.defended, 141 + 3 + first + second);
});

test('hits and misses on each side match the file, with the "  V" lines and the concealed dagger counted', () => {
  const HIT = '(?:grazes|hits|injures|wounds|mauls|decimates|devastates)';
  const youHit = count(new RegExp(`^Your [a-z\- ]+ ${HIT} Rhaxx[.!](?:  V)?$`));
  assert.equal(pair('Rhaxx', 'You').hitsTaken, youHit);
  assert.equal(pair('Rhaxx', 'You').missesAgainst, count(/^Your [a-z\- ]+ misses Rhaxx\.$/));

  const rhaxxHit = count(/^Rhaxx's [a-z ]+ (?:wounds|mauls|decimates|MANGLES) you[.!](?:  V)?$/);
  const dagger = count(/^You get hit by Rhaxx's concealed dagger!$/);
  assert.equal(dagger, 1);
  assert.equal(pair('You', 'Rhaxx').hitsTaken, rhaxxHit + dagger);
  assert.equal(pair('You', 'Rhaxx').missesAgainst, count(/^Rhaxx's [a-z ]+ misses you\.$/));
});

test('the concealed dagger is damage Rhaxx dealt to you, not damage you dealt', () => {
  const l = "You get hit by Rhaxx's concealed dagger!";
  const dmg = parseDmgLine(l);
  assert.ok(dmg);
  assert.equal(dmgSource(l, dmg.plainIndex), 'Rhaxx');
  assert.equal(dmgTarget(l.slice(dmg.plainIndex + dmg.key.length)), 'you');
});

test('the marker is stripped from defence lines too', () => {
  const d = parseDefenceEvent('Rhaxx parries your attack.  V');
  assert.deepEqual([d?.target, d?.source, d?.defence?.kind], ['Rhaxx', 'You', 'parry']);
});

test('the fight summary has exactly two rows and the right rates', () => {
  const text = buildFightSummaryLines(events).map(stripAnsi).join('\n');
  assert.deepEqual([...text.matchAll(/^\s+(\S+ vs [^:]+): \d+\/\d+ defended/gm)].map(m => m[1]).sort(), ['Rhaxx vs You', 'You vs Rhaxx']);
  assert.match(text, /Rhaxx vs You: 239\/337 defended \(70\.9%\)\s+98 hit · 23 missed\s+dodge 72 [^\n]*parry 76 [^\n]*shield block 91 /);
  assert.match(text, /You vs Rhaxx: 170\/257 defended \(66\.1%\)\s+87 hit · 14 missed\s+dodge 141 [^\n]*slip 3 [^\n]*pit guard 26 [^\n]*\(2 2nd arm\)/);
});
