// Builds a new append-only voice pack in the app's format and registers it in the app's pack list (dev/lib/packs.cjs).
// Usage: [TRAINER_PASS=...] node dev/tools/audio-pack.cjs <manifest.json>
//   manifest: { "app": "interview" | "travel" (default interview), "lang": "es" (travel: one pack per language),
//               "items": [{ "k": "id.en", "text": "...", "file": "/path/clip.mp3" }, ...], "pace": { "es": 14.1 } (optional) }
//   (keep it out of the repo). The interview app's packs are encrypted with the seed key (TRAINER_PASS); travel's are open.
//   optional "replace": ["audio-<hash>.bin", ...]: those packs leave the list and their files are deleted (voices.cjs --prune)
'use strict';
const fs = require('node:fs');
const { list, seedKey, addPack } = require('../lib/packs.cjs');

(async () => {
  const manifest = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
  const app = manifest.app || 'interview';
  let key = null;
  if (!list(app).plain) { if (!process.env.TRAINER_PASS) throw new Error('TRAINER_PASS is not set'); key = await seedKey(process.env.TRAINER_PASS); }
  const items = manifest.items.map((it) => ({ k: it.k, text: it.text, buf: fs.readFileSync(it.file) }));
  const replace = manifest.replace || [];
  if (!items.length && !replace.length) throw new Error('no items');
  const extra = manifest.pace ? { pace: Object.assign({}, list(app).read().pace, manifest.pace) } : {};
  const { added, meta } = await addPack(app, { items, lang: manifest.lang, replace, voice: manifest.voice, extra }, key);
  if (replace.length) console.log('removed', replace.length, 'pack(s):', replace.join(' '));
  console.log((added ? added.file + ' ' + added.n + ' clips' + (added.lang ? ' (' + added.lang + ')' : '') + '; ' : '') + app + ' list ' + meta.v + ', packs ' + meta.packs.length + ', n ' + meta.n);
})().catch((e) => { console.error(e.message); process.exit(1); });
