// Runs the app's own pure functions in a tool, read from index.html, so both use one code (e.g. setClips: the clips an
// open set can play, which voices.cjs makes and travel.cjs checks). Such a function sits at the page script's top level
// (two spaces in), uses nothing outside itself but the others named with it, and ends at its own "  }" line.
'use strict';
const fs = require('node:fs');
const path = require('node:path');

function appFns(names, html) {
  html = html || fs.readFileSync(path.resolve(__dirname, '..', '..', 'index.html'), 'utf8');
  const src = names.map((n) => {
    const at = html.indexOf('\n  function ' + n + '(');
    if (at < 0) throw new Error('index.html: function ' + n + ' not found');
    return html.slice(at, html.indexOf('\n  }\n', at) + 4);
  }).join('\n');
  return new Function(src + '\nreturn { ' + names.join(', ') + ' };')();
}
// the target languages an app has (APPS in index.html)
function appTgts(app, html) {
  html = html || fs.readFileSync(path.resolve(__dirname, '..', '..', 'index.html'), 'utf8');
  const m = html.match(new RegExp('\\n    ' + app + ": \\{[^\\n]*?tgts: (\\[[^\\]]*\\])"));
  if (!m) throw new Error('index.html: APPS.' + app + ' not found');
  return JSON.parse(m[1].replace(/'/g, '"'));
}
// every clip an open set can play: { "lang|text": "key.lang" } (setClips in index.html)
function setClipsOf(set, app, html) { return appFns(['slotText', 'setClips'], html).setClips(set, 'tr', appTgts(app, html)); }

module.exports = { appFns, appTgts, setClipsOf };
