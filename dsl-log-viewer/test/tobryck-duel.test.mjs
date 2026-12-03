// Excerpt of the owner's plain-text pit-fighter duel vs Tobryck (test/fixtures/tobryck-duel-plain.txt, 2026-12-02).
// What it adds over the Madox duel: defences that name the skill ("parries your jab.", "dodges your uppercut.",
// "blocks your jab with a shield."), shield blocks, pit guard, and item-proc damage ("A flash of holy power erupts
// from ... and hits Tobryck!") that must not become an actor or count against the defender's rate.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  parseDmgLine, parseDefenceEvent, parseDefenceLine, dmgSource, dmgTarget, stripAnsi,
  computeDefenceStats, buildFightSummaryLines, WEAPON_EFFECT, WEAPON_EFFECT_DAMAGE,
} from '../src/damageParser.ts';

const lines = fs.readFileSync(new URL('./fixtures/tobryck-duel-plain.txt', import.meta.url), 'utf8').split(/\r?\n/);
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

test('skill-named defences parse as the same kinds as the "attack" forms', () => {
  const k = (l) => { const d = parseDefenceLine(l); return d && [d.kind, d.defender, d.attacker]; };
  assert.deepEqual(k('Tobryck parries your jab.'), ['parry', 'Tobryck', 'You']);
  assert.deepEqual(k('Tobryck parries your uppercut.'), ['parry', 'Tobryck', 'You']);
  assert.deepEqual(k('Tobryck parries your tiger strike.'), ['parry', 'Tobryck', 'You']);
  assert.deepEqual(k('Tobryck dodges your uppercut.'), ['dodge', 'Tobryck', 'You']);
  assert.deepEqual(k('Tobryck blocks your jab with a shield.'), ['shield block', 'Tobryck', 'You']);
  assert.deepEqual(k("You parry Yulik's jab."), ['parry', 'You', 'Yulik']);
  assert.deepEqual(k("You dodge Yulik's uppercut."), ['dodge', 'You', 'Yulik']);
  assert.deepEqual(k("You block Yulik's jab with your shield."), ['shield block', 'You', 'Yulik']);
});

test('look-alikes with a skill word are still not defences', () => {
  for (const l of [
    'Tobryck parries your attack and laughs at you in front of everyone.',
    'You dodge the falling rock.',
    'Tobryck dodges.',
    'Tobryck blocks your path.',
    'Tobryck parries your attack',                       // no full stop
  ]) assert.equal(parseDefenceLine(l), null, l);
});

test('every individual defence matches an independent count of the lines in the file', () => {
  const tob = pair('Tobryck', 'You');
  assert.equal(tob.byKind.parry, count(/^Tobryck parries your [a-z ]+\.$/));            // 18, six of them named skills
  assert.equal(tob.byKind.dodge, count(/^Tobryck dodges your [a-z ]+\.$/));              // 3
  assert.equal(tob.byKind['shield block'], count(/^Tobryck blocks your [a-z ]+ with a shield\.$/)); // 3
  assert.equal(tob.defended, 18 + 3 + 3);

  const you = pair('You', 'Tobryck');
  assert.equal(you.byKind.dodge, count(/^You dodge Tobryck's attack\.$/));               // 11
  assert.equal(you.byKind.slip, count(/^You step clear of Tobryck's swing\.$/));         // 3
  assert.equal(you.byKind['pit guard'], count(/^You catch Tobryck's blow on your forearms\.$/)); // 6
  assert.equal(you.defended, 11 + 3 + 6);
  assert.equal(you.secondArm, 0);
});

test('hits and misses match the file, and weapon procs are not counted against the defender', () => {
  const youHit = count(/^Tobryck's (slice|pierce) (wounds|mauls) you[.!]$/);
  const youMissed = count(/^Tobryck's (slice|pierce) misses you\.$/);
  assert.equal(pair('You', 'Tobryck').hitsTaken, youHit);
  assert.equal(pair('You', 'Tobryck').missesAgainst, youMissed);

  // your own strikes only: "Your pierce/jab/uppercut/crosscut/body blow <verb> Tobryck."; the proc line is separate
  const tobHit = count(/^Your [a-z ]+ (grazes|hits|injures|wounds) Tobryck\.$/);
  const tobMissed = count(/^Your [a-z ]+ misses Tobryck\.$/);
  assert.equal(pair('Tobryck', 'You').hitsTaken, tobHit);
  assert.equal(pair('Tobryck', 'You').missesAgainst, tobMissed);
});

test('item procs are one clean "Weapon effect" actor, never a sentence fragment, and get no defence row', () => {
  const procs = count(/^A flash of holy power erupts from .* and hits Tobryck!$/);
  assert.ok(procs > 20);
  const procEvents = events.filter(e => e.source === WEAPON_EFFECT);
  assert.equal(procEvents.length, procs);
  assert.ok(procEvents.every(e => e.target === 'Tobryck'));
  // a proc is a weapon flag worth about 5, not the 10.5 of the "hits" tier
  assert.ok(procEvents.every(e => e.value === WEAPON_EFFECT_DAMAGE));
  assert.equal(parseDmgLine("Your jab hits Tobryck.").value, 10.5);
  assert.ok(!events.some(e => /erupts|flash/i.test(e.source)));
  const text = buildFightSummaryLines(events).map(stripAnsi).join('\n');
  assert.deepEqual([...text.matchAll(/^\s+(\S+ vs [^:]+): \d+\/\d+ defended/gm)].map(m => m[1]).sort(), ['Tobryck vs You', 'You vs Tobryck']);
  assert.match(text, new RegExp(`${WEAPON_EFFECT}: \\d+ dmg  ·  ${procs} hits`));
  assert.doesNotMatch(text, /erupts/);
});

test('the fight summary prints both rows', () => {
  const text = buildFightSummaryLines(events).map(stripAnsi).join('\n');
  assert.match(text, /Tobryck vs You: 24\/\d+ defended[^\n]*dodge 3 [^\n]*parry 18 [^\n]*shield block 3 /);
  assert.match(text, /You vs Tobryck: 20\/\d+ defended[^\n]*dodge 11 [^\n]*slip 3 [^\n]*pit guard 6 /);
});
