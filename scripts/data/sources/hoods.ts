/** Which borough and which neighborhood a point is in, from the city's neighborhood areas. */
import type { Borough } from '../../../src/lib/types.ts';
import { dataset } from '../lib/fetch.ts';
import { edgeDistance, inside, type MultiPolygon, meters, type Point } from '../lib/geo.ts';

interface AreaRow {
  ntaname: string;
  boroname: string;
  the_geom: MultiPolygon;
}

/**
 * The city joins several neighborhoods into one area ("Carroll Gardens-Cobble Hill-Gowanus-Red Hook"). New Yorkers do
 * not, so each part gets a middle, and a place belongs to the nearest one. These are the areas whose parts are far
 * enough apart to matter; the rest use the first name.
 */
const PARTS: Record<string, [name: string, lat: number, lon: number][]> = {
  'Carroll Gardens-Cobble Hill-Gowanus-Red Hook': [
    ['Carroll Gardens', 40.6795, -73.9992],
    ['Cobble Hill', 40.6865, -73.9962],
    ['Gowanus', 40.6733, -73.9895],
    ['Red Hook', 40.6734, -74.0083],
  ],
  'Downtown Brooklyn-DUMBO-Boerum Hill': [
    ['Downtown Brooklyn', 40.6925, -73.9874],
    ['DUMBO', 40.7033, -73.9881],
    ['Boerum Hill', 40.6858, -73.9843],
  ],
  'Tribeca-Civic Center': [
    ['Tribeca', 40.7183, -74.0086],
    ['Civic Center', 40.7133, -74.0024],
  ],
  'SoHo-Little Italy-Hudson Square': [
    ['SoHo', 40.7233, -74.0016],
    ['Little Italy', 40.7194, -73.9973],
    ['Hudson Square', 40.7265, -74.0076],
  ],
  'Chelsea-Hudson Yards': [
    ['Chelsea', 40.7465, -74.0014],
    ['Hudson Yards', 40.7541, -74.0016],
  ],
  'Midtown South-Flatiron-Union Square': [
    ['Midtown South', 40.7495, -73.9875],
    ['Flatiron', 40.7411, -73.9897],
    ['Union Square', 40.7359, -73.9911],
  ],
  'Midtown-Times Square': [
    ['Midtown', 40.7587, -73.9765],
    ['Times Square', 40.758, -73.9855],
  ],
  'Murray Hill-Kips Bay': [
    ['Murray Hill', 40.7479, -73.9757],
    ['Kips Bay', 40.7423, -73.9801],
  ],
  'East Midtown-Turtle Bay': [
    ['East Midtown', 40.7549, -73.972],
    ['Turtle Bay', 40.754, -73.9667],
  ],
  'Stuyvesant Town-Peter Cooper Village': [['Stuyvesant Town', 40.7317, -73.978]],
  'Upper West Side-Lincoln Square': [
    ['Upper West Side', 40.787, -73.9754],
    ['Lincoln Square', 40.7741, -73.9845],
  ],
  'Upper West Side-Manhattan Valley': [
    ['Upper West Side', 40.7936, -73.9721],
    ['Manhattan Valley', 40.7985, -73.9645],
  ],
  'Upper East Side-Lenox Hill-Roosevelt Island': [
    ['Upper East Side', 40.7736, -73.9566],
    ['Lenox Hill', 40.7662, -73.9602],
    ['Roosevelt Island', 40.7616, -73.95],
  ],
  'Upper East Side-Carnegie Hill': [
    ['Upper East Side', 40.7755, -73.9643],
    ['Carnegie Hill', 40.7845, -73.9551],
  ],
  'Manhattanville-West Harlem': [
    ['Manhattanville', 40.8169, -73.9558],
    ['West Harlem', 40.8186, -73.9506],
  ],
  'Hamilton Heights-Sugar Hill': [
    ['Hamilton Heights', 40.8252, -73.9476],
    ['Sugar Hill', 40.8275, -73.9425],
  ],
  'Financial District-Battery Park City': [
    ['Financial District', 40.7075, -74.009],
    ['Battery Park City', 40.7116, -74.0161],
  ],
  'Chinatown-Two Bridges': [
    ['Chinatown', 40.7158, -73.997],
    ['Two Bridges', 40.7113, -73.9947],
  ],
  'Long Island City-Hunters Point': [
    ['Long Island City', 40.749, -73.9395],
    ['Hunters Point', 40.7426, -73.9556],
  ],
  'Queensbridge-Ravenswood-Dutch Kills': [
    ['Queensbridge', 40.7553, -73.9448],
    ['Ravenswood', 40.7626, -73.935],
    ['Dutch Kills', 40.753, -73.9347],
  ],
  'Astoria (North)-Ditmars-Steinway': [
    ['Ditmars', 40.7768, -73.9106],
    ['Steinway', 40.7746, -73.9035],
  ],
  'Flushing-Willets Point': [
    ['Flushing', 40.7609, -73.8303],
    ['Willets Point', 40.7588, -73.8437],
  ],
  'Bay Terrace-Clearview': [['Bay Terrace', 40.7808, -73.7818]],
  'Whitestone-Beechhurst': [
    ['Whitestone', 40.7894, -73.8172],
    ['Beechhurst', 40.7924, -73.8014],
  ],
  'Douglaston-Little Neck': [
    ['Douglaston', 40.7665, -73.7467],
    ['Little Neck', 40.7676, -73.7344],
  ],
  'Fresh Meadows-Utopia': [['Fresh Meadows', 40.7347, -73.7932]],
  'Glen Oaks-Floral Park-New Hyde Park': [
    ['Glen Oaks', 40.7486, -73.7146],
    ['Floral Park', 40.7407, -73.7088],
    ['New Hyde Park', 40.7452, -73.7022],
  ],
  'Jamaica Hills-Briarwood': [
    ['Jamaica Hills', 40.7142, -73.8033],
    ['Briarwood', 40.7094, -73.8159],
  ],
  'Jamaica Estates-Holliswood': [
    ['Jamaica Estates', 40.7183, -73.7829],
    ['Holliswood', 40.7226, -73.7683],
  ],
  'Howard Beach-Lindenwood': [
    ['Howard Beach', 40.6577, -73.8399],
    ['Lindenwood', 40.6694, -73.8499],
  ],
  'Springfield Gardens (North)-Rochdale Village': [
    ['Springfield Gardens', 40.6765, -73.7601],
    ['Rochdale Village', 40.6752, -73.7726],
  ],
  'Springfield Gardens (South)-Brookville': [
    ['Springfield Gardens', 40.6631, -73.7604],
    ['Brookville', 40.6603, -73.7426],
  ],
  'Breezy Point-Belle Harbor-Rockaway Park-Broad Channel': [
    ['Breezy Point', 40.5566, -73.9279],
    ['Belle Harbor', 40.5767, -73.8481],
    ['Rockaway Park', 40.5805, -73.8366],
    ['Broad Channel', 40.6035, -73.8203],
  ],
  'Rockaway Beach-Arverne-Edgemere': [
    ['Rockaway Beach', 40.5862, -73.8116],
    ['Arverne', 40.5907, -73.7951],
    ['Edgemere', 40.5946, -73.7752],
  ],
  'Far Rockaway-Bayswater': [
    ['Far Rockaway', 40.6054, -73.7551],
    ['Bayswater', 40.6063, -73.7687],
  ],
  'Coney Island-Sea Gate': [
    ['Coney Island', 40.5755, -73.9806],
    ['Sea Gate', 40.5767, -74.0081],
  ],
  'Sheepshead Bay-Manhattan Beach-Gerritsen Beach': [
    ['Sheepshead Bay', 40.5874, -73.9451],
    ['Manhattan Beach', 40.5781, -73.9432],
    ['Gerritsen Beach', 40.5917, -73.9252],
  ],
  'Marine Park-Mill Basin-Bergen Beach': [
    ['Marine Park', 40.6068, -73.9331],
    ['Mill Basin', 40.6103, -73.9102],
    ['Bergen Beach', 40.6189, -73.9035],
  ],
  'Sunset Park (East)-Borough Park (West)': [
    ['Sunset Park', 40.6405, -74.0043],
    ['Borough Park', 40.6364, -73.9956],
  ],
  'East Flatbush-Erasmus': [['East Flatbush', 40.6509, -73.9489]],
  'East Flatbush-Farragut': [['East Flatbush', 40.637, -73.9325]],
  'East Flatbush-Rugby': [['East Flatbush', 40.6487, -73.9292]],
  'East Flatbush-Remsen Village': [['East Flatbush', 40.6508, -73.9181]],
  'Flatbush (West)-Ditmas Park-Parkville': [
    ['Flatbush', 40.6407, -73.9632],
    ['Ditmas Park', 40.6366, -73.9635],
    ['Parkville', 40.6322, -73.972],
  ],
  'Windsor Terrace-South Slope': [
    ['Windsor Terrace', 40.6551, -73.9777],
    ['South Slope', 40.6615, -73.9869],
  ],
  'Prospect Lefferts Gardens-Wingate': [
    ['Prospect Lefferts Gardens', 40.6591, -73.9554],
    ['Wingate', 40.6612, -73.9443],
  ],
  'Spring Creek-Starrett City': [
    ['Spring Creek', 40.6512, -73.87],
    ['Starrett City', 40.6484, -73.8823],
  ],
  'East New York-New Lots': [
    ['East New York', 40.6695, -73.8838],
    ['New Lots', 40.6627, -73.8847],
  ],
  'Mott Haven-Port Morris': [
    ['Mott Haven', 40.8091, -73.9229],
    ['Port Morris', 40.8016, -73.9104],
  ],
  'Concourse-Concourse Village': [
    ['Concourse', 40.8307, -73.921],
    ['Concourse Village', 40.8258, -73.9191],
  ],
  Highbridge: [['Highbridge', 40.8371, -73.927]],
  'University Heights (North)-Fordham': [
    ['University Heights', 40.8623, -73.9086],
    ['Fordham', 40.8615, -73.9001],
  ],
  'University Heights (South)-Morris Heights': [
    ['University Heights', 40.8566, -73.9124],
    ['Morris Heights', 40.8509, -73.9152],
  ],
  'Kingsbridge-Marble Hill': [
    ['Kingsbridge', 40.8804, -73.9055],
    ['Marble Hill', 40.8763, -73.9105],
  ],
  'Riverdale-Spuyten Duyvil': [
    ['Riverdale', 40.8953, -73.9106],
    ['Spuyten Duyvil', 40.8816, -73.9159],
  ],
  'Wakefield-Woodlawn': [
    ['Wakefield', 40.8979, -73.8524],
    ['Woodlawn', 40.8976, -73.867],
  ],
  'Williamsbridge-Olinville': [
    ['Williamsbridge', 40.8787, -73.8595],
    ['Olinville', 40.8715, -73.8653],
  ],
  'Eastchester-Edenwald-Baychester': [
    ['Eastchester', 40.8878, -73.8278],
    ['Edenwald', 40.8847, -73.848],
    ['Baychester', 40.8693, -73.8356],
  ],
  'Pelham Bay-Country Club-City Island': [
    ['Pelham Bay', 40.8506, -73.8331],
    ['Country Club', 40.8421, -73.8242],
    ['City Island', 40.8473, -73.7867],
  ],
  'Throgs Neck-Schuylerville': [
    ['Throgs Neck', 40.8203, -73.8197],
    ['Schuylerville', 40.8351, -73.8327],
  ],
  'Castle Hill-Unionport': [
    ['Castle Hill', 40.8177, -73.8494],
    ['Unionport', 40.8297, -73.8507],
  ],
  'Soundview-Clason Point': [
    ['Soundview', 40.8222, -73.8699],
    ['Clason Point', 40.8134, -73.8527],
  ],
  'Soundview-Bruckner-Bronx River': [
    ['Soundview', 40.8264, -73.868],
    ['Bronx River', 40.8293, -73.8776],
  ],
  'Tompkinsville-Stapleton-Clifton-Fox Hills': [
    ['Tompkinsville', 40.6361, -74.0751],
    ['Stapleton', 40.6275, -74.0767],
    ['Clifton', 40.6203, -74.0718],
    ['Fox Hills', 40.6172, -74.0817],
  ],
  'Rosebank-Shore Acres-Park Hill': [
    ['Rosebank', 40.6133, -74.066],
    ['Shore Acres', 40.6104, -74.0598],
    ['Park Hill', 40.6167, -74.0795],
  ],
  'Grasmere-Arrochar-South Beach-Dongan Hills': [
    ['Grasmere', 40.6032, -74.0838],
    ['Arrochar', 40.5965, -74.0731],
    ['South Beach', 40.5841, -74.0709],
    ['Dongan Hills', 40.5887, -74.0963],
  ],
  'New Dorp-Midland Beach': [
    ['New Dorp', 40.5734, -74.1171],
    ['Midland Beach', 40.5712, -74.0932],
  ],
  'Oakwood-Richmondtown': [
    ['Oakwood', 40.5634, -74.1163],
    ['Richmondtown', 40.5698, -74.1346],
  ],
  'Todt Hill-Emerson Hill-Lighthouse Hill-Manor Heights': [
    ['Todt Hill', 40.597, -74.1118],
    ['Emerson Hill', 40.6089, -74.0959],
    ['Lighthouse Hill', 40.5765, -74.1379],
    ['Manor Heights', 40.6028, -74.1214],
  ],
  'New Springville-Willowbrook-Bulls Head-Travis': [
    ['New Springville', 40.5809, -74.1642],
    ['Willowbrook', 40.6034, -74.1385],
    ['Bulls Head', 40.6096, -74.1595],
    ['Travis', 40.5863, -74.1907],
  ],
  'West New Brighton-Silver Lake-Grymes Hill': [
    ['West New Brighton', 40.6318, -74.107],
    ['Silver Lake', 40.624, -74.0969],
    ['Grymes Hill', 40.6172, -74.0934],
  ],
  'St. George-New Brighton': [
    ['St. George', 40.6437, -74.0755],
    ['New Brighton', 40.6402, -74.0871],
  ],
  'Westerleigh-Castleton Corners': [
    ['Westerleigh', 40.6211, -74.1318],
    ['Castleton Corners', 40.6133, -74.1212],
  ],
  "Mariner's Harbor-Arlington-Graniteville": [
    ["Mariner's Harbor", 40.6369, -74.1587],
    ['Arlington', 40.6362, -74.1684],
    ['Graniteville', 40.6235, -74.1513],
  ],
  "Annadale-Huguenot-Prince's Bay-Woodrow": [
    ['Annadale', 40.5387, -74.1784],
    ['Huguenot', 40.5318, -74.1922],
    ["Prince's Bay", 40.5253, -74.2002],
    ['Woodrow', 40.5436, -74.1976],
  ],
  'Arden Heights-Rossville': [
    ['Arden Heights', 40.5563, -74.1733],
    ['Rossville', 40.5512, -74.2131],
  ],
  'Tottenville-Charleston': [
    ['Tottenville', 40.5083, -74.2358],
    ['Charleston', 40.5302, -74.2373],
  ],
  'Great Kills-Eltingville': [
    ['Great Kills', 40.5543, -74.1514],
    ['Eltingville', 40.5449, -74.1646],
  ],
  'Gravesend (East)-Homecrest': [
    ['Gravesend', 40.5952, -73.9734],
    ['Homecrest', 40.5985, -73.9592],
  ],
  'Mapleton-Midwood (West)': [
    ['Mapleton', 40.6097, -73.9779],
    ['Midwood', 40.6147, -73.9681],
  ],
  'Upper East Side-Yorkville': [
    ['Upper East Side', 40.7723, -73.9571],
    ['Yorkville', 40.7762, -73.9492],
  ],
  'Kingsbridge Heights-Van Cortlandt Village': [
    ['Kingsbridge Heights', 40.8724, -73.9005],
    ['Van Cortlandt Village', 40.8842, -73.8934],
  ],
  'Pomonok-Electchester-Hillcrest': [
    ['Pomonok', 40.7349, -73.8154],
    ['Hillcrest', 40.7241, -73.8045],
  ],
  'East New York-City Line': [
    ['East New York', 40.6762, -73.8803],
    ['City Line', 40.6786, -73.8659],
  ],
  'Pelham Parkway-Van Nest': [
    ['Pelham Parkway', 40.8574, -73.8637],
    ['Van Nest', 40.8436, -73.8663],
  ],
};

/** Names the city writes one way and everybody else another. */
const KNOWN_AS: Record<string, string> = {
  'Astoria (Central)': 'Astoria',
  'Astoria (East)-Woodside (North)': 'Astoria',
  'Bedford-Stuyvesant (East)': 'Bed-Stuy',
  'Bedford-Stuyvesant (West)': 'Bed-Stuy',
  'Bushwick (East)': 'Bushwick',
  'Bushwick (West)': 'Bushwick',
  'Harlem (North)': 'Harlem',
  'Harlem (South)': 'Harlem',
  'East Harlem (North)': 'East Harlem',
  'East Harlem (South)': 'East Harlem',
  'Crown Heights (North)': 'Crown Heights',
  'Crown Heights (South)': 'Crown Heights',
  'Co-op City': 'Co-op City',
  'Murray Hill-Broadway Flushing': 'Flushing',
  'Old Astoria-Hallets Point': 'Astoria',
  'Washington Heights (North)': 'Washington Heights',
  'Washington Heights (South)': 'Washington Heights',
  'John F. Kennedy International Airport': 'JFK Airport',
  'The Battery-Governors Island-Ellis Island-Liberty Island': 'Financial District',
};

/** Parks big enough to be a place of their own. Everywhere else the area around the park is more use. */
const PARK_AREAS: Record<string, string> = {
  'Alley Pond Park': 'Alley Pond Park',
  'Astoria Park': 'Astoria',
  'Bronx Park': 'Bronx Park',
  'Brooklyn Navy Yard': 'Brooklyn Navy Yard',
  'Calvert Vaux Park': 'Gravesend',
  'Canarsie Park & Pier': 'Canarsie',
  'Central Park': 'Central Park',
  'Claremont Park': 'Claremont',
  'Crotona Park': 'Crotona Park East',
  'Cunningham Park': 'Fresh Meadows',
  'Dyker Beach Park': 'Dyker Heights',
  'Ferry Point Park-St. Raymond Cemetery': 'Throgs Neck',
  'Flushing Meadows-Corona Park': 'Flushing Meadows',
  'Forest Park': 'Forest Park',
  'Fort Hamilton': 'Bay Ridge',
  'Fort Totten': 'Bay Terrace',
  'Freshkills Park (North)': 'Travis',
  'Freshkills Park (South)': 'Arden Heights',
  'Great Kills Park': 'Great Kills',
  'Highbridge Park': 'Washington Heights',
  'Highland Park-Cypress Hills Cemeteries (North)': 'Highland Park',
  'Highland Park-Cypress Hills Cemeteries (South)': 'Cypress Hills',
  'Hoffman & Swinburne Islands': 'South Beach',
  'Inwood Hill Park': 'Inwood',
  'Jacob Riis Park-Fort Tilden-Breezy Point Tip': 'Jacob Riis Park',
  'Jamaica Bay (East)': 'Jamaica Bay',
  'Jamaica Bay (West)': 'Jamaica Bay',
  'Kissena Park': 'Flushing',
  'Lincoln Terrace Park': 'Crown Heights',
  'Marine Park-Plumb Island': 'Marine Park',
  'McGuire Fields': 'Bergen Beach',
  'Miller Field': 'New Dorp',
  'Pelham Bay Park': 'Pelham Bay Park',
  'Prospect Park': 'Prospect Park',
  'Shirley Chisholm State Park': 'Spring Creek',
  'Snug Harbor': 'Snug Harbor',
  'Soundview Park': 'Soundview',
  'Van Cortlandt Park': 'Van Cortlandt Park',
  'Barren Island-Floyd Bennett Field': 'Floyd Bennett Field',
  'Spring Creek Park': 'Spring Creek',
  'United Nations': 'Turtle Bay',
  'Hutchinson Metro Center': 'Morris Park',
  'Rockaway Community Park': 'Edgemere',
  'Yankee Stadium-Macombs Dam Park': 'Concourse',
};

export interface Hoods {
  at(point: Point): { borough: Borough; hood: string } | null;
}

/** Piers and seawalls can fall just outside the drawn shoreline. */
const SHORE = 400;

export async function loadHoods(): Promise<Hoods> {
  const { rows } = await dataset<AreaRow>('data.cityofnewyork.us', '9nt8-h7nd', {
    $select: 'ntaname,boroname,the_geom',
  });
  const boxes = rows.map((row) => {
    let [west, south, east, north] = [180, 90, -180, -90];
    for (const [outer] of row.the_geom.coordinates) {
      for (const [lon, lat] of outer ?? []) {
        west = Math.min(west, lon);
        east = Math.max(east, lon);
        south = Math.min(south, lat);
        north = Math.max(north, lat);
      }
    }
    return { row, west, south, east, north };
  });
  return {
    at(point) {
      const near = boxes.filter(
        (b) =>
          point.lon > b.west - 0.005 &&
          point.lon < b.east + 0.005 &&
          point.lat > b.south - 0.004 &&
          point.lat < b.north + 0.004,
      );
      let row = near.find((b) => inside(point, b.row.the_geom))?.row;
      if (!row) {
        const closest = near
          .map((b) => ({ row: b.row, away: edgeDistance(point, b.row.the_geom) }))
          .sort((a, b) => a.away - b.away)[0];
        if (!closest || closest.away > SHORE) return null;
        row = closest.row;
      }
      return { borough: row.boroname as Borough, hood: hoodName(row.ntaname, point) };
    },
  };
}

export function hoodName(area: string, point: Point): string {
  const parts = PARTS[area];
  if (parts) {
    return (
      [...parts].sort(
        (a, b) => meters(point, { lat: a[1], lon: a[2] }) - meters(point, { lat: b[1], lon: b[2] }),
      )[0]?.[0] ?? area
    );
  }
  const known = KNOWN_AS[area] ?? PARK_AREAS[area];
  if (known) return known;
  // What is left reads "Name", "Name (North)" or "Name-Other name".
  return (
    area
      .replace(/ \((North|South|East|West|Central)\)/g, '')
      .split('-')[0]
      ?.trim() ?? area
  );
}
