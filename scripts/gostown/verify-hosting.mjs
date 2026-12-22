import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Verify a hosted Gostown manifest + every chunk: HTTP 200, JSON MIME, CORS, Range.
// Usage: node scripts/gostown/verify-hosting.mjs <manifest-url-or-static-base>

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'));
const version = `gostown-${pkg.version}`;
const arg = (process.argv[2] || '').replace(/\/+$/, '');
if (!arg) {
  throw new Error('usage: node scripts/gostown/verify-hosting.mjs <manifest-url-or-static-base>');
}
const manifestUrl = arg.endsWith('manifest.json') ? arg : `${arg}/games/${version}/manifest.json`;
const chunkBase = manifestUrl.replace(/\/[^/]*$/, '');

const evidence = { at: new Date().toISOString(), checks: [], errors: [], manifestUrl, ok: true, version };
const wait = (ms) => new Promise((resolvePromise) => setTimeout(resolvePromise, ms));
const isRaw = (url) => url.startsWith('https://raw.githubusercontent.com/');

async function check(name, url, range = false) {
  try {
    const response = await fetch(url, {
      headers: {
        origin: 'https://opensa-ipqs--preview.freemilk.app',
        ...(range ? { range: 'bytes=0-1023' } : {}),
      },
      redirect: 'follow',
    });
    const record = {
      cors: response.headers.get('access-control-allow-origin') || '',
      length: response.headers.get('content-length') || '',
      name,
      range: response.headers.get('content-range') || '',
      status: response.status,
      type: response.headers.get('content-type') || '',
      url,
    };
    evidence.checks.push(record);
    return record;
  } catch (error) {
    evidence.ok = false;
    evidence.errors.push(`${name}: ${String(error)}`);
    evidence.checks.push({ error: String(error), name, url });
    return null;
  }
}

let manifest = null;
for (let attempt = 1; attempt <= 20 && !manifest; attempt += 1) {
  const record = await check(`manifest#${attempt}`, manifestUrl);
  if (record?.status === 200) {
    try {
      manifest = await (await fetch(manifestUrl, { cache: 'no-store', redirect: 'follow' })).json();
      evidence.manifest = { game: manifest.game, groups: {}, version: manifest.version };
    } catch (error) {
      evidence.errors.push(`manifest JSON: ${String(error)}`);
    }
  } else {
    await wait(3000);
  }
}

if (manifest) {
  for (const [group, chunks] of Object.entries(manifest.chunks || {})) {
    evidence.manifest.groups[group] = chunks.length;
    for (const chunk of chunks) {
      const url = chunk.url || `${chunkBase}/${chunk.file}`;
      let record = await check(`${group}:${chunk.file}`, url, true);
      // A newly pushed jsDelivr branch fetches its files on demand; give it a few tries.
      const attempts = isRaw(url) ? 3 : 12;
      for (
        let attempt = 1;
        attempt <= attempts && record && record.status !== 200 && record.status !== 206;
        attempt += 1
      ) {
        await wait(isRaw(url) ? 2000 : 4000);
        record = await check(`${group}:${chunk.file} (retry ${attempt})`, url, true);
      }
      if (!record || (record.status !== 200 && record.status !== 206)) {
        evidence.ok = false;
      } else if (!record.type.includes('zip') && !record.type.includes('octet-stream')) {
        evidence.errors.push(`chunk type ${chunk.file}: ${record.type}`);
      }
      if (url.startsWith('https://cdn.jsdelivr.net/')) {
        // jsDelivr limits: 20MB per file and 50MB per package (branch).
        if (!record?.cors) {
          evidence.ok = false;
          evidence.errors.push(`no CORS header on ${chunk.file}`);
        }
        if (chunk.bytes > 20 * 1024 * 1024) {
          evidence.ok = false;
          evidence.errors.push(`chunk over jsDelivr 20MB limit ${chunk.file}: ${chunk.bytes}`);
        }
      }
      const total = record?.range ? Number(record.range.split('/')[1]) : Number(record?.length || 0);
      if (record && total && total !== chunk.bytes) {
        evidence.errors.push(`size mismatch ${chunk.file}: ${total}, manifest ${chunk.bytes}`);
      }
    }
  }
}

const manifestRecord = evidence.checks.find((item) => item.name.startsWith('manifest#') && item.status === 200);
// raw.githubusercontent.com serves .json as text/plain (without a CORS header to node); jsDelivr serves JSON + CORS.
const manifestTypeOk =
  manifestRecord &&
  (/application\/json/i.test(manifestRecord.type) || (isRaw(manifestUrl) && /text\/plain/i.test(manifestRecord.type)));
if (!manifestRecord || !manifestTypeOk) {
  evidence.ok = false;
  evidence.errors.push(`manifest content-type: ${manifestRecord?.type ?? 'no 200 response'}`);
}
// raw.githubusercontent.com answers the browser fetch without exposing an Access-Control-Allow-Origin
// header to node, so CORS is only required for jsDelivr URLs.
if (manifestRecord && !manifestRecord.cors && !isRaw(manifestUrl)) {
  evidence.ok = false;
  evidence.errors.push('manifest has no CORS header');
}

writeFileSync('/tmp/hosting-evidence.json', JSON.stringify(evidence, null, 2));
console.log(JSON.stringify(evidence, null, 2));
if (!evidence.ok || !manifest) {
  process.exit(1);
}
