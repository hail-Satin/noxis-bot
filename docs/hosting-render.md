# Hosting on Render (~$7/mo)

> **Why not Railway?** Railway's ToS explicitly bans yt-dlp. Render has no such restriction.
> GitHub Actions are **not needed** — Render deploys automatically on every push to your repo.

## Step 1 — Push your code to GitHub

Make sure your repo is on GitHub. The `.env` file is gitignored so your secrets stay local.

## Step 2 — Create a Render account

Go to [render.com](https://render.com) and sign up. Connect your GitHub account when prompted.

## Step 3 — Create a new Background Worker

1. From the Render dashboard click **New → Background Worker**
2. Select your GitHub repo from the list
3. Render will detect the `render.yaml` file automatically and pre-fill the settings:
   - **Build Command:** `pip install -U "yt-dlp[default]" && npm install`
   - **Start Command:** `npm start`
4. Select the **Starter** plan ($7/mo) — the free tier doesn't support background workers

## Step 4 — Add your environment variables

In the Render dashboard for your service, go to **Environment** and add these variables:

| Key | Value |
|---|---|
| `DISCORD_TOKEN` | Your bot token |
| `CLIENT_ID` | Your application ID |
| `GUILD_ID` | Your server ID (comma-separate several) |
| `KLIPY_API_KEY` | Your Klipy token |
| `DEEPGRAM_API_KEY` | Your Deepgram key (for `/record`) |
| `ANTHROPIC_API_KEY` | Your Anthropic key (for `/summary`) |
| `OPENAI_API_KEY` | Your OpenAI key (for `/artwork`) |
| `SUMMARY_CHANNEL_ID` | Channel for recaps and the campaign memory |
| `CAMPAIGN_EDITORS` | Comma-separated usernames or user IDs allowed to edit the campaign memory and playlists |
| `YOUTUBE_COOKIES` | See below — required for music to work on a server |

> These are the same values from your local `.env` file.

### Getting your YouTube cookies (required for Render)

Render's servers are datacenter IPs that YouTube flags as bots. Passing your browser cookies lets yt-dlp authenticate as you and bypass this.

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
5. Paste the result as the value of `YOUTUBE_COOKIES` in Render

> Cookies expire periodically. If music stops working after a few weeks, re-export and update the env var.

## Step 5 — Deploy

Click **Create Background Worker**. Render will:
1. Pull your code from GitHub
2. Run `pip install -U "yt-dlp[default]" && npm install` (installs all dependencies including yt-dlp)
3. Start the bot with `npm start`

The first deploy takes 2–3 minutes. You'll see the logs live in the Render dashboard. Look for `Logged in as Noxis-bot#xxxx` to confirm it's running.

## Step 6 — Register slash commands

Since the bot is now running on Render (not your local machine), you need to register the slash commands once from your local machine:

```
npm run deploy
```

This only needs to be run once — commands persist in Discord permanently.

## Updating the bot going forward

Just push to GitHub:
```
git add .
git commit -m "your changes"
git push
```

Render detects the push and automatically redeploys. No manual steps needed.
