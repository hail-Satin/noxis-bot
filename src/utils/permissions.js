const { PermissionFlagsBits } = require('discord.js');

// Who may change the campaign memory and music playlists. CAMPAIGN_EDITORS is a
// comma-separated list of Discord usernames or user IDs; when it's empty, anyone
// with the Manage Server permission can.
function canEditCampaign(interaction) {
  const editors = (process.env.CAMPAIGN_EDITORS ?? '')
    .split(',')
    .map(e => e.trim().toLowerCase())
    .filter(Boolean);
  if (!editors.length) return interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild) ?? false;
  return editors.includes(interaction.user.id) || editors.includes(interaction.user.username.toLowerCase());
}

const NOT_EDITOR = 'Only the DM and campaign editors can change this.';

module.exports = { canEditCampaign, NOT_EDITOR };
