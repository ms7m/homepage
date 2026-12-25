#!/usr/bin/env node
// Encrypts photos for a letter page. The page can only show them once the
// mikka-api worker hands over the key, which it does only for the right
// birthday (see apps/api/src/routes/photo-unlock.ts). The key itself is a
// random 256-bit AES key, so the public .bin files cannot be brute-forced
// offline by guessing dates.
//
//   PHOTO_KEY=<base64 32 bytes> node scripts/encrypt-photos.mjs <out-dir> <img...>
//
// Make a key with `openssl rand -base64 32`, and store the same value as the
// worker secret LYSS_PHOTO_KEY. Never commit it.
//
// Inputs should already be resized, auto-oriented and metadata-stripped JPEGs.
// For each image it writes <n>.bin (12-byte IV + AES-GCM ciphertext) and a
// manifest.json with the photo dimensions. The locked-state previews
// (<n>-blur.jpg, a few pixels wide) are made separately with ImageMagick.

import { webcrypto as crypto } from "node:crypto";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import path from "node:path";

const [outDir, ...images] = process.argv.slice(2);
const rawKey = Buffer.from(process.env.PHOTO_KEY?.trim() ?? "", "base64");
if (!outDir || images.length === 0 || rawKey.length !== 32) {
  console.error("usage: PHOTO_KEY=<base64 32 bytes> node encrypt-photos.mjs <out-dir> <img...>");
  process.exit(1);
}

const key = await crypto.subtle.importKey("raw", rawKey, "AES-GCM", false, ["encrypt"]);

await mkdir(outDir, { recursive: true });
const photos = [];
for (const [i, file] of images.entries()) {
  const n = i + 1;
  const bytes = await readFile(file);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, bytes));
  const out = new Uint8Array(iv.length + ct.length);
  out.set(iv, 0);
  out.set(ct, iv.length);
  await writeFile(path.join(outDir, `${n}.bin`), out);
  const [w, h] = execFileSync("magick", ["identify", "-format", "%w %h", file], { encoding: "utf8" })
    .trim()
    .split(" ")
    .map(Number);
  photos.push({ n, w, h });
}

const manifest = { cipher: "AES-256-GCM", photos };
await writeFile(path.join(outDir, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
console.log(`encrypted ${photos.length} photos -> ${outDir}`);
