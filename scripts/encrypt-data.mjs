#!/usr/bin/env node
/**
 * Encrypts data/results.json → data/results.enc.json (AES-256-GCM, key from PBKDF2-SHA256).
 * The plaintext file stays local (it is git-ignored); only the encrypted file is published.
 *
 * Usage:
 *   HEALTH_SCAN_PASSPHRASE='…' node scripts/encrypt-data.mjs
 *   node scripts/encrypt-data.mjs            # prompts for the passphrase
 *
 * Re-run after every change to results.json. The browser decrypts it in boot.js.
 */
import { readFile, writeFile } from 'node:fs/promises';
import { webcrypto as crypto } from 'node:crypto';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ITERATIONS = 600_000; // OWASP 2023 recommendation for PBKDF2-SHA256
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = path.join(root, 'data/results.json');
const out = path.join(root, 'data/results.enc.json');

async function askPassphrase() {
  if (process.env.HEALTH_SCAN_PASSPHRASE) return process.env.HEALTH_SCAN_PASSPHRASE;
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const p = await rl.question('Passphrase: ');
  rl.close();
  return p;
}

const b64 = (buf) => Buffer.from(buf).toString('base64');

const passphrase = (await askPassphrase()).trim();
if (passphrase.length < 10) {
  console.error('Passphrase too short (min 10 characters).');
  process.exit(1);
}

const plaintext = await readFile(src, 'utf8');
JSON.parse(plaintext); // fail early on invalid JSON

const salt = crypto.getRandomValues(new Uint8Array(16));
const iv = crypto.getRandomValues(new Uint8Array(12));
const baseKey = await crypto.subtle.importKey('raw', new TextEncoder().encode(passphrase), 'PBKDF2', false, ['deriveKey']);
const key = await crypto.subtle.deriveKey(
  { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ITERATIONS },
  baseKey,
  { name: 'AES-GCM', length: 256 },
  false,
  ['encrypt'],
);
const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(plaintext));

const payload = { v: 1, alg: 'AES-256-GCM', kdf: 'PBKDF2-SHA256', iterations: ITERATIONS, salt: b64(salt), iv: b64(iv), data: b64(ct) };
await writeFile(out, JSON.stringify(payload) + '\n');
console.log(`Wrote ${path.relative(root, out)} (${payload.data.length} b64 chars).`);
