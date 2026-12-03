// The owner's own plain-text pug duel (test/fixtures/madox-duel-plain.txt, 2026-12-02), run through the same
// per-line steps the viewers use, then compared with counts taken straight from the file by independent regexes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  parseDmgLine, parseDefenceEvent, dmgSource, dmgTarget, stripAnsi,
  computeDefenceStats, buildFightSummaryLines,
} from '../src/damageParser.ts';

const lines = fs.readFileSync(new URL('./fixtures/madox-duel-plain.txt', import.meta.url), 'utf8').split(/\r?\n/);
const count = (re) => lines.filter(l => re.test(l)).length;

function eventsOf(ls) {
  const events = [];
  for (const l of ls) {
    const dmg = parseDmgLine(l);
    if (dmg) {
      const plain = stripAnsi(l);
      events.push({ source: dmgSource(plain, dmg.plainIndex), target: dmgTarget(plain.slice(dmg.plainIndex + dmg.key.length)), key: dmg.key, value: dmg.value });
    } else {
      const d = parseDefenceEvent(l);
      if (d) events.push(d);
    }
  }
  return events;
}

const events = eventsOf(lines);
const rows = computeDefenceStats(events);
const pair = (defender, attacker) => rows.find(r => r.defender === defender && r.attacker === attacker);

test('every individual defence matches an independent count of the lines in the file', () => {
  const madox = pair('Madox', 'You');
  assert.equal(madox.byKind.parry, count(/^Madox parries your attack\.$/));                       // 20
  assert.equal(madox.byKind.dodge, count(/^Madox dodges your attack\.$/));                        // 11
  // "senses your attack coming" (29) plus the one bystander "senses they're about to be hit" line,
  // which names no attacker and goes to Madox's only attacker, You.
  assert.equal(madox.byKind['danger sense'],
    count(/^Madox senses your attack coming and avoids its blow\.$/) + count(/^Madox senses they're about to be hit and deflects the blow\.$/));
  assert.equal(madox.inferred, 1);
  assert.equal(madox.defended, 20 + 11 + 30);

  const you = pair('You', 'Madox');
  assert.equal(you.byKind.dodge, count(/^You dodge Madox's attack\.$/));                          // 11
  assert.equal(you.byKind.slip, count(/^You step clear of Madox's swing\.$/));                    // 4
  assert.equal(you.defended, 15);
});

test('hits and misses on each side match the file, and the bystander line is not a hit', () => {
  const youHit = count(/^Madox's (punch|divine power|shocking bite|roundhouse) (wounds|mauls|decimates) you[.!]$/);
  const youMissed = count(/^Madox's .* misses you\.$/);
  const you = pair('You', 'Madox');
  assert.equal(you.hitsTaken, youHit);        // 104
  assert.equal(you.missesAgainst, youMissed); // 5
  const madoxHit = count(/^Your (pierce|jab|uppercut) (grazes|injures|wounds)/);
  const madoxMissed = count(/^Your .* misses Madox\.$/);
  const madox = pair('Madox', 'You');
  assert.equal(madox.hitsTaken, madoxHit);        // 39
  assert.equal(madox.missesAgainst, madoxMissed); // 5
});

test('only the two real combatant pairs are reported, nothing for the "Madox\'s divine power" style sources', () => {
  assert.deepEqual(rows.map(r => `${r.defender} vs ${r.attacker}`).sort(), ['Madox vs You', 'You vs Madox']);
});

test('the fight summary prints both rows with rates', () => {
  const text = buildFightSummaryLines(events).map(stripAnsi).join('\n');
  assert.match(text, /You vs Madox: 15\/119 defended \(12\.6%\)\s+104 hit · 5 missed\s+dodge 11 \(9\.2%\) · slip 4 \(3\.4%\)/);
  assert.match(text, /Madox vs You: 61\/100 defended \(61\.0%\)\s+39 hit · 5 missed\s+dodge 11 \(11\.0%\) · parry 20 \(20\.0%\) · danger sense 30 \(30\.0%\)/);
  assert.match(text, /All defenders: 76\/219 defended \(34\.7%\)/);
});

test('fist phase only (after his weapons come off): the like-for-like punch exchange', () => {
  const start = lines.findIndex(l => l === 'Madox stops using hammer of justice.');
  assert.ok(start > 0);
  const phase = computeDefenceStats(eventsOf(lines.slice(start + 1)));
  const you = phase.find(r => r.defender === 'You' && r.attacker === 'Madox');
  const madox = phase.find(r => r.defender === 'Madox' && r.attacker === 'You');
  assert.deepEqual([you.defended, you.hitsTaken], [6, 69]);      // 2 dodges + 4 slips vs 69 punches
  assert.deepEqual([madox.defended, madox.hitsTaken], [34, 38]);
});
