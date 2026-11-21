import { describe, expect, it } from 'vitest';
import {
  describeKeySignature,
  diatonicIndex,
  keyAlter,
  keyByName,
  keySignaturePositions,
  ledgerLines,
  parsePitch,
  pitchLabel,
  pitchToMidi,
  spellMidi,
  staffPosition,
} from './theory';

describe('theory', () => {
  it('converts spelled pitches to MIDI numbers', () => {
    expect(pitchToMidi(parsePitch('C4'))).toBe(60);
    expect(pitchToMidi(parsePitch('A4'))).toBe(69);
    expect(pitchToMidi(parsePitch('F#5'))).toBe(78);
    expect(pitchToMidi(parsePitch('B♭3'))).toBe(58);
    expect(pitchToMidi(parsePitch('Cb4'))).toBe(59);
  });

  it('places notes on the right staff positions', () => {
    expect(staffPosition(diatonicIndex(parsePitch('E4')), 'treble')).toBe(0);
    expect(staffPosition(diatonicIndex(parsePitch('F5')), 'treble')).toBe(8);
    expect(staffPosition(diatonicIndex(parsePitch('G2')), 'bass')).toBe(0);
    expect(staffPosition(diatonicIndex(parsePitch('A3')), 'bass')).toBe(8);
    // Middle C sits one ledger line below the treble staff and one above the bass staff.
    expect(staffPosition(diatonicIndex(parsePitch('C4')), 'treble')).toBe(-2);
    expect(staffPosition(diatonicIndex(parsePitch('C4')), 'bass')).toBe(10);
  });

  it('computes ledger lines only outside the staff', () => {
    expect(ledgerLines(-1)).toEqual([]);
    expect(ledgerLines(9)).toEqual([]);
    expect(ledgerLines(-2)).toEqual([-2]);
    expect(ledgerLines(-5)).toEqual([-2, -4]);
    expect(ledgerLines(12)).toEqual([10, 12]);
  });

  it('applies key signatures to the right letters', () => {
    expect(keyAlter(keyByName('G'), 3)).toBe(1); // F♯
    expect(keyAlter(keyByName('G'), 0)).toBe(0);
    expect(keyAlter(keyByName('D'), 0)).toBe(1); // C♯
    expect(keyAlter(keyByName('F'), 6)).toBe(-1); // B♭
    expect(keyAlter(keyByName('E♭'), 5)).toBe(-1); // A♭
    expect(keyAlter(keyByName('E♭'), 1)).toBe(0);
  });

  it('draws key signatures at the standard staff positions', () => {
    expect(keySignaturePositions(keyByName('D'), 'treble').map((k) => k.position)).toEqual([8, 5]);
    expect(keySignaturePositions(keyByName('B♭'), 'bass').map((k) => k.position)).toEqual([2, 5]);
  });

  it('spells MIDI notes with sharps or flats', () => {
    expect(pitchLabel(spellMidi(61))).toBe('C♯4');
    expect(pitchLabel(spellMidi(61, true))).toBe('D♭4');
    expect(pitchLabel(spellMidi(48))).toBe('C3');
  });

  it('describes key signatures clearly for battle callouts and headers', () => {
    expect(describeKeySignature(keyByName('C'))).toEqual({
      name: 'C',
      title: 'Key of C Major',
      accidentals: [],
      shortLabel: 'all natural',
      summary: 'No sharps or flats',
    });
    expect(describeKeySignature(keyByName('G'))).toMatchObject({
      title: 'Key of G Major',
      accidentals: ['F♯'],
      shortLabel: 'F♯',
      summary: '1 sharp: F♯',
    });
    expect(describeKeySignature(keyByName('D'))).toMatchObject({
      title: 'Key of D Major',
      accidentals: ['F♯', 'C♯'],
      shortLabel: 'F♯ C♯',
      summary: '2 sharps: F♯ · C♯',
    });
    expect(describeKeySignature(keyByName('B♭'))).toMatchObject({
      title: 'Key of B♭ Major',
      accidentals: ['B♭', 'E♭'],
      shortLabel: 'B♭ E♭',
      summary: '2 flats: B♭ · E♭',
    });
  });
});
