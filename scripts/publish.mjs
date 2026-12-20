import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const rootDir = resolve(import.meta.dirname, '..');
const pkg = JSON.parse(readFileSync(resolve(rootDir, 'package.json'), 'utf8'));

const args = process.argv.slice(2);
const target = args.find((arg) => !arg.startsWith('-')) ?? 'ovsx';
const flags = new Set(args.filter((arg) => arg.startsWith('-')));

const reuseVsix = flags.has('--reuse-vsix');
const skipDuplicate = flags.has('--skip-duplicate') || target === 'all';
const dryRun = flags.has('--dry-run');

if (!['ovsx', 'vsce', 'all'].includes(target)) {
  console.error(`Unknown publish target "${target}". Expected: ovsx | vsce | all`);
  process.exit(1);
}

const vsixFilename = `${pkg.name}-${pkg.version}.vsix`;
const vsixPath = resolve(rootDir, vsixFilename);

function run(command, commandArgs, options = {}) {
  const isWin = process.platform === 'win32';
  const result = spawnSync(command, commandArgs, {
    cwd: rootDir,
    stdio: 'inherit',
    shell: isWin,
    ...options,
  });

  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

function ensureOvsxToken() {
  if (process.env.OVSX_PAT) {
    return;
  }

  console.error(
    [
      'Missing OVSX_PAT environment variable.',
      '',
      'To publish to Open VSX:',
      '  1. Sign in at https://open-vsx.org with GitHub and link an Eclipse account to sign the Publisher Agreement.',
      '  2. Generate an Access Token at https://open-vsx.org/user-settings/tokens',
      `  3. Run: OVSX_PAT=<your-token> npm run publish:${target}`,
    ].join('\n'),
  );
  process.exit(1);
}

async function namespaceExistsOnOpenVsx(namespace) {
  const url = `https://open-vsx.org/api/${encodeURIComponent(namespace)}`;
  try {
    const response = await fetch(url, {
      headers: { Accept: 'application/json' },
    });
    if (response.status === 200) {
      return true;
    }
    if (response.status === 404) {
      return false;
    }
    console.warn(`[publish] Unexpected status ${response.status} checking Open VSX namespace "${namespace}"; proceeding to publish.`);
    return true;
  } catch (err) {
    console.warn(`[publish] Could not pre-check Open VSX namespace (${err.message}); proceeding to publish.`);
    return true;
  }
}

function ensureVsix() {
  if (reuseVsix && existsSync(vsixPath)) {
    console.log(`[publish] Reusing existing package: ${vsixFilename}`);
    return;
  }
  console.log(`[publish] Building and packaging ${vsixFilename}...`);
  run('npm', ['run', 'package']);
  if (!existsSync(vsixPath)) {
    console.error(`[publish] Expected VSIX not found after packaging: ${vsixPath}`);
    process.exit(1);
  }
}

async function publishToOvsx() {
  ensureOvsxToken();

  const exists = await namespaceExistsOnOpenVsx(pkg.publisher);
  if (!exists) {
    console.log(`[publish] Open VSX namespace "${pkg.publisher}" not found; creating it...`);
    if (dryRun) {
      console.log(`[dry-run] npx -y ovsx create-namespace ${pkg.publisher}`);
    } else {
      const result = spawnSync('npx', ['-y', 'ovsx', 'create-namespace', pkg.publisher], {
        cwd: rootDir,
        stdio: 'inherit',
        shell: process.platform === 'win32',
      });
      if (result.error) {
        throw result.error;
      }
      if (result.status !== 0) {
        if (process.env.OVSX_PAT?.startsWith('ovsxap_')) {
          console.error(
            [
              '',
              `[publish] Note: Your token starts with "ovsxap_" (publishing-only token), which cannot create a new namespace.`,
              `Create namespace "${pkg.publisher}" at https://open-vsx.org/user-settings/namespaces (or once with a full-access token), then re-run.`,
            ].join('\n'),
          );
        }
        process.exit(result.status ?? 1);
      }
    }
  }

  const ovsxArgs = ['-y', 'ovsx', 'publish', vsixPath];
  if (skipDuplicate) {
    ovsxArgs.push('--skip-duplicate');
  }

  console.log(`[publish] Publishing ${vsixFilename} to Open VSX...`);
  if (dryRun) {
    console.log(`[dry-run] npx ${ovsxArgs.join(' ')}`);
    return;
  }
  run('npx', ovsxArgs);
  console.log(`[publish] Published to Open VSX: https://open-vsx.org/extension/${pkg.publisher}/${pkg.name}`);
}

function publishToVsce() {
  const vsceArgs = ['-y', '@vscode/vsce', 'publish', '--packagePath', vsixPath];
  if (skipDuplicate) {
    vsceArgs.push('--skip-duplicate');
  }

  console.log(`[publish] Publishing ${vsixFilename} to VS Code Marketplace...`);
  if (dryRun) {
    console.log(`[dry-run] npx ${vsceArgs.join(' ')}`);
    return;
  }
  run('npx', vsceArgs);
  console.log(`[publish] Published to VS Code Marketplace: https://marketplace.visualstudio.com/items?itemName=${pkg.publisher}.${pkg.name}`);
}

async function main() {
  if (target === 'ovsx' || target === 'all') {
    ensureOvsxToken();
  }

  ensureVsix();

  if (target === 'vsce' || target === 'all') {
    publishToVsce();
  }
  if (target === 'ovsx' || target === 'all') {
    await publishToOvsx();
  }
}

main().catch((err) => {
  console.error('[publish] Failed:', err);
  process.exit(1);
});
