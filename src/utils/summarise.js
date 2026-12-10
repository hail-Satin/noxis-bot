const Anthropic = require('@anthropic-ai/sdk');

const client = new Anthropic();

const SUMMARY_PROMPT = `You summarise tabletop Dungeons & Dragons sessions for the players.

You will receive a timestamped transcript produced by automatic speech-to-text. Each line is one utterance from a named Discord user; one of them is usually the Dungeon Master. Expect transcription errors, especially for fantasy names and places: infer the intended word from context and use a consistent spelling throughout.

You may also receive the campaign's world lore (written by the DM) and a campaign memory of earlier sessions. Use them as background: to recognise characters and places, to spell names correctly, and to note when something connects to an earlier thread. The recap itself covers only what happens in the transcript.

Write a recap the group can read at the start of the next session:
- Focus on in-game events: story beats, key decisions, NPCs met, locations visited, combat outcomes, loot and items gained or lost, and open plot threads or unanswered questions.
- Leave out out-of-character table talk (rules lookups, snacks, scheduling, jokes unrelated to the game) unless it changed what happened in the game.
- Refer to player characters by their in-game names where the context makes them clear.
- Use short Markdown sections with bold headings (for example **Story so far**, **Notable NPCs**, **Loot**, **Open threads**), omitting any section with nothing to say.
- Keep the whole recap under 3500 characters.`;

const MEMORY_PROMPT = `You maintain the long-term memory for an ongoing Dungeons & Dragons campaign. The group reads it, and it is given to you as background whenever a session is summarised, so accuracy and consistent naming matter more than prose.

You will receive the DM's world lore (read-only: never contradict it or copy it into the memory), the current campaign memory (possibly empty), and new material: a speech-to-text transcript of a session, notes from the DM about sessions that were not recorded, or a correction from the DM. Apply a correction exactly as given and change nothing else; it is not a new session.

Return the complete updated campaign memory. Rewrite it rather than appending to it: update facts that changed, close resolved threads, merge duplicates, and keep it concise, aiming for under 15000 characters however long the campaign runs. Transcripts contain speech-to-text errors; prefer spellings from the lore and the existing memory. Leave out out-of-character table talk.

Use exactly this structure, omitting nothing (write "None yet." under an empty section):

# Campaign memory
## Party
One bullet per player character: name, player's Discord name if known, race/class, notable traits and goals.
## NPCs
One bullet each: name, who they are, attitude towards the party, last known whereabouts.
## Places
## Items & loot
## Open threads
Unresolved hooks, promises, debts, mysteries.
## Session log
One numbered entry per session, 2-4 sentences each, oldest first. A transcript is a new session; add it as the next number. DM notes may describe several past sessions; number them in order.
## Glossary
A comma-separated list of every in-world proper noun in the lore and the memory (characters, places, factions, deities, items), spelled correctly. Do not include players' Discord usernames.

Respond with only the document, starting with "# Campaign memory".`;

const ASK_PROMPT = `You answer questions about an ongoing Dungeons & Dragons campaign for its players, in a Discord channel.

You will receive the DM's world lore and the campaign memory (a running record of past sessions). Answer only from them. If they don't contain the answer, say so plainly and don't invent one; you may mention what related information they do contain.

Keep answers short and direct: a sentence or two for simple questions, a few bullets at most for broad ones. Use the in-game names. Plain Markdown, no headings. Stay under 1500 characters.`;

const RECAP_PROMPT = `You write the "previously on..." for an ongoing Dungeons & Dragons campaign. The Dungeon Master reads it aloud to the players at the start of the next session.

You will receive the DM's world lore, the campaign memory (a running record of past sessions), and possibly the detailed recap of the most recent session.

Write in the voice of a narrator: second person plural or third person, past tense, vivid but brief. Cover the most recent session in the most detail, touch on any earlier events or open threads it builds on, and end on where the party stands now and what lies ahead. Use in-game names and never mention players, dice or rules.

Aim for 150-300 words, in two to four short paragraphs, with no headings or bullet points. Respond with only the recap.`;

const ARTWORK_PROMPT = `You art-direct a single illustration of an ongoing Dungeons & Dragons campaign, for the players to keep as a memento of their latest session. Your text goes to an image model, together with the same character reference image(s) you are shown.

You will receive the character reference image(s), the DM's world lore, the campaign memory, usually the recap of the latest session, and possibly direction from the players.

Choose the scene:
- With no direction, pick the single most exciting or meaningful moment of the latest session: a turning point, a triumph, a disaster or an emotional beat, not a quiet transition.
- With direction, follow it. It may name the scene, add details (poses, setting, mood, who is present), or both; fill in the rest from the session.

Using the reference images: each portrait is labelled with a name. A portrait marked "DM" is the Dungeon Master, not a character; leave them out unless the direction asks for them. A dagger (†) means the character has died; leave them out unless the scene is from before their death or the direction asks for them. Only include characters who were actually present at that moment.

Write the image prompt:
- Name each character who appears, say they must match their portrait in the reference image, and restate their key visual features (build, hair, face, clothing, colours, signature items) so they stay recognisable.
- Describe the setting, action, composition, camera angle, lighting and mood concretely. One clear focal moment; landscape framing.
- Image models garble anatomy when bodies crowd or overlap, so keep the scene readable: the characters plus at most two or three other figures in the foreground, any crowd reduced to distant, out-of-focus silhouettes. Give each character their own space with clear gaps between them, and avoid limbs crossing over other people.
- Spell out every foreground figure's full pose: what each hand is doing (e.g. "right hand grips the dagger's hilt, left hand rests flat on the table"), where the legs are, and whether they sit, stand or move. Don't leave a hand or limb unaccounted for.
- Style: richly painted dark-fantasy illustration, warm candle-and-firelight tones like the reference image.
- Show danger and drama without gore or graphic injury, so the image model doesn't refuse it.
- No text, captions, name labels, card borders or frames in the image.

Respond in exactly this format and nothing else:
CAPTION: <one evocative line naming the moment, under 120 characters>
PROMPT:
<the image prompt, 150-350 words>`;

function contextBlocks(memory) {
  const blocks = [];
  if (memory?.world?.trim()) blocks.push(`<world_lore>\n${memory.world}\n</world_lore>`);
  if (memory?.campaign?.trim()) blocks.push(`<campaign_memory>\n${memory.campaign}\n</campaign_memory>`);
  return blocks;
}

async function ask(system, content) {
  const stream = client.messages.stream({
    model: 'claude-opus-5',
    max_tokens: 16000,
    thinking: { type: 'adaptive' },
    system,
    messages: [{ role: 'user', content }],
  });
  const message = await stream.finalMessage();

  if (message.stop_reason === 'refusal') {
    throw new Error(`Claude declined the request (${message.stop_details?.category ?? 'no category'}).`);
  }
  if (message.stop_reason === 'max_tokens') {
    throw new Error('Claude ran out of output space. The response was cut off.');
  }
  return message.content
    .filter(block => block.type === 'text')
    .map(block => block.text)
    .join('\n')
    .trim();
}

async function summariseSession(transcript, memory) {
  const content = [...contextBlocks(memory), `<transcript>\n${transcript}\n</transcript>`].join('\n\n');
  return ask(SUMMARY_PROMPT, content);
}

const MATERIAL_TAGS = { transcript: 'session_transcript', notes: 'dm_notes', correction: 'dm_correction' };

// kind: 'transcript' (a recorded session), 'notes' (DM notes on earlier sessions)
// or 'correction' (a DM fix to apply to the memory as it stands)
async function updateCampaignMemory(memory, kind, material) {
  const tag = MATERIAL_TAGS[kind];
  const content = [
    `<world_lore>\n${memory.world || '(none)'}\n</world_lore>`,
    `<campaign_memory>\n${memory.campaign || '(empty: this is the first update)'}\n</campaign_memory>`,
    `<${tag}>\n${material}\n</${tag}>`,
  ].join('\n\n');
  const text = await ask(MEMORY_PROMPT, content);
  const start = text.indexOf('# Campaign memory');
  if (start === -1) throw new Error('Claude returned the memory in an unexpected format. Nothing was saved.');
  return text.slice(start);
}

async function askCampaign(memory, question) {
  const content = [...contextBlocks(memory), `<question>\n${question}\n</question>`].join('\n\n');
  return ask(ASK_PROMPT, content);
}

async function writeRecap(memory, lastRecap) {
  const blocks = contextBlocks(memory);
  if (lastRecap.trim()) blocks.push(`<latest_session_recap>\n${lastRecap}\n</latest_session_recap>`);
  return ask(RECAP_PROMPT, blocks.join('\n\n'));
}

// references: [{ data: Buffer, mediaType }] - the character sheets the image model also gets
async function writeArtworkPrompt(memory, lastRecap, direction, references) {
  const blocks = contextBlocks(memory);
  if (lastRecap.trim()) blocks.push(`<latest_session_recap>\n${lastRecap}\n</latest_session_recap>`);
  if (direction) blocks.push(`<player_direction>\n${direction}\n</player_direction>`);
  const content = [
    ...references.map(r => ({ type: 'image', source: { type: 'base64', media_type: r.mediaType, data: r.data.toString('base64') } })),
    { type: 'text', text: blocks.join('\n\n') },
  ];
  const text = await ask(ARTWORK_PROMPT, content);
  const match = text.match(/CAPTION:\s*(.+)\s*\n\s*PROMPT:\s*([\s\S]+)/);
  if (!match) throw new Error('Claude returned the artwork prompt in an unexpected format.');
  return { caption: match[1].trim(), prompt: match[2].trim() };
}

module.exports = { summariseSession, updateCampaignMemory, askCampaign, writeRecap, writeArtworkPrompt };
