const { resolvePlaylist } = require('./youtube');

const THEMES = {
  adventure: { label: 'Adventure', emoji: '🗺️' },
  tavern: { label: 'Tavern/Background', emoji: '🍺' },
  combat: { label: 'Combat', emoji: '⚔️' },
};
const themeChoices = Object.entries(THEMES).map(([value, { label }]) => ({ name: label, value }));

// Listing a playlist takes yt-dlp a few seconds, which is too slow when combat
// starts. Keep each one for a while; YouTube edits show up once it expires.
const CACHE_TTL = 10 * 60_000;
const cache = new Map(); // playlist URL -> { tracks, at }

async function playlistTracks(url, { fresh = false } = {}) {
  const hit = cache.get(url);
  if (!fresh && hit && Date.now() - hit.at < CACHE_TTL) return hit.tracks;
  const tracks = await resolvePlaylist(url);
  cache.set(url, { tracks, at: Date.now() });
  return tracks;
}

module.exports = { THEMES, themeChoices, playlistTracks };
