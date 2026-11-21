# SightReader 🎹

A game that teaches you to **sight read piano music**. It generates fresh sheet music, and you play it on a MIDI keyboard. Instead of a plain "correct notes" counter, it uses combos, a Flow mode you trigger with the sustain pedal, a campaign with stars, XP, daily challenges, achievements, and practice that adapts to you.

## Quick start

Requirements: [Node.js](https://nodejs.org/) 20+ and **Chrome or Edge**, which support the Web MIDI API.

```bash
npm install
npm run dev        # http://localhost:5173
```

Plug in a USB or Bluetooth MIDI keyboard (hot-plugging works) and allow MIDI access when the browser asks.
No keyboard? You can click the on-screen piano or use the computer keys:

| Keys | Action |
| --- | --- |
| `A W S E D F T G Y H U J K O L P ; '` | Piano keys (A = C, W = C♯, S = D, …) |
| `Z` / `X` | Octave down / up |
| `Space` | Sustain pedal (unleash Flow) |
| `Esc` | Pause |

Other scripts: `npm test` (unit tests), `npm run build` (typecheck and production build to `dist/`), `npm run preview`.

## How the game works

### Core loop
Notes scroll toward a hit line on a real grand staff, with clefs, key signatures, ledger lines, accidentals, chords, beams and dots. There are two ways to play:

- **Waiting modes:** the music stops until you play the right notes. Speed is rewarded, and playing a note *before* it reaches the line counts as instant, so reading ahead pays off.
- **Tempo modes:** after a count-in, the music keeps going. Each note is judged *Perfect*, *Great* or *Good* by timing. Misses and wrong notes drain your **Harmony** bar, and the run ends when it's empty.

### What keeps you coming back
- **Combo multiplier:** every 10 notes in a row raises it, up to ×8. Hit pings climb in pitch as the combo grows.
- **Flow:** clean playing fills the Flow meter. When it glows, press the **sustain pedal** for 10 seconds of double points and a golden screen. Mistakes drain the meter, so use it or lose it.
- **Campaign:** 23 stages across five worlds (Treble Town, Bass Basement, Grand Central, Key Kingdom, Harmony Heights). Each stage awards up to ★★★, and clearing one unlocks the next.
- **Free Play modes:**
  - *Practice:* endless and relaxed.
  - *Sprint:* 8 bars against the clock.
  - *Performance:* 16 bars in tempo.
  - *Survival:* endless, and the tempo rises every 4 bars.
- **Daily challenge:** the same seeded music for everyone that day, with a twist such as *Accidental Storm*, *Leap Day*, *Chord Rush* or *Key of the Day*. The first clear gives bonus XP.
- **XP, levels and titles** (Note Novice → Virtuoso), plus a **day streak**, **personal bests** and **28 achievements**.
- **Dungeon of Discord (roguelike mode):** descend across 3 Slay-the-Spire Acts (12 steps per Act) through **6 Biomes** (*Catacombs of Cacophony*, *Sunken Conservatory*, *Fungal Grotto*, *Clockwork Belfry*, *Dragon's Discord*, and *Astral Spire*) featuring unique animated canvas stages, Biome Auras, battles, elites, biome-specific **Mystery (`❓`)** encounters, guaranteed mid-floor treasure chests, campfires, merchant shops, and **9 Act Bosses** (3 per Act, previewed at the top of the Spire map).
  - **Sight-reading navigation:** every path choice, campfire option, mystery choice, relic reward, Act Biome Portal, merchant item, pause menu, and results screen displays a note on a miniature staff — play that note on your MIDI keyboard (or computer keys) to select it without ever taking your hands off the piano!
  - **Telegraphed Boss Intents & Shield Combat:** bosses cycle through telegraphed moves (*Heavy Slams*, *Multi-Hit Flurries*, *Fortify Shields*, *Crescendo Buffs*, *Charge*, and *Aria Drain*) with dramatic Phase 2 transitions at 50% HP. Notes still wait for you in combat, but each monster acts on a live countdown timer!
  - Chords, accidentals, and ledger-line notes land **Critical Hits** (×1.5 damage, and ×1.5 vs Monster Shield). Wrong notes **Enrage** the monster, boosting its next attack.
  - Filling the **Fury** meter lets you press the sustain pedal (`Space`) for a burst strike and 10 seconds of double damage.
  - **Boss Chests & Metaprogression:** defeat Act Bosses to claim **6 Boss Relics** and open **Act Biome Portals**, unlock **4 Hero Classes** (*Knight-Bard*, *Virtuoso Blade*, *Tempo Guardian*, *Fury Maestro*), spend **Crystals** on an 11-node branching **Constellation Talent Tree** (with free Respec), unlock **16 standard relics** in the **Relic Vault**, track all **33 monsters & bosses** in the **Bestiary**, and gain permanent **Sight-Reading Resonance** bonuses from mastered notes, Pianist Level, and Campaign stars.
- **Adaptive practice:** every note's accuracy and reading speed is tracked. Weak or unseen notes are generated more often, and the *Progress* screen shows a mastery heatmap on a piano keyboard.
- **Learning aids:**
  - A red "ghost" note shows where the wrong note you played sits on the staff.
  - The note name appears after a mistake.
  - The right key lights up on the on-screen piano.
  - The timing window can be set from strict to very relaxed.
  - An optional "accept any octave" setting helps on small controllers.

### Difficulty
Choose a preset (Beginner, Easy, Medium, Hard, Virtuoso), or use **Custom** to tune each setting:
- Staff: treble, bass or grand
- Note range for each hand
- Allowed key signatures
- Largest melodic leap
- Random accidentals
- Rhythm complexity: quarter notes, then half/whole notes, eighths and dotted rhythms
- Chord frequency and size
- How often both hands play together
- Tempo

## Project layout

```
src/
  music/   theory (pitches, keys, staff positions), seeded RNG, difficulty presets, music generator, note prompt choices
  game/    session (judging, combo, Flow, health), mastery, stages, modes, daily, rewards, achievements, profile
  dungeon/ monsters, relics, hero classes, resonance, mystery events, combat engine, Slay-the-Spire map & run state, talent tree & camp meta-progression
  input/   Web MIDI (with auto-reconnect), computer keyboard, input hub
  audio/   Web Audio piano voice and sound effects
  render/  canvas score renderer, mini-staff prompts, vector dungeon battle scene & monster art, on-screen piano
  ui/      app shell and screens (home, dungeon, fight, campaign, free play, game, results, progress, settings)
```

Progress is saved in `localStorage`. Notation glyphs use the [Noto Music](https://fonts.google.com/noto/specimen/Noto+Music) font (SIL Open Font License).

## Ideas for later
- Rests, ties, 3/4 and 6/8 time, and minor keys
- A printed-page mode: read a whole static line, then play it
- Online leaderboards for the daily challenge
- Ear-training and rhythm-tapping mini games
