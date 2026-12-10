const { SlashCommandBuilder, EmbedBuilder, AttachmentBuilder } = require('discord.js');
const { joinVoiceChannel, getVoiceConnection } = require('@discordjs/voice');
const { getRecorder, createRecorder, deleteRecorder } = require('../../utils/SessionRecorder');
const { loadMemory, saveMemory, keyterms, postToSummaryChannel, summaryEmbeds } = require('../../utils/CampaignMemory');
const { summariseSession, updateCampaignMemory } = require('../../utils/summarise');

const errorEmbed = msg => new EmbedBuilder().setColor(0xe74c3c).setDescription(msg);

module.exports = {
  data: new SlashCommandBuilder()
    .setName('record')
    .setDescription('Transcribe the voice channel for session summaries')
    .addSubcommand(sub =>
      sub.setName('start').setDescription('Start transcribing everyone in your voice channel'))
    .addSubcommand(sub =>
      sub.setName('stop')
        .setDescription('Stop recording, post a final recap and save the session to campaign memory')
        .addBooleanOption(opt =>
          opt.setName('discard').setDescription('Throw the session away instead of saving it (e.g. a test run)'))),

  async execute(interaction, client) {
    const sub = interaction.options.getSubcommand();
    if (sub === 'start') return start(interaction, client);
    return stop(interaction, client);
  },
};

async function start(interaction, client) {
  if (!process.env.DEEPGRAM_API_KEY) {
    return interaction.reply({ embeds: [errorEmbed('DEEPGRAM_API_KEY is not configured.')], ephemeral: true });
  }
  const voiceChannel = interaction.member.voice.channel;
  if (!voiceChannel) {
    return interaction.reply({ embeds: [errorEmbed('Join a voice channel first.')], ephemeral: true });
  }
  if (getRecorder(interaction.guildId)) {
    return interaction.reply({ embeds: [errorEmbed('Already recording. Use `/record stop` first.')], ephemeral: true });
  }
  await interaction.deferReply();

  // Campaign names help Deepgram spell them; recording still works without them.
  let terms = [];
  try {
    terms = keyterms(await loadMemory(client));
  } catch (err) {
    console.warn('[record] could not load campaign memory:', err.message);
  }

  // Reuse the music connection if there is one; either way the bot must not be deafened.
  const existing = getVoiceConnection(interaction.guildId);
  const connection = joinVoiceChannel({
    channelId: existing?.joinConfig.channelId ?? voiceChannel.id,
    guildId: interaction.guildId,
    adapterCreator: interaction.guild.voiceAdapterCreator,
    selfDeaf: false,
  });
  createRecorder(interaction.guildId, connection, interaction.guild, terms);

  const embed = new EmbedBuilder()
    .setColor(0xe67e22)
    .setTitle('🎙️ Recording started')
    .setDescription('Everyone in the voice channel is now being transcribed. Use `/summary` at any time for a recap, and `/record stop` to end and save the session.');
  if (terms.length) embed.setFooter({ text: `Listening for ${terms.length} campaign names` });
  return interaction.editReply({ embeds: [embed] });
}

async function stop(interaction, client) {
  const recorder = getRecorder(interaction.guildId);
  if (!recorder) {
    return interaction.reply({ embeds: [errorEmbed('Not recording.')], ephemeral: true });
  }
  const discard = interaction.options.getBoolean('discard') ?? false;
  const elapsed = recorder.elapsedLabel();
  deleteRecorder(interaction.guildId);
  await interaction.deferReply();
  await recorder.flush();

  if (discard || recorder.lines.length === 0) {
    const reason = discard ? 'Transcript discarded.' : 'Nothing was transcribed, so there was nothing to save.';
    return interaction.editReply({
      embeds: [new EmbedBuilder().setColor(0x1db954).setDescription(`Recording stopped after **${elapsed}**. ${reason}`)],
    });
  }

  const transcript = recorder.transcriptText();
  const problems = [];
  let memory;
  let memoryLoaded = true;
  try {
    memory = await loadMemory(client);
  } catch (err) {
    memoryLoaded = false;
    problems.push(`Loading memory failed: ${err.message}`);
    memory = { world: '', campaign: '' };
  }
  const [recap, updated] = await Promise.allSettled([
    summariseSession(transcript, memory),
    updateCampaignMemory(memory, 'transcript', transcript),
  ]);

  const notes = []; // non-fatal: the session was saved
  let recapUrl = null;
  if (recap.status === 'fulfilled') {
    try {
      recapUrl = await postToSummaryChannel(client, summaryEmbeds(
        `📜 Session recap: ${new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}`,
        recap.value,
        `${elapsed} · ${recorder.lines.length} lines transcribed`,
      ));
    } catch (err) {
      problems.push(`Posting the recap failed: ${err.message}`);
    }
  } else {
    problems.push(`Recap failed: ${recap.reason.message}`);
  }
  if (!memoryLoaded) {
    // Saving now would overwrite the real memory with this session alone.
  } else if (updated.status === 'fulfilled') {
    try {
      const { warning } = await saveMemory(client, { campaign: updated.value });
      if (warning) notes.push(warning);
    } catch (err) {
      problems.push(`Saving memory failed: ${err.message}`);
    }
  } else {
    problems.push(`Memory update failed: ${updated.reason.message}`);
  }

  if (problems.length) {
    // Hand over the raw transcript so the session isn't lost; it can be fed back with /campaign history.
    return interaction.editReply({
      embeds: [errorEmbed(`Recording stopped after **${elapsed}**, but:\n- ${problems.join('\n- ')}\n\nThe transcript is attached. You can re-upload it with \`/campaign history\`.`)],
      files: [new AttachmentBuilder(Buffer.from(transcript, 'utf8'), { name: 'session-transcript.txt' })],
    });
  }
  return interaction.editReply({
    embeds: [new EmbedBuilder()
      .setColor(0x1db954)
      .setDescription(`Recording stopped after **${elapsed}**. Session saved to campaign memory and the [recap is posted](${recapUrl}).${notes.map(n => `\n\n⚠️ ${n}`).join('')}`)],
  });
}
