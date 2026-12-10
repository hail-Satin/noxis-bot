const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { loadMemory, saveMemory } = require('../../utils/CampaignMemory');
const { THEMES, themeChoices, playlistTracks } = require('../../utils/musicThemes');
const { isPlaylistUrl } = require('../../utils/youtube');
const { canEditCampaign, NOT_EDITOR } = require('../../utils/permissions');

const errorEmbed = msg => new EmbedBuilder().setColor(0xe74c3c).setDescription(msg);
const okEmbed = msg => new EmbedBuilder().setColor(0x1db954).setDescription(msg);

module.exports = {
  data: new SlashCommandBuilder()
    .setName('music-playlist')
    .setDescription('Choose the YouTube playlists /set-music plays')
    .addSubcommand(sub => sub
      .setName('set')
      .setDescription('Set the YouTube playlist for a theme (public or unlisted)')
      .addStringOption(opt => opt.setName('theme').setDescription('Which theme').setRequired(true).addChoices(...themeChoices))
      .addStringOption(opt => opt.setName('url').setDescription('YouTube playlist link').setRequired(true)))
    .addSubcommand(sub => sub
      .setName('list')
      .setDescription('Show the playlist for each theme')),

  async execute(interaction, client) {
    if (interaction.options.getSubcommand() === 'list') {
      await interaction.deferReply({ ephemeral: true });
      const { music } = await loadMemory(client);
      const lines = Object.entries(THEMES).map(([key, { label, emoji }]) =>
        `${emoji} **${label}:** ${music[key] ? `<${music[key]}>` : '*not set*'}`);
      return interaction.editReply({ embeds: [okEmbed(lines.join('\n'))] });
    }

    if (!canEditCampaign(interaction)) {
      return interaction.reply({ embeds: [errorEmbed(NOT_EDITOR)], ephemeral: true });
    }
    const theme = interaction.options.getString('theme');
    const url = interaction.options.getString('url').trim();
    const { label, emoji } = THEMES[theme];
    if (!isPlaylistUrl(url)) {
      return interaction.reply({ embeds: [errorEmbed('That isn\'t a YouTube playlist link. It should contain `list=`.')], ephemeral: true });
    }

    await interaction.deferReply();
    let tracks;
    try {
      tracks = await playlistTracks(url, { fresh: true });
    } catch (err) {
      console.error('[music-playlist set] failed:', err);
      return interaction.editReply({ embeds: [errorEmbed('Couldn\'t read that playlist. Make sure it\'s public or unlisted, not private.')] });
    }
    if (!tracks.length) {
      return interaction.editReply({ embeds: [errorEmbed('That playlist is empty.')] });
    }

    const memory = await loadMemory(client);
    const { warning } = await saveMemory(client, { music: { ...memory.music, [theme]: url } });
    return interaction.editReply({
      embeds: [okEmbed(`${emoji} **${label}** playlist set (${tracks.length} tracks). Play it with \`/set-music\`.${warning ? `\n\n⚠️ ${warning}` : ''}`)],
    });
  },
};
