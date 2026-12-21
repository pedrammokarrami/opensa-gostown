import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { openArchive } from '../../packages/renderware/src/archive/img-archive';
import { parsePedDefs } from '../../packages/renderware/src/parsers/text/ped-defs.parser';

// What the extracted Gostown Paradise installer actually provides for the OpenSA build.
const root = 'game-src/gostown';
const files = [
  'anim/ped.ifp',
  'data/gta.dat',
  'data/peds.ide',
  'data/vehicles.ide',
  'data/timecyc.dat',
  'models/gostown6.img',
  'models/gta3.img',
  'models/player.img',
];
for (const file of files) {
  console.log(`${file}: ${existsSync(join(root, file)) ? 'present' : 'MISSING'}`);
}

const pedsPath = join(root, 'data/peds.ide');
const peds = parsePedDefs(existsSync(pedsPath) ? readFileSync(pedsPath, 'utf8') : '');
console.log(`peds.ide entries: ${[...peds.keys()].join(', ') || '(none)'}`);
const bmypol = peds.get('bmypol1');
console.log(`BMYPOL1 def: ${bmypol ? JSON.stringify(bmypol) : 'MISSING'}`);

for (const img of readdirSync(join(root, 'models')).filter((name) => name.endsWith('.img'))) {
  try {
    const archive = openArchive(readFileSync(join(root, 'models', img)));
    const hits = archive.names.filter((name) => /^(?:bmypol|admiral|comet|ped\.ifp)/.test(name));
    console.log(`${img}: ${archive.names.length} entries; player/cars: ${hits.join(', ') || '(none)'}`);
  } catch (error) {
    console.log(`${img}: ${String(error)}`);
  }
}
