const {
  SlashCommandBuilder,
  EmbedBuilder,
  ActionRowBuilder,
  StringSelectMenuBuilder,
  ComponentType,
} = require('discord.js');
const { getOrCreateQueue } = require('../../utils/MusicQueue');
const { resolveQuery } = require('../../utils/youtube');
const { formatDuration } = require('../../utils/formatDuration');
const { getCommentary } = require('../../utils/commentary');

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
  const queue = getOrCreateQueue(interaction, voiceChannel);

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

function errorEmbed(msg) {
  return new EmbedBuilder().setColor(0xe74c3c).setDescription(msg);
}
