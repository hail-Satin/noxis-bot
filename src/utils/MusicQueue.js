const {
  createAudioPlayer,
  createAudioResource,
  StreamType,
  AudioPlayerStatus,
  VoiceConnectionStatus,
  entersState,
  NoSubscriberBehavior,
} = require('@discordjs/voice');
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const ffmpegPath = require('ffmpeg-static');

process.env.FFMPEG_PATH = ffmpegPath;

const JOIN_SOUND_PATH = path.join(__dirname, '..', 'audio', 'join_sound.wav');

// guildId -> GuildQueue
const queues = new Map();

class GuildQueue {
  constructor(voiceConnection, textChannel) {
    this.voiceConnection = voiceConnection;
    this.textChannel = textChannel;
    this.tracks = [];
    this.current = null;
    this.volume = 80;
    this.startedAt = null;
    this._playingJoinSound = false;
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

    if (this.tracks.length === 0) {
      this.current = null;
      this.startedAt = null;
      return;
    }

    this.current = this.tracks.shift();
    this.startedAt = Date.now();

    console.log('[_playNext] attempting to stream:', this.current.title);
    console.log('  url:', this.current.url);

    try {
      this._killCurrentStream();

      const trackTitle = this.current.title; // capture before async events fire

      const ytdlpChild = spawn('yt-dlp', [
        this.current.url,
        '-f', 'bestaudio',
        '-o', '-',
        '--no-playlist',
        '--js-runtimes', 'nodejs', // use Node.js (on PATH) for YouTube JS extraction
      ]);

      const ffmpegChild = spawn(ffmpegPath, [
        '-loglevel', 'warning',
        '-i', 'pipe:0',
        '-c:a', 'libopus',
        '-b:a', '128k',
        '-ar', '48000',
        '-ac', '2',
        '-f', 'ogg',
        'pipe:1',
      ]);

      this._ytdlpChild = ytdlpChild;
      this._ffmpegChild = ffmpegChild;

      ytdlpChild.stdout.pipe(ffmpegChild.stdin);

      // Collect stderr to detect specific failure reasons
      let ytdlpStderr = '';
      ytdlpChild.stderr.on('data', d => {
        const msg = d.toString().trim();
        ytdlpStderr += msg;
        if (!msg.startsWith('WARNING')) console.error('[yt-dlp]', msg);
      });

      ytdlpChild.on('close', code => {
        if (code !== 0 && this.textChannel) {
          let reason = `Couldn't play **${trackTitle}** — skipping.`;
          if (ytdlpStderr.includes('Sign in to confirm your age') || ytdlpStderr.includes('age')) {
            reason = `**${trackTitle}** is age-restricted and can't be played. Try a different version.`;
          } else if (ytdlpStderr.includes('Private video')) {
            reason = `**${trackTitle}** is a private video.`;
          } else if (ytdlpStderr.includes('not available')) {
            reason = `**${trackTitle}** is not available.`;
          }
          this.textChannel.send(reason);
        }
      });

      // Suppress trailer errors that occur when the stream is intentionally killed
      ffmpegChild.stderr.on('data', d => {
        const msg = d.toString().trim();
        if (!msg.includes('Error writing trailer') && !msg.includes('Error closing file')) {
          console.error('[ffmpeg]', msg);
        }
      });
      ytdlpChild.on('error', err => console.error('[yt-dlp spawn error]', err.message));
      ffmpegChild.on('error', err => console.error('[ffmpeg spawn error]', err.message));

      const resource = createAudioResource(ffmpegChild.stdout, {
        inputType: StreamType.OggOpus,
      });
      this.player.play(resource);
      console.log('[_playNext] pipeline started: yt-dlp → ffmpeg(WebmOpus) → Discord');
    } catch (err) {
      console.error('[_playNext] stream failed for:', this.current.title);
      console.error('  url     :', this.current.url);
      console.error('  message :', err.message);
      console.error('  stack   :', err.stack);
      if (this.textChannel) {
        this.textChannel.send(`Couldn't play **${this.current.title}** — skipping.`);
      }
      this._playNext();
    }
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
    if (this._ytdlpChild) { this._ytdlpChild.kill('SIGKILL'); this._ytdlpChild = null; }
    if (this._ffmpegChild) { this._ffmpegChild.kill('SIGKILL'); this._ffmpegChild = null; }
  }

  skip() {
    this._killCurrentStream();
    this.player.stop(true);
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
    if (this.voiceConnection.state.status !== VoiceConnectionStatus.Destroyed) {
      this.voiceConnection.destroy();
    }
    const entry = [...queues.entries()].find(([, q]) => q === this);
    if (entry) queues.delete(entry[0]);
  }
}

function getQueue(guildId) {
  return queues.get(guildId) ?? null;
}

function createQueue(guildId, voiceConnection, textChannel) {
  const q = new GuildQueue(voiceConnection, textChannel);
  queues.set(guildId, q);
  return q;
}

function deleteQueue(guildId) {
  const q = queues.get(guildId);
  if (q) q.destroy();
}

module.exports = { getQueue, createQueue, deleteQueue };
