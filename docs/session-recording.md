# Session recording & campaign memory

Noxis can listen to a D&D session in voice chat, post recaps to **#summary**, and remember the campaign from one session to the next.

- **During a session:** it transcribes everyone in the voice channel and can recap the session so far at any time.
- **After a session:** it posts a final recap and updates the campaign memory (party, NPCs, places, loot, open threads, session log).
- **Next session:** every recap is written with that memory in mind, so it knows who "the hooded figure" is and spells names correctly.

> Everyone in the voice channel is transcribed. Make sure the table knows before you start.

---

## Running a session

| When | Command | What happens |
|---|---|---|
| Start of the session | `/record start` | Noxis joins your voice channel and starts transcribing. |
| Any time | `/summary` | Posts a recap of the session so far to #summary. Recording keeps going. |
| End of the session | `/record stop` | Posts the final recap to #summary and saves the session to the campaign memory. |

That's all there is to it during play. Music still works while recording (`/play`, `/stop` etc.), and `/stop` only stops the music; it won't end the recording.

**Testing?** Use `/record stop discard:true` to throw the session away without posting a recap or touching the memory.

---

## Setting up the campaign memory

Do this once before your first recorded session. Run these in any channel.

### 1. World lore: `/campaign lore`

The setting, factions, gods, important NPCs, house rules: anything you want Noxis to know as background. It's stored **exactly as you write it**, and Claude never rewrites it.

- For a sentence or two, use the `text` option.
- For anything longer, write it in a `.md` or `.txt` file and attach it with the `file` option. (Slash commands can't contain line breaks, so files are the way to go for real notes.)
- Running it again **adds** to the existing lore. Use `replace:true` to start over.

### 2. Earlier sessions: `/campaign history`

Describe what happened in sessions that weren't recorded (for us: sessions 1–3). Claude merges this into the campaign memory and numbers the sessions in order.

- Same `text` / `file` options as above.
- Bullet points are fine. It doesn't need to be polished.
- Use this for **corrections** too, e.g. *"The innkeeper's name is Brannoc, not Brandon"* or *"Veyra survived the fall, she wasn't killed"*.

Do lore first and history second. The history update is when Noxis builds its list of names to listen for, and it picks up names from both.

### 3. Check it: `/campaign show`

Sends you (privately) the two memory files to download and read:

- `world.md`: your lore
- `campaign.md`: what Claude has recorded so far

It also lists the names the transcription is listening out for. If an important name is missing or misspelled, fix it with `/campaign history`.

---

## Where things live

- **Recaps** are posted in **#summary**.
- **The campaign memory** is a pinned Noxis message in #summary with `world.md` and `campaign.md` attached. **Don't delete or unpin it.** If it disappears, Noxis starts with an empty memory.
- **Transcripts** are never saved. They exist only while recording and are thrown away after `/record stop`.

---

## Command reference

| Command | Options | Description |
|---|---|---|
| `/record start` | | Join your voice channel and start transcribing |
| `/record stop` | `discard` | Stop, post the final recap, save to memory (or throw away with `discard:true`) |
| `/summary` | | Recap the session so far; recording continues |
| `/campaign lore` | `text`, `file`, `replace` | Add (or replace) world lore, stored word for word |
| `/campaign history` | `text`, `file` | Describe past sessions or corrections; merged into the memory by Claude |
| `/campaign show` | | Privately download the lore and memory files |

---

## Troubleshooting

| Problem | Fix |
|---|---|
| Recap says nothing was transcribed | Check Noxis isn't shown as deafened in the voice channel, and that people's mics are getting through Discord's noise suppression. Very short sounds (under half a second) are ignored on purpose. |
| "Couldn't pin it" error | Give Noxis the **Pin Messages** permission in #summary. It also needs View Channel, Send Messages, Attach Files and Read Message History there. |
| `/record stop` replied with an error and a `session-transcript.txt` file | Something failed while saving, but the session isn't lost. Download the file and upload it with `/campaign history file:`. |
| A name keeps getting mangled | Add it to the lore, or correct it with `/campaign history`. Noxis listens for it from the next recording. |
| Summary errors mentioning credits or billing | The Anthropic API credit has run out. Top up at console.anthropic.com. |

---

## Costs

Both services are pay-as-you-go:

- **Deepgram** (speech-to-text): about $0.26 per hour of actual talking.
- **Claude** (recaps and memory): roughly $0.60–1.00 for `/record stop` on a 3–4 hour session, plus about $0.30–0.50 for each `/summary` along the way. Prepping with `/campaign` costs a few cents.

These are estimates. Check the real figures on the Anthropic Console's Usage page after a session.

---

## Admin setup (one time)

These go in `.env` (and in Render's Environment settings if hosted there):

```
DEEPGRAM_API_KEY=     # console.deepgram.com
ANTHROPIC_API_KEY=    # console.anthropic.com → API Keys (needs prepaid credit; a Claude subscription doesn't cover it)
SUMMARY_CHANNEL_ID=   # right-click the #summary channel → Copy Channel ID
```

Then run `npm run deploy` once to register the commands, and restart the bot.
