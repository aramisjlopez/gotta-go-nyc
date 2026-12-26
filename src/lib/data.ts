import type { PlacesFile } from './types.ts';

/** Stand-in: the bundled file. The real one also looks for a newer copy and works offline. */
export async function loadPlaces(): Promise<PlacesFile> {
  const response = await fetch(`${import.meta.env.BASE_URL}data/places.json`);
  if (!response.ok) throw new Error(`places.json: ${response.status}`);
  return (await response.json()) as PlacesFile;
}
