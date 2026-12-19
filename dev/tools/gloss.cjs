// d69 word box: checks the travel set's dictionary (dev/travel/set.json, "gloss") with the app's own lookup
// (the code between gloss:start and gloss:end in index.html), so the check and the app split a sentence the same way.
// Errors (the build stops): a word of a sentence with no entry, an entry without karşılık or okunuş, an okunuş with letters
// Turkish does not have, a line entry that does not fit its line, a Tanışma job or hobby without the language. Warnings: entries no sentence uses (yet).
// Usage: node dev/tools/gloss.cjs            check, print a summary
//        node dev/tools/gloss.cjs --md es    the tables for the review doc (Parçalar, Kelimeler, Satıra göre)
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.resolve(__dirname, '..', '..');

function lookup(html) {
  const m = /\/\* gloss:start[\s\S]*?\*\/([\s\S]*?)\/\* gloss:end \*\//.exec(html);
  if (!m) throw new Error('gloss.cjs: gloss:start … gloss:end not found in index.html');
  return new Function(m[1] + '\nreturn { glossToks: glossToks, glossUnits: glossUnits };')();
}
const OK = /^[a-zçğıöşü ≈'"…-]+$/;

// every form a line can take in one language: its own (and "~f"); a Tanışma line with each job or hobby of the lists in
// both forms, a job's own sentence (öğrenci), the word before a city in each of its forms (me.forms); the speaker's name
// and city are left out (not in the dictionary)
function texts(set, l, lang) {
  const base = [l[lang], l[lang + '~f']].filter(Boolean), both = (v) => (Array.isArray(v) ? v : [v]);
  if (!l.need) return base;
  const strip = (t) => t.replace(/\{(name|city)(:\w+)?\}/g, '');
  const de = (t) => { const m = /\{city:(\w+)\}/.exec(t), w = m && ((set.me.forms || {})[m[1]] || {})[lang]; return w ? w.map((x) => t.replace(m[0], x.trim())) : [t]; };
  if (l.need === 'job') return set.me.job.flatMap((j) => (j.line ? both(j.line[lang]) : both(j[lang]).map((f) => strip(l[lang]).replace('{job}', f))));
  if (l.need === 'hobby') return set.me.hobby.flatMap((h) => both(h[lang]).map((f) => strip(l[lang]).replace('{hobby}', f)));
  return base.flatMap(de).map(strip);
}

function check(set, html) {
  const { glossUnits } = lookup(html || fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8'));
  const errors = [], warnings = [], count = {};
  const lines = Object.values(set.answers).flatMap((a) => a.lines);
  for (const [src, pairs] of Object.entries(set.gloss || {})) for (const [lang, G] of Object.entries(pairs)) {
    const tag = src + '→' + lang, used = new Set(), seen = new Set();
    for (const kind of ['k', 'p']) for (const [key, e] of Object.entries(G[kind] || {})) {
      if (!Array.isArray(e) || !e[0] || !e[1]) errors.push(`${tag} ${key}: okunuş and karşılık are needed`);
      else if (!OK.test(e[0])) errors.push(`${tag} ${key}: okunuş has letters Turkish does not have: ${e[0]}`);
    }
    for (const l of lines) for (const text of texts(set, l, lang)) {
      for (const u of glossUnits(text, lang, G, l.id)) {
        used.add(u.kind + ':' + u.key);
        if (u.kind === 'p') u.words.forEach((w) => used.add('k:' + w));
        if (!u.e && !seen.has(u.key)) { seen.add(u.key); errors.push(`${tag} ${l.id}: no entry for "${u.key}" (${text})`); }
        if (u.words) u.words.filter((w) => !(G.k || {})[w]).forEach((w) => errors.push(`${tag} phrase "${u.key}": its word "${w}" has no entry`));
      }
    }
    for (const [lid, own] of Object.entries(G.s || {})) {
      const l = lines.find((x) => x.id === lid);
      for (const key of Object.keys(own)) if (!l || !texts(set, l, lang).some((t) => glossUnits(t, lang, G, lid).some((u) => u.key === key))) errors.push(`${tag} ${lid}: line entry "${key}" does not fit the line`);
    }
    for (const x of [...set.me.job, ...set.me.hobby]) if (!(x.line || x)[lang]) errors.push(`${tag} Tanışma list: "${x.id}" has no ${lang}`);
    for (const kind of ['k', 'p']) Object.keys(G[kind] || {}).filter((k) => !used.has(kind + ':' + k)).forEach((k) => warnings.push(`${tag} not used yet: ${k}`));
    count[lang] = { k: Object.keys(G.k || {}).length, p: Object.keys(G.p || {}).length, s: Object.values(G.s || {}).reduce((n, o) => n + Object.keys(o).length, 0) };
  }
  return { errors, warnings, count };
}

function md(set, lang, src = 'tr') {
  const G = set.gloss[src][lang], row = (a) => '| ' + a.map((x) => String(x || '').replace(/\|/g, '/')).join(' | ') + ' |';
  const P = Object.entries(G.p || {}), K = Object.entries(G.k || {}).sort((a, b) => a[0].localeCompare(b[0], lang)), S = Object.entries(G.s || {}).flatMap(([lid, o]) => Object.entries(o).map(([k, v]) => [k, lid, v]));
  return [`### Parçalar (${P.length})`, '', row(['Parça', 'Okunuş', 'Karşılık', 'Not']), row(['---', '---', '---', '---']), ...P.map(([k, e]) => row([k, ...e])), '',
    `### Kelimeler (${K.length})`, '', row(['Kelime', 'Okunuş', 'Karşılık', 'Not']), row(['---', '---', '---', '---']), ...K.map(([k, e]) => row([k, ...e])),
    ...(S.length ? ['', `### Satıra göre (${S.length})`, '', row(['Kelime', 'Satır', 'O satırdaki karşılık']), row(['---', '---', '---']), ...S.map(row)] : [])].join('\n');
}

module.exports = { check, md, lookup };
if (require.main === module) {
  const set = JSON.parse(fs.readFileSync(path.join(ROOT, 'dev/travel/set.json'), 'utf8')), i = process.argv.indexOf('--md');
  if (i > 0) { console.log(md(set, process.argv[i + 1])); process.exit(0); }
  const r = check(set);
  r.warnings.forEach((w) => console.warn('uyarı: ' + w));
  r.errors.forEach((e) => console.error('hata: ' + e));
  console.log('gloss', JSON.stringify(r.count), r.errors.length ? r.errors.length + ' error(s)' : 'ok');
  process.exit(r.errors.length ? 1 : 0);
}
