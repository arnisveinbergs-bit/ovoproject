#!/usr/bin/env node
/**
 * Builds the Java runtime that ships inside the desktop app (apps/desktop/src-tauri/runtime)
 * with jlink from a JDK 21+: OVOPROJECT_JAVA_HOME, JAVA_HOME or `java` on PATH.
 *
 *   node scripts/jlink.mjs            # build (skips when up to date)
 *   node scripts/jlink.mjs --force    # rebuild
 *   node scripts/jlink.mjs --check    # print the runtime's `java -version`
 *
 * The bridge (apps/desktop/src-tauri/src/bridge.rs) prefers this runtime over any Java on
 * the machine, so packaged apps need no Java installation.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, readdirSync, rmSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'apps/desktop/src-tauri/runtime');
const isWin = process.platform === 'win32';
const exe = (name) => (isWin ? `${name}.exe` : name);

// Modules MPXJ + POI + the bridge touch (jdeps reports java.base/java.xml; POI and logging
// reach the rest through reflection).
const MODULES = [
  'java.base',
  'java.xml',
  'java.desktop',
  'java.logging',
  'java.sql',
  'java.naming',
  'java.management',
  'java.net.http',
  'jdk.unsupported',
  'jdk.crypto.ec',
  'jdk.charsets',
  'jdk.zipfs',
  'jdk.localedata',
];

const javaHome = () => {
  for (const v of ['OVOPROJECT_JAVA_HOME', 'JAVA_HOME'])
    if (process.env[v] && existsSync(join(process.env[v], 'bin', exe('jlink'))))
      return process.env[v];
  const probe = spawnSync(exe('java'), ['-XshowSettings:properties', '-version'], {
    encoding: 'utf8',
  });
  const m = /java\.home = (.+)/.exec(probe.stderr ?? '');
  if (m && existsSync(join(m[1].trim(), 'bin', exe('jlink')))) return m[1].trim();
  throw new Error('No JDK with jlink found: set OVOPROJECT_JAVA_HOME or JAVA_HOME to a JDK 21+');
};

const args = new Set(process.argv.slice(2));
const javaBin = join(out, 'bin', exe('java'));
if (args.has('--check')) {
  if (!existsSync(javaBin)) {
    console.error(`no runtime at ${out}`);
    process.exit(1);
  }
  console.log(
    execFileSync(javaBin, ['-version'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }) ||
      spawnSync(javaBin, ['-version'], { encoding: 'utf8' }).stderr,
  );
  process.exit(0);
}
const home = javaHome();
const stamp = join(out, 'release');
if (
  !args.has('--force') &&
  existsSync(javaBin) &&
  existsSync(stamp) &&
  statSync(stamp).mtimeMs > statSync(join(home, 'release')).mtimeMs - 1
) {
  console.log(`runtime up to date: ${out}`);
  process.exit(0);
}
rmSync(out, { recursive: true, force: true });
const jlink = join(home, 'bin', exe('jlink'));
// Cross-linking (CI builds the Apple silicon runtime on an Intel runner): point this at the
// `jmods` folder of a JDK for the target platform, same version as the host JDK. The result
// cannot be executed on the host, so the version check is skipped.
const crossModulePath = process.env.OVOPROJECT_JLINK_MODULE_PATH;
const argv = [
  ...(crossModulePath ? ['--module-path', crossModulePath] : []),
  '--add-modules',
  MODULES.join(','),
  '--strip-debug',
  '--no-header-files',
  '--no-man-pages',
  '--compress',
  'zip-6',
  '--output',
  out,
];
console.log(`${jlink} ${argv.join(' ')}`);
execFileSync(jlink, argv, { stdio: 'inherit' });
// jlink writes the legal notices read-only; tauri-build copies the tree on every build and
// cannot overwrite its own earlier copy of a read-only file ("Permission denied").
const makeWritable = (dir) => {
  for (const name of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, name.name);
    if (name.isDirectory()) makeWritable(path);
    else chmodSync(path, statSync(path).mode | 0o200);
  }
};
makeWritable(out);
if (crossModulePath) console.log(`cross-linked from ${crossModulePath}`);
else console.log(spawnSync(javaBin, ['-version'], { encoding: 'utf8' }).stderr.trim());
console.log(`runtime written to ${out}`);
