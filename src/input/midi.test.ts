import { describe, expect, it } from 'vitest';
import { InputHub } from './inputHub';
import { BLE_MIDI_CHAR_UUID, BLE_MIDI_SERVICE_UUID, MidiManager, parseBleMidiPacket } from './midi';

describe('parseBleMidiPacket & Web Bluetooth MIDI', () => {
  it('parses Note On, Note Off, velocity-0 Note Off, and Sustain Pedal CC64 packets', () => {
    expect(parseBleMidiPacket(new Uint8Array([0x80, 0x80, 0x90, 60, 96]))).toEqual([[0x90, 60, 96]]);
    expect(parseBleMidiPacket(new Uint8Array([0x80, 0x81, 0x80, 60, 64]))).toEqual([[0x80, 60, 64]]);
    expect(parseBleMidiPacket(new Uint8Array([0x80, 0x82, 0x90, 60, 0]))).toEqual([[0x90, 60, 0]]);
    expect(parseBleMidiPacket(new Uint8Array([0x80, 0x83, 0xb0, 64, 127]))).toEqual([[0xb0, 64, 127]]);
  });

  it('handles Roland running status chords, interleaved Active Sensing (0xfe), 1-byte PC, and SysEx', () => {
    // Running status with per-note BLE timestamps
    expect(
      parseBleMidiPacket(new Uint8Array([0x80, 0x80, 0x90, 60, 80, 0x81, 64, 85, 0x82, 67, 90])),
    ).toEqual([
      [0x90, 60, 80],
      [0x90, 64, 85],
      [0x90, 67, 90],
    ]);

    // Shared-timestamp chord (running status without new timestamp byte)
    expect(parseBleMidiPacket(new Uint8Array([0x80, 0x80, 0x90, 60, 80, 64, 85, 67, 90]))).toEqual([
      [0x90, 60, 80],
      [0x90, 64, 85],
      [0x90, 67, 90],
    ]);

    // System Real-Time (Active Sensing 0xfe) interleaved inside a running-status chord
    expect(
      parseBleMidiPacket(new Uint8Array([0x80, 0x80, 0x90, 60, 80, 0x82, 0xfe, 0x83, 64, 90])),
    ).toEqual([
      [0x90, 60, 80],
      [0x90, 64, 90],
    ]);

    // 1-byte Program Change (0xc0) followed by Note On
    expect(parseBleMidiPacket(new Uint8Array([0x80, 0x80, 0xc0, 5, 0x81, 0x90, 62, 100]))).toEqual([
      [0xc0, 5, 0],
      [0x90, 62, 100],
    ]);

    // SysEx skipped cleanly, followed by Note On
    expect(
      parseBleMidiPacket(new Uint8Array([0x80, 0x80, 0xf0, 0x41, 0x10, 0x81, 0xf7, 0x82, 0x90, 64, 110])),
    ).toEqual([[0x90, 64, 110]]);
  });

  it('connects a BLE-MIDI keyboard to InputHub and cleans up cleanly on disconnect', async () => {
    const hub = new InputHub();
    const midi = new MidiManager(hub);

    const charTarget = new EventTarget();
    const charObj = Object.assign(charTarget, {
      value: null as DataView | null,
      startNotifications: async () => charObj,
    });
    const devTarget = new EventTarget();
    let gattConnected = true;
    const requestedFilters: unknown[] = [];
    const requestedServiceUuids: string[] = [];
    const requestedCharUuids: string[] = [];

    const mockDevice = Object.assign(devTarget, {
      id: 'roland-lx706-ble',
      name: 'LX706 MIDI',
      gatt: {
        get connected() {
          return gattConnected;
        },
        connect: async () => ({
          get connected() {
            return gattConnected;
          },
          disconnect: () => {
            gattConnected = false;
          },
          getPrimaryService: async (uuid: string) => {
            requestedServiceUuids.push(uuid);
            return {
              getCharacteristic: async (cUuid: string) => {
                requestedCharUuids.push(cUuid);
                return charObj;
              },
            };
          },
        }),
      },
    });

    const nav = globalThis.navigator as Navigator & { bluetooth?: unknown };
    const hadOwn = Object.prototype.hasOwnProperty.call(nav, 'bluetooth');
    const origDesc = Object.getOwnPropertyDescriptor(nav, 'bluetooth');
    Object.defineProperty(nav, 'bluetooth', {
      configurable: true,
      value: {
        requestDevice: async (opts: { filters: unknown[] }) => {
          requestedFilters.push(...opts.filters);
          return mockDevice;
        },
      },
    });

    try {
      expect(midi.bluetoothSupported).toBe(true);
      const events: string[] = [];
      hub.subscribe({
        noteOn: (e) => events.push(`on:${e.midi}:${e.source}:${Math.round(e.velocity * 127)}`),
        noteOff: (e) => events.push(`off:${e.midi}:${e.source}`),
        pedal: (down, src) => events.push(`pedal:${down}:${src}`),
      });

      const res = await midi.connectBluetooth();
      expect(res).toEqual({ ok: true, deviceName: 'LX706 MIDI' });
      expect(midi.status).toBe('ready');
      expect(midi.connected).toBe(true);
      expect(midi.devices).toEqual(['LX706 MIDI']);
      expect(requestedFilters).toEqual([{ services: [BLE_MIDI_SERVICE_UUID] }]);
      expect(requestedServiceUuids).toEqual([BLE_MIDI_SERVICE_UUID]);
      expect(requestedCharUuids).toEqual([BLE_MIDI_CHAR_UUID]);

      // Fire BLE-MIDI notification: C4+E4 chord, sustain pedal down, C4 velocity-0 off, pedal up
      const sendBytes = (arr: number[]) => {
        const u8 = new Uint8Array(arr);
        charObj.value = new DataView(u8.buffer);
        charObj.dispatchEvent(new Event('characteristicvaluechanged'));
      };
      sendBytes([0x80, 0x80, 0x90, 60, 100, 0x81, 64, 90]);
      sendBytes([0x80, 0x82, 0xb0, 64, 127]);
      sendBytes([0x80, 0x83, 0x90, 60, 0]);
      sendBytes([0x80, 0x84, 0xb0, 64, 0]);

      expect(events).toEqual([
        'on:60:midi:100',
        'on:64:midi:90',
        'pedal:true:midi',
        'off:60:midi',
        'pedal:false:midi',
      ]);

      devTarget.dispatchEvent(new Event('gattserverdisconnected'));
      expect(midi.connected).toBe(false);
      expect(midi.devices).toEqual([]);
    } finally {
      if (hadOwn && origDesc) {
        Object.defineProperty(nav, 'bluetooth', origDesc);
      } else {
        delete (nav as unknown as Record<string, unknown>).bluetooth;
      }
    }
  });
});
