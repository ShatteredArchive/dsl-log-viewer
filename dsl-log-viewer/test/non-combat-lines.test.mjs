// Lines that contain a damage word but are not combat. The parser finds damage by keyword, so each of these
// used to be tallied (the wimpy line as a 10.5 "hit"). Real lines from the owner's Tobryck/Rhaxx duel logs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDmgLine, parseDefenceEvent } from '../src/damageParser.ts';

test('wimpy and other "hit points" lines are not damage', () => {
  for (const l of ['Wimpy set to 50 hit points.', 'Wimpy set to 100 hit points.', 'You have 1200 hit points.', 'wimpy 50'])
    assert.equal(parseDmgLine(l), null, l);
});

test('speech and typed speech commands are not damage', () => {
  for (const l of [
    "Tobryck says 'hit me'",
    "Tobryck says in a deep voice 'upper cut? you will miss'",
    "You say 'I can't hit anything'",
    "You say (to Tobryck) 'hit it'",
    "Wolter clans 'In a duel, Squire? that wound'",
    "(Imm) Apotheosis tells you 'You got this, hit hard.'",
    "Madox yells 'Help! I am being attacked by a hit squad!'",
    'say I can\'t use any to truly stun you a bit, a miss is a miss.',
    'clan Indeed, that hit.',
    'tell Bob hit me',
  ]) assert.equal(parseDmgLine(l), null, l);
});

test('real combat lines are still damage', () => {
  const k = (l) => parseDmgLine(l)?.key;
  assert.equal(k("Tobryck's slice mauls you."), 'mauls');
  assert.equal(k('Your jab hits Tobryck.'), 'hits');
  assert.equal(k('Your kicked dirt misses Tobryck.'), 'misses');
  assert.equal(k("You get hit by Rhaxx's concealed dagger!"), 'hit');
  assert.equal(k('A flash of holy power erupts from a pair of bull elephant leather pit wraps and hits Tobryck!'), 'hits');
  assert.equal(k('Your pierce hits Rhaxx.  V'), 'hits');
  assert.equal(k("Madox's shocking bite mauls you."), 'mauls');
  assert.equal(k('Your body blow lowers Tobryck\'s guard for your next punch.'), undefined);
});

test('none of those lines is a defence either', () => {
  for (const l of ['Wimpy set to 50 hit points.', "Tobryck says 'parries your attack.'"]) assert.equal(parseDefenceEvent(l), null, l);
});
