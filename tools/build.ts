// Build pipeline: bundle index.html with bun build into dist/, copy runtime assets.
// CLI: bun tools/build.ts [--watch] — extra args are forwarded to bun build.
import { rm, cp, readdir } from 'node:fs/promises';

const DIST = 'dist';
const ASSETS = 'assets';

// 1. Start from a clean slate.
await rm(DIST, { recursive: true, force: true });

// 2. Textures are fetched at runtime, not bundle inputs: copy them verbatim.
//    Before the build, so `--watch` (which never exits) still gets assets at startup.
await cp(ASSETS, `${DIST}/assets`, { recursive: true });

// 3. Bundle the HTML entry with the same bun binary running this script.
//    Forward extra argv (e.g. --watch for `bun run dev`) and fail on non-zero exit.
const proc = Bun.spawn(
  [
    process.execPath,
    'build',
    'index.html',
    '--target',
    'browser',
    '--outdir',
    DIST,
    '--production',
    '--sourcemap=linked',
    ...process.argv.slice(2),
  ],
  { stdio: ['inherit', 'inherit', 'inherit'] },
);

// Forward termination signals to the child, so a lone signal to this wrapper
// can't orphan the (possibly long-lived, --watch) build process.
process.on('SIGINT', () => proc.kill('SIGINT'));
process.on('SIGTERM', () => proc.kill('SIGTERM'));

const exitCode = await proc.exited;
if (exitCode !== 0) process.exit(exitCode);

// 4. Summary listing of the build output.
const files = await readdir(DIST, { recursive: true });
console.log(`\n${DIST}/ — ${files.length} files:`);
for (const file of files) console.log(`  ${file}`);
