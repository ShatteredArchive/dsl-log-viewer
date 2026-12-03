// DAMAGE_VALUES holds one number per verb. These tests pin that the number is the MIDPOINT of an explicit band
// (DAMAGE_RANGES), that the bands tile the scale with no gap or overlap, and that the weapon-proc flat value sits
// inside the "hits" tier it is NOT using.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DAMAGE_VALUES, DAMAGE_RANGES, WEAPON_EFFECT_DAMAGE, WEAPON_FLAG_DAMAGE, parseDmgLine } from '../src/damageParser.ts';

test('every damage verb has a range, and its value is the midpoint of that range', () => {
  for (const [key, value] of Object.entries(DAMAGE_VALUES)) {
    const r = DAMAGE_RANGES[key];
    assert.ok(r, `no range for ${key}`);
    if (key === 'UNSPEAKABLE') { assert.equal(value, r.min); continue; }   // open-ended: the value is its floor
    assert.equal((r.min + r.max) / 2, value, `${key}: value ${value} is not the midpoint of ${r.min}-${r.max}`);
  }
  for (const key of Object.keys(DAMAGE_RANGES)) assert.ok(key in DAMAGE_VALUES, `range for unknown verb ${key}`);
});

test('singular and plural forms share one band', () => {
  assert.deepEqual(DAMAGE_RANGES.hits, DAMAGE_RANGES.hit);
  assert.deepEqual(DAMAGE_RANGES.DEVASTATES, DAMAGE_RANGES.DEVASTATE);
  assert.deepEqual(DAMAGE_RANGES.MASSACRES, DAMAGE_RANGES.MASSACRE);
});

test('the bands tile 1..275 with no gap and no overlap, in ascending order of value', () => {
  const bands = [...new Map(Object.entries(DAMAGE_RANGES).map(([, r]) => [`${r.min}-${r.max}`, r])).values()]
    .filter(r => r.max > 0).sort((a, b) => a.min - b.min);
  assert.equal(bands[0].min, 1);
  for (let i = 1; i < bands.length; i++) assert.equal(bands[i].min, bands[i - 1].max + 1, `gap/overlap before ${bands[i].min}`);
  assert.equal(bands.at(-1).max, Infinity);
  assert.equal(bands.at(-2).max, 275);
});

test('spot checks against the corpus: the highest HP seen for one damage line sits on the upper edge', () => {
  const edge = { scratches: 4, grazes: 8, hits: 12, injures: 16, wounds: 20, mauls: 24, decimates: 28, devastates: 32, maims: 36,
    MUTILATES: 40, DISEMBOWELS: 44, DISMEMBERS: 48, MASSACRES: 52, MANGLES: 56, DEMOLISHES: 60, ANNIHILATES: 125 };
  for (const [k, max] of Object.entries(edge)) assert.equal(DAMAGE_RANGES[k].max, max, k);
});

test('a weapon proc is flat and is not the "hits" tier', () => {
  assert.ok(WEAPON_EFFECT_DAMAGE < DAMAGE_RANGES.hits.min);
});

test('the flag damage reference is whole numbers, holy equals unholy, and the flash is what the parser scores', () => {
  for (const [flag, v] of Object.entries(WEAPON_FLAG_DAMAGE)) assert.ok(Number.isInteger(v) && v >= 0, `${flag}: ${v}`);
  assert.equal(WEAPON_FLAG_DAMAGE.holyWrath, WEAPON_FLAG_DAMAGE.unholyWrath);
  assert.equal(WEAPON_FLAG_DAMAGE.flash, WEAPON_EFFECT_DAMAGE);
  assert.deepEqual(Object.keys(WEAPON_FLAG_DAMAGE).sort(),
    ['flaming', 'flash', 'frost', 'holyWrath', 'manaDrain', 'shocking', 'unholyWrath', 'vampiric']);
});

test('holy and unholy flash procs do the same damage, and it is a whole number', () => {
  const holy = parseDmgLine('A flash of holy power erupts from a pair of pit wraps and hits Tobryck!');
  const unholy = parseDmgLine('A flash of unholy power erupts from a pair of pit wraps and hits Tobryck!');
  assert.ok(holy && unholy);
  assert.equal(holy.value, unholy.value);
  assert.ok(Number.isInteger(holy.value));
  assert.equal(holy.value, WEAPON_EFFECT_DAMAGE);
});
