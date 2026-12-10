const { SlashCommandBuilder, EmbedBuilder, AttachmentBuilder } = require('discord.js');
const { loadMemory, latestRecap } = require('../../utils/CampaignMemory');
const { writeArtworkPrompt } = require('../../utils/summarise');
const { loadReferences, generateImage } = require('../../utils/artwork');

const errorEmbed = msg => new EmbedBuilder().setColor(0xe74c3c).setDescription(msg);
const inProgress = new Set(); // guild IDs; one painting at a time keeps the OpenAI bill predictable

module.exports = {
  data: new SlashCommandBuilder()
    .setName('artwork')
    .setDescription('Paint a scene from the latest session')
    .addStringOption(opt => opt
      .setName('details')
      .setDescription('Optional: which moment, or extra details (who, poses, mood). Leave empty for the best moment.')
      .setMaxLength(1500)),

  async execute(interaction, client) {
    if (inProgress.has(interaction.guildId)) {
      return interaction.reply({ embeds: [errorEmbed('Already painting one. Give it a minute.')], ephemeral: true });
    }
    inProgress.add(interaction.guildId);
    try {
      await paint(interaction, client);
    } finally {
      inProgress.delete(interaction.guildId);
    }
  },
};

async function paint(interaction, client) {
  const details = interaction.options.getString('details')?.trim() || null;
  const inSummaryChannel = interaction.channelId === process.env.SUMMARY_CHANNEL_ID;
  await interaction.deferReply({ ephemeral: !inSummaryChannel });

  const [memory, recap, refs] = await Promise.all([
    loadMemory(client),
    latestRecap(client).catch(() => ''),
    loadReferences(),
  ]);
  if (!recap.trim() && !memory.campaign.trim() && !details) {
    return interaction.editReply({ embeds: [errorEmbed('There\'s no session recap or campaign memory to paint from yet. Record a session first, or describe a scene in `details`.')] });
  }

  await interaction.editReply({ content: '🎨 Choosing the moment...' });
  let caption;
  let prompt;
  try {
    ({ caption, prompt } = await writeArtworkPrompt(memory, recap, details, refs));
  } catch (err) {
    console.error('[artwork] prompt failed:', err);
    return interaction.editReply({ content: '', embeds: [errorEmbed(`Couldn't plan the image: ${err.message}`)] });
  }
  console.log(`[artwork] ${caption}\n${prompt}`);

  await interaction.editReply({ content: `🎨 Painting: *${caption}*\nThis takes a minute or two.` });
  let image;
  try {
    image = await generateImage(prompt, refs);
  } catch (err) {
    console.error('[artwork] image failed:', err);
    const reason = err.code === 'moderation_blocked'
      ? 'OpenAI\'s safety filter blocked this scene. Try again, or use `details` to pick a less graphic moment.'
      : `Couldn't paint it: ${err.message}`;
    return interaction.editReply({ content: '', embeds: [errorEmbed(reason)] });
  }

  const file = new AttachmentBuilder(image, { name: 'artwork.png' });
  const embed = new EmbedBuilder()
    .setColor(0x8e44ad)
    .setTitle(`🎨 ${caption}`.slice(0, 256))
    .setImage('attachment://artwork.png')
    .setFooter({ text: `Requested by ${interaction.member?.displayName ?? interaction.user.username}` });

  // Same as /summary: reply in place in the summary channel, otherwise post there and link to it.
  if (inSummaryChannel) {
    return interaction.editReply({ content: '', embeds: [embed], files: [file] });
  }
  const channel = await client.channels.fetch(process.env.SUMMARY_CHANNEL_ID);
  const posted = await channel.send({ embeds: [embed], files: [file] });
  return interaction.editReply({ content: `🎨 Posted to the summary channel: ${posted.url}` });
}
