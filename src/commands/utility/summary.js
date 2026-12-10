const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { getRecorder } = require('../../utils/SessionRecorder');
const { summariseSession } = require('../../utils/summarise');
const { loadMemory, postToSummaryChannel, summaryEmbeds } = require('../../utils/CampaignMemory');

const errorEmbed = msg => new EmbedBuilder().setColor(0xe74c3c).setDescription(msg);

module.exports = {
  data: new SlashCommandBuilder()
    .setName('summary')
    .setDescription('Summarise the session recorded so far (recording continues)'),

  async execute(interaction, client) {
    const recorder = getRecorder(interaction.guildId);
    if (!recorder) {
      return interaction.reply({ embeds: [errorEmbed('Not recording. Start with `/record start`.')], ephemeral: true });
    }

    await interaction.deferReply({ ephemeral: interaction.channelId !== process.env.SUMMARY_CHANNEL_ID });
    await recorder.flush();

    if (recorder.lines.length === 0) {
      return interaction.editReply({ embeds: [errorEmbed('Nothing has been transcribed yet.')] });
    }

    let summary;
    try {
      summary = await summariseSession(recorder.transcriptText(), await loadMemory(client));
    } catch (err) {
      console.error('[summary] failed:', err);
      return interaction.editReply({ embeds: [errorEmbed(`Couldn't generate a summary: ${err.message}`)] });
    }

    const embeds = summaryEmbeds(
      `📜 Session so far (${recorder.elapsedLabel()})`,
      summary,
      `${recorder.lines.length} lines transcribed · still recording`,
    );

    // Run from the summary channel: reply in place. Anywhere else: post there and link to it.
    if (interaction.channelId === process.env.SUMMARY_CHANNEL_ID) {
      await interaction.editReply({ embeds: [embeds[0]] });
      for (const embed of embeds.slice(1)) await interaction.followUp({ embeds: [embed] });
      return;
    }
    const url = await postToSummaryChannel(client, embeds);
    return interaction.editReply({ content: `Summary posted: ${url}` });
  },
};
