const { spawn } = require('child_process');

const SEARCH_LIMIT = 5;

// Runs yt-dlp and collects all stdout as a string
function ytdlpCollect(args) {
  return new Promise((resolve, reject) => {
    const child = spawn('yt-dlp', args);
    const chunks = [];
    const errChunks = [];
    child.stdout.on('data', d => chunks.push(d));
    child.stderr.on('data', d => errChunks.push(d));
    child.on('error', reject);
    child.on('close', code => {
      if (code !== 0) {
        const stderr = Buffer.concat(errChunks).toString('utf8').trim();
        reject(new Error(`yt-dlp exited ${code}: ${stderr}`));
      } else {
        resolve(Buffer.concat(chunks).toString('utf8'));
      }
    });
  });
}

function parseNdjson(stdout) {
  return stdout.trim().split('\n').filter(Boolean).map(l => JSON.parse(l));
}

function trackFromYtdlp(v) {
  return {
    title: v.title,
    url: v.webpage_url || v.url || `https://www.youtube.com/watch?v=${v.id}`,
    duration: v.duration || 0,
    thumbnail: v.thumbnail || null,
    channelName: v.uploader || v.channel || 'Unknown',
  };
}

function isPlaylistUrl(query) {
  return /youtube\.com\/(?:playlist\?(?:.*&)?list=|watch\?(?:.*&)?list=)/.test(query);
}

async function resolvePlaylist(url) {
  const stdout = await ytdlpCollect([url, '--flat-playlist', '--dump-json', '--quiet']);
  return parseNdjson(stdout).map(trackFromYtdlp);
}

async function resolveQuery(query) {
  const isVideo    = /(?:youtube\.com\/watch\?(?:.*&)?v=|youtu\.be\/)[\w-]+/.test(query);
  const isPlaylist = isPlaylistUrl(query);

  console.log('[resolveQuery] query:', query);
  console.log('[resolveQuery] type:', isPlaylist ? 'playlist' : isVideo ? 'video' : 'search');

  if (isVideo && !isPlaylist) {
    const stdout = await ytdlpCollect([query, '--dump-json', '--skip-download', '--quiet', '--no-playlist']);
    const v = JSON.parse(stdout.trim());
    const track = trackFromYtdlp(v);
    console.log('[resolveQuery] video resolved:', track.title, '|', track.url, '| duration:', track.duration);
    return { type: 'direct', tracks: [track] };
  }

  if (isPlaylist) {
    const tracks = await resolvePlaylist(query);
    console.log('[resolveQuery] playlist resolved:', tracks.length, 'tracks');
    return { type: 'direct', tracks };
  }

  // Plain text search
  const stdout = await ytdlpCollect([`ytsearch${SEARCH_LIMIT}:${query}`, '--flat-playlist', '--dump-json', '--quiet']);
  const candidates = parseNdjson(stdout).map(trackFromYtdlp);
  console.log('[resolveQuery] search returned', candidates.length, 'candidates');
  candidates.forEach((v, i) => console.log(`  [${i}] "${v.title}" | ${v.url} | ${v.duration}s`));
  if (!candidates.length) return null;
  return { type: 'search', candidates };
}

module.exports = { resolveQuery, resolvePlaylist, isPlaylistUrl };
