// Finds every text the answers use that has no shipped clip, voices it with the engine set for its language,
// and adds one new pack (dev/tools/audio-pack.cjs). Nothing to do → exits without changes.
//
//   TRAINER_PASS=... KOKORO_DIR=<folder with kokoro-v1.0.onnx + voices-v1.0.bin> node dev/tools/voices.cjs [--dry] [--langs=en,tr]
//   [--redo=audio-<hash>.bin]  voice that pack's texts again (selected languages) into a new pack that replaces them
//   [--prune]  afterwards, drop clips no line, question or Kalıp uses any more: every pack holding such a clip is replaced by
//              one new pack with its clips still in use (the app then deletes the old packs' clips on the phone)
//
// Turkish uses the Mac's system voice. Before making any Turkish clip, a known-good shipped clip (TR_REF, made with
// Turkish Siri Voice 2) is voiced again and the lengths are compared; if the voice is a different one, nothing is made.
//
// Languages: one row each in LANGS. A language whose engine is not available here (e.g. `say` off macOS, in a cloud
// session) is skipped and reported; run the script again on the Mac later and only those clips are added.
// Clip keys: "<line id>.<lang>" for lines, "q-<answer id>.<lang>" for questions, "kp-<pattern id>-<n>.<lang>" for Kalıp situations/examples; the app looks clips up by "lang|text".
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');
const { webcrypto: crypto } = require('node:crypto');

const ROOT = path.resolve(__dirname, '..', '..');
const { decryptSeed, answersOf } = require(path.join(ROOT, 'dev', 'lib', 'seed.cjs'));

// Where each language's text lives and how it is voiced: only what the app plays (English questions are played,
// Turkish questions are not). A future language = one more row (and the app storing and playing that field).
const LANGS = {
  en: { question: 'q', line: 'en', engine: 'kokoro', voice: 'am_fenrir' }, // Kokoro-82M (Apache-2.0)
  tr: { question: null, line: 'tr', engine: 'say' }, // macOS system voice; set it to Turkish Siri Voice 2 first
};

const has = (cmd) => spawnSync('which', [cmd]).status === 0;
const ENGINES = {
  kokoro: () => !!process.env.KOKORO_DIR && fs.existsSync(path.join(process.env.KOKORO_DIR, 'kokoro-v1.0.onnx')) && (has('uv') || fs.existsSync('/opt/homebrew/bin/uv')),
  say: () => process.platform === 'darwin' && has('say') && has('afconvert'),
};

const TR_REF = process.env.TR_REF || 'disagree-02.tr'; // a shipped clip made with Turkish Siri Voice 2 (first shipped in audio-fc1fce8096.bin)
async function readPacks(html, key) {
  const meta = JSON.parse(html.match(/<script id="audio-meta" type="application\/json">([\s\S]*?)<\/script>/)[1]);
  const have = new Set(), byPack = {}, clip = {};
  for (const p of meta.packs) {
    const buf = fs.readFileSync(path.join(ROOT, p.file));
    const pt = Buffer.from(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: buf.subarray(0, 12) }, key, buf.subarray(12)));
    const hl = pt.readUInt32BE(0), items = JSON.parse(pt.subarray(4, 4 + hl).toString()).items;
    byPack[p.file] = items.map((it) => ({ k: it.k, text: it.text, buf: pt.subarray(4 + hl + it.off, 4 + hl + it.off + it.len) }));
    items.forEach((it) => { have.add(it.k.split('.').pop() + '|' + it.text); clip[it.k] = { text: it.text, buf: pt.subarray(4 + hl + it.off, 4 + hl + it.off + it.len) }; });
  }
  return { have, byPack, clip };
}
function seconds(file) { return parseFloat(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]).toString()); }
// The system voice must be the one the shipped Turkish clips were made with: voice a known clip again and compare lengths.
function checkTurkishVoice(ref, dir) {
  if (!ref) throw new Error('reference clip ' + TR_REF + ' not found in the packs');
  const shipped = path.join(dir, 'ref-shipped.mp3'); fs.writeFileSync(shipped, ref.buf);
  voiceSay([{ k: 'ref-now', text: ref.text }], dir);
  const a = seconds(shipped), b = seconds(path.join(dir, 'ref-now.mp3')), diff = Math.abs(a - b) / a;
  if (diff > 0.08) throw new Error('The Mac\'s system voice is not the Turkish Siri voice the clips were made with (reference ' + a.toFixed(2) + ' s, now ' + b.toFixed(2) + ' s). Set System Settings → Accessibility → Spoken Content → System voice → Turkish → Siri Voice 2, then run again.');
  console.log('Turkish voice check: ok (' + a.toFixed(2) + ' s vs ' + b.toFixed(2) + ' s)');
}

async function seedKey(html, pass) {
  const seed = JSON.parse(html.match(/<script id="seed" type="application\/json">([\s\S]*?)<\/script>/)[1]);
  const norm = String(pass).toLowerCase().replace(/[^0-9a-z]/g, '');
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(norm), 'PBKDF2', false, ['deriveBits']);
  const raw = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: Buffer.from(seed.s, 'base64'), iterations: seed.n, hash: 'SHA-256' }, base, 256);
  return crypto.subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, ['decrypt']);
}

// The app's own pronunciation tweaks for English (sayEn in index.html); the clip key stays the original text.
function sayEnFrom(html) {
  const m = html.match(/function sayEn\(t\) \{([\s\S]*?)\n  \}/);
  return m ? new Function('t', m[1]) : (t) => t;
}

const trim = 'silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.05,areverse,silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.05,areverse';
function toMp3(src, out) { execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', src, '-af', trim, '-ar', '24000', '-ac', '1', '-b:a', '48k', out]); }

function voiceKokoro(jobs, dir, lang, sayEn) {
  const list = path.join(dir, 'kokoro.json');
  fs.writeFileSync(list, JSON.stringify(jobs.map((j) => ({ text: sayEn(j.text), wav: path.join(dir, j.k + '.wav') }))));
  const py = [
    'import json, sys, soundfile as sf', 'from kokoro_onnx import Kokoro',
    'jobs = json.load(open(sys.argv[1])); d = sys.argv[2]',
    "k = Kokoro(d + '/kokoro-v1.0.onnx', d + '/voices-v1.0.bin')",
    "for j in jobs:\n    s, sr = k.create(j['text'], voice=sys.argv[3], speed=1.0, lang='en-us')\n    sf.write(j['wav'], s, sr)",
  ].join('\n');
  const uv = has('uv') ? 'uv' : '/opt/homebrew/bin/uv';
  execFileSync(uv, ['run', '--quiet', '--python', '3.12', '--with', 'kokoro-onnx', '--with', 'soundfile', 'python', '-c', py, list, process.env.KOKORO_DIR, LANGS[lang].voice], { stdio: ['ignore', 'inherit', 'inherit'] });
  jobs.forEach((j) => { toMp3(path.join(dir, j.k + '.wav'), path.join(dir, j.k + '.mp3')); });
}

function voiceSay(jobs, dir) {
  jobs.forEach((j) => {
    const aiff = path.join(dir, j.k + '.aiff');
    for (let n = 0; n < 3; n++) {
      spawnSync('say', ['-o', aiff, j.text], { timeout: 60000 });
      if (fs.existsSync(aiff) && fs.statSync(aiff).size > 0) break;
    }
    if (!fs.existsSync(aiff)) throw new Error('say failed for ' + j.k);
    execFileSync('afconvert', ['-f', 'mp4f', '-d', 'aac', aiff, path.join(dir, j.k + '.mp4')]);
    toMp3(path.join(dir, j.k + '.mp4'), path.join(dir, j.k + '.mp3'));
  });
}

// every text the app plays, once, with a stable key: "lang|text" → { k, lang, text }
function textsInUse(data) {
  const used = {}, add = (k, lang, text) => { if (text && !used[lang + '|' + text]) used[lang + '|' + text] = { k, lang, text }; };
  Object.entries(answersOf(data)).forEach(([aid, a]) => Object.keys(LANGS).forEach((lang) => {
    const L = LANGS[lang];
    if (L.question) add('q-' + aid + '.' + lang, lang, a[L.question]);
    (a.lines || []).forEach((l) => add(l.id + '.' + lang, lang, l[L.line]));
  }));
  // Prova → Kalıp (seed v11+): the Turkish situation (read when the card opens) and the English example (played on Göster)
  (data.kalip || []).forEach((k) => (k.durum || []).forEach((d, i) => Object.keys(LANGS).forEach((lang) => {
    add('kp-' + k.id + '-' + i + '.' + lang, lang, lang === 'en' ? d.ex : lang === 'tr' ? d.tr : null);
  })));
  return used;
}
// packs worth replacing: they hold clips no text uses any more, and those clips are at least a fifth of the pack's
// bytes or the pack is under 1 MB. A big pack with a few unused clips stays: replacing it makes every phone download
// it again. Its unused clips go once they add up. clips/files: what would be dropped now; left: unused clips kept.
const PRUNE_SHARE = 0.2, PRUNE_SMALL = 1 << 20;
function staleOf(packs, used) {
  const files = [];
  let clips = 0, left = 0;
  Object.entries(packs.byPack).forEach(([file, items]) => {
    const dead = items.filter((it) => !used[it.k.split('.').pop() + '|' + it.text]);
    if (!dead.length) return;
    const bytes = items.reduce((n, it) => n + it.buf.length, 0), deadBytes = dead.reduce((n, it) => n + it.buf.length, 0);
    if (deadBytes >= PRUNE_SHARE * bytes || bytes < PRUNE_SMALL) { files.push(file); clips += dead.length; } else left += dead.length;
  });
  return { files, clips, left };
}
// replace every pack that holds an unused clip by one pack of its clips still in use (none kept twice)
async function pruneUnused(pass, data) {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const packs = await readPacks(html, await seedKey(html, pass)), used = textsInUse(data), st = staleOf(packs, used);
  if (!st.files.length) { console.log('prune: nothing to drop' + (st.left ? ' (' + st.left + ' unused clips wait in big packs)' : '')); return; }
  const kept = new Set();
  Object.entries(packs.byPack).forEach(([file, items]) => { if (!st.files.includes(file)) items.forEach((it) => kept.add(it.k.split('.').pop() + '|' + it.text)); });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prune-'));
  try {
    const items = [];
    st.files.forEach((file) => packs.byPack[file].forEach((it) => {
      const t = it.k.split('.').pop() + '|' + it.text;
      if (!used[t] || kept.has(t)) return;
      kept.add(t);
      const f = path.join(dir, items.length + '.mp3'); fs.writeFileSync(f, it.buf);
      items.push({ k: it.k, text: it.text, file: f });
    }));
    const manifest = path.join(dir, 'manifest.json');
    fs.writeFileSync(manifest, JSON.stringify({ items, replace: st.files }));
    execFileSync('node', [path.join(__dirname, 'audio-pack.cjs'), manifest], { stdio: 'inherit', env: process.env });
    console.log('prune:', st.clips, 'unused clips dropped;', st.files.length, 'pack(s) replaced by one with', items.length, 'clips');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

(async () => {
  const pass = process.env.TRAINER_PASS;
  if (!pass) throw new Error('TRAINER_PASS is not set');
  const dry = process.argv.includes('--dry');
  const only = (process.argv.find((a) => a.startsWith('--langs=')) || '').slice(8).split(',').filter(Boolean);
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const { data } = await decryptSeed(html, pass);
  const packs = await readPacks(html, await seedKey(html, pass));
  const redo = (process.argv.find((a) => a.startsWith('--redo=')) || '').slice(7);
  if (redo && !packs.byPack[redo]) throw new Error(redo + ' is not a shipped pack');
  // with --redo, that pack's texts count as missing so they are voiced again (same keys → the new pack replaces them)
  const have = redo ? new Set([...packs.have].filter((t) => !packs.byPack[redo].some((it) => it.k.split('.').pop() + '|' + it.text === t))) : packs.have;

  const used = textsInUse(data), want = {};
  Object.keys(used).forEach((t) => { if (!have.has(t)) want[t] = used[t]; });
  const jobs = Object.values(want).filter((j) => !only.length || only.includes(j.lang));
  const byLang = {};
  jobs.forEach((j) => { (byLang[j.lang] = byLang[j.lang] || []).push(j); });
  Object.keys(LANGS).forEach((lang) => console.log(lang + ':', (byLang[lang] || []).length, 'missing', ENGINES[LANGS[lang].engine]() ? '' : '(engine not available here: ' + LANGS[lang].engine + ')'));
  const prune = process.argv.includes('--prune');
  if (prune || dry) { const st = staleOf(packs, used); console.log('unused clips to drop:', st.clips, 'in', st.files.length, 'pack(s); kept for now in big packs:', st.left); }
  if (dry) return;
  if (!jobs.length) { if (prune) await pruneUnused(pass, data); return; }

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'voices-'));
  const done = [], waiting = [];
  try {
    for (const [lang, list] of Object.entries(byLang)) {
      const eng = LANGS[lang].engine;
      if (!ENGINES[eng]()) { waiting.push(lang); continue; }
      if (eng === 'say') checkTurkishVoice(packs.clip[TR_REF], dir);
      if (eng === 'kokoro') voiceKokoro(list, dir, lang, sayEnFrom(html)); else voiceSay(list, dir);
      list.forEach((j) => done.push({ k: j.k, text: j.text, file: path.join(dir, j.k + '.mp3') }));
    }
    if (done.length) {
      const manifest = path.join(dir, 'manifest.json');
      fs.writeFileSync(manifest, JSON.stringify({ items: done }));
      execFileSync('node', [path.join(__dirname, 'audio-pack.cjs'), manifest], { stdio: 'inherit', env: process.env });
    }
    if (waiting.length) console.log('Waiting for a machine with the engine:', waiting.join(', '), '— run this again there.');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  if (prune) await pruneUnused(pass, data);
})().catch((e) => { console.error(e.message); process.exit(1); });
