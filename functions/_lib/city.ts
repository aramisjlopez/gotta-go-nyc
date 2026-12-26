/**
 * A generous outline of the five boroughs, clockwise from Tottenville, as `[lon, lat]`. It only keeps suggestions from New
 * Jersey, Yonkers and Nassau out of the inbox. A person checks the rest.
 */
const OUTLINE: [number, number][] = [
  [-74.262, 40.49],
  [-74.256, 40.515],
  [-74.25, 40.545],
  [-74.216, 40.558],
  [-74.206, 40.6],
  [-74.203, 40.631],
  [-74.182, 40.647],
  [-74.14, 40.644],
  [-74.075, 40.654],
  [-74.052, 40.68],
  [-74.046, 40.702],
  [-74.026, 40.704],
  [-74.0195, 40.74],
  [-74.0085, 40.765],
  [-73.968, 40.82],
  [-73.952, 40.851],
  [-73.922, 40.917],
  [-73.895, 40.9125],
  [-73.853, 40.9085],
  [-73.838, 40.895],
  [-73.783, 40.884],
  [-73.76, 40.87],
  [-73.768, 40.82],
  [-73.744, 40.78],
  [-73.7, 40.754],
  [-73.7, 40.725],
  [-73.728, 40.69],
  [-73.724, 40.65],
  [-73.735, 40.59],
  [-73.94, 40.53],
  [-74.02, 40.55],
  [-74.12, 40.52],
];

export function inCity(lat: number, lon: number): boolean {
  let inside = false;
  for (let i = 0, j = OUTLINE.length - 1; i < OUTLINE.length; j = i++) {
    const [xi, yi] = OUTLINE[i] as [number, number];
    const [xj, yj] = OUTLINE[j] as [number, number];
    if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
