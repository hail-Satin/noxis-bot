const {
  createAudioPlayer,
  createAudioResource,
  StreamType,
  AudioPlayerStatus,
  joinVoiceChannel,
  VoiceConnectionStatus,
  entersState,
  NoSubscriberBehavior,
} = require('@discordjs/voice');
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');
const ffmpegPath = require('ffmpeg-static');

const COOKIES_PATH = path.join(os.tmpdir(), 'yt-cookies.txt');

// YouTube periodically blocks player clients (their media URLs start returning
// 403). yt-dlp's default client is one of the blocked ones, so we pick clients
// explicitly and fall back down the list when one fails. "default" is whatever
// the installed yt-dlp currently recommends, so it's the last resort.
const PLAYER_CLIENTS = (process.env.YOUTUBE_PLAYER_CLIENTS ?? 'web_embedded,ios_music,mweb,default')
  .split(',')
  .map(c => c.trim())
  .filter(Boolean);

process.env.FFMPEG_PATH = ffmpegPath;

const JOIN_SOUND_PATH = path.join(__dirname, '..', 'audio', 'join_sound.wav');

// guildId -> GuildQueue
const queues = new Map();

class GuildQueue {
  constructor(guildId, voiceConnection, textChannel) {
    this.guildId = guildId;
    this.voiceConnection = voiceConnection;
    this.textChannel = textChannel;
    this.tracks = [];
    this.current = null;
    this.volume = 80;
    this.loopMode = 'off'; // 'off' | 'track' | 'queue'
    this.startedAt = null;
    this._playingJoinSound = false;
    this._skipRequested = false;
    this._ytdlpChild = null;
    this._ffmpegChild = null;

    this.player = createAudioPlayer({
      behaviors: { noSubscriber: NoSubscriberBehavior.Play },
    });

    voiceConnection.subscribe(this.player);

    this.player.on(AudioPlayerStatus.Idle, () => this._playNext());

    this.player.on('stateChange', (oldState, newState) => {
      console.log(`[AudioPlayer] ${oldState.status} → ${newState.status}`);
    });

    this.player.on('error', err => {
      console.error('[AudioPlayer] error while playing:', this.current?.title ?? 'join sound');
      console.error('  message :', err.message);
      console.error('  stack   :', err.stack);
      this._playingJoinSound = false;
      this._playNext();
    });

    voiceConnection.on('stateChange', (oldState, newState) => {
      console.log(`[VoiceConnection] ${oldState.status} → ${newState.status}`);
    });

    voiceConnection.on(VoiceConnectionStatus.Disconnected, async () => {
      try {
        await Promise.race([
          entersState(voiceConnection, VoiceConnectionStatus.Signalling, 5_000),
          entersState(voiceConnection, VoiceConnectionStatus.Connecting, 5_000),
        ]);
      } catch {
        this.destroy();
      }
    });

    this._playJoinSound();
  }

  _playJoinSound() {
    if (!fs.existsSync(JOIN_SOUND_PATH)) {
      console.warn('[GuildQueue] join_sound.wav not found, skipping');
      return;
    }

    this._playingJoinSound = true;
    console.log('[GuildQueue] playing join sound');

    const ffmpegChild = spawn(ffmpegPath, [
      '-loglevel', 'warning',
      '-i', JOIN_SOUND_PATH,
      '-c:a', 'libopus',
      '-b:a', '128k',
      '-ar', '48000',
      '-ac', '2',
      '-f', 'ogg',
      'pipe:1',
    ]);

    ffmpegChild.stderr.on('data', d => console.error('[ffmpeg join]', d.toString().trim()));
    ffmpegChild.on('error', err => {
      console.error('[ffmpeg join sound error]', err.message);
      this._playingJoinSound = false;
    });

    const resource = createAudioResource(ffmpegChild.stdout, {
      inputType: StreamType.OggOpus,
    });

    this.player.play(resource);
  }

  async _playNext() {
    this._playingJoinSound = false;

    const forceAdvance = this._skipRequested;
    this._skipRequested = false;

    if (this.loopMode === 'track' && this.current && !forceAdvance) {
      this.startedAt = Date.now();
      this._startStream(this.current, 0);
      return;
    }

    if (this.loopMode === 'queue' && this.current) {
      this.tracks.push(this.current);
    }

    if (this.tracks.length === 0) {
      this.current = null;
      this.startedAt = null;
      return;
    }

    this.current = this.tracks.shift();
    this.startedAt = Date.now();

    console.log('[_playNext] attempting to stream:', this.current.title);
    console.log('  url:', this.current.url);

    this._startStream(this.current, 0);
  }

  // Spawns yt-dlp → ffmpeg → Discord for `track` using PLAYER_CLIENTS[clientIndex].
  // The resource is only handed to the player once yt-dlp actually produces audio,
  // so a client that fails outright can be retried with the next one in the list.
  _startStream(track, clientIndex) {
    this._killCurrentStream();

    const client = PLAYER_CLIENTS[clientIndex];
    const trackTitle = track.title; // capture before async events fire

    const ytdlpArgs = [
      track.url,
      '-f', 'bestaudio/best', // some clients only offer combined audio+video formats
      '-o', '-',
      '--no-playlist',
      '--no-update',
      '--js-runtimes', 'node',
      '--extractor-args', `youtube:player_client=${client}`,
    ];
    if (fs.existsSync(COOKIES_PATH)) ytdlpArgs.push('--cookies', COOKIES_PATH);

    let ytdlpChild;
    let ffmpegChild;
    try {
      ytdlpChild = spawn('yt-dlp', ytdlpArgs);
      ffmpegChild = spawn(ffmpegPath, [
        '-loglevel', 'warning',
        '-i', 'pipe:0',
        '-vn', // combined A/V formats (e.g. web_embedded) would otherwise get a video stream muxed into the ogg
        '-c:a', 'libopus',
        '-b:a', '128k',
        '-ar', '48000',
        '-ac', '2',
        '-f', 'ogg',
        'pipe:1',
      ]);
    } catch (err) {
      console.error('[_startStream] could not spawn pipeline:', err.message);
      this._failTrack(trackTitle, '');
      return;
    }

    this._ytdlpChild = ytdlpChild;
    this._ffmpegChild = ffmpegChild;

    ytdlpChild.stdout.pipe(ffmpegChild.stdin);
    // If either process dies mid-stream, writes to the closed pipe emit EPIPE /
    // ERR_STREAM_DESTROYED. Without listeners those are unhandled and crash the bot.
    const ignorePipeError = label => err => {
      if (err.code === 'EPIPE' || err.code === 'ERR_STREAM_DESTROYED' || err.code === 'EOF') return;
      console.error(`[_startStream] ${label} pipe error:`, err.message);
    };
    ffmpegChild.stdin.on('error', ignorePipeError('ffmpeg stdin'));
    ffmpegChild.stdout.on('error', ignorePipeError('ffmpeg stdout'));
    ytdlpChild.stdout.on('error', ignorePipeError('yt-dlp stdout'));

    // yt-dlp wrote audio, so this client works — start playback for real.
    let started = false;
    ytdlpChild.stdout.on('data', () => {
      if (started) return;
      started = true;
      const resource = createAudioResource(ffmpegChild.stdout, {
        inputType: StreamType.OggOpus,
      });
      this.player.play(resource);
      console.log(`[_startStream] pipeline started (client=${client}): yt-dlp → ffmpeg → Discord`);
    });

    // Collect stderr to detect specific failure reasons
    let ytdlpStderr = '';
    ytdlpChild.stderr.on('data', d => {
      const msg = d.toString().trim();
      ytdlpStderr += msg;
      if (!msg.startsWith('WARNING')) console.error('[yt-dlp]', msg);
    });

    ytdlpChild.on('close', code => {
      // skip()/stop()/a retry killed this pipeline on purpose — nothing to report
      if (ytdlpChild._intentionalKill) return;
      if (code === 0 || started) return;

      if (clientIndex + 1 < PLAYER_CLIENTS.length) {
        const next = PLAYER_CLIENTS[clientIndex + 1];
        console.warn(`[_startStream] client "${client}" failed for ${trackTitle}, retrying with "${next}"`);
        this._startStream(track, clientIndex + 1);
        return;
      }

      console.error(`[_startStream] all player clients failed for ${trackTitle}`);
      this._failTrack(trackTitle, ytdlpStderr);
    });

    ffmpegChild.stderr.on('data', d => {
      const msg = d.toString().trim();
      // Trailer errors come from intentionally killing the stream; input errors
      // before playback are just ffmpeg reacting to yt-dlp's empty output.
      if (msg.includes('Error writing trailer') || msg.includes('Error closing file')) return;
      if (!started && (msg.includes('Invalid data found') || msg.includes('Error opening input'))) return;
      console.error('[ffmpeg]', msg);
    });
    ytdlpChild.on('error', err => console.error('[yt-dlp spawn error]', err.message));
    ffmpegChild.on('error', err => console.error('[ffmpeg spawn error]', err.message));
  }

  // Tells the channel why a track couldn't be played, then moves on. Called only
  // when playback never started, so the player is idle and won't advance for us.
  async _failTrack(trackTitle, ytdlpStderr) {
    if (this.textChannel) {
      let reason = `Couldn't play **${trackTitle}** — skipping.`;
      if (ytdlpStderr.includes('confirm your age') || ytdlpStderr.includes('age-restricted')) {
        reason = `**${trackTitle}** is age-restricted and can't be played. Try a different version.`;
      } else if (ytdlpStderr.includes('confirm you\'re not a bot') || ytdlpStderr.includes('not a bot')) {
        reason = `**${trackTitle}** couldn't be fetched — YouTube flagged the server as a bot. Try again in a moment.`;
      } else if (ytdlpStderr.includes('403') || ytdlpStderr.includes('Forbidden')) {
        reason = `**${trackTitle}** was blocked by YouTube (403). yt-dlp may need updating, or set YOUTUBE_COOKIES.`;
      } else if (ytdlpStderr.includes('Private video')) {
        reason = `**${trackTitle}** is a private video.`;
      } else if (ytdlpStderr.includes('not available')) {
        reason = `**${trackTitle}** is not available.`;
      }
      try {
        await this.textChannel.send(reason);
      } catch (err) {
        console.error('[MusicQueue] could not send error message:', err.message);
      }
    }
    this._skipRequested = true;
    this._playNext();
  }

  async addTrack(track) {
    this.tracks.push(track);
    // Don't interrupt the join sound or a currently playing track
    if (!this.current && !this._playingJoinSound) {
      await this._playNext();
      return 0;
    }
    return this.tracks.length;
  }

  _killCurrentStream() {
    if (this._ytdlpChild) {
      // Marks the exit as deliberate so the close handler doesn't treat it as a
      // failed player client and retry the track.
      this._ytdlpChild._intentionalKill = true;
      this._ytdlpChild.kill('SIGKILL');
      this._ytdlpChild = null;
    }
    if (this._ffmpegChild) { this._ffmpegChild.kill('SIGKILL'); this._ffmpegChild = null; }
  }

  skip() {
    this._skipRequested = true;
    this._killCurrentStream();
    this.player.stop(true);
  }

  // Swaps the whole queue for `tracks` and cuts straight to the first one.
  replaceTracks(tracks) {
    this.tracks = [...tracks];
    this.current = null; // so queue-loop doesn't put the interrupted track back in
    if (this._playingJoinSound) return; // the join sound ending starts the new tracks
    this._killCurrentStream();
    // stop() only fires Idle (and so _playNext) if something was playing
    if (!this.player.stop(true)) this._playNext();
  }

  shuffle() {
    for (let i = this.tracks.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [this.tracks[i], this.tracks[j]] = [this.tracks[j], this.tracks[i]];
    }
  }

  pause() {
    return this.player.pause();
  }

  resume() {
    return this.player.unpause();
  }

  setVolume(pct) {
    this.volume = pct;
    const resource = this.player.state?.resource;
    if (resource?.volume) resource.volume.setVolumeLogarithmic(pct / 100);
  }

  isPaused() {
    return this.player.state.status === AudioPlayerStatus.Paused;
  }

  isPlaying() {
    return this.player.state.status === AudioPlayerStatus.Playing;
  }

  elapsedSeconds() {
    if (!this.startedAt) return 0;
    return Math.floor((Date.now() - this.startedAt) / 1000);
  }

  destroy() {
    this.tracks = [];
    this.current = null;
    this._playingJoinSound = false;
    this._killCurrentStream();
    this.player.stop(true);
    if (queues.get(this.guildId) === this) queues.delete(this.guildId);
    // Stay in the channel if a session recording is still using the connection
    const { getRecorder } = require('./SessionRecorder');
    if (!getRecorder(this.guildId) && this.voiceConnection.state.status !== VoiceConnectionStatus.Destroyed) {
      this.voiceConnection.destroy();
    }
  }
}

function getQueue(guildId) {
  return queues.get(guildId) ?? null;
}

function createQueue(guildId, voiceConnection, textChannel) {
  const q = new GuildQueue(guildId, voiceConnection, textChannel);
  queues.set(guildId, q);
  return q;
}

function getOrCreateQueue(interaction, voiceChannel) {
  const existing = getQueue(interaction.guildId);
  if (existing) return existing;
  const connection = joinVoiceChannel({
    channelId: voiceChannel.id,
    guildId: interaction.guildId,
    adapterCreator: interaction.guild.voiceAdapterCreator,
    selfDeaf: false, // a deafened bot can't hear /record sessions
  });
  return createQueue(interaction.guildId, connection, interaction.channel);
}

function deleteQueue(guildId) {
  const q = queues.get(guildId);
  if (q) q.destroy();
}

module.exports = { getQueue, createQueue, getOrCreateQueue, deleteQueue };
