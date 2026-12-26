import type { LatLon, OpenNow, PlaceKind } from '../lib/types.ts';

export type MapMode = 'auto' | '3d' | 'flat' | 'lite' | 'off';
export type MapStatus = 'loading' | 'ready' | 'lite' | 'failed';

export interface MapPin extends LatLon {
  id: string;
  kind: PlaceKind;
  state: OpenNow['state'];
  /** Said by screen readers and shown beside the selected pin. */
  label: string;
}

/** Screen edges covered by the panel, the sheet and the search bar, in CSS pixels. */
export interface Padding {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface MapView extends LatLon {
  zoom: number;
  pitch: number;
  bearing: number;
  bounds: { west: number; south: number; east: number; north: number };
}

export interface MapOptions {
  container: HTMLElement;
  theme: 'light' | 'dark';
  mode: MapMode;
  reducedMotion: boolean;
  padding: Padding;
  /** A pin was tapped, or `null` when the bare map was. */
  onSelect(id: string | null): void;
  /** The view came to rest. `byUser` is false when the app moved it. */
  onMove(view: MapView, byUser: boolean): void;
  /** Long press, or a tap while `setPicking(true)`: "I am here". */
  onPick(at: LatLon): void;
  onStatus(status: MapStatus): void;
}

export interface MapHandle {
  setPins(pins: MapPin[]): void;
  setSelected(id: string | null): void;
  /** Where the person is. `heading` in degrees from north, when the phone knows it. */
  setUser(at: (LatLon & { accuracy?: number; heading?: number }) | null): void;
  /** Move so that `at` sits in the middle of the uncovered part of the screen. */
  focus(at: LatLon, zoom?: number): void;
  /** Show all of these at once. */
  fit(points: LatLon[]): void;
  setPadding(padding: Padding): void;
  setTheme(theme: 'light' | 'dark'): void;
  setMode(mode: MapMode): void;
  setPicking(on: boolean): void;
  zoomBy(steps: number): void;
  /** North up. */
  resetBearing(): void;
  getView(): MapView;
  destroy(): void;
}

/** Stand-in until the real map lands: an empty panel that keeps every call harmless. */
export async function createMap(options: MapOptions): Promise<MapHandle> {
  options.onStatus('failed');
  const view: MapView = {
    lat: 40.7549,
    lon: -73.984,
    zoom: 13,
    pitch: 0,
    bearing: 0,
    bounds: { west: -74.02, south: 40.7, east: -73.93, north: 40.81 },
  };
  const nothing = () => {};
  return {
    setPins: nothing,
    setSelected: nothing,
    setUser: nothing,
    focus: nothing,
    fit: nothing,
    setPadding: nothing,
    setTheme: nothing,
    setMode: nothing,
    setPicking: nothing,
    zoomBy: nothing,
    resetBearing: nothing,
    getView: () => view,
    destroy: nothing,
  };
}
