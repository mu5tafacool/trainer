// Seed helpers shared by tests and build tools. Mirrors index.html (deriveRaw / decryptAnswers).
// The passphrase is never stored: callers pass it in (tests read it from TRAINER_PASS).
// The interview set ships in its own file beside index.html, DATA_FILE: { seed: {v, n, s, p?, i, c}, audio: {v, packs, n} }
// (only where a set ships; the code alone has none). These helpers take and return that file's text.
'use strict';
const fs = require('node:fs');
const { webcrypto: crypto } = require('node:crypto');

const DATA_FILE = 'data.json';
const NO_PACKS = { v: 'none', packs: [], n: 0 };
const dataText = (d) => JSON.stringify(d) + '\n';
const b64d = (s) => Uint8Array.from(Buffer.from(s, 'base64'));
const b64e = (u) => Buffer.from(u).toString('base64');
const answersOf = (data) => (Array.isArray(data.answers) ? Object.fromEntries(data.answers.map((a) => [a._id, a])) : data.answers);

function readSeedMeta(text) {
  const d = JSON.parse(text);
  if (!d.seed) throw new Error(DATA_FILE + ': no seed');
  return d.seed;
}

// How a seed turns the passphrase into key material, named by its p field, so each seed carries its own rule
// (index.html keeps the same table). 1 (no p): only letters and digits count, case ignored. 2: exactly as typed.
const PASS_RULES = { 1: (pass) => String(pass).toLowerCase().replace(/[^0-9a-z]/g, ''), 2: (pass) => String(pass).normalize('NFC') };
const PASS_RULE = 2, PASS_MIN = 25; // the rule and the shortest passphrase a new key gets

// why a passphrase can't be a new key (null when it can); it says how long the passphrase is, never what it is
function passProblem(pass) {
  const t = PASS_RULES[PASS_RULE](pass), n = [...t].length;
  if (n < PASS_MIN) return n + ' characters; at least ' + PASS_MIN + ' are needed';
  if (t.trim() !== t) return 'a space at the start or end would be part of it';
  return null;
}

async function deriveKey(pass, meta, usages) {
  const norm = PASS_RULES[meta.p || 1](pass);
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(norm), 'PBKDF2', false, ['deriveBits']);
  const raw = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: b64d(meta.s), iterations: meta.n, hash: 'SHA-256' }, base, 256);
  return crypto.subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, usages);
}

async function decryptSeed(text, pass) {
  const meta = readSeedMeta(text);
  const key = await deriveKey(pass, meta, ['decrypt']);
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64d(meta.i) }, key, b64d(meta.c));
  return { meta, data: JSON.parse(new TextDecoder().decode(pt)) };
}

// the file's text with its seed replaced by data sealed with key; the pack list stays (none in a new file)
function sealSeed(text, key, data, head) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  return crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(data))).then((ct) => {
    const d = text ? JSON.parse(text) : { audio: NO_PACKS };
    d.seed = Object.assign({}, head, { i: b64e(iv), c: b64e(new Uint8Array(ct)) });
    return dataText(d);
  });
}

// Re-encrypts data with the same salt, iteration count and passphrase rule (so the stored device key stays valid)
// and a fresh IV; returns the file's new text.
async function encryptSeed(text, pass, data, version) {
  const meta = readSeedMeta(text);
  return sealSeed(text, await deriveKey(pass, meta, ['encrypt']), data, Object.assign({ v: version, n: meta.n, s: meta.s }, meta.p ? { p: meta.p } : {}));
}

// data sealed under a fresh salt: rule p (today's unless given; 1, the oldest, writes no p), n PBKDF2 rounds; into
// text's file when given, else a new file without packs
async function freshSeed(pass, data, version, { p = PASS_RULE, n = 200000, text = null } = {}) {
  const head = Object.assign({ v: version, n, s: b64e(crypto.getRandomValues(new Uint8Array(16))) }, p > 1 ? { p } : {});
  return sealSeed(text, await deriveKey(pass, head, ['encrypt']), data, head);
}

// Encrypts data under a new passphrase: a fresh salt and today's rule, so every device's stored key stops fitting
// and each asks for the new passphrase once. Returns the file's new text.
async function rekeySeed(text, pass, data, version) {
  const problem = passProblem(pass); if (problem) throw new Error('new passphrase: ' + problem);
  return freshSeed(pass, data, version, { n: readSeedMeta(text).n, text });
}

// The next seed version: the content of data, hist keeping every line id of prev, the version it replaces (so lines
// a device deleted don't come back), order getting the new version.
function nextVersion(data, prev = data) {
  const from = prev.v, to = 'v' + (Number(String(from).slice(1)) + 1), ids = [];
  Object.values(answersOf(prev)).forEach((a) => a.lines.forEach((l) => ids.push(l.id)));
  return Object.assign({}, data, { v: to, hist: Object.assign({}, data.hist || {}, { [from]: ids }), order: (data.order || []).concat(to) });
}

module.exports = { DATA_FILE, NO_PACKS, dataText, readSeedMeta, deriveKey, decryptSeed, encryptSeed, freshSeed, rekeySeed, nextVersion, passProblem, answersOf, readFile: (p) => fs.readFileSync(p, 'utf8') };
