const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const ffmpegPath = require('ffmpeg-static');

// Character sheets given to both Claude and the image model, so the party looks
// like themselves. Every image in this folder is used.
const REFERENCE_DIR = path.join(__dirname, '..', '..', 'docs', 'referenceImages');
const MAX_REFERENCE_WIDTH = 1536;
const IMAGE_MODEL = process.env.OPENAI_IMAGE_MODEL || 'gpt-image-2.6-sunburst';
const IMAGE_SIZE = '1536x1024';
const IMAGE_QUALITY = process.env.OPENAI_IMAGE_QUALITY || 'high';

let references = null; // [{ name, data, mediaType }]

// Re-encodes an image as a JPEG at most MAX_REFERENCE_WIDTH wide; the original
// PNG sheets are several MB, which is wasteful to send on every request.
function toJpeg(file) {
  return new Promise((resolve, reject) => {
    const child = spawn(ffmpegPath, [
      '-loglevel', 'error',
      '-i', file,
      '-vf', `scale='min(${MAX_REFERENCE_WIDTH},iw)':-2`,
      '-q:v', '3',
      '-f', 'image2pipe', '-vcodec', 'mjpeg',
      'pipe:1',
    ]);
    const chunks = [];
    const errChunks = [];
    child.stdout.on('data', d => chunks.push(d));
    child.stderr.on('data', d => errChunks.push(d));
    child.on('error', reject);
    child.on('close', code => {
      if (code === 0) resolve(Buffer.concat(chunks));
      else reject(new Error(`ffmpeg couldn't read ${path.basename(file)}: ${Buffer.concat(errChunks).toString().trim()}`));
    });
  });
}

async function loadReferences() {
  if (references) return references;
  const files = fs.existsSync(REFERENCE_DIR)
    ? fs.readdirSync(REFERENCE_DIR).filter(f => /\.(png|jpe?g|webp)$/i.test(f)).sort()
    : [];
  references = await Promise.all(files.map(async name => ({
    name: name.replace(/\.\w+$/, '.jpg'),
    data: await toJpeg(path.join(REFERENCE_DIR, name)),
    mediaType: 'image/jpeg',
  })));
  return references;
}

// Returns the PNG as a Buffer. With reference images it uses the edits endpoint,
// which accepts them as visual input; without, plain generation.
async function generateImage(prompt, refs) {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) throw new Error('OPENAI_API_KEY is not configured.');

  let res;
  if (refs.length) {
    const form = new FormData();
    form.append('model', IMAGE_MODEL);
    form.append('prompt', prompt);
    form.append('size', IMAGE_SIZE);
    form.append('quality', IMAGE_QUALITY);
    for (const r of refs) form.append('image[]', new Blob([r.data], { type: r.mediaType }), r.name);
    res = await fetch('https://api.openai.com/v1/images/edits', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}` },
      body: form,
    });
  } else {
    res = await fetch('https://api.openai.com/v1/images/generations', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: IMAGE_MODEL, prompt, size: IMAGE_SIZE, quality: IMAGE_QUALITY }),
    });
  }

  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(body.error?.message ?? `OpenAI returned HTTP ${res.status}.`);
    err.code = body.error?.code;
    throw err;
  }
  if (body.usage) console.log('[artwork] OpenAI usage:', JSON.stringify(body.usage));
  const b64 = body.data?.[0]?.b64_json;
  if (!b64) throw new Error('OpenAI returned no image.');
  return Buffer.from(b64, 'base64');
}

module.exports = { loadReferences, generateImage };
