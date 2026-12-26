import type { SearchHit } from './types.ts';

/** Stand-in: a few places so the search box has something to show. */
const SAMPLE: SearchHit[] = [
  { id: 'n-times-square', type: 'landmark', label: 'Times Square', detail: 'Manhattan', lat: 40.758, lon: -73.9855 },
  {
    id: 's-union-sq',
    type: 'station',
    label: '14 St-Union Sq',
    detail: 'L N Q R W 4 5 6',
    lat: 40.7348,
    lon: -73.9899,
  },
  {
    id: 'n-williamsburg',
    type: 'neighborhood',
    label: 'Williamsburg',
    detail: 'Brooklyn',
    lat: 40.7142,
    lon: -73.9614,
  },
];

/** Works without a connection for stations, neighborhoods, landmarks and ZIP codes; street addresses need one. */
export async function search(query: string, limit = 8): Promise<SearchHit[]> {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  return SAMPLE.filter((hit) => hit.label.toLowerCase().includes(q)).slice(0, limit);
}
