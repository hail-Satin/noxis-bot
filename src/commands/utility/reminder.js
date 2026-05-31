const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');

// Parse strings like "30s", "10m", "2h", "1d" -> milliseconds
function parseDuration(str) {
  const match = str.match(/^(\d+)(s|m|h|d)$/i);
  if (!match) return null;
  const n = parseInt(match[1], 10);
  const unit = match[2].toLowerCase();
  const multipliers = { s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000 };
  return n * multipliers[unit];
}

const MAX_MS = 7 * 86_400_000; // 7 days

module.exports = {
  data: new SlashCommandBuilder()
    .setName('reminder')
    .setDescription('Set a reminder')
    .addStringOption(opt =>
      opt.setName('duration')
        .setDescription('How long until the reminder (e.g. 30m, 2h, 1d)')
        .setRequired(true))
    .addStringOption(opt =>
      opt.setName('message')
        .setDescription('What to remind you about')
        .setRequired(true)),

  async execute(interaction) {
    const durationStr = interaction.options.getString('duration');
    const message = interaction.options.getString('message');
    const ms = parseDuration(durationStr);

    if (!ms) {
      return interaction.reply({
        embeds: [new EmbedBuilder().setColor(0xe74c3c).setDescription('Invalid duration. Use formats like `30s`, `10m`, `2h`, `1d`.')],
        ephemeral: true,
      });
    }

    if (ms > MAX_MS) {
      return interaction.reply({
        embeds: [new EmbedBuilder().setColor(0xe74c3c).setDescription('Maximum reminder duration is 7 days.')],
        ephemeral: true,
      });
    }

    const fireAt = new Date(Date.now() + ms);
    const timestamp = Math.floor(fireAt.getTime() / 1000);

    await interaction.reply({
      embeds: [
        new EmbedBuilder()
          .setColor(0x2ecc71)
          .setTitle('Reminder Set')
          .setDescription(`I'll remind you at <t:${timestamp}:T> (<t:${timestamp}:R>).\n\n**Message:** ${message}`),
      ],
    });

    setTimeout(async () => {
      try {
        await interaction.followUp({
          content: `<@${interaction.user.id}> Reminder: **${message}**`,
          embeds: [
            new EmbedBuilder()
              .setColor(0xf39c12)
              .setTitle('Reminder')
              .setDescription(message),
          ],
        });
      } catch {
        // Interaction token expired (>15 min) — DM instead
        try {
          const user = await interaction.client.users.fetch(interaction.user.id);
          await user.send(`Reminder: **${message}**`);
        } catch { /* DMs disabled, nothing we can do */ }
      }
    }, ms);
  },
};
