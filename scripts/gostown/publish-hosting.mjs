import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

// Publish the built Gostown chunks for fast CDN loading: jsDelivr refuses packages over 50MB and files over
// 20MB, so the chunks are split across fresh orphan branches (each <= 48MB of files, each file <= 19MB)
// and a chunk over the per-file limit is split into byte-range parts the client concatenates.
// Fresh branch names per run avoid jsDelivr's 12h branch cache. The manifest is pushed alone to the stable
// `assets5` branch and served from raw so clients always read the fresh chunk URLs.
// Usage: node scripts/gostown/publish-hosting.mjs <manifest-path>

const repo = process.env.GITHUB_REPOSITORY;
const runId = process.env.GITHUB_RUN_ID || `${Date.now()}`;
const manifestPath = process.argv[2] || 'static/games/gostown-0.2.0/manifest.json';
if (!repo) {
  throw new Error('GITHUB_REPOSITORY is required');
}
const absManifest = resolve(manifestPath);
const outDir = dirname(absManifest);
const manifest = JSON.parse(readFileSync(absManifest, 'utf8'));
const version = manifest.version;
const dir = `static/games/${version}/`;

const FILE_LIMIT = 19 * 1024 * 1024; // hold every published file under jsDelivr's 20MB limit
const PART_BYTES = 15 * 1024 * 1024; // split an oversized chunk into parts under the limit
const BRANCH_BUDGET = 48 * 1024 * 1024; // < jsDelivr's 50MB package limit

function git(...args) {
  execFileSync('git', args, { stdio: 'inherit' });
}

function pushOrphanBranch(branch, files, message) {
  if (files.length === 0) {
    return;
  }
  git('checkout', '--orphan', branch);
  git('reset');
  git('add', '-f', ...files);
  git('commit', '--no-verify', '-m', message);
  git('push', '--no-verify', 'origin', `HEAD:${branch}`, '--force');
}

// A chunk over jsDelivr's 20MB per-file limit is split into byte-range parts (each under the limit);
// the client downloads the parts and concatenates them before verifying the whole zip.
const partFiles = new Map();
for (const chunks of Object.values(manifest.chunks)) {
  for (const chunk of chunks) {
    if (chunk.bytes <= FILE_LIMIT) {
      continue;
    }
    const bytes = readFileSync(join(outDir, chunk.file));
    const parts = [];
    for (let offset = 0, index = 0; offset < bytes.length; offset += PART_BYTES, index += 1) {
      const partFile = `${chunk.file}.part${index}`;
      const partBytes = bytes.subarray(offset, offset + PART_BYTES);
      writeFileSync(join(outDir, partFile), partBytes);
      parts.push({ bytes: partBytes.length, file: partFile });
    }
    partFiles.set(chunk.file, parts);
  }
}

const groups = [];
let current = { bytes: 0, files: [] };
let chunkCount = 0;

for (const chunks of Object.values(manifest.chunks)) {
  for (const chunk of chunks) {
    chunkCount += 1;
    if (current.bytes + chunk.bytes > BRANCH_BUDGET && current.files.length > 0) {
      groups.push(current);
      current = { bytes: 0, files: [] };
    }
    current.files.push(chunk);
    current.bytes += chunk.bytes;
  }
}
if (current.files.length > 0) {
  groups.push(current);
}

const published = [];
for (let index = 0; index < groups.length; index += 1) {
  const branch = `assets5-${runId}-${index}`;
  const group = groups[index];
  const files = group.files.flatMap((chunk) =>
    partFiles.has(chunk.file)
      ? partFiles.get(chunk.file).map((part) => `${dir}${part.file}`)
      : [`${dir}${chunk.file}`],
  );
  pushOrphanBranch(branch, files, `chore: publish gostown chunks ${branch}`);
  for (const chunk of group.files) {
    const parts = partFiles.get(chunk.file);
    if (parts) {
      chunk.parts = parts.map((part) => ({
        bytes: part.bytes,
        url: `https://cdn.jsdelivr.net/gh/${repo}@${branch}/${dir}${part.file}`,
      }));
      delete chunk.url;
    } else {
      chunk.url = `https://cdn.jsdelivr.net/gh/${repo}@${branch}/${dir}${chunk.file}`;
    }
  }
  published.push({
    branch,
    bytes: group.bytes,
    files: files.length,
    split: group.files.filter((chunk) => partFiles.has(chunk.file)).map((chunk) => chunk.file),
  });
}

writeFileSync(absManifest, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

// The manifest alone on the stable branch, served from raw (always fresh; chunk urls point at jsDelivr).
pushOrphanBranch('assets5', [`${dir}manifest.json`], 'chore: publish the gostown manifest');

console.log(
  JSON.stringify(
    {
      at: new Date().toISOString(),
      branches: published,
      chunkCount,
      manifest: `https://raw.githubusercontent.com/${repo}/assets5/${dir}manifest.json`,
      splitChunks: [...partFiles.keys()],
      version,
    },
    null,
    2,
  ),
);
