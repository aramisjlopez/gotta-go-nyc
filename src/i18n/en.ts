import { plurals } from '../app/plural.ts';

/**
 * Every word in the app. To add a language, copy this file and translate it: see `index.ts`.
 *
 * House rules: say "bathroom". Short sentences, sentence case. Buttons say what happens. Errors say what to do next.
 */
const count = plurals('en-US');

const en = {
  /** For `Intl`: how dates, times and distances are written. */
  locale: 'en-US',

  title: 'Gotta Go NYC: the nearest free bathroom',
  titleOf: (page: string) => `${page} | Gotta Go NYC`,
  heading: 'The nearest free bathroom in New York City',
  skip: 'Skip to the bathrooms',

  back: 'Back',
  close: 'Close',
  clear: 'Clear',
  menu: 'Menu',
  tryAgain: 'Try again',

  arrive: {
    tagline: 'Free bathrooms. No purchase, no account.',
    openNow: (n: number) => count(n, { one: '# is open right now.', other: '# are open right now.' }),
    find: 'Find the nearest bathroom',
    browse: 'See the list',
    loading: 'Getting the list',
  },

  locate: {
    busy: 'Finding you',
    busyHint: 'This takes a few seconds.',
    slowHint: 'Still looking. Tall buildings slow this down.',
    search: 'Search a place',
    tapMap: 'Tap the map where you are',
    tapMapNow: 'Tap the spot where you are',
    useMine: 'Use my location',
    rough: (within: string) => `We only know where you are within ${within}.`,
    problems: {
      denied: {
        title: 'Location is off',
        hint: 'Turn it on for this site in your browser settings, or tell us where you are.',
      },
      unavailable: {
        title: "Your phone can't find you",
        hint: 'Step outside or near a window, or tell us where you are.',
      },
      timeout: { title: 'This is taking too long', hint: 'Try once more, or tell us where you are.' },
      outside: {
        title: "You're outside the city",
        hint: 'We cover the five boroughs. Search a place in New York to look around it.',
      },
    },
  },

  answer: {
    directions: 'Directions',
    next: 'Next nearest',
    /** The short ones go under a pictogram. The long ones are read aloud, and start with the same words. */
    previous: 'Go back to the last one',
    previousShort: 'Go back',
    pointMe: 'Point me there',
    pointMeShort: 'Point me',
    /** Distance, then which way: "0.2 mi, uptown". */
    away: (distance: string, way: string) => `${distance} ${way}`,
    /** The same, when they are looking around somewhere else: "0.2 mi uptown from Times Square". */
    awayFrom: (away: string, place: string) => `${away} from ${place}`,
    thePin: 'the pin',
    across: 'There is water in the way, so the walk is long.',
    /** Read aloud once, when the answer changes. */
    said: (name: string, walk: string, away: string, status: string, access: string) =>
      `${name}. ${walk} walk, ${away}. ${status}. ${access}.`,
    noneOpen: 'Nothing close is open right now',
    opensFirst: (name: string, when: string) => `${name} opens first, ${when}.`,
    openFar: (name: string, distance: string) => `Open now: ${name}, ${distance}`,
    showAnyway: 'See the closest ones',
    returned: 'Did you get in?',
    gotIn: 'Yes, it was open',
    wasClosed: 'It was closed',
    farAway: 'Too far to walk',
  },

  ways: {
    uptown: 'uptown',
    downtown: 'downtown',
    eastSide: 'east',
    westSide: 'west',
    north: 'north',
    northeast: 'northeast',
    east: 'east',
    southeast: 'southeast',
    south: 'south',
    southwest: 'southwest',
    west: 'west',
    northwest: 'northwest',
  },

  status: {
    openUntil: (time: string) => `Open until ${time}`,
    openAllDay: 'Open 24 hours',
    open: 'Open now',
    closesIn: (minutes: number) => count(minutes, { one: 'Closes in 1 minute', other: 'Closes in # min' }),
    closesBefore: 'Closes before you get there',
    maybe: 'May still be open',
    closed: 'Closed',
    opensAt: (time: string) => `Closed, opens at ${time}`,
    opensTomorrow: (time: string) => `Closed, opens tomorrow at ${time}`,
    opensOn: (day: string, time: string) => `Closed, opens ${day} at ${time}`,
    /** Repairs, construction, no power. The reason, when there is one, is on the line below. */
    repairs: 'Closed for now',
    winter: 'Closed for the winter',
    holiday: 'Closed for the holiday',
    gone: 'No longer there',
    unknown: 'Hours not published',
    /** The same moments, inside a sentence: "opens first, at 6 AM". */
    at: (time: string) => `at ${time}`,
    tomorrowAt: (time: string) => `tomorrow at ${time}`,
    dayAt: (day: string, time: string) => `${day} at ${time}`,
  },

  access: {
    'walk-in': 'Walk in',
    ask: 'Ask staff first',
    key: 'Ask staff for the key',
    phone: 'Unlock with your phone',
    'bag-check': 'Bag check at the door',
    fare: 'Inside the turnstiles',
  },

  kind: {
    park: 'Park',
    library: 'Library',
    plaza: 'Public plaza',
    transit: 'Station or terminal',
    civic: 'Public building',
    store: 'Store or market',
    kiosk: 'Street unit',
  },
  kinds: {
    park: 'Parks',
    library: 'Libraries',
    plaza: 'Plazas',
    transit: 'Stations',
    civic: 'Public buildings',
    store: 'Stores',
    kiosk: 'Street units',
  },
  kindIn: (kind: string, area: string) => `${kind} in ${area}`,
  area: (hood: string, borough: string) => (hood && hood !== borough ? `${hood}, ${borough}` : borough),
  boroughs: {
    Manhattan: 'Manhattan',
    Brooklyn: 'Brooklyn',
    Queens: 'Queens',
    Bronx: 'The Bronx',
    'Staten Island': 'Staten Island',
  },

  list: {
    more: 'More nearby',
    all: 'All bathrooms',
    byDistance: 'Sort by distance',
    total: (n: number) => count(n, { one: '# place', other: '# places' }),
    showMore: 'Show more',
    end: 'Know one that is missing?',
    emptyTitle: 'Nothing matches',
    emptyHint: 'No place in the city fits all of these at once.',
    drop: (filter: string, n: number) => count(n, { other: `Drop "${filter}" and see #` }),
    clearAll: 'Clear all filters',
    failed: "The list didn't load",
    failedHint: 'Check your connection and try again.',
    expand: 'Show more of the list',
    collapse: 'Show less of the list',
  },

  facts: {
    /** One quiet line: "Step-free, changing table, all-gender". */
    line: (facts: string[]) =>
      facts.map((fact, i) => (i ? fact.charAt(0).toLowerCase() + fact.slice(1) : fact)).join(', '),
    stepFree: 'Step-free',
    partly: 'Partly step-free',
    changing: 'Changing table',
    allGender: 'All-gender',
    period: 'Period products',
  },

  place: {
    hours: 'Hours',
    today: 'Today',
    allDay: 'All day',
    closedDay: 'Closed',
    dayUnknown: 'Not published',
    dawn: (time: string) => `sunrise (${time})`,
    dusk: (time: string) => `sunset (${time})`,
    span: (from: string, to: string) => `${from} to ${to}`,
    orLater: (span: string) => `${span} or later`,
    atLeast: 'Stays open later in the warm months.',
    hoursUsual: 'The usual hours, for when it is open again.',
    hoursUnknown: 'Nobody has published the hours. Call ahead or have a second choice.',
    rooms: 'Inside',
    stepFree: { yes: 'Step-free', partly: 'Partly step-free', no: 'Not step-free' },
    changing: {
      yes: 'Changing table',
      womens: "Changing table in the women's room",
      mens: "Changing table in the men's room",
      'all-gender': 'Changing table in the all-gender room',
      no: 'No changing table',
    },
    gender: {
      'all-gender': 'All-gender',
      'men-women': "Men's and women's rooms",
      both: "All-gender, and men's and women's rooms",
    },
    period: { yes: 'Free period products', no: 'No period products' },
    /** What nobody has told us yet, in one line instead of a row of question marks. */
    notKnown: (things: string) => `Not known yet: ${things}`,
    things: {
      stepFree: 'step-free access',
      changing: 'changing table',
      gender: 'room types',
      period: 'period products',
    },
    everyDay: 'Every day',
    passed: (date: string) => `Passed its last city inspection, ${date}`,
    failed: (date: string) => `Failed its last city inspection, ${date}`,
    subway: 'Nearest subway',
    trains: (lines: string) => `${lines} trains`,
    walk: (minutes: number) => count(minutes, { one: '# min walk', other: '# min walk' }),
    source: 'Where this comes from',
    trust: {
      official: 'From a city or agency list.',
      verified: "Confirmed on the place's own website.",
      community: 'Added by neighbors.',
    },
    checked: (date: string) => `Checked ${date}`,
    runBy: (operator: string) => `Run by ${operator}`,
    website: 'Website',
    share: 'Share',
    report: 'Report',
    shareText: (name: string) => `${name}: a free bathroom in New York City`,
    copied: 'Link copied',
    fix: 'Correct this page',
    missing: "We don't have this place",
    missingHint: 'It may have closed, or the link may be wrong.',
  },

  reports: {
    title: 'Were you just there?',
    hint: 'One tap helps the next person. No account, no name.',
    open: "It's open",
    closed: "It's closed",
    dirty: 'Needs cleaning',
    wrong: "Something's wrong",
    sent: 'Thanks. The next person will see it.',
    queued: 'Saved. It goes out when you are back online.',
    failed: "That didn't go through. Try again in a minute.",
    github: 'Or tell us on GitHub',
    /** What others said in the last day. */
    said: {
      open: (n: number) => count(n, { one: '1 person found it open', other: '# people found it open' }),
      closed: (n: number) => count(n, { one: '1 person found it closed', other: '# people found it closed' }),
      dirty: (n: number) =>
        count(n, { one: '1 person says it needs cleaning', other: '# people say it needs cleaning' }),
      wrong: (n: number) =>
        count(n, { one: '1 person says something is wrong', other: '# people say something is wrong' }),
    },
    when: (said: string, ago: string) => `${said}, ${ago}`,
  },

  filters: {
    title: 'Filters',
    on: (n: number) => count(n, { one: '# filter on', other: '# filters on' }),
    openNow: 'Open now',
    stepFree: 'Step-free',
    changing: 'Changing table',
    allGender: 'All-gender',
    period: 'Period products',
    insideFare: "I'm in the subway",
    insideFareHint: 'Adds the ones inside the turnstiles.',
    kind: 'Kind of place',
    show: (n: number) => count(n, { one: 'Show # bathroom', other: 'Show # bathrooms' }),
  },

  search: {
    label: 'Search a place or station',
    results: (n: number) => count(n, { zero: 'No results', one: '# result', other: '# results' }),
    forget: 'Clear recent searches',
    none: (query: string) => `Nothing found for "${query}"`,
    noneHint: 'Try a station, a neighborhood, a landmark or a ZIP code.',
    offline: 'Street addresses need a connection.',
    types: {
      station: 'Station',
      neighborhood: 'Neighborhood',
      landmark: 'Landmark',
      zip: 'ZIP code',
      place: 'Bathroom',
      address: 'Address',
    },
  },

  add: {
    title: 'Add a bathroom',
    intro: 'It has to be free, open to anyone, with nothing to buy.',
    where: 'Where is it?',
    whereHint: 'Tap the map on the door.',
    whereHintNoMap: 'Search the address at the top, or use the button when you are there.',
    here: "I'm there now",
    set: 'The pin is set',
    setNear: (place: string) => `The pin is near ${place}`,
    move: 'Tap the map again to move it.',
    /** Shown when the pin lands on a place that is on the map already. */
    already: (name: string) => `We already have ${name} here.`,
    seeIt: 'Take a look',
    name: 'Name of the place',
    nameHint: 'What the sign says, or what people call it.',
    how: 'How do you get in?',
    howHint: 'Where it is inside, and whether you need a key or have to ask.',
    sure: "I'm sure it's free and needs no purchase",
    send: 'Send it',
    sending: 'Sending',
    sent: 'Thanks. We check it, then it goes on the map.',
    queued: 'Saved. It goes out when you are back online.',
    failed: "That didn't go through. Your text is still here: try again in a minute.",
    another: 'Add another',
    done: 'Done',
    draft: 'Your draft stays on this phone until you send it.',
    github: 'Have a GitHub account? Add it there',
    errors: {
      title: 'Before you send it',
      pin: 'Put the pin on the door',
      name: 'Give the place a name',
      how: 'Say how to get in',
      sure: 'Tell us it is free',
    },
  },

  about: {
    title: 'About',
    lead: 'Gotta Go NYC finds the nearest bathroom you can use for free, with nothing to buy.',
    checkTitle: 'How we know',
    check: [
      'We start with lists from the city, the libraries and the transit agencies. Then we check hours, winter closings and repairs against the people who run each place.',
      "When we don't know something, the page says so. We never guess.",
      'What people report shows up on the place right away and fades after a day or two.',
    ],
    fresh: (date: string) => `The list was last built on ${date}.`,
    sourcesTitle: 'Sources',
    thanksTitle: 'With thanks to',
    thanks: {
      map: 'Map',
      libraries: 'Library hours',
      landmarks: 'Landmarks',
      addresses: 'Addresses',
      icons: 'Icons',
      typeface: 'Typeface',
    },
    helpTitle: 'Help out',
    help: 'Tap "It\'s closed" when one is closed. Add one we missed. If you write code, the project is open to anyone.',
    addOne: 'Add a bathroom',
    code: 'Code on GitHub',
    data: 'Download the list',
    privacyTitle: 'Privacy',
    privacy: [
      'Your location never leaves your phone.',
      "The map loads the area you look at from OpenFreeMap, and a street address you type is looked up by the city's address service.",
      'There are no accounts, no ads and no trackers, and a report says only which place and what you tapped.',
    ],
    cityTitle: 'Not the city',
    city: 'This is an independent project. It is not run by New York City, the MTA or any agency listed here.',
  },

  settings: {
    language: 'Language',
    theme: 'Colors',
    themes: { auto: 'Automatic', light: 'Light', dark: 'Dark' },
    map: 'Map',
    maps: { auto: '3D', flat: 'Flat', off: 'Off' },
    keys: 'Keyboard shortcuts',
  },

  map: {
    label: 'Map',
    locate: 'Go to where I am',
    zoomIn: 'Zoom in',
    zoomOut: 'Zoom out',
    north: 'Turn north up',
  },

  notices: {
    offline: 'No connection. The list still works.',
    update: 'A new version is ready.',
    reload: 'Reload',
    stale: (date: string) => `This list is from ${date}. Some places may have changed.`,
    mapFailed: "The map didn't load. The list still works.",
    mapSlow: 'The map is slow today. The list is ready now.',
    dismiss: 'Dismiss',
  },

  point: {
    title: (name: string) => `The way to ${name}`,
    hint: 'The arrow points straight at it. Follow the streets.',
    still: 'No compass on this device. Up is north.',
    waiting: 'Hold the phone flat and turn around once.',
    arrived: "You're here",
  },

  keys: {
    title: 'Keyboard shortcuts',
    use: 'Use keyboard shortcuts',
    list: {
      search: 'Search',
      nearest: 'Find the nearest',
      next: 'Next nearest',
      directions: 'Directions',
      move: 'Move through the list',
      open: 'Open a place',
      back: 'Back',
      help: 'This list',
    },
    arrows: 'Up and down arrows',
  },
};

export type Messages = typeof en;
export default en;
