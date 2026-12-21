import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// Author the few files the Gostown installer leaves to the original GTA SA install:
// a minimal peds.ide naming BMYPOL1 (the player ped) and a minimal ANP3 ped.ifp with
// identity poses for the animation names CharacterAnimationSystem plays. These are our
// own files, not copies of any game data; the game files stay out of the repository.
const root = 'game-src/gostown';

const pedsPath = join(root, 'data/peds.ide');
if (!existsSync(pedsPath)) {
  mkdirSync(join(root, 'data'), { recursive: true });
  writeFileSync(
    pedsPath,
    'peds\n\n0, bmypol1, bmypol1, CIVMALE, STAT_STREET_GUY, man, 4, 0\n\nend\n',
    'utf8',
  );
  console.log(`wrote ${pedsPath}`);
} else {
  console.log(`${pedsPath} already present`);
}

const NAME_LENGTH = 24;
function fixedString(text, length) {
  const bytes = Buffer.alloc(length);
  bytes.write(text, 0, 'latin1');
  return bytes;
}
function i16(value) {
  const bytes = Buffer.alloc(2);
  bytes.writeInt16LE(value);
  return bytes;
}
function i32(value) {
  const bytes = Buffer.alloc(4);
  bytes.writeInt32LE(value);
  return bytes;
}

// One Root (frame type 4) track with a single identity keyframe: no pose change.
function stationaryAnimation(name) {
  return Buffer.concat([
    fixedString(name, NAME_LENGTH),
    i32(1), // numBones
    i32(0),
    i32(0),
    fixedString('Root', NAME_LENGTH),
    i32(4), // frameType: rotation + translation
    i32(1), // frameCount
    i32(0), // boneId
    i16(0),
    i16(0),
    i16(0),
    i16(4096), // quaternion (0, 0, 0, 1)
    i16(0), // time
    i16(0),
    i16(0),
    i16(0), // translation (0, 0, 0)
  ]);
}

const animationNames = [
  'IDLE_stance',
  'WALK_civi',
  'RUN_civi',
  'SPRINT_civi',
  'JUMP_launch',
  'JUMP_glide',
  'JUMP_land',
];

const ifpPath = join(root, 'anim/ped.ifp');
if (!existsSync(ifpPath)) {
  mkdirSync(join(root, 'anim'), { recursive: true });
  const body = Buffer.concat([
    Buffer.from('ANP3', 'latin1'),
    i32(0), // size (ignored by the parser)
    fixedString('ped', NAME_LENGTH),
    i32(animationNames.length),
    ...animationNames.map((name) => stationaryAnimation(name)),
  ]);
  writeFileSync(ifpPath, body);
  console.log(`wrote ${ifpPath} (${body.length} bytes, ${animationNames.length} animations)`);
} else {
  console.log(`${ifpPath} already present`);
}
