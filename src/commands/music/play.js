const {
  SlashCommandBuilder,
  EmbedBuilder,
  ActionRowBuilder,
  StringSelectMenuBuilder,
  ComponentType,
} = require('discord.js');
const { joinVoiceChannel } = require('@discordjs/voice');
const { spawn } = require('child_process');
const { getQueue, createQueue } = require('../../utils/MusicQueue');
const { formatDuration } = require('../../utils/formatDuration');
const { getCommentary } = require('../../utils/commentary');

const SEARCH_LIMIT = 5;
const SELECT_TIMEOUT = 30_000;

module.exports = {
  data: new SlashCommandBuilder()
    .setName('play')
    .setDescription('Play a song or add it to the queue')
    .addStringOption(opt =>
      opt.setName('query')
        .setDescription('Song name, YouTube URL, or YouTube playlist URL')
        .setRequired(true)),

  async execute(interaction) {
    const query = interaction.options.getString('query');
    const voiceChannel = interaction.member.voice?.channel;

    if (!voiceChannel) {
      return interaction.reply({
        embeds: [errorEmbed('You need to be in a voice channel.')],
        ephemeral: true,
      });
    }

    const perms = voiceChannel.permissionsFor(interaction.client.user);
    if (!perms.has('Connect') || !perms.has('Speak')) {
      return interaction.reply({
        embeds: [errorEmbed("I don't have permission to join that channel.")],
        ephemeral: true,
      });
    }

    await interaction.deferReply();

    let resolved;
    try {
      resolved = await resolveQuery(query);
    } catch (err) {
      console.error('[play] resolveQuery failed');
      console.error('  query   :', query);
      console.error('  message :', err.message);
      console.error('  stack   :', err.stack);
      return interaction.editReply({ embeds: [errorEmbed('Could not find anything for that query.')] });
    }

    if (!resolved) {
      return interaction.editReply({ embeds: [errorEmbed('No results found.')] });
    }

    if (resolved.type === 'direct') {
      return enqueueAndReply(interaction, voiceChannel, resolved.tracks);
    }

    // Search results — show select menu
    const { candidates } = resolved;

    const menu = new StringSelectMenuBuilder()
      .setCustomId('song_select')
      .setPlaceholder('Pick a song...')
      .addOptions(candidates.map(v => ({
        label: v.title.slice(0, 100),
        description: `${formatDuration(v.duration)} · ${v.channelName.slice(0, 80)}`,
        value: v.url,
      })));

    const row = new ActionRowBuilder().addComponents(menu);

    const searchEmbed = new EmbedBuilder()
      .setColor(0x1db954)
      .setTitle(`Results for "${query}"`)
      .setDescription(candidates.map((v, i) => `\`${i + 1}.\` [${v.title}](${v.url}) — ${formatDuration(v.duration)}`).join('\n'))
      .setFooter({ text: 'Selection expires in 30 seconds' });

    await interaction.editReply({ embeds: [searchEmbed], components: [row] });

    const collector = interaction.channel.createMessageComponentCollector({
      componentType: ComponentType.StringSelect,
      filter: i => i.customId === 'song_select' && i.user.id === interaction.user.id,
      time: SELECT_TIMEOUT,
      max: 1,
    });

    collector.on('collect', async i => {
      const selectedUrl = i.values[0];
      const pick = candidates.find(v => v.url === selectedUrl);
      await i.update({ components: [] });
      await enqueueAndReply(interaction, voiceChannel, [pick], true);
    });

    collector.on('end', (collected, reason) => {
      if (reason === 'time' && collected.size === 0) {
        interaction.editReply({ embeds: [errorEmbed('No song selected — timed out.')], components: [] });
      }
    });
  },
};

async function enqueueAndReply(interaction, voiceChannel, tracks, isFollowUp = false) {
  let queue = getQueue(interaction.guildId);
  if (!queue) {
    const connection = joinVoiceChannel({
      channelId: voiceChannel.id,
      guildId: interaction.guildId,
      adapterCreator: interaction.guild.voiceAdapterCreator,
    });
    queue = createQueue(interaction.guildId, connection, interaction.channel);
  }

  for (const track of tracks) {
    track.requestedBy = interaction.user.username;
    await queue.addTrack(track);
  }

  const embed = new EmbedBuilder().setColor(0x1db954);
  if (tracks.length === 1) {
    const t = tracks[0];
    const comment = getCommentary(t.title, t.channelName);
    embed
      .setTitle(queue.current?.url === t.url ? 'Now Playing' : 'Added to Queue')
      .setDescription(`[${t.title}](${t.url})\n*${comment}*`)
      .addFields({ name: 'Duration', value: formatDuration(t.duration), inline: true });
    if (t.thumbnail) embed.setThumbnail(t.thumbnail);
  } else {
    embed
      .setTitle('Playlist Added')
      .setDescription(`Queued **${tracks.length} tracks** from the playlist.`);
  }

  await interaction.editReply({ embeds: [embed], components: [] });
}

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

async function resolveQuery(query) {
  const isVideo    = /(?:youtube\.com\/watch\?(?:.*&)?v=|youtu\.be\/)[\w-]+/.test(query);
  const isPlaylist = /youtube\.com\/(?:playlist\?(?:.*&)?list=|watch\?(?:.*&)?list=)/.test(query);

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
    const stdout = await ytdlpCollect([query, '--flat-playlist', '--dump-json', '--quiet']);
    const tracks = parseNdjson(stdout).map(trackFromYtdlp);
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

function errorEmbed(msg) {
  return new EmbedBuilder().setColor(0xe74c3c).setDescription(msg);
}
