# Security notes

This repository is public and GitHub Pages serves `main`. This page says what must stay private, what is public on purpose, and which risks are accepted. The short rules that every change must follow are in [CLAUDE.md](../CLAUDE.md#rules); this page gives the reasons.

## What is protected

- **The interview answer set**: every answer sentence, its Turkish form, notes, keywords and patterns.
- **Company and product names**, and the set's own terms (tools, abbreviations, how dictation writes them). They live in the encrypted seed (`data.terms`), never in code, tests, comments, commit messages or PR text. Tests use made-up sentences and terms.
- **The passphrase.** It is never written to a file, env file, commit, setting or chat. Only the owner types it, into the private runner in a terminal.
- **Everything in the private data repo**: plain seeds, change files, real-sentence fixtures, voice sources and the leak-scan name list. Nothing from it is copied here in plain text, not even as an example.

## Public on purpose

- The app code (`index.html`, `sw.js`, `dev/`), the manifests and the screenshots (Settings only, no answer text).
- `data.json` and the interview `audio-*.bin` packs: encrypted, so a copy of the repo shows only the empty screen.
- The travel app (`travel.html`, `dev/travel/set.json`, its audio packs): an open set, public by the owner's choice.

## Encryption in short

`data.json` holds the seed encrypted with AES-GCM. The key comes from the passphrase with PBKDF2-SHA256 (200,000 rounds, random salt); new keys need a passphrase of at least 25 characters. Interview voice packs are encrypted with the same key (12-byte IV + AES-GCM). Decryption happens only in the browser; no server sees the passphrase or the sentences.

## Accepted risks

- **An unlocked device can read the set.** After the first unlock the app keeps the key and the sentences in browser storage so it opens without asking again. Encrypting them there would not protect from someone holding the device, so this is accepted.
- **The progress code (`MT1:…`) is plain base64** and contains the sentences. It is meant for moving progress between the owner's own devices; don't paste it anywhere public.
- **The encryption only hides the set.** Anyone can download `data.json`; its safety rests on the passphrase's length.

## Checks before publishing

1. The full Playwright suite passes before and after the change (with the passphrase, so the real-set tests run).
2. The private leak scan (`tools/leakscan.cjs` in the private data repo) reports 0 findings. It searches the working tree and the branch history for the private names and sentences.
3. Sentence changes go only through the private publish script, which runs both checks itself.

## If something leaks

1. Don't add more commits that mention it. Tell the owner.
2. Remove it from the branch. If it was pushed, rewrite the history (or recreate the repo, as was done once) and force-push only with the owner's OK; a merged leak on `main` is public at once, so treat it as seen.
3. If the passphrase leaked: pick a new one, re-encrypt the seed and the packs with a new key, and publish. This protects only what comes after: everything encrypted with the old passphrase counts as seen. Old encrypted files are also removed from the history (only with the owner's OK), but copies taken before cannot be called back.
4. Add the leaked words to the private leak-scan list so the same thing is caught next time.
