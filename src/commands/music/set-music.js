const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { getOrCreateQueue } = require('../../utils/MusicQueue');
const { loadMemory } = require('../../utils/CampaignMemory');
const { THEMES, themeChoices, playlistTracks } = require('../../utils/musicThemes');

const errorEmbed = msg => new EmbedBuilder().setColor(0xe74c3c).setDescription(msg);

module.exports = {
  data: new SlashCommandBuilder()
    .setName('set-music')
    .setDescription('Switch to a mood playlist (stops the current song)')
    .addStringOption(opt =>
      opt.setName('theme')
        .setDescription('Which mood to play')
        .setRequired(true)
        .addChoices(...themeChoices)),

  async execute(interaction, client) {
    const theme = interaction.options.getString('theme');
    const { label, emoji } = THEMES[theme];
    const voiceChannel = interaction.member.voice?.channel;

    if (!voiceChannel) {
      return interaction.reply({ embeds: [errorEmbed('You need to be in a voice channel.')], ephemeral: true });
    }
    const perms = voiceChannel.permissionsFor(interaction.client.user);
    if (!perms.has('Connect') || !perms.has('Speak')) {
      return interaction.reply({ embeds: [errorEmbed("I don't have permission to join that channel.")], ephemeral: true });
    }

    await interaction.deferReply();

    let tracks;
    try {
      const url = (await loadMemory(client)).music[theme];
      if (!url) {
        return interaction.editReply({ embeds: [errorEmbed(`No playlist is set for **${label}** yet. Add one with \`/music-playlist set\`.`)] });
      }
      tracks = await playlistTracks(url);
    } catch (err) {
      console.error('[set-music] failed:', err);
      return interaction.editReply({ embeds: [errorEmbed(`Couldn't load the ${label} playlist: ${err.message}`)] });
    }
    if (!tracks.length) {
      return interaction.editReply({ embeds: [errorEmbed(`The ${label} playlist is empty.`)] });
    }

    const shuffled = tracks.map(t => ({ ...t, requestedBy: `${label} theme` }));
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }

    const queue = getOrCreateQueue(interaction, voiceChannel);
    queue.loopMode = 'queue';
    queue.replaceTracks(shuffled);

    return interaction.editReply({
      embeds: [new EmbedBuilder()
        .setColor(0x1db954)
        .setDescription(`${emoji} **${label}** music · ${shuffled.length} tracks, shuffled and looping`)],
    });
  },
};
