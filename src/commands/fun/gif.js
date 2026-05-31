const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const fetch = require('node-fetch');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('gif')
    .setDescription('Search for a random GIF')
    .addStringOption(opt =>
      opt.setName('search')
        .setDescription('What to search for')
        .setRequired(true)),

  async execute(interaction) {
    const search = interaction.options.getString('search');
    const key = process.env.KLIPY_API_KEY;

    if (!key) {
      return interaction.reply({
        embeds: [new EmbedBuilder().setColor(0xe74c3c).setDescription('KLIPY_API_KEY is not configured.')],
        ephemeral: true,
      });
    }

    await interaction.deferReply();

    const url = `https://api.klipy.com/api/v1/${key}/gifs/search?q=${encodeURIComponent(search)}&per_page=20`;
    const res = await fetch(url);
    const json = await res.json();

    console.log('[gif] raw response:', JSON.stringify(json, null, 2).slice(0, 1000));

    const results = json.data?.data;
    if (!results?.length) {
      return interaction.editReply({
        embeds: [new EmbedBuilder().setColor(0xe74c3c).setDescription(`No GIFs found for **${search}**.`)],
      });
    }

    const pick = results[Math.floor(Math.random() * results.length)];
    console.log('[gif] picked item keys:', Object.keys(pick));
    console.log('[gif] files:', JSON.stringify(pick.files));
    const gifUrl = pick.files?.gif;
    console.log('[gif] gifUrl:', gifUrl);

    const embed = new EmbedBuilder()
      .setColor(0x9b59b6)
      .setTitle(`GIF: ${search}`)
      .setImage(gifUrl)
      .setFooter({ text: 'Powered by Klipy' });

    await interaction.editReply({ embeds: [embed] });
  },
};
