// Run: pnpm test   (node --test; Node 24+/26 strips the types of damageParser.ts itself)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseDefenceLine, parseDefenceEvent, parseDmgLine, computeDefenceStats,
  buildDefenceLines, buildRoundSummaryLines, buildFightSummaryLines, eventsToActorMap, stripAnsi,
} from '../src/damageParser.ts';

// Lines marked [corpus] are copied from the server log corpus (2026-06 .. 2026-11);
// [owner] lines are the owner's wording for messages newer than the corpus.
const CASES = [
  // [line, kind, defender, attacker, second]
  ['A gnome stone excavator dodges your attack.', 'dodge', 'gnome stone excavator', 'You'],               // [corpus]
  ['You dodge a thread vendor\'s attack.', 'dodge', 'You', 'thread vendor'],                             // [corpus shape]
  ['The corrupted golem parries your attack.', 'parry', 'corrupted golem', 'You'],                       // [corpus]
  ['You parry a gnome stone excavator\'s attack.', 'parry', 'You', 'gnome stone excavator'],             // [corpus]
  ['Someone blocks your attack with a shield.', 'shield block', 'Someone', 'You'],                       // [corpus shape]
  ['You block a gnome\'s attack with your shield.', 'shield block', 'You', 'gnome'],                     // [corpus shape]
  ['Hoelun senses your attack coming and avoids its blow.', 'danger sense', 'Hoelun', 'You'],           // [corpus]
  ['Maccus senses they\'re about to be hit and deflects the blow.', 'danger sense', 'Maccus', '?'],      // [corpus]
  ['You sense you\'re about to be hit and deflect the blow.', 'danger sense', 'You', '?'],               // [owner]
  ['You step clear of Altacas\'s swing.', 'slip', 'You', 'Altacas'],                                     // [owner]
  ['Altacas steps clear of your swing.', 'slip', 'Altacas', 'You'],                                      // [owner]
  ['You catch Altacas\'s blow on your forearms.', 'pit guard', 'You', 'Altacas'],                        // [owner]
  ['Altacas catches your blow on his forearms.', 'pit guard', 'Altacas', 'You'],                         // [owner]
  ['Maiko catches a gnome student\'s blow on her forearms.', 'pit guard', 'Maiko', 'gnome student'],     // [corpus]
  ['Maiko catches someone\'s blow on her forearms.', 'pit guard', 'Maiko', 'someone'],                   // [corpus]
  ['You turn aside another blow from Altacas with your other forearm.', 'pit guard', 'You', 'Altacas', true],   // [owner]
  ['Altacas turns aside another of your blows with his other forearm.', 'pit guard', 'Altacas', 'You', true],   // [owner]
];

for (const [line, kind, defender, attacker, second] of CASES) {
  test(`parses: ${line}`, () => {
    const d = parseDefenceLine(line);
    assert.ok(d, 'not recognised');
    assert.equal(d.kind, kind);
    assert.equal(d.defender, defender);
    assert.equal(d.attacker, attacker);
    assert.equal(!!d.second, !!second);
  });
}

test('ANSI colour codes, CRLF and a room prefix do not hide a defence', () => {
  const colored = '\x1b[1;30ma mirthful \x1b[0;35mdiablerie\x1b[0m dodges your attack.\r\n';
  assert.equal(parseDefenceLine(colored).defender, 'mirthful diablerie');
  assert.equal(parseDefenceLine('[ A Hot Corridor ] You parry a golem\'s attack.').kind, 'parry');
});

test('lines that merely resemble a defence are not defences', () => {
  for (const l of [
    'Your thrust *** DEVASTATES *** a gnome stone excavator!',
    'A gnome stone excavator walks in.',
    'You dodge.',
    'Bob dodges Alice\'s attack.',                   // third-person dodge never appears in the corpus
    'You gossip \'In the sense you cannot exit in any direction\'',
    'Altacas catches a cold on his forearms.',
    '',
  ]) assert.equal(parseDefenceLine(l), null, l);
});

test('a danger-sense line is no longer counted as damage (it contains the word "hit")', () => {
  const l = 'Maccus senses they\'re about to be hit and deflects the blow.';
  assert.equal(parseDmgLine(l), null);
  assert.equal(parseDmgLine('You sense you\'re about to be hit and deflect the blow.'), null);
  // real damage lines are unaffected
  assert.equal(parseDmgLine('Your thrust *** DEVASTATES *** a gnome stone excavator!').key, 'DEVASTATES');
  assert.equal(parseDmgLine('An unholy steed\'s bite \x1b[0;32mmisses\x1b[0m a gnome stone excavator.').value, 0);
});

test('parseDefenceEvent shapes a DmgEvent: attacker is source, defender is target, value 0', () => {
  assert.deepEqual(parseDefenceEvent('You parry a gnome stone excavator\'s attack.'), {
    source: 'gnome stone excavator', target: 'You', key: 'parry', value: 0, defence: { kind: 'parry' },
  });
  assert.equal(parseDefenceEvent('Your thrust hits Bob.'), null);
});

// ── a fight built from the real 2026-11-25 sequence plus a duel ─────────────────
const ev = (l) => parseDefenceEvent(l);
const hit = (source, target, key = 'hits', value = 10.5) => ({ source, target, key, value });
const miss = (source, target) => ({ source, target, key: 'misses', value: 0 });

function duel() {
  return [
    ev('You parry Altacas\'s attack.'),
    ev('You dodge Altacas\'s attack.'),
    ev('You dodge Altacas\'s attack.'),
    ev('You sense you\'re about to be hit and deflect the blow.'),
    hit('Altacas', 'you'), hit('Altacas', 'you'), hit('Altacas', 'you'), hit('Altacas', 'you'), hit('Altacas', 'you'),
    miss('Altacas', 'you'),
    ev('Altacas catches your blow on his forearms.'),
    ev('Altacas turns aside another of your blows with his other forearm.'),
    ev('Altacas steps clear of your swing.'),
    hit('You', 'Altacas', 'DEVASTATES', 68), hit('You', 'Altacas', 'hits'),
    hit('You', 'Altacas', 'hits'), hit('You', 'Altacas', 'hits'), hit('You', 'Altacas', 'hits'),
  ];
}

test('per-defender tally: individual defences, overall total, and rates', () => {
  const rows = computeDefenceStats(duel());
  const you = rows.find(r => r.defender === 'You');
  const alt = rows.find(r => r.defender === 'Altacas');
  assert.equal(you.defended, 4);
  assert.deepEqual(
    { dodge: you.byKind.dodge, parry: you.byKind.parry, ds: you.byKind['danger sense'] },
    { dodge: 2, parry: 1, ds: 1 });
  assert.equal(you.hitsTaken, 5);
  assert.equal(you.missesAgainst, 1);
  assert.equal(alt.defended, 3);
  assert.equal(alt.byKind['pit guard'], 2);
  assert.equal(alt.secondArm, 1);
  assert.equal(alt.byKind.slip, 1);
  assert.equal(alt.hitsTaken, 5);
  // rows ordered by attacks faced, the target of the most attacks first
  assert.equal(rows[0].defender, 'You');
});

test('"you" damage targets and "You" defence lines are the same defender; articles are ignored', () => {
  const rows = computeDefenceStats([
    ev('You dodge a gnome\'s attack.'), hit('A gnome', 'you'),
    ev('A gnome dodges your attack.'), hit('You', 'gnome'),
  ]);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows.map(r => [r.defender, r.defended, r.hitsTaken]).sort(), [['You', 1, 1], ['gnome', 1, 1]]);
});

test('defences are neither hits nor misses in the damage tally', () => {
  const m = eventsToActorMap(duel());
  assert.equal(m.get('Altacas').hits, 5);
  assert.equal(m.get('Altacas').misses, 1);
  assert.equal(m.get('You').hits, 5);
  assert.equal(m.get('You').misses, 0);
});

test('fight summary prints each defence and the overall total with the right numbers', () => {
  const text = buildFightSummaryLines(duel()).map(stripAnsi).join('\n');
  assert.match(text, /You vs Altacas: 4\/9 defended \(44\.4%\)\s+5 hit · 1 missed\s+dodge 2 \(22\.2%\) · parry 1 \(11\.1%\) · danger sense 1 \(11\.1%\)/);
  assert.match(text, /Altacas vs You: 3\/8 defended \(37\.5%\)\s+5 hit · 0 missed\s+slip 1 \(12\.5%\) · pit guard 2 \(25\.0%\) \(1 2nd arm\)/);
  assert.match(text, /All defenders: 7\/17 defended \(41\.2%\)/);
});

test('round summary carries a compact defence line and still totals damage', () => {
  const text = buildRoundSummaryLines(duel()).map(stripAnsi).join('\n');
  assert.match(text, /Defences\n\s+You vs Altacas: 4\/9 defended/);
  assert.match(text, /Round total: 162\.5/); // 5×10.5 + (68 + 4×10.5)
});

test('a round holding only defences still gets a summary, without a damage total', () => {
  const text = buildRoundSummaryLines([ev('You parry Bob\'s attack.')]).map(stripAnsi).join('\n');
  assert.match(text, /You vs Bob: 1\/1 defended \(100\.0%\)/);
  assert.doesNotMatch(text, /Round total/);
});

test('weapon procs and a steed are not attacks on the defender: only pairs the game shows are counted', () => {
  // Real shapes from 2026-11: the proc line's "source" is the flash, the steed is a pet.
  const events = [
    ev('A thread vendor dodges your attack.'),
    hit('You', 'thread vendor', 'DEVASTATES', 68), hit('You', 'thread vendor'), hit('You', 'thread vendor'),
    hit('A flash of unholy power erupts from a fine alloy great axe and', 'thread vendor'),
    hit('An unholy steed', 'thread vendor'), miss('An unholy steed', 'thread vendor'),
  ];
  const rows = computeDefenceStats(events);
  const pair = rows.find(r => r.defender === 'thread vendor' && r.attacker === 'You');
  assert.equal(pair.defended, 1);
  assert.equal(pair.hitsTaken, 3);          // only the player's own hits, not 1 proc + 1 steed hit
  const text = buildDefenceLines(events, 'fight').map(stripAnsi).join('\n');
  assert.match(text, /thread vendor vs You: 1\/4 defended \(25\.0%\)/);
  assert.doesNotMatch(text, /steed|flash/);  // pairs the game never shows a defence for are hidden
});

test('an unnamed-attacker defence goes to the only named attacker, else to a "?" row', () => {
  const duelRows = computeDefenceStats([
    hit('Altacas', 'you'), ev('You sense you\'re about to be hit and deflect the blow.'),
  ]);
  assert.equal(duelRows.length, 1);
  assert.equal(duelRows[0].attacker, 'Altacas');
  assert.equal(duelRows[0].defended, 1);
  assert.equal(duelRows[0].inferred, 1);

  const crowd = computeDefenceStats([
    hit('Altacas', 'you'), hit('Bob', 'you'), ev('You sense you\'re about to be hit and deflect the blow.'),
  ]);
  const unknown = crowd.find(r => r.attacker === '?');
  assert.equal(unknown.defended, 1);
  assert.equal(crowd.find(r => r.attacker === 'Altacas').defended, 0);
  const text = buildDefenceLines([hit('Altacas', 'you'), hit('Bob', 'you'),
    ev('You sense you\'re about to be hit and deflect the blow.')], 'fight').map(stripAnsi).join('\n');
  assert.match(text, /You vs unnamed attacker: 1\/1 defended/);
});

test('summaries of logs without any defence are unchanged: no defence section', () => {
  const events = [hit('You', 'gnome'), miss('gnome', 'you')];
  assert.deepEqual(buildDefenceLines(events, 'fight'), []);
  const text = buildFightSummaryLines(events).map(stripAnsi).join('\n');
  assert.doesNotMatch(text, /Defences/);
  assert.match(text, /Total: 10\.5 dmg/);
});
