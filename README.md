# Slay the Sheet 🎹

A piano sight-reading roguelike and practice game. It generates fresh sheet music on a real grand staff, and you play it live on a USB or Bluetooth MIDI keyboard (or computer keyboard / on-screen piano). Alongside classic sight-reading practice, it features a full Slay-the-Spire-style dungeon run (**Dungeon of Discord**), combos, **Flow/Fury** triggered with the sustain pedal, a 23-stage Campaign, Daily Challenges, XP, and adaptive note mastery.

## Quick start

Requirements: [Node.js](https://nodejs.org/) 20+ and **Chrome or Edge**, which support the Web MIDI and Web Bluetooth APIs.

```bash
npm install
npm run dev              # https://localhost:5173 (local self-signed HTTPS)
npm run dev -- --host    # expose on your local network over HTTPS
```

Plug in a USB MIDI keyboard or click **`📶 BT MIDI`** to pair a Bluetooth LE MIDI piano (such as a Roland LX706). No keyboard? You can click the on-screen piano or use the computer keys:

| Keys | Action |
| --- | --- |
| `A W S E D F T G Y H U J K O L P ; '` | Piano keys (A = C, W = C♯, S = D, …) |
| `Z` / `X` | Octave down / up |
| `Space` | Sustain pedal (unleash Flow / Fury) |
| `Esc` | Pause |

Other scripts: `npm test` (unit tests), `npm run build` (typecheck and production build to `dist/`), `npm run preview`.

## How the game works

### Core loop
Notes scroll toward a hit line on a real grand staff, with treble & bass clefs, key signatures, ledger lines, accidentals, chords (with staggered seconds for clusters), beams, grace notes, and dotted rhythms. There are two timing modes:

- **Waiting modes:** the music pauses until you play the right notes. Speed is rewarded, and playing a note *before* it reaches the line counts as instant so reading ahead pays off.
- **Tempo modes:** after a BGM-synced count-in, the music keeps going. Each note is judged *Perfect*, *Great*, or *Good* by timing.
  - **Small-error forgiveness:** playing the right pitch class in the wrong octave or missing an accidental awards a fractional (`50%`) reward instead of breaking your combo or triggering a full mistake.

### Dungeon of Discord (Roguelike Mode)
- **8 Worlds (`W1–W8`):** choose your sight-reading curriculum from *First Notes* (5-finger C major) up through sharp/flat keys, chords, syncopation, and triads.
- **3 Acts & 6 Biomes:** descend through 12-row branching Spire maps across *Catacombs of Cacophony*, *Sunken Conservatory*, *Fungal Grotto*, *Clockwork Belfry*, *Dragon's Discord*, and *Astral Spire*, each with animated stages, Biome Auras, Mystery (`❓`) events, treasure chests, campfires, shops, elites, and **9 Act Bosses**.
- **63 Signature Monsters:** each monster shapes the generated music to match its theme — including trills, ostinatos, scale runs, broken arpeggios, descending laments, two-hand pendulums, retrograde/inverted echoes, blues licks, harmonic minor runs, tritones, twelve-tone rows, and tone clusters.
- **Live Combat Mechanics:**
  - **Battle-Start Fog:** play the displayed grand-staff prompt notes (including the key's accidentals in non-C keys) to clear the fog and begin the synced countdown.
  - **Per-Hit Shield & Critical Hits:** hitting notes builds Shield to block telegraphed monster intents; chords, accidentals, and ledger-line notes land **Critical Hits** (×1.5 damage).
  - **Dynamic Fight Ramp & Below-Pace Penalty:** fights open slightly gentler and ramp up in difficulty on every clean hit (pulling back on misses/mistakes). Missing notes while below the monster's intended pace deals immediate scaled HP damage, shown directly on the **in-focus parchment HUD** (Hero HP/Shield, Monster Intent/Timer, Monster HP, and Pace gauge bar).
  - **Fury & Enrage:** wrong notes and misses Enrage the monster; filling Fury lets you press the sustain pedal (`Space`) for a burst strike and 10 seconds of double damage.
- **Hands-Free Sight-Reading Menus:** map paths (laid out on a single shared staff), campfire choices, shop items, rewards, and pause menus are all selectable in any octave by playing the displayed note.
- **Meta-Progression:** unlock **4 Hero Classes**, **22 Relics** (16 standard + 6 Boss Relics), an 11-node **Constellation Talent Tree**, a **Bestiary**, and permanent **Sight-Reading Resonance** bonuses.

### Practice, Campaign & Daily Challenge
- **Campaign:** 23 stages across five worlds (Treble Town, Bass Basement, Grand Central, Key Kingdom, Harmony Heights) with up to ★★★ per stage.
- **Free Play:** *Practice* (endless, waiting), *Sprint* (8 bars), *Performance* (16 bars in tempo), and *Survival* (endless with rising tempo).
- **Daily Challenge:** seeded daily music with rotating twists (*Accidental Storm*, *Leap Day*, *Chord Rush*, *Key of the Day*).
- **Adaptive Mastery & Learning Aids:** per-note accuracy/reaction tracking biases weak notes into practice and powers a keyboard heatmap on the *Progress* screen, alongside red ghost notes, mistake-triggered note names, key highlights, configurable keyboard range (25–88 keys), and timing leniency.

## Project layout

```text
src/
  music/   theory (pitches, keys, staff positions), seeded RNG, difficulty presets, adaptive music generator, note prompts
  game/    session (judging, small-error credit, combo, Flow), mastery, stages, modes, daily, rewards, achievements, profile
  dungeon/ 8 Worlds, 6 Biomes, 63 monsters, 22 relics, 4 hero classes, resonance, combat engine, Spire map & talent tree
  input/   Web MIDI (USB/OS), Web Bluetooth BLE-MIDI parser & GATT client, computer keyboard, input hub
  audio/   Web Audio synthesizer, BGM themes per monster, sample-accurate synced metronome
  render/  canvas score renderer + parchment focus HUD, mini-staff & shared map staff, vector dungeon battle scene
  ui/      app shell and screens (home, dungeon, fight, campaign, free play, game, results, progress, settings)
```

Progress is saved in `localStorage` (`sightreader.profile.v1`). Notation glyphs use the [Noto Music](https://fonts.google.com/noto/specimen/Noto+Music) font (SIL Open Font License).
