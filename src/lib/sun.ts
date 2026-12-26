/**
 * First and last light in New York. "Dawn" and "dusk" are civil twilight, about half an hour either side of
 * sunrise and sunset, so a park that closes at dusk shows as "closing" from sunset on.
 *
 * The usual short almanac formula, good to a minute or two for this century.
 */
const LAT = 40.73;
const LON = -73.95;
const TWILIGHT = -6;
const DAY = 86_400_000;
const RAD = Math.PI / 180;

export function sunTimes(ymd: string): { dawn: number; dusk: number } {
  const noon = Date.parse(`${ymd}T12:00:00Z`);
  const n = noon / DAY - 10_957.5; // days since noon on January 1, 2000
  const mean = 280.46 + 0.9856474 * n;
  const g = (357.528 + 0.9856003 * n) * RAD;
  const lambda = (mean + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD;
  const tilt = 23.439 * RAD;
  const declination = Math.asin(Math.sin(tilt) * Math.sin(lambda));
  const ascension = Math.atan2(Math.cos(tilt) * Math.sin(lambda), Math.cos(lambda)) / RAD;
  // How far the sundial is ahead of the clock, in degrees, folded into -180..180.
  const ahead = ((((mean - ascension + 180) % 360) + 360) % 360) - 180;
  const middle = noon - (LON + ahead) * 4 * 60_000;
  const half =
    Math.acos(
      (Math.sin(TWILIGHT * RAD) - Math.sin(LAT * RAD) * Math.sin(declination)) /
        (Math.cos(LAT * RAD) * Math.cos(declination)),
    ) / RAD;
  return { dawn: middle - half * 4 * 60_000, dusk: middle + half * 4 * 60_000 };
}
