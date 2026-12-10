const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { getQueue } = require('../../utils/MusicQueue');
const { formatDuration } = require('../../utils/formatDuration');

const PAGE_SIZE = 10;

const LOOP_LABELS = { off: 'Off', track: 'Track', queue: 'Queue' };

module.exports = {
  data: new SlashCommandBuilder()
    .setName('queue')
    .setDescription('Show the current queue')
    .addIntegerOption(opt =>
      opt.setName('page').setDescription('Page number').setMinValue(1)),

  async execute(interaction) {
    const queue = getQueue(interaction.guildId);
    if (!queue?.current) {
      return interaction.reply({
        embeds: [new EmbedBuilder().setColor(0xe74c3c).setDescription('The queue is empty.')],
        ephemeral: true,
      });
    }

    const page = (interaction.options.getInteger('page') ?? 1) - 1;
    const totalPages = Math.max(1, Math.ceil(queue.tracks.length / PAGE_SIZE));
    const start = page * PAGE_SIZE;
    const slice = queue.tracks.slice(start, start + PAGE_SIZE);

    const upcoming = slice.length
      ? slice.map((t, i) => `\`${start + i + 1}.\` [${t.title}](${t.url}) — ${formatDuration(t.duration)}`).join('\n')
      : '*No more tracks queued*';

    const embed = new EmbedBuilder()
      .setColor(0x1db954)
      .setTitle('Queue')
      .addFields(
        { name: 'Now Playing', value: `[${queue.current.title}](${queue.current.url}) — ${formatDuration(queue.current.duration)}` },
        { name: `Up Next (${queue.tracks.length} tracks)`, value: upcoming },
      )
      .setFooter({ text: `Page ${page + 1} of ${totalPages} · Loop: ${LOOP_LABELS[queue.loopMode]}` });

    await interaction.reply({ embeds: [embed] });
  },
};
