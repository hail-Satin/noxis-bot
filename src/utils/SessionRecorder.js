const { EndBehaviorType, VoiceConnectionStatus } = require('@discordjs/voice');
const { OpusEncoder } = require('@discordjs/opus');
const fetch = require('node-fetch');

const SAMPLE_RATE = 48000;
const CHANNELS = 2;
const BYTES_PER_SECOND = SAMPLE_RATE * CHANNELS * 2; // 16-bit PCM
const MIN_CLIP_BYTES = BYTES_PER_SECOND / 2;         // ignore < 0.5s (coughs, dice)
const MAX_CLIP_MS = 60_000;                          // force-split long monologues
const SILENCE_MS = 1000;
const RETRY_DELAYS_MS = [1000, 3000]; // Deepgram retries for network errors / 429 / 5xx

// keyterms: campaign names (NPCs, places) that Deepgram should listen out for
function deepgramUrl(keyterms) {
  const params = new URLSearchParams({
    model: 'nova-3',
    smart_format: 'true',
    encoding: 'linear16',
    sample_rate: String(SAMPLE_RATE),
    channels: String(CHANNELS),
  });
  for (const term of keyterms) params.append('keyterm', term);
  return `https://api.deepgram.com/v1/listen?${params}`;
}

// guildId -> SessionRecorder
const recorders = new Map();

class SessionRecorder {
  constructor(guildId, voiceConnection, guild, keyterms = []) {
    this.guildId = guildId;
    this._deepgramUrl = deepgramUrl(keyterms);
    this.voiceConnection = voiceConnection;
    this.guild = guild;
    this.startedAt = Date.now();
    this.lines = [];
    this._activeStreams = new Map(); // userId -> opus stream
    this._pending = new Set();       // in-flight transcription promises

    this._onSpeakingStart = userId => this._captureUtterance(userId);
    voiceConnection.receiver.speaking.on('start', this._onSpeakingStart);

    // Kicked from the channel or connection lost for good: drop the session
    voiceConnection.on(VoiceConnectionStatus.Destroyed, () => {
      if (recorders.get(this.guildId) === this) this.destroy();
    });
  }

  _captureUtterance(userId) {
    if (this._activeStreams.has(userId)) return;
    const member = this.guild.members.cache.get(userId);
    if (member?.user.bot) return;

    const startedAt = Date.now();
    const opusStream = this.voiceConnection.receiver.subscribe(userId, {
      end: { behavior: EndBehaviorType.AfterSilence, duration: SILENCE_MS },
    });
    this._activeStreams.set(userId, opusStream);

    // Decode packet by packet: a stream decoder dies on one corrupt packet (e.g. during an
    // encryption key change), which would leave this user stuck and never transcribed again.
    const decoder = new OpusEncoder(SAMPLE_RATE, CHANNELS);
    const chunks = [];
    let size = 0;

    // Long monologues end the stream early; the next packet starts a new clip.
    const maxTimer = setTimeout(() => opusStream.push(null), MAX_CLIP_MS);

    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      clearTimeout(maxTimer);
      this._activeStreams.delete(userId);
      if (size < MIN_CLIP_BYTES) return;
      const job = this._transcribe(userId, startedAt, Buffer.concat(chunks))
        .finally(() => this._pending.delete(job));
      this._pending.add(job);
    };

    opusStream.on('data', packet => {
      try {
        const pcm = decoder.decode(packet);
        chunks.push(pcm);
        size += pcm.length;
      } catch {
        // skip the corrupt packet; the rest of the clip is still usable
      }
    });
    opusStream.once('end', finish);
    opusStream.once('close', finish); // also fires if the stream is destroyed without ending
    opusStream.on('error', err => console.error('[SessionRecorder] receive error:', err.message));
  }

  async _requestTranscript(pcm) {
    for (let attempt = 0; ; attempt++) {
      let retryable;
      try {
        const res = await fetch(this._deepgramUrl, {
          method: 'POST',
          headers: {
            Authorization: `Token ${process.env.DEEPGRAM_API_KEY}`,
            'Content-Type': 'audio/l16',
          },
          body: pcm,
        });
        if (res.ok) return res.json();
        retryable = res.status === 429 || res.status >= 500;
        if (!retryable || attempt >= RETRY_DELAYS_MS.length) {
          throw new Error(`Deepgram ${res.status}: ${await res.text()}`);
        }
      } catch (err) {
        // Network errors (e.g. "socket hang up") have no status and are worth retrying
        if (retryable === false || attempt >= RETRY_DELAYS_MS.length) throw err;
      }
      await new Promise(r => setTimeout(r, RETRY_DELAYS_MS[attempt]));
    }
  }

  async _transcribe(userId, at, pcm) {
    try {
      const data = await this._requestTranscript(pcm);
      const text = data.results?.channels?.[0]?.alternatives?.[0]?.transcript?.trim();
      if (!text) return;

      const member = this.guild.members.cache.get(userId)
        ?? await this.guild.members.fetch(userId).catch(() => null);
      const name = member?.displayName ?? `User ${userId}`;
      this.lines.push({ at, userId, name, text });
      console.log(`[SessionRecorder] ${name}: ${text}`);
    } catch (err) {
      console.error('[SessionRecorder] transcription failed:', err.message);
    }
  }

  // Waits for clips still being transcribed so a summary includes them.
  async flush() {
    await Promise.allSettled([...this._pending]);
  }

  transcriptText() {
    return [...this.lines]
      .sort((a, b) => a.at - b.at)
      .map(l => `[${formatOffset(l.at - this.startedAt)}] ${l.name}: ${l.text}`)
      .join('\n');
  }

  // "2h 14m" / "37m"
  elapsedLabel() {
    const totalMin = Math.floor((Date.now() - this.startedAt) / 60_000);
    const h = Math.floor(totalMin / 60);
    return h ? `${h}h ${totalMin % 60}m` : `${totalMin}m`;
  }

  destroy() {
    this.voiceConnection.receiver.speaking.off('start', this._onSpeakingStart);
    for (const stream of this._activeStreams.values()) stream.destroy();
    this._activeStreams.clear();
    recorders.delete(this.guildId);

    // Leave the channel unless music is still using the connection
    const { getQueue } = require('./MusicQueue');
    if (!getQueue(this.guildId) && this.voiceConnection.state.status !== VoiceConnectionStatus.Destroyed) {
      this.voiceConnection.destroy();
    }
  }
}

function formatOffset(ms) {
  const totalMin = Math.floor(ms / 60_000);
  const h = Math.floor(totalMin / 60);
  const m = String(totalMin % 60).padStart(2, '0');
  const s = String(Math.floor(ms / 1000) % 60).padStart(2, '0');
  return h ? `${h}:${m}:${s}` : `${m}:${s}`;
}

function getRecorder(guildId) {
  return recorders.get(guildId) ?? null;
}

function createRecorder(guildId, voiceConnection, guild, keyterms) {
  const r = new SessionRecorder(guildId, voiceConnection, guild, keyterms);
  recorders.set(guildId, r);
  return r;
}

function deleteRecorder(guildId) {
  const r = recorders.get(guildId);
  if (r) r.destroy();
}

module.exports = { getRecorder, createRecorder, deleteRecorder };
