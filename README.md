# Setup
* Clone the project
* `cd dsl-log-viewer`
* `npm install`
* `npm run dev`
* Select a log file, hit `start` and enjoy!

# Log format

```
(Main client message)
{"type":"dsl-message","timestamp":"2025-05-13 11:26:58.831","subtype":"raw-buffer","payload":"\u001b[0m[ IMPLEMENTOR ] \u001b[0;31m[ \u001b[1;30mChaos \u001b[0;31m]\u001b[0m Scorn. \u001b[0m"}

GMCP (Currently Ignored)
{"type":"gmcp","timestamp":"2025-05-13 11:26:58.834","subtype":"char_data","payload":{"hp":1471,"max_hp":1471,"mana":769,"max_mana":769,"move":406,"max_move":406,"gold":1744,"silver":17,"wimpy":0,"str":62,"max_str":62,"int":60,"max_int":60,"wis":78,"max_wis":78,"dex":73,"max_dex":73,"con":42,"max_con":42,"stance":"Offensive","language":"Common","tnl":473558,"carry_weight":337,"can_carry_weight":709,"is_afk":false,"is_quiet":false,"is_flying":true,"is_riding":false,"is_fighting":false}}
```
* type: Shattered Archive message type. Currently this log viewer only displays 'dsl-message' which is the raw game message from DSL
* subtype: Message sub type to help categorize what type of message was received over the socket
* payload: Message payload
* timestamp = ISO 8601 timestamp

> Note: Shattered Archive logs using ANSI color codes, which come directly from DSL.

# Cleaning a raw jsonl

A raw game log has prompts, GMCP and repeated text. To get a small jsonl that keeps only what a hand-cleaned plain-text copy of it keeps (colors and timestamps included):

```
cd dsl-log-viewer
pnpm clean-jsonl "<raw>.jsonl" "<clean>.txt" ["<out>.jsonl"] [--legacy-export]
```

* `<out>.jsonl` defaults to `<clean>.txt` with a `.jsonl` extension; an existing file is overwritten.
* Every non-blank line of the clean text must exist in the raw log (the colors come from there); the script stops and lists any line that does not.
* It replays the viewer over its own output (the text export and, by default, the terminal view) and exits with an error unless the result equals the clean text.
* Load the result on the **JSONL Playback** tab and tick **Skip damage summaries** before using the Copy/Download buttons.
* **Blank lines:** by default they are written as real blank lines, which needs a viewer build with `recordLines()` in `LogPlayback.tsx`. Older builds add an extra blank line after every record in the exports; for those pass `--legacy-export`, whose exports are right but whose on-screen terminal shows no blank lines between messages.
* Details of the record shape are in the header of `dsl-log-viewer/scripts/build-clean-jsonl.mjs`.

# Defence tracking

Both viewers (Paste and JSONL Playback) tally avoided attacks next to the damage in every round summary and fight summary:
dodge, parry, shield block, danger sense, slip and pit guard (a second-forearm deflection counts as its own pit guard defence, shown as `N 2nd arm`).

```
Defences · rate = defended ÷ (defended + hit); misses shown apart
  You vs Altacas: 4/9 defended (44.4%)  5 hit · 1 missed  dodge 2 (22.2%) · parry 1 (11.1%) · danger sense 1 (11.1%)
  Altacas vs You: 3/8 defended (37.5%)  5 hit · 0 missed  slip 1 (12.5%) · pit guard 2 (25.0%) (1 2nd arm)
  All defenders: 7/17 defended (41.2%)  ...
```

* **Rows are defender-versus-attacker pairs.** The game only shows a defence to the people in the fight, so only pairs where You are the defender or the attacker (or where a defence was actually seen) are reported. Pooling every damage line aimed at a mob (weapon procs, a steed, other players) inflates the denominator with attacks whose defences are never shown.
* **Rate = defended ÷ (defended + hit).** Outright misses are listed beside it, not inside it. Hits are every damage line from that attacker, spells included, so judge a mixed spell/melee fight accordingly.
* A defence that names no attacker (danger sense) goes to the defender's only attacker when there is exactly one (a duel); otherwise to an `unnamed attacker` row.
* Defence lines are no longer counted as damage. "X senses they're about to be hit and deflects the blow" contains the word "hit" and used to be tallied as a 10.5 hit.
* Wording lives in `DEFENCE_RULES` in `src/damageParser.ts`. Dodge, parry, shield block, "senses your attack coming" and the bystander pit guard line were counted in the server log corpus; slip, "You sense you're about to be hit...", and the other pit guard lines are the owner's wording and have no corpus evidence yet. Third-person dodge/parry/block lines never appear in the corpus, so they are not parsed.
* The attacked-with word may be a skill: "Tobryck parries your jab.", "dodges your uppercut.", "blocks your jab with a shield." count like the plain "attack" forms.
* A trailing one-letter marker after two or more spaces ("Your pierce hits Rhaxx.  V") is ignored; it used to make "Rhaxx" and "Rhaxx.  V" two different targets.
* "You get hit by Rhaxx's concealed dagger!" is damage Rhaxx dealt to you. Item procs ("A flash of holy power erupts from <item> and hits X!") are one `Weapon effect` actor, listed in the damage totals and never in a defence row.
* The web and mobile combat-compression plugins squelch the same lines (one toggle per defence, Avoidance group); keep the three in step.

* **Every input format** gets the tally on screen: raw log, Mudlet timestamped, plain text with `HH:MM:SSa|p`, plain text and ANSI plain text. Timestamped formats split rounds on a 4 s gap, untimestamped ones on a blank line or prompt line, and the whole paste is one fight.
* **Exports match the screen.** In the Paste viewer, Copy/Download Plain Text, BBCode, HTML and the PNG are built through the same render path as the on-screen terminal, so they carry the inline damage numbers, round summaries, fight summary and the Defences block. The **Skip** checkboxes apply to them (Skip damage summaries gives the raw log text). Playback's exports always worked this way.

## Damage tiers and weapon flags (measured from the server log corpus, 2026-12-02)

`DAMAGE_VALUES` holds one number per verb. It is the **midpoint of a band** (`DAMAGE_RANGES` in `src/damageParser.ts` has the bands): scratches 1-4, grazes 5-8, hits 9-12, injures 13-16, wounds 17-20, mauls 21-24, decimates 25-28, devastates 29-32, maims 33-36, MUTILATES 37-40 ... MANGLES 53-56, DEMOLISHES 57-60, DEVASTATES 61-75, then 25 wide: OBLITERATES 76-100, ANNIHILATES 101-125, ERADICATES 126-150, GHASTLY 151-175 ... INDESCRIBABLE 251-275, UNSPEAKABLE 276+. It is not a median or an average of observed damage.

Checked on 797,955 combat rounds (HP from the `char_data` before each prompt) by looking at rounds where exactly one damage line was aimed at You, with no flag, heal, tick or bleed line. The **upper edge of every band holds exactly** (the most HP ever lost for one line: scratches 4, grazes 8, hits 12, injures 16, wounds 20, mauls 24, decimates 28, devastates 32, maims 36, MUTILATES 40, DISEMBOWELS 44, DISMEMBERS 48, MASSACRES 52, MANGLES 56, DEMOLISHES 60, ANNIHILATES 125). The **lower edge does not**: HP actually lost is spread from 0 up to the band's top, so a midpoint overstates real HP loss for the low tiers.

| verb | typical HP lost per line (least squares) | as a share of the midpoint |
|---|---|---|
| hits (9-12) | 5.0 | 48% |
| injures (13-16) | 10.5 | 72% |
| wounds / mauls | 16.5 / 19.7 | 89% / 88% |
| decimates .. DISMEMBERS | 24.5 .. 44.0 | 92-95% |

So `dmg` totals are "damage the messages imply", and a fight of mostly low tiers reads about twice the HP it really cost.

Weapon flags: only the "A flash of holy/unholy power erupts from <item> and hits X!" lines carry a damage word, so they were being scored as a 10.5 "hit"; they are now a flat `WEAPON_EFFECT_DAMAGE` (5, the owner's figure) under one `Weapon effect` actor. The other flag echoes ("X freezes Y.", "is burned by", "You are shocked by", "draws life from" ...) have no damage word and are not counted at all. HP lost by You per flag line, taken from the same rounds (least squares, a tier hit plus the flag line): shocked 3.3, burned 4.2, frost 3.8, vampiric ("drawing your life away") 3.2, holy wrath 4.4, unholy wrath about 1, mana drain about 1 (it drains mana; HP is noise). Damage in the game is a whole number, so the working values are whole: **shocked 3, burned 4, frost 4, vampiric 3, holy and unholy 5 (the flash) and 4 (the wrath), mana drain 0 HP**. Holy and unholy do the same damage by design; the corpus reading of about 1 for unholy wrath is treated as misleading and is not used. The measured numbers above are HP after any reduction, so the nominal value is probably a little higher, which fits "about 5". The flash lines never land on You in the corpus, so their 5 is the owner's figure, not a measurement.

Reproduce: `node scripts/corpus-hp-rounds.mjs out.tsv` (about 10 minutes, needs the server-log corpus), then `node scripts/corpus-hp-analyse.mjs out.tsv by-verb.json`.

Tests: `pnpm test` (Node's built-in runner). `test/defences.test.mjs` uses real corpus lines; `test/madox-duel.test.mjs` runs a real plain-text duel (`test/fixtures/madox-duel-plain.txt`) and compares the tally with independent line counts from the file; `test/tobryck-duel.test.mjs` (skill-named defences, shield blocks, pit guard, item procs) and `test/rhaxx-duel.test.mjs` (the `  V` marker, the concealed dagger, second pit-guard arm) do the same.
