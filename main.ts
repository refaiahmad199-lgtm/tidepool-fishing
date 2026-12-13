// Tidepool Fishing — make.fun entry builder.
//
// The game itself lives in this repository as plain static files:
//   game/         the playable game (game/index.html is its entry page)
//   screenshots/  3-4 PNG/JPEG renders of the game, first by name is the cover
//
// Running `node main.ts` copies those two directories into the output
// directory and writes dossier.json there, using the official kit in
// vendor/makefun-game.ts. The scorer rebuilds the dossier from the same
// game/ and screenshots/ with the same kit, so this program's only job is
// a faithful, deterministic copy plus that one generated file.
//
// Determinism: entries are visited in sorted (code-unit) order, file bytes
// are copied verbatim, modes are pinned to 0644, and nothing here reads a
// clock or a random source — two runs over the same repo produce
// byte-identical output, dossier.json included.

import {
  chmodSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildDossier } from './vendor/makefun-game.ts';

// Caps from the kit's documented example: they mirror the bounty's gate, so
// this program refuses exactly what the scorer would refuse (screenshot
// count/size and game tree size), and text_max_bytes shapes the dossier.
const DOSSIER_CAPS = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
} as const;

const FILE_MODE = 0o644;

// Everything is resolved relative to this file, so the program works no
// matter which directory it is launched from.
const repoDir = dirname(fileURLToPath(import.meta.url));
const outputDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';

/** Code-unit order: the same on every machine (localeCompare is not). */
function byCodeUnit(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Fail with a message that names the problem and where it was looked for. */
function fail(message: string): never {
  throw new Error(`tidepool-fishing: ${message}`);
}

/** One planned copy: a repo file and where it lands in the output. */
interface PlannedFile {
  /** Path relative to the repo, POSIX-style, e.g. "game/index.html". */
  relative: string;
  source: string;
  target: string;
  bytes: number;
}

/**
 * Walk one tree in sorted order and collect the copy plan without writing
 * anything. Only plain files and directories are accepted: a symlink or
 * special file would make the output depend on whatever it points at, so
 * it is refused here with its path named (the kit refuses them too, but
 * only after copying — failing before any write keeps a bad repo from
 * leaving a half-written output behind).
 */
function planTree(rootName: string, plan: PlannedFile[]): void {
  const walk = (relativeDir: string): void => {
    const names = readdirSync(join(repoDir, relativeDir)).sort(byCodeUnit);
    for (const name of names) {
      const relative = `${relativeDir}/${name}`;
      const source = join(repoDir, relative);
      const stat = lstatSync(source);
      if (stat.isDirectory()) {
        walk(relative);
      } else if (stat.isFile()) {
        plan.push({ relative, source, target: join(outputDir, relative), bytes: stat.size });
      } else {
        fail(`${relative} is a symlink or special file; only plain files and directories can be copied`);
      }
    }
  };
  walk(rootName);
}

/**
 * Validate the repo and return the full copy plan. All checks run before
 * the first write: game/index.html present and non-empty, screenshots/
 * holding exactly 3-4 non-empty PNG/JPEG files (no nested directories,
 * no stray files), and both trees free of symlinks.
 */
function checkRepo(): PlannedFile[] {
  const plan: PlannedFile[] = [];
  planTree('game', plan);
  planTree('screenshots', plan);
  // One global sort, so the write order is deterministic even across trees.
  plan.sort((a, b) => byCodeUnit(a.relative, b.relative));

  const index = plan.find((file) => file.relative === 'game/index.html');
  if (index === undefined) {
    fail(`game/index.html is missing (looked in ${join(repoDir, 'game')})`);
  }
  if (index.bytes === 0) {
    fail('game/index.html is empty; it must be the playable game page');
  }

  const shots = plan.filter((file) => file.relative.startsWith('screenshots/'));
  for (const shot of shots) {
    if (shot.relative.split('/').length !== 2) {
      fail(`${shot.relative} is nested; screenshots must sit directly in screenshots/`);
    }
    if (!/\.(png|jpe?g)$/i.test(shot.relative)) {
      fail(`${shot.relative} is not a PNG or JPEG screenshot`);
    }
    if (shot.bytes === 0) {
      fail(`${shot.relative} is empty; screenshots must be real renders`);
    }
  }
  if (shots.length < 3 || shots.length > 4) {
    const found = shots.map((shot) => shot.relative).join(', ') || '(none)';
    fail(`screenshots/ must hold 3 or 4 images, found ${shots.length}: ${found}`);
  }
  return plan;
}

/** Execute the plan: parent directories first, then each file at mode 0644. */
function copyPlan(plan: PlannedFile[]): void {
  for (const file of plan) {
    mkdirSync(dirname(file.target), { recursive: true });
    writeFileSync(file.target, readFileSync(file.source), { mode: FILE_MODE });
    // writeFileSync's mode only applies to newly created files and is
    // masked by umask; chmod pins 0644 either way.
    chmodSync(file.target, FILE_MODE);
    // Read back the size: a short write must fail here, not at scoring.
    if (lstatSync(file.target).size !== file.bytes) {
      fail(`${file.relative} copied incompletely (${file.bytes} bytes expected)`);
    }
  }
}

function main(): void {
  const plan = checkRepo();

  mkdirSync(outputDir, { recursive: true });
  copyPlan(plan);

  // The dossier is built from the copied output, exactly as the scorer
  // will rebuild it, and written last.
  const dossier = buildDossier(outputDir, DOSSIER_CAPS);
  const dossierPath = join(outputDir, 'dossier.json');
  writeFileSync(dossierPath, dossier, { mode: FILE_MODE });
  chmodSync(dossierPath, FILE_MODE);

  console.log(`tidepool-fishing: wrote game/, screenshots/ and dossier.json (${dossier.length} bytes) to ${outputDir}`);
}

main();
