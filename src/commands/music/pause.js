const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { getQueue } = require('../../utils/MusicQueue');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('pause')
    .setDescription('Pause playback'),

  async execute(interaction) {
    const queue = getQueue(interaction.guildId);
    if (!queue?.isPlaying()) {
      return interaction.reply({
        embeds: [new EmbedBuilder().setColor(0xe74c3c).setDescription('Nothing is playing.')],
        ephemeral: true,
      });
    }
    queue.pause();
    await interaction.reply({
      embeds: [new EmbedBuilder().setColor(0xf39c12).setDescription('Paused.')],
    });
  },
};
