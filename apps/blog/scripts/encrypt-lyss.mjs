#!/usr/bin/env node
// Encrypts the locked parts of /lyss: the letter's polaroid photos and the
// sections after the letter (their text and images). The page can only show
// them once the mikka-api worker hands over the key, which it does only for
// the right birthday (see apps/api/src/routes/photo-unlock.ts).
//
//   PHOTO_KEY=<base64 32 bytes> node scripts/encrypt-lyss.mjs <vault.json> <out-dir>
//
// vault.json lives outside the repo (the repo is public) and looks like:
//   { "letterPhotos": ["letter/1.jpeg", ...],
//     "chapters": [ { "kind": "title", ... },
//                   { "kind": "photos", "photos": ["../wishu/IMG_0009.jpeg", ...] },
//                   { "kind": "places", "places": [{ "image": "france/01.jpg", ... }] } ] }
// Image paths are relative to vault.json. Every image is auto-oriented,
// stripped of metadata (GPS included) and resized before encrypting.
//
// Make a key with `openssl rand -base64 32` and store the same value as the
// worker secret LYSS_PHOTO_KEY. Never commit it. Output, per file: 12-byte IV
// followed by the AES-256-GCM ciphertext.

import { webcrypto as crypto } from "node:crypto";
import { readFile, writeFile, mkdir, rm, mkdtemp } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import os from "node:os";
import path from "node:path";

const [vaultFile, outDir] = process.argv.slice(2);
const rawKey = Buffer.from(process.env.PHOTO_KEY?.trim() ?? "", "base64");
if (!vaultFile || !outDir || rawKey.length !== 32) {
  console.error("usage: PHOTO_KEY=<base64 32 bytes> node encrypt-lyss.mjs <vault.json> <out-dir>");
  process.exit(1);
}

const key = await crypto.subtle.importKey("raw", rawKey, "AES-GCM", false, ["encrypt"]);
const base = path.dirname(path.resolve(vaultFile));
const vault = JSON.parse(await readFile(vaultFile, "utf8"));
const tmp = await mkdtemp(path.join(os.tmpdir(), "lyss-"));
await mkdir(outDir, { recursive: true });

async function seal(bytes, name) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, bytes));
  const out = new Uint8Array(iv.length + ct.length);
  out.set(iv, 0);
  out.set(ct, iv.length);
  await writeFile(path.join(outDir, name), out);
}

// Clean JPEG of a source image, then encrypt it as <name>.
async function sealImage(rel, name) {
  const jpg = path.join(tmp, `${name}.jpg`);
  execFileSync("magick", [
    path.resolve(base, rel), "-auto-orient", "-strip", "-resize", "900x900>", "-quality", "80", jpg,
  ]);
  const [w, h] = execFileSync("magick", ["identify", "-format", "%w %h", jpg], { encoding: "utf8" })
    .trim()
    .split(" ")
    .map(Number);
  await seal(await readFile(jpg), name);
  return { w, h };
}

try {
  const photos = [];
  for (const [i, rel] of (vault.letterPhotos ?? []).entries()) {
    photos.push({ n: i + 1, ...(await sealImage(rel, `${i + 1}.bin`)) });
  }

  let w = 0;
  let f = 0;
  const chapters = [];
  for (const c of vault.chapters ?? []) {
    if (c.kind === "photos") {
      const list = [];
      for (const rel of c.photos) {
        const name = `w${++w}.bin`;
        list.push({ src: name, ...(await sealImage(rel, name)) });
      }
      chapters.push({ ...c, photos: list });
    } else if (c.kind === "places") {
      const list = [];
      for (const p of c.places) {
        const name = `f${String(++f).padStart(2, "0")}.bin`;
        await sealImage(p.image, name);
        list.push({ ...p, image: name });
      }
      chapters.push({ ...c, places: list });
    } else {
      chapters.push(c);
    }
  }
  const hasChapters = chapters.length > 0;
  if (hasChapters) await seal(new TextEncoder().encode(JSON.stringify(chapters)), "chapters.bin");

  const manifest = { cipher: "AES-256-GCM", photos, ...(hasChapters ? { chapters: "chapters.bin" } : {}) };
  await writeFile(path.join(outDir, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
  console.log(
    `encrypted ${photos.length} letter photos, ${chapters.length} sections, ${w + f} section images -> ${outDir}`,
  );
} finally {
  await rm(tmp, { recursive: true, force: true });
}
