// Voice packs, one place for the tools and tests: the format, and where each app keeps its list of packs.
// A pack's plaintext = uint32 BE header length + JSON header {voice, type, items:[{k, text, off, len}]} + clip bytes;
// k = "<key>.<lang>", text = the exact text the app looks the clip up by ("lang|text").
// interview: the file is IV(12) + AES-GCM(seed key, plaintext); its list is the audio-meta script in index.html.
// travel: the set is open, so are its packs (the plaintext as it is, list.plain); one pack per language (list entry "lang"),
//   so a phone downloads only the languages it plays. Its list is dev/travel/audio-meta.json; travel.cjs puts it into travel.html.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { webcrypto: crypto, createHash } = require('node:crypto');
const { readSeedMeta, deriveKey } = require('./seed.cjs');

const ROOT = path.resolve(__dirname, '..', '..');
const META_RE = /<script id="audio-meta" type="application\/json">([\s\S]*?)<\/script>/;
const INDEX = path.join(ROOT, 'index.html'), TRAVEL_META = path.join(ROOT, 'dev', 'travel', 'audio-meta.json');

const LISTS = {
  interview: {
    plain: false,
    read: () => JSON.parse(fs.readFileSync(INDEX, 'utf8').match(META_RE)[1]),
    write: (meta) => fs.writeFileSync(INDEX, fs.readFileSync(INDEX, 'utf8').replace(META_RE, () => '<script id="audio-meta" type="application/json">' + JSON.stringify(meta) + '</script>')),
  },
  travel: {
    plain: true,
    read: () => (fs.existsSync(TRAVEL_META) ? JSON.parse(fs.readFileSync(TRAVEL_META, 'utf8')) : { v: 'none', plain: true, packs: [], n: 0 }),
    write: (meta) => fs.writeFileSync(TRAVEL_META, JSON.stringify(meta, null, 1) + '\n'),
  },
};
function list(app) { if (!LISTS[app]) throw new Error('no such app: ' + app); return LISTS[app]; }

// the interview packs' key, from the passphrase (never stored) and the seed's salt
function seedKey(pass) { return deriveKey(pass, readSeedMeta(fs.readFileSync(INDEX, 'utf8')), ['encrypt', 'decrypt']); }

function itemsOf(pt) {
  const hl = pt.readUInt32BE(0), hdr = JSON.parse(pt.subarray(4, 4 + hl).toString());
  return hdr.items.map((it) => ({ k: it.k, text: it.text, buf: pt.subarray(4 + hl + it.off, 4 + hl + it.off + it.len) }));
}
async function open(app, buf, key) {
  if (list(app).plain) return buf;
  return Buffer.from(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: buf.subarray(0, 12) }, key, buf.subarray(12)));
}
const langOf = (k) => k.split('.').pop();

// every shipped pack of the app: its clips by file, the "lang|text" it covers, each clip by key
async function readPacks(app, key) {
  const meta = list(app).read(), byPack = {}, have = new Set(), clip = {};
  for (const p of meta.packs) {
    byPack[p.file] = itemsOf(await open(app, fs.readFileSync(path.join(ROOT, p.file)), key));
    byPack[p.file].forEach((it) => { have.add(langOf(it.k) + '|' + it.text); clip[it.k] = it; });
  }
  return { meta, byPack, have, clip };
}

// a pack's plaintext from its clips [{k, text, buf}], and its file name (from the content, so the same clips make the same file)
function packBytes(items, voice) {
  const hdrItems = [];
  let off = 0;
  items.forEach((it) => { hdrItems.push({ k: it.k, text: it.text, off, len: it.buf.length }); off += it.buf.length; });
  const hdr = Buffer.from(JSON.stringify({ voice, type: 'audio/mpeg', items: hdrItems }));
  const len = Buffer.alloc(4); len.writeUInt32BE(hdr.length, 0);
  const plain = Buffer.concat([len, hdr].concat(items.map((it) => it.buf)));
  const h = createHash('sha256').update(plain).digest('hex').slice(0, 10);
  return { plain, file: 'audio-' + h + '.bin', v: 'p-' + h };
}

/* writes one new pack (items: [{k, text, buf}], one language when lang is given), reads it back the way the app does,
   then updates the list: drops the packs in replace (and their files), adds the new one, sets n and v. */
async function addPack(app, { items, lang, replace = [], voice, extra = {} }, key) {
  const L = list(app), meta = L.read();
  replace.forEach((f) => { if (!meta.packs.some((p) => p.file === f)) throw new Error(f + ' is not a shipped pack'); });
  let added = null;
  if (items.length) {
    items.forEach((it) => { if (!/^[\w~-]+\.[a-z]{2}$/.test(it.k) || !it.text || (lang && langOf(it.k) !== lang)) throw new Error('bad item ' + JSON.stringify(it.k)); });
    const { plain, file: name, v } = packBytes(items, voice || meta.voice);
    if (meta.packs.some((p) => p.file === name)) throw new Error(name + ' is already registered');
    let file = plain;
    if (!L.plain) {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      file = Buffer.concat([Buffer.from(iv), Buffer.from(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plain))]);
    }
    fs.writeFileSync(path.join(ROOT, name), file);
    const back = itemsOf(await open(app, fs.readFileSync(path.join(ROOT, name)), key));
    back.forEach((it, i) => { if (!it.buf.equals(items[i].buf)) throw new Error('round trip failed at ' + it.k); });
    added = Object.assign({ file: name, v, n: items.length }, lang ? { lang } : {});
  }
  meta.packs = meta.packs.filter((p) => !replace.includes(p.file));
  if (added) meta.packs.push(added);
  Object.assign(meta, extra);
  if (L.plain) meta.plain = true;
  meta.n = meta.packs.reduce((n, p) => n + p.n, 0);
  meta.v = meta.packs.length ? 'a-' + createHash('sha256').update(meta.packs.map((p) => p.v).join(',')).digest('hex').slice(0, 10) : 'none';
  L.write(meta);
  replace.forEach((f) => fs.rmSync(path.join(ROOT, f)));
  return { added, meta };
}

module.exports = { ROOT, list, seedKey, readPacks, addPack, packBytes, langOf, itemsOf };
