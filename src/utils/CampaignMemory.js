const { AttachmentBuilder, EmbedBuilder } = require('discord.js');
const fetch = require('node-fetch');

// The memory lives in the summary channel as attachments on one pinned bot
// message, so it survives restarts and redeploys without any database.
//   world.md          - DM-written lore, stored verbatim, never rewritten by Claude
//   campaign.md       - Claude-maintained record of what has happened so far
//   campaign.prev.md  - the campaign.md before the last change, for /campaign undo
//   music.json        - YouTube playlist URL per /set-music theme
const FILES = {
  world: 'world.md',
  campaign: 'campaign.md',
  previous: 'campaign.prev.md',
  music: 'music.json',
};
const HEADER = '📚 **Campaign memory.** Noxis reads this before every summary. Download the files to read them, but don\'t delete or unpin this message.';
const MAX_KEYTERMS = 60; // Deepgram caps key terms at 500 tokens per request

let cached = null; // { message, world, campaign, previous, music }

async function getSummaryChannel(client) {
  const id = process.env.SUMMARY_CHANNEL_ID;
  if (!id) throw new Error('SUMMARY_CHANNEL_ID is not configured.');
  return client.channels.fetch(id);
}

async function readAttachment(message, name) {
  const attachment = message?.attachments.find(a => a.name === name);
  if (!attachment) return '';
  const res = await fetch(attachment.url);
  if (!res.ok) throw new Error(`Couldn't download ${name} (HTTP ${res.status}).`);
  return res.text();
}

async function loadMemory(client) {
  if (cached) return cached;
  const channel = await getSummaryChannel(client);
  const names = Object.values(FILES);
  const isMemory = m => m.author.id === client.user.id && m.attachments.some(a => names.includes(a.name));
  const { items } = await channel.messages.fetchPins();
  // Fall back to recent history (newest first) in case pinning failed
  const message = items.map(i => i.message).find(isMemory)
    ?? (await channel.messages.fetch({ limit: 100 })).find(isMemory)
    ?? null;
  const music = await readAttachment(message, FILES.music);
  cached = {
    message,
    world: await readAttachment(message, FILES.world),
    campaign: await readAttachment(message, FILES.campaign),
    previous: await readAttachment(message, FILES.previous),
    music: music.trim() ? JSON.parse(music) : {},
  };
  return cached;
}

// Saves only the fields in `changes`; the rest keep their current values.
// Whenever campaign.md changes, the old version becomes campaign.prev.md.
async function saveMemory(client, changes) {
  const current = await loadMemory(client);
  const next = { ...current, ...changes };
  if ('campaign' in changes && changes.campaign !== current.campaign && !('previous' in changes)) {
    next.previous = current.campaign;
  }
  const contents = {
    world: next.world,
    campaign: next.campaign,
    previous: next.previous,
    music: Object.keys(next.music).length ? JSON.stringify(next.music, null, 2) : '',
  };
  const files = Object.entries(contents)
    .filter(([, text]) => text.trim())
    .map(([key, text]) => new AttachmentBuilder(Buffer.from(text, 'utf8'), { name: FILES[key] }));

  let message = null;
  if (current.message) {
    try {
      message = await current.message.edit({ content: HEADER, files, attachments: [] });
    } catch (err) {
      console.warn('[CampaignMemory] could not edit memory message, posting a new one:', err.message);
    }
  }
  if (!message) {
    const channel = await getSummaryChannel(client);
    message = await channel.send({ content: HEADER, files });
  }
  cached = { message, world: next.world, campaign: next.campaign, previous: next.previous, music: next.music };

  // Pinning keeps the memory findable long-term, but the save itself already succeeded.
  let warning = null;
  if (!message.pinned) {
    try {
      await message.pin();
    } catch (err) {
      console.warn('[CampaignMemory] could not pin memory message:', err.message);
      warning = 'Saved, but Noxis couldn\'t pin the memory message. Give it the **Pin Messages** permission in the summary channel.';
    }
  }
  return { ...cached, warning };
}

function section(markdown, heading) {
  const match = markdown.match(new RegExp(`^## ${heading}\\s*\\n([\\s\\S]*?)(?=^## |(?![\\s\\S]))`, 'm'));
  return match ? match[1] : '';
}

// Words Deepgram should listen out for:
//  - "## Slang" in world.md (DM-written, e.g. "- Howzit: hello"); the term is the part before ":"
//  - "## Glossary" in campaign.md (Claude-maintained, comma-separated proper nouns)
// Slang comes first so it survives the cap.
function keyterms(memory) {
  const slang = section(memory.world, 'Slang').split('\n')
    .filter(line => /^\s*[-*]\s/.test(line)) // bullet lines only; prose explains, bullets list terms
    .map(line => line.replace(/^[-*\s]+/, '').split(':')[0])
    .flatMap(t => t.split(','));
  const names = section(memory.campaign, 'Glossary').split(/[,\n]/);
  return [...new Set([...slang, ...names].map(t => t.replace(/[*"]/g, '').replace(/^[-\s]+/, '').trim()).filter(Boolean))]
    .filter(t => !/[_\d]/.test(t)) // Discord usernames like hail_satin / obl3, never spoken in-game
    .slice(0, MAX_KEYTERMS);
}

// Text of the newest "📜 Session recap" posted by /record stop, or '' if none is
// in recent history. Long recaps span several messages; only the first has a title.
async function latestRecap(client) {
  const channel = await getSummaryChannel(client);
  const messages = [...(await channel.messages.fetch({ limit: 100 })).values()]
    .filter(m => m.author.id === client.user.id && m.embeds.length)
    .reverse(); // oldest first
  const start = messages.findLastIndex(m => m.embeds[0].title?.startsWith('📜 Session recap'));
  if (start === -1) return '';
  const parts = [messages[start].embeds[0].description ?? ''];
  for (const m of messages.slice(start + 1)) {
    if (m.embeds[0].title) break;
    parts.push(m.embeds[0].description ?? '');
  }
  return parts.join('\n');
}

// Posts embeds to the summary channel and returns the first message's URL.
async function postToSummaryChannel(client, embeds) {
  const channel = await getSummaryChannel(client);
  let first = null;
  for (const embed of embeds) {
    const msg = await channel.send({ embeds: [embed] });
    first ??= msg;
  }
  return first.url;
}

// Splits on line breaks so Markdown sections stay intact across embeds.
function chunk(text, size = 4096) {
  const parts = [];
  let current = '';
  for (const line of text.split('\n')) {
    if (current.length + line.length + 1 > size && current) {
      parts.push(current);
      current = '';
    }
    current += (current ? '\n' : '') + line.slice(0, size);
  }
  if (current) parts.push(current);
  return parts;
}

function summaryEmbeds(title, text, footer) {
  const embeds = chunk(text || '*(empty)*').map(part =>
    new EmbedBuilder().setColor(0x8e44ad).setDescription(part));
  embeds[0].setTitle(title);
  if (footer) embeds[embeds.length - 1].setFooter({ text: footer });
  return embeds;
}

module.exports = { loadMemory, saveMemory, keyterms, latestRecap, postToSummaryChannel, summaryEmbeds };
