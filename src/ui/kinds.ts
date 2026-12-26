import type { PlaceKind, SearchHit } from '../lib/types.ts';
import type { IconName } from './icons.tsx';

export const KIND_ICONS: Record<PlaceKind, IconName> = {
  park: 'tree',
  library: 'books',
  plaza: 'buildings',
  transit: 'train-simple',
  civic: 'bank',
  store: 'storefront',
  kiosk: 'toilet',
};

export const KINDS = Object.keys(KIND_ICONS) as PlaceKind[];

export const HIT_ICONS: Record<SearchHit['type'], IconName> = {
  station: 'train-simple',
  neighborhood: 'signpost',
  landmark: 'buildings',
  zip: 'hash',
  place: 'toilet',
  address: 'map-pin',
};
