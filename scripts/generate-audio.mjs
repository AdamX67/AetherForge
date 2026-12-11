#!/usr/bin/env node
// ============================================================================
//  Renders the full AetherForge soundtrack + SFX bank to public/audio/*.mp3
//  Run:  npm run audio
// ============================================================================
import { mkdir, writeFile, stat } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildTrack, buildSfx, SFX_NAMES, TRACK_NAMES, encodeMp3 } from './audio/compose.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'public', 'audio');

const TRACK_BITRATE = { title: 128, hollow: 128, ember: 128, frost: 128, abyss: 128 };

async function main() {
  await mkdir(out, { recursive: true });
  const only = process.argv[2];
  const jobs = [];

  for (const name of TRACK_NAMES) {
    if (only && only !== 'all' && !name.includes(only)) continue;
    jobs.push({ kind: 'track', name });
  }
  for (const name of SFX_NAMES) {
    if (only && only !== 'all' && !name.includes(only) && only !== 'sfx') continue;
    jobs.push({ kind: 'sfx', name });
  }

  for (const job of jobs) {
    const t0 = Date.now();
    const mix = job.kind === 'track' ? buildTrack(job.name) : buildSfx(job.name);
    const mp3 = encodeMp3(mix, {
      bitrate: job.kind === 'track' ? TRACK_BITRATE[job.name] : 96,
      mono: job.kind === 'sfx',
    });
    const file = join(out, job.kind === 'track' ? `${job.name}.mp3` : `sfx_${job.name}.mp3`);
    await writeFile(file, mp3);
    const { size } = await stat(file);
    const secs = (mix.n / mix.sr).toFixed(1);
    console.log(
      `${job.kind === 'track' ? '♪' : '·'} ${job.name.padEnd(11)} ${secs.padStart(6)}s  ${(size / 1024).toFixed(0).padStart(5)} KB  ${((Date.now() - t0) / 1000).toFixed(1)}s`,
    );
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
