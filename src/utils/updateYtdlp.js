const { spawn } = require('child_process');

// Don't let a slow download or a hung network hold up the bot forever
const UPDATE_TIMEOUT_MS = 90_000;

// Never rejects: resolves with the exit code (null if it couldn't run or timed out) and combined output
function run(cmd, args) {
  return new Promise(resolve => {
    let output = '';
    const child = spawn(cmd, args, { windowsHide: true });
    const finish = (code, text) => {
      clearTimeout(timer);
      resolve({ code, output: text.trim() });
    };
    // Resolve here rather than waiting for 'close': on Windows yt-dlp.exe runs a
    // child process that can outlive the kill and keep the pipes open.
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      finish(null, `${output}\n${cmd} timed out after ${UPDATE_TIMEOUT_MS / 1000}s`);
    }, UPDATE_TIMEOUT_MS);
    child.stdout.on('data', d => { output += d; });
    child.stderr.on('data', d => { output += d; });
    child.on('error', err => finish(null, err.message));
    child.on('close', code => finish(code, output));
  });
}

async function getVersion() {
  const { code, output } = await run('yt-dlp', ['--version']);
  return code === 0 ? output : null;
}

// Updates yt-dlp if a newer release exists. A failed update is only logged,
// so the bot still starts with whatever version is installed.
async function updateYtdlp() {
  const before = await getVersion();
  if (!before) {
    console.error('[yt-dlp] not found or not working. Music will not work until it is installed.');
    return;
  }

  console.log(`[yt-dlp] version ${before}, checking for updates...`);
  const result = await run('yt-dlp', ['-U']);
  if (result.code !== 0) {
    console.error(`[yt-dlp] update failed, continuing with ${before}:`, result.output);
    return;
  }

  const after = await getVersion();
  if (!after) console.error('[yt-dlp] stopped working after the update. Try reinstalling it.');
  else if (after === before) console.log('[yt-dlp] already up to date.');
  else console.log(`[yt-dlp] updated ${before} → ${after}`);
}

module.exports = { updateYtdlp };
