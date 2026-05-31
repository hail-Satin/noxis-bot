const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { getQueue } = require('../../utils/MusicQueue');
const { formatDuration } = require('../../utils/formatDuration');

const BAR_LENGTH = 20;

function progressBar(elapsed, total) {
  if (!total) return '▬'.repeat(BAR_LENGTH);
  const filled = Math.round((elapsed / total) * BAR_LENGTH);
  return '▬'.repeat(filled) + '🔘' + '▬'.repeat(BAR_LENGTH - filled);
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('nowplaying')
    .setDescription('Show the currently playing track'),

  async execute(interaction) {
    const queue = getQueue(interaction.guildId);
    if (!queue?.current) {
      return interaction.reply({
        embeds: [new EmbedBuilder().setColor(0xe74c3c).setDescription('Nothing is playing.')],
        ephemeral: true,
      });
    }

    const t = queue.current;
    const elapsed = queue.elapsedSeconds();
    const bar = progressBar(elapsed, t.duration);

    const embed = new EmbedBuilder()
      .setColor(0x1db954)
      .setTitle('Now Playing')
      .setDescription(`[${t.title}](${t.url})`)
      .addFields(
        { name: '​', value: `${bar}\n\`${formatDuration(elapsed)} / ${formatDuration(t.duration)}\`` },
        { name: 'Requested by', value: t.requestedBy ?? 'Unknown', inline: true },
        { name: 'Status', value: queue.isPaused() ? '⏸ Paused' : '▶ Playing', inline: true },
      );

    if (t.thumbnail) embed.setThumbnail(t.thumbnail);

    await interaction.reply({ embeds: [embed] });
  },
};
