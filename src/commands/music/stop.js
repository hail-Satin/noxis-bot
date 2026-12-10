const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { getQueue, deleteQueue } = require('../../utils/MusicQueue');
const { getRecorder } = require('../../utils/SessionRecorder');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('stop')
    .setDescription('Stop playback, clear the queue, and leave the voice channel'),

  async execute(interaction) {
    const queue = getQueue(interaction.guildId);
    if (!queue) {
      return interaction.reply({
        embeds: [new EmbedBuilder().setColor(0xe74c3c).setDescription('Not in a voice channel.')],
        ephemeral: true,
      });
    }
    deleteQueue(interaction.guildId);
    const message = getRecorder(interaction.guildId)
      ? 'Stopped music. Still recording the session.'
      : 'Stopped and left the channel.';
    await interaction.reply({
      embeds: [new EmbedBuilder().setColor(0x1db954).setDescription(message)],
    });
  },
};
