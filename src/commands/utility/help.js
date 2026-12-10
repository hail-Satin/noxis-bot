const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');

const SECTIONS = [
  ['🎵 Music', [
    '`/play <song or link>`: play a song, YouTube video or playlist',
    '`/set-music <theme>`: switch straight to the Adventure, Tavern/Background or Combat playlist',
    '`/skip` · `/pause` · `/resume` · `/stop`: control playback',
    '`/queue` · `/nowplaying` · `/shuffle` · `/loop`: see and arrange the queue',
    '`/music-playlist list`: see which playlist each theme plays',
  ]],
  ['📜 Campaign', [
    '`/campaign ask <question>`: ask about anything that has happened so far',
    '`/campaign recap`: a "previously on..." to start the session',
    '`/campaign show`: download the world lore and campaign memory',
    '`/artwork [details]`: paint the best moment of the last session, or the scene you describe',
    'Add `private: True` to `ask` or `recap` to keep the answer to yourself.',
  ]],
  ['🎙️ Session recording', [
    '`/record start`: transcribe everyone in the voice channel',
    '`/summary`: a recap of the session so far (recording continues)',
    '`/record stop`: end the session, post the recap and save it to the campaign memory',
  ]],
  ['🎲 Fun & utility', [
    '`/gif <search>`: post a GIF',
    '`/poll <question> <options>`: start a vote',
    '`/reminder <time> <message>`: get pinged later, e.g. `30m` or `2h`',
  ]],
  ['🛡️ DM tools (campaign editors only)', [
    '`/campaign lore`: add world lore, stored word for word',
    '`/campaign history`: tell Noxis about sessions that weren\'t recorded',
    '`/campaign edit`: correct the memory, e.g. "Varek is dead, not missing"',
    '`/campaign undo`: undo the last change to the memory',
    '`/music-playlist set <theme> <url>`: choose the YouTube playlist for a theme',
  ]],
];

module.exports = {
  data: new SlashCommandBuilder()
    .setName('help')
    .setDescription('See what Noxis can do'),

  async execute(interaction) {
    const embed = new EmbedBuilder()
      .setColor(0x8e44ad)
      .setTitle('Noxis commands')
      .setDescription('Music, session recaps and a memory of your campaign. Type `/` and pick a command to see its options.')
      .addFields(SECTIONS.map(([name, lines]) => ({ name, value: lines.join('\n') })));
    return interaction.reply({ embeds: [embed], ephemeral: true });
  },
};
