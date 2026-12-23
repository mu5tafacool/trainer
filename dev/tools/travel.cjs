// Builds the travel app (d26) from the interview app: travel.html = index.html with <meta name="mt-app" content="travel">,
// the open sentence set (dev/travel/set.json) as the seed, and its own title and manifest (travel.webmanifest).
// One code: change index.html, then run this; release.cjs runs it too. --check fails when travel.html is out of date.
// Voices: the set's open packs (dev/travel/audio-meta.json, made by voices.cjs --app=travel). Once the set has packs, every
// clip it can play (setClips in index.html) must be in them, or no build: a changed sentence is voiced before it ships.
// Usage: node dev/tools/travel.cjs [--check]
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.resolve(__dirname, '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const html = read('index.html'), set = JSON.parse(read('dev/travel/set.json')), man = JSON.parse(read('manifest.webmanifest'));

function swap(s, a, b) { if (s.indexOf(a) < 0) throw new Error('travel.cjs: not found in index.html: ' + a.slice(0, 60)); return s.replace(a, () => b); }
const gl = require('./gloss.cjs').check(set, html); // d69: every word of every sentence in the word box, or no build
if (gl.errors.length) { gl.errors.forEach((e) => console.error('gloss: ' + e)); process.exit(1); }
const { readPacks, list } = require('../lib/packs.cjs'), { setClipsOf } = require('../lib/appfn.cjs');
const ameta = list('travel').read();

const seed = JSON.stringify({ v: set.v, plain: Object.assign({ answers: set.answers }, set.kalip ? { kalip: set.kalip } : {}, set.gloss ? { gloss: set.gloss } : {}, set.me ? { me: set.me } : {}) }).replace(/</g, '\\u003c');
let out = html;
out = swap(out, '<head>', '<head>\n<meta name="mt-app" content="travel">');
out = swap(out, '<title>Mülakat Trainer</title>', '<title>Seyahat Trainer</title>');
out = swap(out, '<link rel="manifest" href="manifest.webmanifest">', '<link rel="manifest" href="travel.webmanifest">');
out = swap(out, '<span class="brand">Mülakat Trainer</span>', '<span class="brand">Seyahat Trainer</span>');
out = swap(out, '"mediaMeta.mulakatTrainer": "Mülakat Trainer"', '"mediaMeta.mulakatTrainer": "Seyahat Trainer"'); // lock screen and headphones
out = swap(out, '"INST.mulakatTrainer": "Mülakat Trainer"', '"INST.mulakatTrainer": "Seyahat Trainer"'); // the install drawer
out = out.replace(/<script id="seed" type="application\/json">[\s\S]*?<\/script>/, () => '<script id="seed" type="application/json">' + seed + '</script>');
out = out.replace(/<script id="audio-meta" type="application\/json">[\s\S]*?<\/script>/, () => '<script id="audio-meta" type="application/json">' + JSON.stringify(ameta) + '</script>');
const tman = Object.assign({}, man, { id: './travel.html', name: 'Seyahat Trainer', short_name: 'Seyahat', start_url: './travel.html',
  description: 'Seyahat cümlelerini sesli ezberleme: İngilizce, İspanyolca, Fransızca. İnternetsiz çalışır.' });
const files = { 'travel.html': out, 'travel.webmanifest': JSON.stringify(tman, null, 1) + '\n' };

(async () => {
  if (ameta.packs.length) {
    const have = (await readPacks('travel')).have, miss = Object.entries(setClipsOf(set, 'travel', html)).filter(([t]) => !have.has(t));
    if (miss.length) {
      miss.slice(0, 10).forEach(([t, k]) => console.error('travel: no clip for ' + k + ' ' + JSON.stringify(t.slice(t.indexOf('|') + 1))));
      throw new Error('travel: ' + miss.length + ' clip(s) missing (run node dev/tools/voices.cjs --app=travel)');
    }
  }
  if (process.argv.includes('--check')) {
    const stale = Object.keys(files).filter((f) => !fs.existsSync(path.join(ROOT, f)) || read(f) !== files[f]);
    if (stale.length) throw new Error('travel: out of date: ' + stale.join(', ') + ' (run node dev/tools/travel.cjs)');
    console.log('travel up to date');
  } else {
    Object.keys(files).forEach((f) => fs.writeFileSync(path.join(ROOT, f), files[f]));
    console.log('travel.html', set.v, Object.values(set.answers).reduce((n, a) => n + a.lines.length, 0), 'lines' + (ameta.packs.length ? ', ' + ameta.n + ' clips' : ''));
  }
})().catch((e) => { console.error(e.message); process.exit(1); });
