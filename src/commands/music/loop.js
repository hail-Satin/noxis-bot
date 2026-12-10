const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { getQueue } = require('../../utils/MusicQueue');

const MODE_REPLIES = {
  off: () => '▶️ Loop disabled.',
  track: queue => `🔂 Now looping **${queue.current.title}**.`,
  queue: () => '🔁 Now looping the **queue**.',
};

module.exports = {
  data: new SlashCommandBuilder()
    .setName('loop')
    .setDescription('Set the loop mode for the queue')
    .addStringOption(opt =>
      opt.setName('mode')
        .setDescription('Loop mode')
        .setRequired(true)
        .addChoices(
          { name: 'Off', value: 'off' },
          { name: 'Track', value: 'track' },
          { name: 'Queue', value: 'queue' },
        )),

  async execute(interaction) {
    const queue = getQueue(interaction.guildId);
    if (!queue?.current) {
      return interaction.reply({
        embeds: [new EmbedBuilder().setColor(0xe74c3c).setDescription('Nothing is playing.')],
        ephemeral: true,
      });
    }

    const mode = interaction.options.getString('mode');
    queue.loopMode = mode;

    await interaction.reply({
      embeds: [new EmbedBuilder().setColor(0x1db954).setDescription(MODE_REPLIES[mode](queue))],
    });
  },
};
