#!/usr/bin/env node
/**
 * Build and run the Java file bridge (apps/filebridge) without a system-wide Maven/Java.
 *
 *   node scripts/filebridge.mjs build [--with-tests]   Maven package -> apps/filebridge/target/filebridge.jar
 *   node scripts/filebridge.mjs test                   Maven test
 *   node scripts/filebridge.mjs read <file> [out.json] Print (or save) the document JSON of a project file
 *   node scripts/filebridge.mjs write <format> <out> <doc.json> [sourcePath]
 *                                                      Write a document as mspdi (.xml) or mpp (Aspose adapter)
 *   node scripts/filebridge.mjs capabilities           Print what the built jar can read and write
 *   node scripts/filebridge.mjs serve [port]           HTTP server on 127.0.0.1 (default 4711)
 *   node scripts/filebridge.mjs stdio                  JSON-lines protocol on stdin/stdout
 *
 * Tool lookup:
 *   Maven: $OVOPROJECT_MAVEN (path to the mvn executable or a Maven home), then `mvn` on PATH.
 *   Java:  $OVOPROJECT_JAVA_HOME, then $JAVA_HOME, then apps/filebridge/runtime (jlink image),
 *          then `java` on PATH.
 */
import { spawn, spawnSync } from 'node:child_process';
import { createWriteStream, existsSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const moduleDir = join(root, 'apps', 'filebridge');
const jarPath = join(moduleDir, 'target', 'filebridge.jar');
const isWindows = process.platform === 'win32';

const fail = (message) => {
  console.error(`filebridge: ${message}`);
  process.exit(1);
};

const isFile = (p) => {
  try {
    return statSync(p).isFile();
  } catch {
    return false;
  }
};

const isDir = (p) => {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
};

/** First executable named `name` (plus Windows extensions) found on PATH, or null. */
const onPath = (name) => {
  const exts = isWindows ? ['.cmd', '.bat', '.exe', ''] : [''];
  for (const dir of (process.env.PATH ?? '').split(isWindows ? ';' : ':')) {
    if (!dir) continue;
    for (const ext of exts) {
      const candidate = join(dir, name + ext);
      if (isFile(candidate)) return candidate;
    }
  }
  return null;
};

const javaExe = (home) => join(home, 'bin', isWindows ? 'java.exe' : 'java');

/** Returns { java, home } where home may be null when java came from PATH. */
const locateJava = () => {
  for (const envVar of ['OVOPROJECT_JAVA_HOME', 'JAVA_HOME']) {
    const home = process.env[envVar];
    if (!home) continue;
    if (isFile(javaExe(home))) return { java: javaExe(home), home };
    fail(`${envVar}=${home} does not contain bin/java`);
  }
  const runtime = join(moduleDir, 'runtime');
  if (isFile(javaExe(runtime))) return { java: javaExe(runtime), home: runtime };
  // macOS ships a /usr/bin/java stub that only prints "Unable to locate a Java Runtime";
  // accept a PATH java only when `java -version` actually works.
  const fromPath = onPath('java');
  if (fromPath && spawnSync(fromPath, ['-version'], { stdio: 'ignore' }).status === 0) {
    return { java: fromPath, home: null };
  }
  fail(
    'no Java runtime found. Set OVOPROJECT_JAVA_HOME (or JAVA_HOME) to a JDK 21+ installation, ' +
      'put apps/filebridge/runtime (jlink image) in place, or add java to PATH.',
  );
  return null;
};

const locateMaven = () => {
  const configured = process.env.OVOPROJECT_MAVEN;
  if (configured) {
    if (isFile(configured)) return configured;
    if (isDir(configured)) {
      for (const candidate of [
        join(configured, 'bin', isWindows ? 'mvn.cmd' : 'mvn'),
        join(configured, isWindows ? 'mvn.cmd' : 'mvn'),
      ]) {
        if (isFile(candidate)) return candidate;
      }
    }
    fail(`OVOPROJECT_MAVEN=${configured} is neither a mvn executable nor a Maven home`);
  }
  const fromPath = onPath('mvn');
  if (fromPath) return fromPath;
  fail(
    'Maven not found. Set OVOPROJECT_MAVEN to the mvn executable (or a Maven home directory) ' +
      'or add mvn to PATH.',
  );
  return null;
};

/** Runs a child with inherited stdio (stdout untouched) and resolves with its exit code. */
const run = (command, args, options = {}) =>
  new Promise((resolveExit) => {
    const child = spawn(command, args, {
      stdio: 'inherit',
      shell: isWindows && /\.(cmd|bat)$/i.test(command),
      ...options,
    });
    // Forward termination signals so a killed wrapper does not leave an orphaned java process.
    const forward = (signal) => () => child.kill(signal);
    const handlers = ['SIGINT', 'SIGTERM', 'SIGHUP'].map((signal) => [signal, forward(signal)]);
    for (const [signal, handler] of handlers) process.on(signal, handler);
    child.on('error', (err) => fail(`could not start ${command}: ${err.message}`));
    child.on('exit', (code, signal) => {
      for (const [sig, handler] of handlers) process.off(sig, handler);
      resolveExit(signal ? 1 : (code ?? 1));
    });
  });

const runMaven = async (goals, extraArgs = []) => {
  const mvn = locateMaven();
  const { home } = locateJava();
  const env = { ...process.env };
  if (home) env.JAVA_HOME = home;
  const args = ['-q', '-B', '-f', join(moduleDir, 'pom.xml'), ...extraArgs, ...goals];
  if (process.env.OVOPROJECT_MAVEN_REPO)
    args.unshift(`-Dmaven.repo.local=${process.env.OVOPROJECT_MAVEN_REPO}`);
  return run(mvn, args, { cwd: moduleDir, env });
};

const requireJar = () => {
  if (!existsSync(jarPath)) {
    fail(`${jarPath} is missing. Run "node scripts/filebridge.mjs build" first.`);
  }
};

const runJar = async (args, stdout = 'inherit') => {
  requireJar();
  const { java } = locateJava();
  return run(java, ['-jar', jarPath, ...args], { stdio: ['inherit', stdout, 'inherit'] });
};

const [command, ...rest] = process.argv.slice(2);

const main = async () => {
  switch (command) {
    case 'build': {
      const withTests = rest.includes('--with-tests');
      const code = await runMaven(['package'], withTests ? [] : ['-DskipTests']);
      if (code === 0) console.error(`built ${jarPath}`);
      return code;
    }
    case 'test':
      return runMaven(['test']);
    case 'read': {
      const [file, out] = rest;
      if (!file) fail('usage: read <file> [out.json]');
      if (!existsSync(file)) fail(`file not found: ${file}`);
      if (out) {
        const stream = createWriteStream(out);
        await new Promise((ready) => stream.on('open', ready));
        const code = await runJar(['read', resolve(file)], stream);
        stream.end();
        if (code === 0) console.error(`wrote ${out}`);
        return code;
      }
      return runJar(['read', resolve(file)]);
    }
    case 'write': {
      const [format, out, doc, sourcePath] = rest;
      if (!format || !out || !doc) fail('usage: write <mspdi|mpp> <out-path> <document.json> [sourcePath]');
      if (!existsSync(doc)) fail(`document not found: ${doc}`);
      if (sourcePath && !existsSync(sourcePath)) fail(`source file not found: ${sourcePath}`);
      const args = ['write', format, resolve(out), resolve(doc)];
      if (sourcePath) args.push(resolve(sourcePath));
      const code = await runJar(args);
      if (code === 0) console.error(`wrote ${out}`);
      return code;
    }
    case 'capabilities':
      return runJar(['capabilities']);
    case 'serve': {
      const [port] = rest;
      if (port && !/^\d+$/.test(port)) fail(`invalid port: ${port}`);
      return runJar(port ? ['serve', port] : ['serve']);
    }
    case 'stdio':
      return runJar(['stdio']);
    default:
      console.error(
        'usage: node scripts/filebridge.mjs <build [--with-tests] | test | read <file> [out.json]' +
          ' | write <mspdi|mpp> <out> <doc.json> [sourcePath] | capabilities | serve [port] | stdio>',
      );
      return 2;
  }
};

main().then((code) => process.exit(code));
