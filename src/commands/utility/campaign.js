const { SlashCommandBuilder, EmbedBuilder, AttachmentBuilder } = require('discord.js');
const fetch = require('node-fetch');
const { loadMemory, saveMemory, keyterms, latestRecap, summaryEmbeds } = require('../../utils/CampaignMemory');
const { updateCampaignMemory, askCampaign, writeRecap } = require('../../utils/summarise');
const { canEditCampaign, NOT_EDITOR } = require('../../utils/permissions');

const MAX_FILE_BYTES = 500_000;
const EDITOR_SUBCOMMANDS = ['lore', 'history', 'edit', 'undo'];
const errorEmbed = msg => new EmbedBuilder().setColor(0xe74c3c).setDescription(msg);
const okEmbed = msg => new EmbedBuilder().setColor(0x1db954).setDescription(msg);

// Slash-command text can't contain line breaks, so longer material comes in as a .md/.txt file.
const addInputs = sub => sub
  .addStringOption(opt => opt.setName('text').setDescription('Short text to add').setMaxLength(6000))
  .addAttachmentOption(opt => opt.setName('file').setDescription('A .md or .txt file, for anything longer'));

const addPrivate = sub => sub
  .addBooleanOption(opt => opt.setName('private').setDescription('Only show the answer to you'));

async function downloadText(file) {
  if (!/\.(md|txt)$/i.test(file.name)) throw new Error('The file must be a .md or .txt file.');
  if (file.size > MAX_FILE_BYTES) throw new Error('That file is too large (500 KB max).');
  const res = await fetch(file.url);
  if (!res.ok) throw new Error(`Couldn't download the file (HTTP ${res.status}).`);
  return (await res.text()).replace(/^﻿/, '');
}

async function readInput(interaction) {
  const parts = [];
  const text = interaction.options.getString('text');
  if (text) parts.push(text);
  const file = interaction.options.getAttachment('file');
  if (file) parts.push(await downloadText(file));
  return parts.join('\n\n').trim();
}

const savedNote = warning => (warning ? `\n\n⚠️ ${warning}` : '');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('campaign')
    .setDescription('Ask about the campaign, or manage the memory Noxis uses for summaries')
    .addSubcommand(sub => addPrivate(sub
      .setName('ask')
      .setDescription('Ask a question about the campaign so far')
      .addStringOption(opt => opt.setName('question').setDescription('e.g. What did we promise the blacksmith?').setRequired(true).setMaxLength(1000))))
    .addSubcommand(sub => addPrivate(sub
      .setName('recap')
      .setDescription('A "previously on..." to read aloud at the start of a session')))
    .addSubcommand(sub => addInputs(sub
      .setName('lore')
      .setDescription('Add world lore (setting, factions, gods, house rules). Stored word for word.'))
      .addBooleanOption(opt => opt.setName('replace').setDescription('Replace all existing lore instead of adding to it')))
    .addSubcommand(sub => addInputs(sub
      .setName('history')
      .setDescription('Tell Noxis what happened in earlier sessions. Claude merges it into the memory.')))
    .addSubcommand(sub => sub
      .setName('edit')
      .setDescription('Correct the campaign memory, by instruction or by uploading an edited campaign.md')
      .addStringOption(opt => opt.setName('instruction').setDescription('e.g. Varek is dead, not missing').setMaxLength(2000))
      .addAttachmentOption(opt => opt.setName('file').setDescription('An edited campaign.md (from /campaign show) to replace the memory with')))
    .addSubcommand(sub => sub
      .setName('undo')
      .setDescription('Restore the campaign memory from before its last change'))
    .addSubcommand(sub => sub
      .setName('show')
      .setDescription('Show the current world lore and campaign memory')),

  async execute(interaction, client) {
    const sub = interaction.options.getSubcommand();

    if (EDITOR_SUBCOMMANDS.includes(sub) && !canEditCampaign(interaction)) {
      return interaction.reply({ embeds: [errorEmbed(NOT_EDITOR)], ephemeral: true });
    }

    if (sub === 'show') return show(interaction, client);
    if (sub === 'ask' || sub === 'recap') return answer(interaction, client, sub);
    if (sub === 'undo') return undo(interaction, client);
    if (sub === 'edit') return edit(interaction, client);

    let input;
    try {
      input = await readInput(interaction);
    } catch (err) {
      return interaction.reply({ embeds: [errorEmbed(err.message)], ephemeral: true });
    }
    if (!input) {
      return interaction.reply({ embeds: [errorEmbed('Provide `text`, a `file`, or both.')], ephemeral: true });
    }
    await interaction.deferReply();
    const memory = await loadMemory(client);

    if (sub === 'lore') {
      const replace = interaction.options.getBoolean('replace') ?? false;
      const world = replace || !memory.world.trim() ? input : `${memory.world.trimEnd()}\n\n${input}`;
      const { warning } = await saveMemory(client, { world });
      return interaction.editReply({
        embeds: [okEmbed(`World lore ${replace ? 'replaced' : 'updated'} (${world.length.toLocaleString()} characters). New names reach the Deepgram name list the next time the campaign memory updates.${savedNote(warning)}`)],
      });
    }

    // history
    let campaign;
    try {
      campaign = await updateCampaignMemory(memory, 'notes', input);
    } catch (err) {
      console.error('[campaign history] failed:', err);
      return interaction.editReply({ embeds: [errorEmbed(`Couldn't update the memory: ${err.message}`)] });
    }
    const { warning } = await saveMemory(client, { campaign });
    return interaction.editReply({
      embeds: [okEmbed(`Campaign memory updated (${campaign.length.toLocaleString()} characters, ${keyterms({ world: '', campaign }).length} names in the glossary). Use \`/campaign show\` to review it.${savedNote(warning)}`)],
    });
  },
};

async function show(interaction, client) {
  await interaction.deferReply({ ephemeral: true });
  const memory = await loadMemory(client);
  const files = [['world.md', memory.world], ['campaign.md', memory.campaign]]
    .filter(([, t]) => t.trim())
    .map(([name, t]) => new AttachmentBuilder(Buffer.from(t, 'utf8'), { name }));
  if (!files.length) {
    return interaction.editReply({ embeds: [okEmbed('The campaign memory is empty. Add to it with `/campaign lore` or `/campaign history`.')] });
  }
  const terms = keyterms(memory);
  return interaction.editReply({
    embeds: [okEmbed(`**World lore:** ${memory.world.length.toLocaleString()} characters\n**Campaign memory:** ${memory.campaign.length.toLocaleString()} characters\n**Names Deepgram listens for:** ${terms.length ? terms.join(', ') : 'none yet'}`)],
    files,
  });
}

async function answer(interaction, client, sub) {
  const ephemeral = interaction.options.getBoolean('private') ?? false;
  await interaction.deferReply({ ephemeral });
  const memory = await loadMemory(client);
  if (!memory.world.trim() && !memory.campaign.trim()) {
    return interaction.editReply({ embeds: [errorEmbed('The campaign memory is empty. Add to it with `/campaign lore` or `/campaign history`.')] });
  }

  let text;
  let title;
  try {
    if (sub === 'ask') {
      const question = interaction.options.getString('question');
      text = await askCampaign(memory, question);
      title = `❓ ${question}`.slice(0, 256);
    } else {
      text = await writeRecap(memory, await latestRecap(client).catch(() => ''));
      title = '📖 Previously on...';
    }
  } catch (err) {
    console.error(`[campaign ${sub}] failed:`, err);
    return interaction.editReply({ embeds: [errorEmbed(`Couldn't answer that: ${err.message}`)] });
  }

  const [first, ...rest] = summaryEmbeds(title, text);
  await interaction.editReply({ embeds: [first] });
  for (const embed of rest) await interaction.followUp({ embeds: [embed], ephemeral });
}

async function edit(interaction, client) {
  const instruction = interaction.options.getString('instruction');
  const file = interaction.options.getAttachment('file');
  if (!instruction === !file) {
    return interaction.reply({ embeds: [errorEmbed('Give either an `instruction` or a `file`, not both.')], ephemeral: true });
  }

  let uploaded;
  if (file) {
    try {
      uploaded = await downloadText(file);
    } catch (err) {
      return interaction.reply({ embeds: [errorEmbed(err.message)], ephemeral: true });
    }
    const start = uploaded.indexOf('# Campaign memory');
    if (start === -1) {
      return interaction.reply({ embeds: [errorEmbed('That doesn\'t look like a campaign memory: it should start with `# Campaign memory`. Download the current one with `/campaign show`, edit it, and upload it here.')], ephemeral: true });
    }
    uploaded = uploaded.slice(start).trim();
  }

  await interaction.deferReply();
  const memory = await loadMemory(client);
  let campaign = uploaded;
  if (instruction) {
    if (!memory.campaign.trim()) {
      return interaction.editReply({ embeds: [errorEmbed('The campaign memory is empty, so there\'s nothing to correct. Use `/campaign history` to add to it.')] });
    }
    try {
      campaign = await updateCampaignMemory(memory, 'correction', instruction);
    } catch (err) {
      console.error('[campaign edit] failed:', err);
      return interaction.editReply({ embeds: [errorEmbed(`Couldn't update the memory: ${err.message}`)] });
    }
  }

  const { warning } = await saveMemory(client, { campaign });
  return interaction.editReply({
    embeds: [okEmbed(`Campaign memory ${file ? 'replaced with your file' : 'corrected'}. Use \`/campaign show\` to review it, or \`/campaign undo\` to go back.${savedNote(warning)}`)],
  });
}

async function undo(interaction, client) {
  await interaction.deferReply();
  const memory = await loadMemory(client);
  if (!memory.previous.trim()) {
    return interaction.editReply({ embeds: [errorEmbed('There\'s no earlier version to go back to.')] });
  }
  // Saving swaps the two versions, so running undo again redoes the change.
  const { warning } = await saveMemory(client, { campaign: memory.previous });
  return interaction.editReply({
    embeds: [okEmbed(`Restored the campaign memory from before its last change. Run \`/campaign undo\` again to switch back.${savedNote(warning)}`)],
  });
}
