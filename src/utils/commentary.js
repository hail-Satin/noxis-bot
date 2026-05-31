const CATEGORIES = {
  metal: {
    keywords: ['metal', 'hardcore', 'deathcore', 'metalcore', 'post-hardcore', 'brutal', 'djent', 'thrash', 'breakdown', 'screamo', 'heavy', 'death', 'black metal'],
    lines: [
      'Activating neck brace protocol...',
      'Ordering replacement eardrums...',
      'Warning: furniture may vibrate.',
      'Pit opening in 3... 2...',
      'Lowering tuning. All the way down.',
      'Mosh pit simulation enabled.',
      'My ears are ready. Are yours?',
      'Neighbours have been notified.',
    ],
  },
  rap: {
    keywords: ['rap', 'hip hop', 'hip-hop', 'freestyle', 'drill', 'trap', 'cypher', 'lyrics', 'explicit', 'bars', 'ft.', 'feat.'],
    lines: [
      'Bars incoming.',
      'Already nodding.',
      'This better be heat.',
      'Adjusting cap accordingly.',
      'The 808s have been authorised.',
      'Pen game detected.',
    ],
  },
  lofi: {
    keywords: ['lofi', 'lo-fi', 'lo fi', 'chill', 'study', 'relax', 'beats to', 'coffee', 'rain', 'sleep', 'ambient'],
    lines: [
      'Entering chill zone. Do not disturb.',
      'Vibes: immaculate.',
      'Focus mode activating...',
      'This is the playlist. Right here.',
      'Serving tranquility.',
      'Stress level dropping.',
    ],
  },
  classical: {
    keywords: ['symphony', 'orchestra', 'classical', 'beethoven', 'mozart', 'bach', 'concerto', 'violin', 'opera', 'philharmonic', 'sonata', 'chopin'],
    lines: [
      'Adjusting monocle...',
      'Ah yes, culture.',
      'Raising the server\'s collective IQ.',
      'Surprisingly based.',
      'A refined selection. Impressive.',
    ],
  },
  gaming: {
    keywords: ['ost', 'soundtrack', 'anime', 'opening', 'ending', ' op ', ' ed ', 'theme', 'bgm', 'undertale', 'zelda', 'final fantasy', 'nintendo', 'game', 'remix'],
    lines: [
      'Side quest music detected.',
      'Loading nostalgia...',
      'JRPG final boss energy.',
      'This hits different at 2am.',
      'Achievement unlocked: good taste.',
      'New game plus vibes.',
    ],
  },
  country: {
    keywords: ['country', 'nashville', 'honky', 'cowboy', 'rodeo', 'bluegrass', 'yeehaw'],
    lines: [
      'Boots and hats loading...',
      "Y'all ready for this?",
      'The yeehaw has been authorised.',
      'Giddy up.',
    ],
  },
  rnb: {
    keywords: ['r&b', 'soul', 'groove', 'smooth', 'neo soul', 'motown'],
    lines: [
      'Smooth operator incoming.',
      'Setting the mood. You\'re welcome.',
      'Vibe check: passed.',
      'The smoothness is palpable.',
    ],
  },
  live: {
    keywords: ['live', 'concert', 'tour', 'festival', 'acoustic', 'unplugged', 'session'],
    lines: [
      'Front row energy incoming.',
      'Pretending we\'re there.',
      'The crowd goes wild.',
      'Live and unfiltered.',
    ],
  },
};

const FALLBACKS = [
  "Let's see if this slaps.",
  'Queued. No opinions offered.',
  'Bold choice. Respect.',
  'Interesting. Very interesting.',
  'Added. No thoughts, just vibes.',
  'The aux cord has been surrendered.',
  'Queue acknowledges your contribution.',
  'This had better be worth it.',
  'Noted. Judging nothing.',
  "We'll allow it.",
];

function pick(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

function getCommentary(title, channelName = '') {
  const haystack = `${title} ${channelName}`.toLowerCase();

  for (const { keywords, lines } of Object.values(CATEGORIES)) {
    if (keywords.some(kw => haystack.includes(kw))) {
      return pick(lines);
    }
  }

  return pick(FALLBACKS);
}

module.exports = { getCommentary };
