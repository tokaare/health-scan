# Health scan

A one-page lab-results dashboard ("Glass Medbay" style): static HTML/CSS/JS, no build step.

The results are published only in encrypted form (`data/results.enc.json`, AES-256-GCM with a
PBKDF2-SHA256 key, 600k iterations). They are decrypted in the browser when the right passphrase
is entered on the start screen. The plaintext `data/results.json` is git-ignored and never committed.

## Update the data

1. Edit `data/results.json` locally.
2. Re-encrypt: `node scripts/encrypt-data.mjs` (asks for the passphrase).
3. Commit and push `data/results.enc.json`.

## Run locally

```
python3 -m http.server 8765
```

Then open http://127.0.0.1:8765 (decryption needs HTTPS or localhost).
