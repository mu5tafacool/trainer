// Finds every text an app plays that has no shipped clip, voices it with the engine set for its language, and adds new
// packs (dev/lib/packs.cjs). Nothing to do → exits without changes.
//
//   interview: TRAINER_PASS=... KOKORO_DIR=<folder with kokoro-v1.0.onnx + voices-v1.0.bin> node dev/tools/voices.cjs [options]
//   travel:    VOXCPM_PY=<python with voxcpm> VOXCPM_NARRATORS=<folder with narrators.json> node dev/tools/voices.cjs --app=travel [options]
//   [--dry] [--langs=en,tr]
//   [--redo=audio-<hash>.bin]  voice that pack's texts again (selected languages) into a new pack that replaces them
//   [--prune]  afterwards, drop clips nothing plays any more: every pack holding such a clip is replaced by one new pack
//              (per language for travel) with its clips still in use (the app then deletes the old packs' clips on the phone)
//
// interview: the answers' texts (encrypted seed), one pack per run. Turkish uses the Mac's system voice: before making
//   any Turkish clip, a known-good shipped clip (TR_REF, made with Turkish Siri Voice 2) is voiced again and the
//   lengths are compared; if the voice is a different one, nothing is made.
// travel: every clip the open set can play (setClips in index.html: each language, female forms, Tanışma jobs and
//   hobbies, Kalıp), one pack per language; then travel.html is built again (travel.cjs, which stops on a missing clip).
//
// Languages: one row each in LANGS. A language whose engine is not available here (e.g. `say` off macOS, in a cloud
// session) is skipped and reported; run the script again on the Mac later and only those clips are added.
// Clip keys: "<line id>.<lang>" for lines, "q-<answer id>.<lang>" for questions, "kp-<pattern id>-<n>.<lang>" for Kalıp
// situations/examples (travel adds "~f" for a female form, "-<job or hobby id>" for Tanışma); the app looks clips up by "lang|text".
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const { DATA_FILE, decryptSeed, answersOf } = require(path.join(ROOT, 'dev', 'lib', 'seed.cjs'));
const { list, seedKey, readPacks, addPack, langOf } = require(path.join(ROOT, 'dev', 'lib', 'packs.cjs'));
const { setClipsOf } = require(path.join(ROOT, 'dev', 'lib', 'appfn.cjs'));

const arg = (name) => (process.argv.find((a) => a.startsWith(name + '=')) || '').slice(name.length + 1);
const APP = arg('--app') || 'interview';

// Where each language's text lives and how it is voiced: only what the app plays (English questions are played,
// Turkish questions are not). A future language = one more row (and the app storing and playing that field).
// loud: clips evened to this loudness (LUFS), so no voice is quieter than another. check: the engine samples, so it can
// cut a clip short or run on; each clip's length is checked (GATE).
const LANGS_OF = {
  interview: {
    en: { question: 'q', line: 'en', engine: 'kokoro', voice: 'am_fenrir' }, // Kokoro-82M (Apache-2.0)
    tr: { question: null, line: 'tr', engine: 'say' }, // macOS system voice; set it to Turkish Siri Voice 2 first
  },
  // d17: VoxCPM2 (OpenBMB, Apache-2.0), one male narrator per language, each designed speaking that language; the voice is
  // the narrator's reference recording (VOXCPM_NARRATORS/<lang>.wav with narrators.json), not a description
  travel: {
    tr: { engine: 'voxcpm', narrator: 'tr', loud: -18, check: true },
    en: { engine: 'voxcpm', narrator: 'en', loud: -18, check: true },
    es: { engine: 'voxcpm', narrator: 'es', loud: -18, check: true },
    fr: { engine: 'voxcpm', narrator: 'fr', loud: -18, check: true },
  },
};
if (!LANGS_OF[APP]) throw new Error('no such app: ' + APP);
const LANGS = LANGS_OF[APP];

const has = (cmd) => spawnSync('which', [cmd]).status === 0;
const uvBin = () => (has('uv') ? 'uv' : '/opt/homebrew/bin/uv');
const ENGINES = {
  kokoro: () => !!process.env.KOKORO_DIR && fs.existsSync(path.join(process.env.KOKORO_DIR, 'kokoro-v1.0.onnx')) && (has('uv') || fs.existsSync('/opt/homebrew/bin/uv')),
  say: () => process.platform === 'darwin' && has('say') && has('afconvert'),
  voxcpm: () => !!process.env.VOXCPM_PY && fs.existsSync(process.env.VOXCPM_PY) && !!process.env.VOXCPM_NARRATORS && fs.existsSync(path.join(process.env.VOXCPM_NARRATORS, 'narrators.json')),
};

/* A clip's length against its language's pace (characters a second, the median of the first full voicing, kept in the
   pack list): shorter than min seconds or short × the expected length (cut off), or longer than long × it plus pad
   (a loop, a long silence) → voiced again, up to tries times; still wrong → the run stops and names the clips. */
const GATE = { min: 0.35, short: 0.45, long: 2, pad: 0.8, tries: 3, sample: 20 };
function seconds(file) { return parseFloat(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]).toString()); }
function median(xs) { const s = xs.slice().sort((a, b) => a - b); return s[s.length >> 1]; }
function gateBad(list, pace) {
  return list.map((j) => ({ j, s: seconds(j.mp3) })).filter(({ j, s }) => {
    const e = pace ? j.text.length / pace : 0;
    return s < GATE.min || (pace && (s < e * GATE.short || s > e * GATE.long + GATE.pad));
  });
}

const TR_REF = process.env.TR_REF || 'disagree-02.tr'; // a shipped clip made with Turkish Siri Voice 2 (first shipped in audio-fc1fce8096.bin)
// The system voice must be the one the shipped Turkish clips were made with: voice a known clip again and compare lengths.
function checkTurkishVoice(ref, dir) {
  if (!ref) throw new Error('reference clip ' + TR_REF + ' not found in the packs');
  const shipped = path.join(dir, 'ref-shipped.mp3'); fs.writeFileSync(shipped, ref.buf);
  voiceSay([{ k: 'ref-now', text: ref.text, mp3: path.join(dir, 'ref-now.mp3') }], dir);
  const a = seconds(shipped), b = seconds(path.join(dir, 'ref-now.mp3')), diff = Math.abs(a - b) / a;
  if (diff > 0.08) throw new Error('The Mac\'s system voice is not the Turkish Siri voice the clips were made with (reference ' + a.toFixed(2) + ' s, now ' + b.toFixed(2) + ' s). Set System Settings → Accessibility → Spoken Content → System voice → Turkish → Siri Voice 2, then run again.');
  console.log('Turkish voice check: ok (' + a.toFixed(2) + ' s vs ' + b.toFixed(2) + ' s)');
}

// The app's own pronunciation tweaks for English (sayEn in index.html); the clip key stays the original text.
function sayEnFrom(html) {
  const m = html.match(/function sayEn\(t\) \{([\s\S]*?)\n  \}/);
  return m ? new Function('t', m[1]) : (t) => t;
}

const trim = 'silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.05,areverse,silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.05,areverse';
function toMp3(src, out, loud) {
  const af = trim + (loud ? ',loudnorm=I=' + loud + ':TP=-1.5:LRA=11' : '');
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', src, '-af', af, '-ar', '24000', '-ac', '1', '-b:a', '48k', out]);
}

function voiceKokoro(jobs, dir, lang, sayEn) {
  const file = path.join(dir, 'kokoro.json');
  fs.writeFileSync(file, JSON.stringify(jobs.map((j) => ({ text: sayEn(j.text), wav: j.mp3 + '.wav' }))));
  const py = [
    'import json, sys, soundfile as sf', 'from kokoro_onnx import Kokoro',
    'jobs = json.load(open(sys.argv[1])); d = sys.argv[2]',
    "k = Kokoro(d + '/kokoro-v1.0.onnx', d + '/voices-v1.0.bin')",
    "for j in jobs:\n    s, sr = k.create(j['text'], voice=sys.argv[3], speed=1.0, lang='en-us')\n    sf.write(j['wav'], s, sr)",
  ].join('\n');
  execFileSync(uvBin(), ['run', '--quiet', '--python', '3.12', '--with', 'kokoro-onnx', '--with', 'soundfile', 'python', '-c', py, file, process.env.KOKORO_DIR, LANGS[lang].voice], { stdio: ['ignore', 'inherit', 'inherit'] });
  jobs.forEach((j) => toMp3(j.mp3 + '.wav', j.mp3, LANGS[lang].loud));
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
    toMp3(path.join(dir, j.k + '.mp4'), j.mp3);
  });
}

// each line continues the narrator's reference recording (VoxCPM2 continuation: prompt_wav + its text), one model load per call
function voiceVox(jobs, dir, lang) {
  const file = path.join(dir, 'voxcpm.json'), N = process.env.VOXCPM_NARRATORS;
  const nar = JSON.parse(fs.readFileSync(path.join(N, 'narrators.json'), 'utf8')).narrators[LANGS[lang].narrator];
  if (!nar) throw new Error('narrators.json: no narrator ' + LANGS[lang].narrator);
  fs.writeFileSync(file, JSON.stringify({ ref: path.join(N, nar.file), ref_text: nar.ref_text, jobs: jobs.map((j) => ({ text: j.text, wav: j.mp3 + '.wav' })) }));
  const py = [
    'import json, sys, torch, soundfile as sf', 'from voxcpm import VoxCPM',
    'w = json.load(open(sys.argv[1]))',
    'dev = "mps" if torch.backends.mps.is_available() else ("cuda" if torch.cuda.is_available() else "cpu")',
    'm = VoxCPM.from_pretrained("openbmb/VoxCPM2", load_denoiser=False, optimize=False, device=dev)',
    'for i, j in enumerate(w["jobs"]):',
    '    sf.write(j["wav"], m.generate(text=j["text"], prompt_wav_path=w["ref"], prompt_text=w["ref_text"], cfg_value=2.0, inference_timesteps=10), m.tts_model.sample_rate)',
    '    print("  %d/%d" % (i + 1, len(w["jobs"])), flush=True) if (i + 1) % 25 == 0 else None',
  ].join('\n');
  execFileSync(process.env.VOXCPM_PY, ['-c', py, file], { stdio: ['ignore', 'inherit', 'inherit'], env: Object.assign({ HF_HUB_OFFLINE: '1', PYTORCH_ENABLE_MPS_FALLBACK: '1' }, process.env) });
  jobs.forEach((j) => toMp3(j.mp3 + '.wav', j.mp3, LANGS[lang].loud));
}

function voice(list, dir, lang, ctx) {
  const eng = LANGS[lang].engine;
  if (eng === 'say') { checkTurkishVoice(ctx.packs.clip[TR_REF], dir); voiceSay(list, dir); }
  else if (eng === 'kokoro') voiceKokoro(list, dir, lang, sayEnFrom(ctx.html));
  else voiceVox(list, dir, lang);
}

// voices a language's clips; an engine that samples has every clip's length checked, the wrong ones voiced again.
// Returns the pace to keep when this was the language's first full voicing.
function voiceChecked(list, dir, lang, ctx) {
  voice(list, dir, lang, ctx);
  if (!LANGS[lang].check) return null;
  const kept = (ctx.packs.meta.pace || {})[lang];
  const fresh = !kept && list.length >= GATE.sample ? median(list.map((j) => j.text.length / seconds(j.mp3))) : null;
  const pace = kept || fresh;
  let bad = gateBad(list, pace);
  for (let n = 1; bad.length && n <= GATE.tries; n++) {
    console.log(lang + ': ' + bad.length + ' clip(s) with a wrong length, voicing again (' + n + '/' + GATE.tries + '): ' + bad.map((b) => b.j.k + ' ' + b.s.toFixed(1) + ' s').join(', '));
    voice(bad.map((b) => b.j), dir, lang, ctx);
    bad = gateBad(bad.map((b) => b.j), pace);
  }
  if (bad.length) throw new Error(lang + ': still a wrong length after ' + GATE.tries + ' tries, nothing was added: ' + bad.map((b) => b.j.k + ' "' + b.j.text + '" ' + b.s.toFixed(1) + ' s').join('; '));
  return fresh;
}

// every text the app plays, once, with a stable key: "lang|text" → { k, lang, text }
function textsInUse(data) {
  const used = {}, add = (k, lang, text) => { if (text && !used[lang + '|' + text]) used[lang + '|' + text] = { k, lang, text }; };
  if (APP === 'travel') { Object.entries(setClipsOf(data, APP)).forEach(([t, k]) => add(k, langOf(k), t.slice(t.indexOf('|') + 1))); return used; }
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
    const dead = items.filter((it) => !used[langOf(it.k) + '|' + it.text]);
    if (!dead.length) return;
    const bytes = items.reduce((n, it) => n + it.buf.length, 0), deadBytes = dead.reduce((n, it) => n + it.buf.length, 0);
    if (deadBytes >= PRUNE_SHARE * bytes || bytes < PRUNE_SMALL) { files.push(file); clips += dead.length; } else left += dead.length;
  });
  return { files, clips, left };
}
// replace the packs that hold unused clips by new packs of their clips still in use (none kept twice), one per language
// where the app's packs have one
async function pruneUnused(ctx, data) {
  const packs = await readPacks(APP, ctx.key), used = textsInUse(data), st = staleOf(packs, used);
  if (!st.files.length) { console.log('prune: nothing to drop' + (st.left ? ' (' + st.left + ' unused clips wait in big packs)' : '')); return; }
  const kept = new Set(), groups = {}, langOfPack = (f) => (packs.meta.packs.find((p) => p.file === f) || {}).lang || '';
  Object.entries(packs.byPack).forEach(([file, items]) => { if (!st.files.includes(file)) items.forEach((it) => kept.add(langOf(it.k) + '|' + it.text)); });
  st.files.forEach((file) => {
    const g = groups[langOfPack(file)] = groups[langOfPack(file)] || { files: [], items: [] };
    g.files.push(file);
    packs.byPack[file].forEach((it) => { const t = langOf(it.k) + '|' + it.text; if (used[t] && !kept.has(t)) { kept.add(t); g.items.push(it); } });
  });
  for (const [lang, g] of Object.entries(groups)) await addPack(APP, { items: g.items, lang: lang || undefined, replace: g.files }, ctx.key);
  console.log('prune:', st.clips, 'unused clips dropped;', st.files.length, 'pack(s) replaced');
}

(async () => {
  const plain = list(APP).plain, pass = process.env.TRAINER_PASS;
  if (!plain && !pass) throw new Error('TRAINER_PASS is not set');
  const dry = process.argv.includes('--dry'), prune = process.argv.includes('--prune');
  const only = arg('--langs').split(',').filter(Boolean), redo = arg('--redo');
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const data = plain ? JSON.parse(fs.readFileSync(path.join(ROOT, 'dev', 'travel', 'set.json'), 'utf8')) : (await decryptSeed(fs.readFileSync(path.join(ROOT, DATA_FILE), 'utf8'), pass)).data;
  const key = plain ? null : await seedKey(pass);
  const packs = await readPacks(APP, key), ctx = { html, key, packs };
  if (redo && !packs.byPack[redo]) throw new Error(redo + ' is not a shipped pack');
  // with --redo, that pack's texts count as missing so they are voiced again (same keys → the new pack replaces them)
  const have = redo ? new Set([...packs.have].filter((t) => !packs.byPack[redo].some((it) => langOf(it.k) + '|' + it.text === t))) : packs.have;

  const used = textsInUse(data), byLang = {};
  Object.keys(used).forEach((t) => { const j = used[t]; if (!have.has(t) && (!only.length || only.includes(j.lang)) && LANGS[j.lang]) (byLang[j.lang] = byLang[j.lang] || []).push(j); });
  Object.keys(LANGS).forEach((lang) => console.log(lang + ':', (byLang[lang] || []).length, 'missing', ENGINES[LANGS[lang].engine]() ? '' : '(engine not available here: ' + LANGS[lang].engine + ')'));
  if (prune || dry) { const st = staleOf(packs, used); console.log('unused clips to drop:', st.clips, 'in', st.files.length, 'pack(s); kept for now in big packs:', st.left); }
  if (dry) return;

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'voices-'));
  const done = [], waiting = [];
  let made = 0;
  try {
    for (const [lang, jobs] of Object.entries(byLang)) {
      if (!ENGINES[LANGS[lang].engine]()) { waiting.push(lang); continue; }
      jobs.forEach((j) => { j.mp3 = path.join(dir, j.k + '.mp3'); });
      const t0 = Date.now(), pace = voiceChecked(jobs, dir, lang, ctx);
      console.log(lang + ': ' + jobs.length + ' clip(s) in ' + Math.round((Date.now() - t0) / 1000) + ' s');
      done.push({ lang, pace, items: jobs.map((j) => ({ k: j.k, text: j.text, buf: fs.readFileSync(j.mp3) })) });
      if (plain) await save(done.pop()); // travel: a pack per language, kept as soon as it is made (a later failure loses nothing)
    }
    if (done.length) await save({ items: done.flatMap((d) => d.items) }); // interview: one pack for the run
    async function save(p) {
      const extra = p.pace ? { pace: Object.assign({}, list(APP).read().pace, { [p.lang]: Math.round(p.pace * 10) / 10 }) } : {};
      const { added } = await addPack(APP, { items: p.items, lang: plain ? p.lang : undefined, extra }, key);
      console.log(added.file, added.n, 'clips' + (added.lang ? ' (' + added.lang + ')' : ''));
      made++;
    }
    if (waiting.length) console.log('Waiting for a machine with the engine:', waiting.join(', '), '— run this again there.');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  if (prune) await pruneUnused(ctx, data);
  if (APP === 'travel' && (made || prune)) execFileSync(process.execPath, [path.join(__dirname, 'travel.cjs')], { stdio: 'inherit' }); // the page takes the new list
})().catch((e) => { console.error(e.message); process.exit(1); });
