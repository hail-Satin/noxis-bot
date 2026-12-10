require('dotenv').config();
const { REST, Routes } = require('discord.js');
const fs = require('fs');
const path = require('path');

const commands = [];
const commandsPath = path.join(__dirname, 'commands');
const commandFolders = fs.readdirSync(commandsPath);

for (const folder of commandFolders) {
  const folderPath = path.join(commandsPath, folder);
  const commandFiles = fs.readdirSync(folderPath).filter(f => f.endsWith('.js'));
  for (const file of commandFiles) {
    const command = require(path.join(folderPath, file));
    if (command.data) commands.push(command.data.toJSON());
  }
}

const rest = new REST().setToken(process.env.DISCORD_TOKEN);

(async () => {
  try {
    // GUILD_ID may be a comma-separated list, e.g. a dev server and the D&D server
    const guildIds = process.env.GUILD_ID.split(',').map(id => id.trim()).filter(Boolean);
    for (const guildId of guildIds) {
      console.log(`Registering ${commands.length} slash commands to guild ${guildId}...`);
      await rest.put(
        Routes.applicationGuildCommands(process.env.CLIENT_ID, guildId),
        { body: commands },
      );
    }
    console.log(`Done! Commands registered to ${guildIds.length} guild(s) (instant).`);
  } catch (err) {
    console.error(err);
  }
})();
