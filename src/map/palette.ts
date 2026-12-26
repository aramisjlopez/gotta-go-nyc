/**
 * The map's own colors, day and night. The ones that also exist in the interface (`ink`, `go`, `you`) repeat
 * `src/styles/tokens.css`: a style sheet can't be read from a worker, and the map must not wait for one.
 *
 * Yellow is kept for the way to the bathroom, so nothing on the ground is ever yellow.
 */
export interface Palette {
  land: string;
  water: string;
  /** A thin line where land meets water. */
  shore: string;
  park: string;
  wood: string;
  /** Ball fields and playgrounds. */
  play: string;
  sand: string;
  cemetery: string;
  /** Squares and footways. */
  plaza: string;
  path: string;
  road: string;
  roadMain: string;
  roadEdge: string;
  tunnel: string;
  rail: string;
  runway: string;

  /** Footprints, before the buildings rise. */
  footprint: string;
  /** Low, middle and tall buildings. */
  building: [low: string, middle: string, tall: string];
  /** The dark line where a wall meets the sidewalk. */
  foot: string;
  sun: string;
  shade: string;
  sunIntensity: number;
  shadeIntensity: number;

  /** What labels sit on, so they stay readable over anything. */
  halo: string;
  street: string;
  hood: string;
  borough: string;
  parkName: string;
  waterName: string;
  station: string;
  landmark: string;

  ink: string;
  paper: string;
  go: string;
  soon: string;
  quiet: string;
  quietEdge: string;
  /** The inside of a closed pin. */
  hollow: string;
  /** Around every pin, so it stands off the buildings. */
  pinEdge: string;
  you: string;
  youEdge: string;
  hint: string;
  hintEdge: string;
}

export const DAY: Palette = {
  land: '#e9ecf0',
  water: '#a9d3ee',
  shore: '#93c3e2',
  park: '#cde8c6',
  wood: '#bddfb6',
  play: '#bfe0c4',
  sand: '#efe9dc',
  cemetery: '#d9e4d3',
  plaza: '#f5f6f7',
  path: '#fbfcfb',
  road: '#ffffff',
  roadMain: '#ffffff',
  roadEdge: '#d3d8df',
  tunnel: '#e3e6ea',
  rail: '#b4bbc5',
  runway: '#dfe3e8',

  footprint: '#dfe3e8',
  building: ['#f3f4f6', '#eff1f4', '#e6eaf0'],
  foot: '#aab2bd',
  sun: '#fffdf8',
  shade: '#f2f3f6',
  sunIntensity: 0.23,
  shadeIntensity: 0.8,

  halo: '#ffffff',
  street: '#4c545f',
  hood: '#5d6672',
  borough: '#474d56',
  parkName: '#2f6b38',
  waterName: '#3c7ba3',
  station: '#23303f',
  landmark: '#3f4a57',

  ink: '#15171a',
  paper: '#ffffff',
  go: '#ffc91f',
  soon: '#ff9a3d',
  quiet: '#8b939e',
  quietEdge: '#7c858f',
  hollow: '#ffffff',
  pinEdge: '#ffffff',
  you: '#1f6feb',
  youEdge: '#ffffff',
  hint: '#15171a',
  hintEdge: '#ffffff',
};

export const NIGHT: Palette = {
  land: '#191c20',
  water: '#0e2231',
  shore: '#17364b',
  park: '#1b3324',
  wood: '#182d20',
  play: '#223c2b',
  sand: '#26251f',
  cemetery: '#1c2620',
  plaza: '#23272d',
  path: '#2c3138',
  road: '#2f353d',
  roadMain: '#3a414b',
  roadEdge: '#131518',
  tunnel: '#22262b',
  rail: '#454d58',
  runway: '#262a30',

  footprint: '#22262b',
  building: ['#2d3035', '#33373e', '#3b4149'],
  foot: '#0c0e10',
  sun: '#e6ecf8',
  shade: '#c9d0da',
  sunIntensity: 0.4,
  shadeIntensity: 0.62,

  halo: '#0f1114',
  street: '#aab2bd',
  hood: '#98a1ac',
  borough: '#c3c9d1',
  parkName: '#7fbf8b',
  waterName: '#6da2c4',
  station: '#d5dbe3',
  landmark: '#b9c1cb',

  ink: '#0b0c0e',
  paper: '#ffffff',
  go: '#ffcc2e',
  soon: '#ffa45c',
  quiet: '#7d8692',
  quietEdge: '#8c95a1',
  hollow: '#1d2126',
  pinEdge: '#e9ecf0',
  you: '#5a9bff',
  youEdge: '#ffffff',
  hint: '#f2f3f5',
  hintEdge: '#0f1114',
};

export const paletteFor = (theme: 'light' | 'dark') => (theme === 'dark' ? NIGHT : DAY);
