const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { getQueue } = require('../../utils/MusicQueue');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('shuffle')
    .setDescription('Shuffle the upcoming tracks in the queue'),

  async execute(interaction) {
    const queue = getQueue(interaction.guildId);
    if (!queue?.current) {
      return interaction.reply({
        embeds: [new EmbedBuilder().setColor(0xe74c3c).setDescription('Nothing is playing.')],
        ephemeral: true,
      });
    }
    if (queue.tracks.length < 2) {
      return interaction.reply({
        embeds: [new EmbedBuilder().setColor(0xe74c3c).setDescription('Not enough songs queued to shuffle.')],
        ephemeral: true,
      });
    }

    queue.shuffle();
    await interaction.reply({
      embeds: [new EmbedBuilder().setColor(0x1db954).setDescription(`🔀 Shuffled **${queue.tracks.length}** tracks.`)],
    });
  },
};
