import type { InputHub } from './inputHub';

export type MidiStatus = 'pending' | 'unsupported' | 'denied' | 'ready';

export const BLE_MIDI_SERVICE_UUID = '03b80e5a-ede8-4b33-a751-6ce34ec4c700';
export const BLE_MIDI_CHAR_UUID = '7772e5db-3868-4112-a1a9-f2669d106bf3';

export interface BleConnectResult {
  ok: boolean;
  deviceName?: string;
  cancelled?: boolean;
  error?: string;
}

interface BleGattCharacteristic extends EventTarget {
  value: DataView | null;
  readValue?(): Promise<DataView>;
  startNotifications(): Promise<BleGattCharacteristic>;
}

interface BleGattService {
  getCharacteristic(uuid: string): Promise<BleGattCharacteristic>;
}

interface BleGattServer {
  connected: boolean;
  connect(): Promise<BleGattServer>;
  disconnect(): void;
  getPrimaryService(uuid: string): Promise<BleGattService>;
}

interface BleDevice extends EventTarget {
  id: string;
  name?: string;
  gatt?: BleGattServer;
}

interface WebBluetoothApi {
  requestDevice(options: { filters: { services: string[] }[] }): Promise<BleDevice>;
}

function getBluetoothApi(): WebBluetoothApi | null {
  if (typeof navigator === 'undefined') return null;
  const nav = navigator as Navigator & { bluetooth?: WebBluetoothApi };
  return nav.bluetooth ?? null;
}

/**
 * Parses an Apple/MMA BLE-MIDI 1.0 notification payload into `[status, data1, data2]` triplets.
 * Handles running status (both per-note timestamps and shared-timestamp chords),
 * 1-byte/2-byte channel messages, System Real-Time (e.g. Roland 0xfe Active Sensing), and SysEx.
 */
export function parseBleMidiPacket(bytes: Uint8Array): [number, number, number][] {
  const out: [number, number, number][] = [];
  if (bytes.length < 3 || (bytes[0] & 0x80) === 0) return out;

  let i = 1;
  let runningStatus = 0;
  let inSysex = false;

  const consumeChannelMessage = (status: number) => {
    const cmd = status & 0xf0;
    const needed = cmd === 0xc0 || cmd === 0xd0 ? 1 : 2;
    if (i + needed > bytes.length) {
      i = bytes.length;
      return;
    }
    const d1 = bytes[i];
    if (d1 >= 0x80) return;
    i++;
    if (needed === 1) {
      out.push([status, d1, 0]);
      return;
    }
    const d2 = bytes[i];
    if (d2 >= 0x80) return;
    i++;
    out.push([status, d1, d2]);
  };

  while (i < bytes.length) {
    if (inSysex) {
      const b = bytes[i++];
      if (b >= 0x80) {
        if (b >= 0xf8) continue;
        if (i < bytes.length && bytes[i] === 0xf7) {
          i++;
          inSysex = false;
          runningStatus = 0;
        }
      }
      continue;
    }

    // Standard running status without a new timestamp byte (simultaneous chord notes)
    if (bytes[i] < 0x80) {
      if (runningStatus >= 0x80 && runningStatus < 0xf0) {
        consumeChannelMessage(runningStatus);
      } else {
        i++;
      }
      continue;
    }

    // Consume timestamp byte (Bit 7 is always 1) before status or running-status data
    i++;
    if (i >= bytes.length) break;

    const next = bytes[i];
    if (next < 0x80) {
      if (runningStatus >= 0x80 && runningStatus < 0xf0) {
        consumeChannelMessage(runningStatus);
      } else {
        i++;
      }
      continue;
    }

    i++;
    if (next >= 0xf8) {
      // System Real-Time (0xf8 clock, 0xfe Active Sensing, etc.) does not clear running status
      continue;
    }
    if (next === 0xf0) {
      inSysex = true;
      runningStatus = 0;
      continue;
    }
    if (next >= 0xf1) {
      runningStatus = 0;
      if (next === 0xf2) i += 2;
      else if (next === 0xf1 || next === 0xf3) i += 1;
      continue;
    }

    runningStatus = next;
    consumeChannelMessage(runningStatus);
  }

  return out;
}

/** Listens to every connected USB/OS Web MIDI and Web Bluetooth (BLE-MIDI) input. */
export class MidiManager {
  status: MidiStatus = 'pending';
  devices: string[] = [];
  onChange: (() => void) | null = null;
  private access: MIDIAccess | null = null;
  private initPromise: Promise<void> | null = null;
  private usbDevices: string[] = [];
  private readonly bleDevices = new Map<string, { name: string; disconnect: () => void }>();

  constructor(private readonly hub: InputHub) {}

  get connected(): boolean {
    return this.devices.length > 0;
  }

  get bluetoothSupported(): boolean {
    return getBluetoothApi() !== null;
  }

  async init(): Promise<void> {
    if (this.access) return;
    if (this.initPromise) return this.initPromise;
    if (typeof navigator === 'undefined' || !('requestMIDIAccess' in navigator)) {
      this.setStatus('unsupported');
      return;
    }
    this.initPromise = (async () => {
      try {
        this.access = await navigator.requestMIDIAccess({ sysex: false });
        this.access.onstatechange = () => this.attach();
        this.status = 'ready';
        this.attach();
      } catch {
        this.setStatus('denied');
      } finally {
        this.initPromise = null;
      }
    })();
    return this.initPromise;
  }

  async retry(): Promise<boolean> {
    if (this.access) {
      this.attach();
      return this.connected;
    }
    await this.init();
    return this.connected;
  }

  /** Opens the browser Web Bluetooth picker filtered to BLE-MIDI keyboards (e.g. Roland LX706). */
  async connectBluetooth(): Promise<BleConnectResult> {
    const bt = getBluetoothApi();
    if (!bt) {
      return {
        ok: false,
        error: 'Web Bluetooth is unavailable in this browser or non-secure origin.',
      };
    }

    try {
      const device = await bt.requestDevice({
        filters: [{ services: [BLE_MIDI_SERVICE_UUID] }],
      });
      if (!device.gatt) {
        return { ok: false, error: 'Selected Bluetooth device does not expose GATT.' };
      }

      const prev = this.bleDevices.get(device.id);
      if (prev) prev.disconnect();

      const connectGattWithRetry = async () => {
        try {
          return await device.gatt!.connect();
        } catch (firstErr) {
          const msg = (firstErr as { message?: string })?.message ?? '';
          if (!/gatt|network/i.test(msg)) throw firstErr;
          await new Promise((r) => setTimeout(r, 250));
          return await device.gatt!.connect();
        }
      };

      const server = await connectGattWithRetry();
      const service = await server.getPrimaryService(BLE_MIDI_SERVICE_UUID);
      const characteristic = await service.getCharacteristic(BLE_MIDI_CHAR_UUID);

      // On Windows, a read attempt can trigger OS BLE bonding before subscribing to notifications.
      if (characteristic.readValue) {
        await characteristic.readValue().catch(() => {});
      }

      const onNotify = (event: Event) => {
        const view = (event.target as BleGattCharacteristic | null)?.value ?? characteristic.value;
        if (!view) return;
        const packet = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
        for (const [status, d1, d2] of parseBleMidiPacket(packet)) {
          this.handleRawMidi(status, d1, d2);
        }
      };

      const onDisconnected = () => {
        characteristic.removeEventListener('characteristicvaluechanged', onNotify);
        device.removeEventListener('gattserverdisconnected', onDisconnected);
        this.bleDevices.delete(device.id);
        this.syncDevices();
      };

      characteristic.addEventListener('characteristicvaluechanged', onNotify);
      device.addEventListener('gattserverdisconnected', onDisconnected);
      try {
        await characteristic.startNotifications();
      } catch (notifyErr) {
        const msg = (notifyErr as { message?: string })?.message ?? '';
        if (!/gatt|network/i.test(msg)) {
          onDisconnected();
          throw notifyErr;
        }
        await new Promise((r) => setTimeout(r, 250));
        try {
          await characteristic.startNotifications();
        } catch (retryErr) {
          onDisconnected();
          throw retryErr;
        }
      }

      const label = device.name?.trim() || 'Bluetooth MIDI piano';
      this.bleDevices.set(device.id, {
        name: label,
        disconnect: () => {
          onDisconnected();
          if (server.connected) server.disconnect();
        },
      });
      this.status = 'ready';
      this.syncDevices();
      return { ok: true, deviceName: label };
    } catch (err) {
      const e = err as { name?: string; message?: string };
      if (e?.name === 'NotFoundError' || e?.name === 'AbortError') {
        return { ok: false, cancelled: true };
      }
      const rawMsg = e?.message || 'Could not connect via Bluetooth MIDI.';
      if (/gatt/i.test(rawMsg)) {
        return {
          ok: false,
          error: `${rawMsg} — On Windows, pair "LX706 MIDI" in Settings → Bluetooth & devices first (and disconnect any phone/tablet from the piano).`,
        };
      }
      return { ok: false, error: rawMsg };
    }
  }

  private setStatus(status: MidiStatus): void {
    this.status = status;
    this.onChange?.();
  }

  private attach(): void {
    if (!this.access) return;
    const devices: string[] = [];
    for (const input of this.access.inputs.values()) {
      input.onmidimessage = (event) => this.handleMessage(event);
      if (input.state === 'connected') devices.push(input.name || 'MIDI keyboard');
    }
    this.usbDevices = devices;
    this.syncDevices();
  }

  private syncDevices(): void {
    const bleNames = [...this.bleDevices.values()].map((d) => d.name);
    this.devices = [...this.usbDevices, ...bleNames];
    this.onChange?.();
  }

  private handleMessage(event: MIDIMessageEvent): void {
    const data = event.data;
    if (!data || data.length < 2) return;
    this.handleRawMidi(data[0], data[1], data.length > 2 ? data[2] : 0);
  }

  private handleRawMidi(status: number, data1: number, data2: number): void {
    const command = status & 0xf0;
    if (command === 0x90 && data2 > 0) this.hub.noteOn(data1, data2 / 127, 'midi');
    else if (command === 0x80 || command === 0x90) this.hub.noteOff(data1, 'midi');
    else if (command === 0xb0 && data1 === 64) this.hub.pedal(data2 >= 64, 'midi');
  }
}
