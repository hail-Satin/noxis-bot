# Noxis Bot

A Discord bot for our D&D table. It plays music, transcribes and recaps sessions, remembers the campaign, and paints scenes from it. It also does GIFs, polls and reminders.

## Setup

### 1. Install the requirements

- [Node.js](https://nodejs.org) 22.12 or newer
- [yt-dlp](https://github.com/yt-dlp/yt-dlp), available on your PATH. On Windows:
  ```
  winget install yt-dlp.yt-dlp
  ```

Then, in the project folder:

```
npm install
```

ffmpeg is included with the npm packages, so the bot doesn't need a separate install.

### 2. Create a Discord application

1. Go to [discord.com/developers/applications](https://discord.com/developers/applications) and click **New Application**
2. Under **Bot**, click **Reset Token** and copy the token. No privileged intents are needed
3. Under **OAuth2 → URL Generator**, select the scopes `bot` and `applications.commands`
4. Under **Bot Permissions**, select `View Channels`, `Send Messages`, `Embed Links`, `Attach Files`, `Read Message History`, `Add Reactions`, `Pin Messages`, `Connect` and `Speak`
5. Open the generated URL in your browser to invite the bot to your server

### 3. Configure environment variables

Copy `.env.example` to `.env` and fill in the values. Only the first three are needed to start the bot; the rest switch on individual features.

| Key | Needed for | Value |
|---|---|---|
| `DISCORD_TOKEN` | Everything | Bot token from step 2 |
| `CLIENT_ID` | Registering commands | Application ID (General Information page) |
| `GUILD_ID` | Registering commands | Your server ID (comma-separate several) |
| `KLIPY_API_KEY` | `/gif` | Klipy token |
| `DEEPGRAM_API_KEY` | `/record` | Deepgram key |
| `ANTHROPIC_API_KEY` | Recaps, `/campaign`, `/artwork` | Anthropic key (needs prepaid credit) |
| `OPENAI_API_KEY` | `/artwork` | OpenAI key (needs prepaid credit) |
| `SUMMARY_CHANNEL_ID` | Recaps, `/campaign`, `/artwork`, theme playlists | Channel for recaps and the campaign memory |
| `CAMPAIGN_EDITORS` | Optional | Comma-separated usernames or user IDs allowed to edit the campaign memory and playlists. Empty: anyone with **Manage Server** |
| `YOUTUBE_COOKIES` | Optional | Only if YouTube blocks playback, see [Troubleshooting music](#troubleshooting-music) |
| `YOUTUBE_PLAYER_CLIENTS` | Optional | yt-dlp player clients to try, in order |
| `OPENAI_IMAGE_MODEL`, `OPENAI_IMAGE_QUALITY` | Optional | Override the `/artwork` image model and quality |

> To copy server and channel IDs, enable **Developer Mode** in Discord Settings → Advanced, then right-click the server or channel.

### 4. Register the slash commands

```
npm run deploy
```

Run this again whenever a command is added or its name, description or options change.

### 5. Start the bot

```
npm start
```

Look for `Logged in as ...` to confirm it's running. The bot is only online while this is running, and restarting it clears the music queue, pending reminders and any recording in progress. Run `/record stop` first if you're recording.

On every start, the bot checks for a new yt-dlp release and installs it before going online. This usually adds a few seconds, or longer when there is an update. If the update fails, the bot logs the error and starts with the version you have.

> Want to run it on a server instead? See the [Render hosting guide](docs/hosting-render.md).

---

## Commands

### Music

| Command | Description |
|---|---|
| `/play <query>` | Play or queue a YouTube video or playlist link, or search by name and pick from the top 5 results |
| `/skip` | Skip the current song |
| `/pause` | Pause playback |
| `/resume` | Resume playback |
| `/stop` | Stop playback, clear the queue, and leave the voice channel |
| `/queue [page]` | Show the current queue |
| `/shuffle` | Shuffle the upcoming tracks |
| `/loop <mode>` | Loop the current track or the whole queue, or turn looping off |
| `/nowplaying` | Show the current track with a progress bar |
| `/set-music <theme>` | Switch straight to the Adventure, Tavern/Background or Combat playlist, shuffled and looping |
| `/music-playlist set <theme> <url>` | Set the YouTube playlist for a theme (campaign editors only) |
| `/music-playlist list` | Show the playlist for each theme |

> You must be in a voice channel to use `/play` and `/set-music`.

Theme playlists are ordinary YouTube playlists, so you add and remove songs in YouTube itself. Make them **public or unlisted** (Noxis can't read private ones). Noxis keeps each playlist for 10 minutes after loading it, so YouTube edits can take that long to show up.

#### Troubleshooting music

If songs stop playing (often an HTTP 403 in the console), restart the bot first so it picks up the latest yt-dlp. If that doesn't help, try a different order in `YOUTUBE_PLAYER_CLIENTS`.

If YouTube asks to confirm your age or that you're not a bot, let yt-dlp use your YouTube login:

1. Install the **"Get cookies.txt LOCALLY"** extension in Chrome or Firefox
2. Log into [youtube.com](https://youtube.com) in your browser
3. Click the extension icon and export — save the file as `cookies.txt`
4. Open a terminal in the folder where you saved it and run:
   ```
   # Windows PowerShell
   [Convert]::ToBase64String([System.IO.File]::ReadAllBytes("cookies.txt")) | Set-Clipboard
   ```
   ```
   # Mac / Linux
   base64 cookies.txt | pbcopy   # Mac
   base64 cookies.txt | xclip    # Linux
   ```
5. Paste the result as the value of `YOUTUBE_COOKIES` in `.env` and restart the bot

Cookies expire, so you may need to export them again after a few weeks. Treat them like a password: they give access to your YouTube account.

### Fun

| Command | Description |
|---|---|
| `/gif <search>` | Post a random GIF matching your search |

### Utility

| Command | Description |
|---|---|
| `/help` | List what Noxis can do (only you see it) |
| `/poll <question> <option1> <option2> [option3] [option4]` | Create a reaction poll (2–4 options) |
| `/reminder <duration> <message>` | Get pinged after a set time — e.g. `30m`, `2h`, `1d` (7 days at most) |

### Session recording

> **New to this?** See the [session recording guide](docs/session-recording.md) for a walkthrough.

| Command | Description |
|---|---|
| `/record start` | Join your voice channel and transcribe everyone who speaks |
| `/summary` | Post a recap of the session so far to the summary channel (recording continues) |
| `/record stop [discard]` | Stop recording, post the final recap, and save the session to campaign memory |
| `/campaign lore [text] [file] [replace]` | Add world lore (setting, factions, house rules). Stored word for word, and never rewritten by Claude |
| `/campaign history [text] [file]` | Describe earlier sessions. Claude merges them into the campaign memory |
| `/campaign ask <question> [private]` | Ask about the campaign so far, e.g. "What did we promise the blacksmith?" |
| `/campaign recap [private]` | A "previously on..." to read aloud at the start of a session |
| `/campaign edit [instruction] [file]` | Correct the memory, e.g. "Varek is dead, not missing", or upload an edited `campaign.md` |
| `/campaign undo` | Restore the memory from before its last change. Run it again to switch back |
| `/campaign show` | Download the current lore and memory, and see which names Deepgram listens for |
| `/artwork [details]` | Paint the most memorable moment of the latest session, or the one you describe in `details`. Posted to the summary channel |

`/artwork` uses the character sheets in `docs/referenceImages/` (every image there) so the party looks like themselves. Claude picks the moment and writes the prompt; OpenAI's `gpt-image-2.6-sunburst` paints it.

`lore`, `history`, `edit` and `undo` are limited to the people listed in `CAMPAIGN_EDITORS` (or, if that's empty, anyone with **Manage Server**).

Speech is transcribed with Deepgram (about $0.0043 per minute of speech) and summarised with Claude. Transcripts only live in memory, but the **campaign memory** persists. It is stored as `world.md` and `campaign.md` on a pinned bot message in the summary channel, so it survives restarts and redeploys. Claude rewrites `campaign.md` after every recorded session and keeps a glossary of names, which Deepgram then uses to spell those names correctly.

The bot needs **View Channel, Send Messages, Attach Files, Read Message History and Pin Messages** in the summary channel. Music can play during a recording, and `/stop` only stops the music while a recording is running. Let everyone at the table know they're being recorded.
