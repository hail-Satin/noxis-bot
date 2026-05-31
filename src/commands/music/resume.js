const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { getQueue } = require('../../utils/MusicQueue');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('resume')
    .setDescription('Resume playback'),

  async execute(interaction) {
    const queue = getQueue(interaction.guildId);
    if (!queue?.isPaused()) {
      return interaction.reply({
        embeds: [new EmbedBuilder().setColor(0xe74c3c).setDescription('Playback is not paused.')],
        ephemeral: true,
      });
    }
    queue.resume();
    await interaction.reply({
      embeds: [new EmbedBuilder().setColor(0x1db954).setDescription('Resumed.')],
    });
  },
};
