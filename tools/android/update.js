#!/usr/bin/env node
// Keeps our version of the server in the Re-Union X app on the emulator, while the official project goes on (server/README.md).
//   node tools/android/update.js            takes in the official changes, runs the tests, backs up the saves, installs our version
//   node tools/android/update.js --check    only says what is new
//   node tools/android/update.js --check --apk <path>   checks a game APK offline, never installs it
//   node tools/android/update.js --undo     puts the files of the last backup back; with --saves its saves too
//   --legacy                                with --undo only: accept an old backup that has no checksums
//   --commit <id>                           takes in this official commit, when none has exactly the files of the app
//   --serial <id>                           the device, when more than one has the app
// The app updates its data by itself (Settings > Check for updates), which puts the official code in place of ours. So: first the app, then this.
// It merges the official commit the app's code comes from and nothing after it: newer code can need data the app does not have yet.
// The merge and the tests run in a worktree of their own. After a conflict or a failing test the checkout and the app are as before.
// Older game builds can still need the loading-screen fix (game-fix.js). App 0.2.34 builds the game with it.
'use strict';
const { execFileSync, spawn } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { parseArgs } = require('util');
const { state, fix } = require('./game-fix');
const { APP, GAME, findAdb, checkApk } = require('./apk');

const ROOT = path.resolve(__dirname, '..', '..');
const OFFICIAL = 'https://github.com/Re-Union-X/Re-Union-X.git';
const BACKUPS = path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), '.local', 'share'), 'ReunionX', 'backups');
const PACKAGES = 'docs/site/updates.json';                        // the published packages, newest first
const CODE = ['server', 'recon/out/*_ww431.json'];                // what the official packaging takes from the repository
const STAMP = 'server/installed.json';                            // marks our version in the app; read by server.js too (installSession)
const NOTICES = ['docs/NOTICES.md', 'docs/notices/index.html'];   // written by server/export-notices.js
const DATA = ['master_data', 'dark_master', 'dark_help', 'tables', 'game_data'].map((d) => `server/${d}`);
const SUITES = ['server/test-*.js', 'tools/**/test-*.js'];
const JOBS = Math.max(2, Math.min(12, os.availableParallelism() >> 1));
const ENV = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(KHUX|RX)_/.test(k)));
const PROGRAM = 'libcocos2dcpp.so';                               // the program of the game, on the device and in a backup

/** the user has to do something first: the message says what */
class Stop extends Error {}

const lines = (text) => text.split(/\r?\n/).filter(Boolean);
const sha256 = (data) => crypto.createHash('sha256').update(data).digest('hex');
const fileHash = (file) => sha256(fs.readFileSync(file));
const git = (dir, ...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', maxBuffer: 1 << 26, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const tracked = (dir, ...paths) => lines(git(dir, 'ls-files', '--', ...paths));

// ---- the app on the device -----------------------------------------------------------------------------------------------------

/** the app's files over adb; `at` is one of its folders (pkg, data/saves) and names are relative to it */
function adbDevice(adb, serial) {
  const files = `/storage/emulated/0/Android/data/${APP}/files`, fresh = `${files}/pkg/.rx-new`;
  const run = (...args) => execFileSync(adb, ['-s', serial, ...args], { encoding: 'utf8', maxBuffer: 1 << 26, stdio: ['ignore', 'pipe', 'pipe'] }).replace(/\r/g, '');
  const quoted = (names) => names.map((n) => `'${n.replaceAll("'", "'\\''")}'`).join(' ');
  const hashes = (dir, names) => new Map(!names.length ? [] : lines(run('shell', `cd ${dir} && sha256sum ${quoted(names)} 2>/dev/null || true`)).map((l) => [l.slice(66), l.slice(0, 64)]));
  const hashOf = (file) => run('shell', `sha256sum '${file}'`).slice(0, 64);
  const gameFile = () => run('shell', `f=$(pm path ${GAME} | sed -n 's,^package:\\(.*\\)/base.apk$,\\1/lib/arm64/${PROGRAM},p'); [ -f "$f" ] && echo "$f" || true`).trim();
  const arrived = (names, there, dir) => { for (const n of names) if (there.get(n) !== fileHash(path.join(dir, n))) throw new Error(`${n} was not copied correctly`); };
  // adb copies many files only into one folder, and Windows limits the length of a command
  const byFolder = (names, copy) => { for (const [folder, all] of Map.groupBy(names, (n) => path.posix.dirname(n))) for (let i = 0; i < all.length; i += 100) copy(folder, all.slice(i, i + 100)); };
  const version = (pkg) => {
    const text = run('shell', `dumpsys package ${pkg}`);
    return { name: /\bversionName=(\S+)/.exec(text)?.[1], code: /\bversionCode=(\d+)\b/.exec(text)?.[1] };
  };
  const launcher = version(APP);
  return {
    name: serial, launcher,
    appVersion: () => launcher.name,
    gameVersion: () => version(GAME),
    apiLevel: () => run('shell', 'getprop ro.build.version.sdk').trim(),
    pullGameApk(to) {
      const paths = lines(run('shell', `pm path ${GAME}`)).filter((s) => /^package:\/[^\r\n]+\/base\.apk$/.test(s));
      if (paths.length !== 1) throw new Stop('Cannot identify the installed game base APK. Check the game in the launcher.');
      run('pull', paths[0].slice('package:'.length), to);
    },
    package: () => run('shell', `sed -n 's/^RX_PACKAGE=//p' ${files}/pkg/package.env`).trim(),
    installed: () => JSON.parse(run('shell', `cat ${files}/pkg/${STAMP} 2>/dev/null || echo null`)),
    playing: () => run('shell', `pidof ${GAME} || true`).trim() !== '',
    stop: () => run('shell', `am force-stop ${APP}`),
    start: () => run('shell', `am start -n ${APP}/org.reunionx.host.MainActivity`),
    list: (at, dirs, skip = []) => lines(run('shell', `cd ${files}/${at} && find ${quoted(dirs)} -type f ${skip.map((e) => `! -name '*.${e}'`).join(' ')}${at === 'pkg' ? ' 2>/dev/null || true' : ''}`)).map((n) => path.posix.normalize(n)),
    hashes: (at, names, backingUp = false) => {
      const dir = `${files}/${at}`, result = hashes(dir, names);
      if (backingUp && result.size !== names.length) {
        // A read failure must not become a file to delete on undo.
        const absent = names.filter((n) => !result.has(n));
        run('shell', `cd ${dir} && for f in ${quoted(absent)}; do [ ! -e "$f" ] || exit 1; done`);
      }
      return result;
    },
    pull(at, names, dir) {
      byFolder(names, (folder, some) => {
        const to = path.join(dir, folder); fs.mkdirSync(to, { recursive: true });
        run('pull', ...some.map((n) => `${files}/${at}/${n}`), to);
      });
      arrived(names, hashes(`${files}/${at}`, names), dir);
    },
    // all of it arrives beside the old files first: they change places only when every byte is there
    push(at, names, dir) {
      if (!names.length) return;
      const folders = [...new Set(names.map((n) => path.posix.dirname(n)))];
      run('shell', `rm -rf ${fresh}; mkdir -p ${folders.flatMap((f) => [`'${fresh}/${f}'`, `'${files}/${at}/${f}'`]).join(' ')}`);
      byFolder(names, (folder, some) => run('push', ...some.map((n) => path.join(dir, n)), `${fresh}/${folder}/`));
      arrived(names, hashes(fresh, names), dir);
      run('shell', `for f in ${quoted(names)}; do mv -f "${fresh}/$f" "${files}/${at}/$f" || exit 1; done; rm -rf ${fresh}`);
    },
    remove: (at, names) => { if (names.length) run('shell', `cd ${files}/${at} && rm -f ${quoted(names)}`); },
    rooted: () => run('shell', 'su 0 id -u 2>/dev/null || true').trim() === '0',
    /** the program of the installed game, or null without the game */
    readGame() {
      const file = gameFile();
      if (!file) return null;
      const program = execFileSync(adb, ['-s', serial, 'exec-out', `cat '${file}'`], { maxBuffer: 1 << 26, stdio: ['ignore', 'pipe', 'pipe'] });
      if (sha256(program) !== hashOf(file)) throw new Error('The program of the game was not read correctly.');
      return program;
    },
    /** needs root. The new program is complete beside the old one, with its owner and rights, before it takes its place. `was` still has to be there then */
    writeGame(program, was) {
      const file = gameFile(), fresh = `${file}.rx-new`, parked = '/data/local/tmp/rx-game', local = path.join(os.tmpdir(), `reunionx-game-${process.pid}`);
      try {
        fs.writeFileSync(local, program);
        run('push', local, parked);
        run('shell', `su 0 sh -c "cp -p '${file}' '${fresh}' && cat ${parked} > '${fresh}'"`);
        if (hashOf(fresh) !== sha256(program)) throw new Error('it was not copied correctly.');
        if (hashOf(file) !== sha256(was)) throw new Error('the app has built another game in the meantime. Run this again.');
        run('shell', `su 0 mv -f '${fresh}' '${file}'`);
      } finally {
        fs.rmSync(local, { force: true });
        run('shell', `rm -f ${parked}; su 0 rm -f '${fresh}'`);
      }
    },
  };
}

function connect(serial) {
  const adb = findAdb();
  let ids;
  try { ids = lines(execFileSync(adb, ['devices'], { encoding: 'utf8' })).filter((l) => /\tdevice$/.test(l)).map((l) => l.split('\t')[0]); } catch (e) {
    if (e.code === 'ENOENT') throw new Stop('adb is missing. Install the platform tools of the Android SDK, or set ANDROID_HOME to its folder.');
    throw e;
  }
  const found = ids.filter((id) => !serial || id === serial).map((id) => adbDevice(adb, id)).filter((d) => d.appVersion());
  if (!found.length) throw new Stop(serial ? `${serial} is not running, or does not have the Re-Union X app.` : 'No running device has the Re-Union X app. Start the emulator and run this again.');
  if (found.length > 1) throw new Stop(`More than one device has the app: ${found.map((d) => d.name).join(', ')}. Choose one with --serial.`);
  return found[0];
}

// ---- which official commit -----------------------------------------------------------------------------------------------------

/** [id, content] of git blobs */
function* blobs(dir, ids) {
  const all = execFileSync('git', ['cat-file', '--batch'], { cwd: dir, input: ids.join('\n'), maxBuffer: 1 << 28 });
  for (let at = 0; at < all.length;) {
    const start = all.indexOf(10, at) + 1, [id, , size] = all.toString('latin1', at, start - 1).split(' ');
    yield [id, all.subarray(start, start + Number(size))];
    at = start + Number(size) + 1;
  }
}

// The site can list a package hours before its code is pushed (three times on 23-12-2026), so the app's own files decide: the newest official
// version since our last merge that has them. Packages are made on Windows, so most of their files have the line ends of Windows.
/** the last official commit with the app's code, or what is wrong with the closest one */
function officialCommit(device, root, base, theirs) {
  const versions = [...lines(git(root, 'rev-list', `${base}..${theirs}`, '--', ...CODE)), base], there = new Map(), forms = new Map(), normalized = new Map();
  let closest;
  for (const [i, commit] of versions.entries()) {
    const files = lines(git(root, 'ls-tree', '-r', commit, 'server', 'recon/out')).filter((l) => /\tserver\/|_ww431\.json$/.test(l)).map((l) => ({ id: l.slice(12, 52), name: l.slice(53) }));
    const names = files.map((f) => f.name).filter((n) => !there.has(n)), hashes = device.hashes('pkg', names);
    for (const n of names) there.set(n, hashes.get(n));
    for (const [id, data] of blobs(root, files.map((f) => f.id).filter((x) => !forms.has(x)))) forms.set(id, [sha256(data), sha256(Buffer.from(data.toString('latin1').replace(/\n/g, '\r\n'), 'latin1'))]);
    const mismatches = files.filter((f) => there.get(f.name) && !forms.get(f.id).includes(there.get(f.name)));
    // The December 28 package has scripts with both LF and CRLF. Pull only those the two whole-file hashes could not match.
    const scripts = mismatches.map((f) => f.name).filter((n) => n.endsWith('.js') && !normalized.has(n));
    if (scripts.length) {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'reunionx-code-'));
      try {
        device.pull('pkg', scripts, dir);
        for (const n of scripts) normalized.set(n, sha256(Buffer.from(fs.readFileSync(path.join(dir, n), 'latin1').replace(/\r\n/g, '\n'), 'latin1')));
      } finally { fs.rmSync(dir, { recursive: true, force: true }); }
    }
    const wrong = mismatches.filter((f) => normalized.get(f.name) !== forms.get(f.id)[0]).map((f) => f.name);
    if (!wrong.length) return { commit: i ? git(root, 'rev-parse', `${versions[i - 1]}^`) : theirs };   // with what follows it, up to the next change of the code
    if (!closest || wrong.length < closest.wrong.length) closest = { commit, wrong };
  }
  return closest;
}

// ---- merge and tests -----------------------------------------------------------------------------------------------------------

function startMerge(tree, commit) {
  let failure;
  try { git(tree, 'merge', '--quiet', '--no-ff', '--no-commit', commit); } catch (e) { failure = e; }
  const conflicts = lines(git(tree, 'diff', '--name-only', '--diff-filter=U'));
  if (failure && !conflicts.length) throw failure;
  const real = conflicts.filter((f) => !NOTICES.includes(f));
  if (real.length) throw new Stop(`The official changes and ours touch the same lines in:\n  ${real.join('\n  ')}\nNothing was changed. Run "git merge ${commit.slice(0, 12)}", solve them, commit, and run this again.`);
}

/** the notices export is written from the merged notices, so neither side's version of it counts */
function finishMerge(tree, pkg) {
  execFileSync(process.execPath, ['server/export-notices.js'], { cwd: tree, env: ENV, encoding: 'utf8' });
  git(tree, 'add', '--', ...NOTICES);
  git(tree, 'commit', '--quiet', '-m', `Merge official package ${pkg}`);
}

/** the game data the tests need and the repository does not hold, without pictures and sounds */
function copyData(device, tree) {
  const ours = new Set(tracked(tree)), save = path.join(tree, 'server', 'save');
  device.pull('pkg', device.list('pkg', DATA, ['png', 'jpg', 'ogg']).filter((n) => !ours.has(n)), tree);
  device.pull('pkg', ['start-save.json'], save);
  fs.renameSync(path.join(save, 'start-save.json'), path.join(save, 'maxpower.json'));   // the project's own test save is private
}

/** runs test suites, `jobs` at a time, and returns those that fail, in the order of `names`, with the end of what they say */
async function failing(tree, names, jobs) {
  const queue = [...names], failed = [], tmp = path.join(tree, '..', 'tmp');
  const env = { ...ENV, KHUX_TMP: tmp, TEMP: tmp, TMP: tmp, TMPDIR: tmp };   // many leave files there, and some would make a folder on drive D
  const one = (name) => new Promise((done) => {
    let output = '';
    const child = spawn(process.execPath, [name], { cwd: tree, env, windowsHide: true, timeout: 180000 });
    for (const s of [child.stdout, child.stderr]) s.on('data', (b) => { output = (output + b).slice(-1500); });
    child.on('close', (code) => { if (code !== 0) failed.push({ name, output }); done(); });
  });
  await Promise.all(Array.from({ length: jobs }, async () => { while (queue.length) await one(queue.shift()); }));
  return failed.sort((a, b) => names.indexOf(a.name) - names.indexOf(b.name));   // they finish in any order
}

// Some suites need the project's private files, so they fail on any other PC. A suite counts when the official version passes it here, or does not
// have it. Some measure time and fail when others run beside them, so what fails at first is judged alone, in both versions.
async function test(tree, official, say) {
  const names = tracked(tree, ...SUITES), merged = git(tree, 'rev-parse', 'HEAD');
  const goTo = (commit) => git(tree, 'checkout', '--quiet', '--force', '--detach', commit);   // also takes back what a suite did to our files
  const first = (await failing(tree, names, JOBS)).map((s) => s.name);
  goTo(official);
  const theirs = new Set((await failing(tree, first.filter((n) => fs.existsSync(path.join(tree, n))), 1)).map((s) => s.name));
  goTo(merged);
  const bad = await failing(tree, first.filter((n) => !theirs.has(n)), 1);
  goTo(merged);
  if (bad.length) throw new Stop(`${bad.map((s) => `--- ${s.name}\n${s.output.trim()}`).join('\n')}\n---\n${bad.length} of ${names.length} test suites fail and pass in the official version. Nothing was changed.`);
  say(`${names.length - theirs.size} of ${names.length} test suites pass.${theirs.size ? ` Not counted: ${theirs.size} that fail with the official version too. Most need files this PC does not have.` : ''}`);
}

// ---- backup and install --------------------------------------------------------------------------------------------------------

const different = (device, dir, names) => { const there = device.hashes('pkg', names); return names.filter((n) => there.get(n) !== fileHash(path.join(dir, n))); };

// Both Windows paths and Android shell arguments. Only server package files can be replaced or removed by an undo.
function safeNames(names, pkg) {
  const seen = new Set();
  for (const n of names) {
    if (typeof n !== 'string' || !/^[a-zA-Z0-9_./()+@ -]+$/.test(n) || n.startsWith('-') ||
        n.split('/').some((s) => !s || /[. ]$|^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(s)) ||
        (pkg && !/^server\/|^recon\/out\/[^/]+_ww431\.json$/.test(n)) || seen.has(n.toLowerCase())) {
      throw new Stop('Unsafe or duplicate backup path.');
    }
    seen.add(n.toLowerCase());
  }
}

// A pending directory is never an undo target. Publish only after verification, and for undo only after the restore succeeds.
// Windows refuses the rename while another program (an antivirus, the indexer) still reads a file of the fresh backup.
function publish(folder) {
  const base = path.join(path.dirname(folder), `${new Date().toISOString().replace(/[:.]/g, '-')}-v1`);
  let dest = base;
  for (let i = 1; fs.existsSync(dest); i++) dest = `${base}-${String(i).padStart(6, '0')}`;
  for (let attempt = 1; ; attempt++) {
    try { fs.renameSync(folder, dest); return dest; } catch (e) {
      if (attempt === 5 || !['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 200);
    }
  }
}

function backup(device, names, backups, program) {
  const saves = device.list('data/saves', ['.']);
  safeNames(names, true); safeNames(saves, false);
  const there = device.hashes('pkg', names, true), saveHashes = device.hashes('data/saves', saves);
  const kept = { version: 1, package: device.package(), had: names.filter((n) => there.has(n)), lacked: names.filter((n) => !there.has(n)), saves, game: Boolean(program), sha256: {} };
  for (const n of kept.had) kept.sha256[`pkg/${n}`] = there.get(n);
  for (const n of saves) kept.sha256[`saves/${n}`] = saveHashes.get(n);
  if (program) kept.sha256[PROGRAM] = sha256(program);
  // Protect the lists too, including files to remove which have no payload of their own.
  kept.checksum = sha256(JSON.stringify(kept));
  fs.mkdirSync(backups, { recursive: true });
  const folder = fs.mkdtempSync(path.join(backups, '.pending-'));
  device.pull('pkg', kept.had, path.join(folder, 'pkg'));
  device.pull('data/saves', saves, path.join(folder, 'saves'));
  if (program) fs.writeFileSync(path.join(folder, PROGRAM), program);
  fs.writeFileSync(path.join(folder, 'backup.json'), JSON.stringify(kept, null, 1), { flush: true });
  contents(device, folder);
  return folder;
}

const versioned = (name) => /-v1(?:-\d+)?$/.test(name);
/** Verify the whole backup, even for an undo without --saves. Do not follow links out of it. */
function contents(device, folder, legacy = false, say = console.log) {
  const bad = (why) => new Stop(`Invalid backup ${folder}: ${why}`);
  const manifest = path.join(folder, 'backup.json');
  if (!fs.lstatSync(folder).isDirectory() || !fs.lstatSync(manifest, { throwIfNoEntry: false })?.isFile()) throw bad('missing or unsafe backup.json');
  let kept;
  try { kept = JSON.parse(fs.readFileSync(manifest, 'utf8')); } catch { throw bad('cannot read backup.json'); }
  if (typeof kept?.package !== 'string' || !kept.package || ![kept.had, kept.lacked, kept.saves].every(Array.isArray)) throw bad('incomplete manifest');
  safeNames([...kept.had, ...kept.lacked], true); safeNames(kept.saves, false);
  const old = !versioned(folder) && Object.keys(kept).every((k) => ['package', 'had', 'lacked', 'saves', 'game'].includes(k));
  if ((!old || 'game' in kept) && typeof kept.game !== 'boolean') throw bad('invalid game flag');
  const expected = new Set([...kept.had.map((n) => `pkg/${n}`), ...kept.saves.map((n) => `saves/${n}`)]);
  if (kept.game) expected.add(PROGRAM);
  if (old) {
    if (!legacy) throw bad('no checksums. Only for a trusted old backup, use --undo --legacy.');
    say('Warning: this old backup is unverified. No checksums were recorded.');
  } else {
    const { checksum, ...data } = kept;
    if (kept.version !== 1 || !kept.sha256 || typeof kept.sha256 !== 'object' || Array.isArray(kept.sha256) ||
        Object.keys(kept.sha256).length !== expected.size || checksum !== sha256(JSON.stringify(data))) throw bad('unsupported, incomplete or changed manifest');
  }
  let program;
  function verify(prefix) {
    for (const entry of fs.readdirSync(path.join(folder, prefix), { withFileTypes: true })) {
      const n = prefix + entry.name;
      if (n === 'backup.json') continue;
      if (entry.isDirectory() && /^(pkg|saves)(\/|$)/.test(n)) { verify(`${n}/`); continue; }
      if (!entry.isFile() || !expected.delete(n)) throw bad(`unexpected file or link: ${n}`);
      const file = path.join(folder, n);
      if (n === PROGRAM) program = fs.readFileSync(file);
      if (!old && kept.sha256[n] !== (n === PROGRAM ? sha256(program) : fileHash(file))) throw bad(`SHA-256 mismatch: ${n}`);
    }
  }
  verify('');
  if (expected.size) throw bad(`missing file: ${expected.values().next().value}`);
  const pkg = device.package();
  if (kept.package !== pkg) throw new Stop(`The last backup is from package ${kept.package} and the app has ${pkg}: that code does not fit this data.`);
  return { ...kept, program };
}

/** true when the program of the game went back too. One the app built since then stays: the old program belongs to another game */
function putBack(device, folder, { had, lacked, program }) {
  if (had.length) device.push('pkg', had, path.join(folder, 'pkg'));
  device.remove('pkg', lacked);
  if (!program) return false;
  const now = device.readGame();
  if (!now || now.equals(program) || state(now) === 'other' || state(program) === 'other' || !fix(now).equals(fix(program))) return false;
  device.writeGame(program, now);
  return true;
}
const closed = (device) => { if (device.playing()) throw new Stop('The game is open. Close it and run this again.'); };

/** `program` with its bug fixed. Nothing when it has the fix, or when it cannot get it, and then it says why */
function repaired(program, device, say) {
  const is = program && state(program);
  if (!program || is === 'fixed') return undefined;
  if (is === 'original' && device.rooted()) return fix(program);
  say(`The game can still get stuck on its loading screen: ${is === 'original' ? 'changing it needs root rights, so an emulator image without Google Play' : 'its program is not the one tools/android/game-fix.js knows'}.`);
  return undefined;
}

/** puts `names` of `dir` and the repaired game in place, after a backup of what they replace. False when there is nothing to do */
function replace(device, dir, names, backups, say) {
  const was = device.readGame(), game = repaired(was, device, say);
  if (!names.length && !game) return false;
  const folder = publish(backup(device, names, backups, game && was));
  say(`Backup of the saves and of the files to replace: ${folder}`);
  closed(device);
  device.stop();
  try { if (names.length) device.push('pkg', names, dir); } catch (e) {
    say('The install broke off. Putting the old files back. If the device is gone, start it again and run this with --undo.');
    putBack(device, folder, contents(device, folder));
    throw e;
  }
  if (game) {
    try {
      device.writeGame(game, was);
      say('Fixed a bug in the game that could leave it stuck on its loading screen.');
    } catch (e) { say(`The game can still get stuck on its loading screen, because its program could not be changed: ${e.message}`); }
  }
  device.start();
  return true;
}

/** `origin`: the package and the official commit our version was merged with and tested on */
function install(device, tree, origin, backups, say) {
  closed(device);
  if (device.package() !== origin.package) throw new Stop('The app took an update while the tests ran. Run this again.');
  const version = git(tree, 'rev-parse', 'HEAD');
  fs.writeFileSync(path.join(tree, STAMP), `${JSON.stringify({ version, ...origin, installed: new Date().toISOString() })}\n`);
  const names = [...different(device, tree, tracked(tree, ...CODE)), STAMP];
  replace(device, tree, names, backups, say);
  say(`Installed our version ${version.slice(0, 8)}: ${names.length} files. The game loads its tables again at the next Play ("Download").`);
}

// ---- commands -----------------------------------------------------------------------------------------------------------------

async function update({ root = ROOT, official = OFFICIAL, backups = BACKUPS, device, commit, check = false, say = console.log }) {
  const app = device.appVersion(), pkg = device.package(), stamp = device.installed();
  if (device.gameVersion) {
    let game;
    try { game = device.gameVersion(); } catch { /* the server update does not depend on a game being installed */ }
    if (game?.name) say(`Installed game ${GAME} ${game.name} (versionCode ${game.code || 'unknown'}).`);
  }
  git(root, 'fetch', '--quiet', '--no-tags', official, 'main');
  const theirs = git(root, 'rev-parse', 'FETCH_HEAD'), base = git(root, 'merge-base', 'HEAD', theirs);
  const newest = JSON.parse(git(root, 'show', `${theirs}:${PACKAGES}`)).updates[0].id;
  const newer = newest > pkg ? `Package ${newest} is out. To take it in, let the app update first (Settings, Check for updates), then run this again.` : '';

  let target = commit ? git(root, 'rev-parse', '--verify', `${commit}^{commit}`) : stamp?.official;
  if (!target) {
    const found = officialCommit(device, root, base, theirs), id = found.commit.slice(0, 8);
    if (found.wrong) throw new Stop(`No official version since your last merge has the server files of package ${pkg}. In the closest one, ${id}, ${found.wrong.length} differ: ${found.wrong.slice(0, 5).join(', ')}${found.wrong.length > 5 ? ' ...' : ''}\n${newer || `The code of a package can follow hours after it. Run this again later, or take in that version with --commit ${id}.`}`);
    target = found.commit;
  }
  if (git(root, 'merge-base', base, target) !== base) throw new Stop(`Your branch has official changes from after package ${pkg}, and they can need data this app does not have. ${newer || 'Wait for the next package.'}`);
  const news = Number(git(root, 'rev-list', '--count', `HEAD..${target}`));
  say(`App ${app} on ${device.name}, package ${pkg}, now with ${stamp ? 'our' : 'the official'} code. New official commits to take in: ${news}.`);
  if (check) {
    say(`${different(device, root, tracked(root, ...CODE)).length} server files of the app differ from this folder.`);
    if (repaired(device.readGame(), device, say)) say('The game has a bug that can leave it stuck on its loading screen. The update fixes it.');
    if (newer) say(newer);
    return;
  }

  if (git(root, 'status', '--porcelain', '--untracked-files=no')) throw new Stop('Commit your changes first: this installs the last commit.');
  const place = () => `${git(root, 'rev-parse', '--abbrev-ref', 'HEAD')} ${git(root, 'rev-parse', 'HEAD')}`, start = place();
  if (start.startsWith('HEAD ')) throw new Stop('Check out a branch first: the official changes go into it.');
  closed(device);

  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'reunionx-update-')), tree = path.join(work, 'tree');
  fs.mkdirSync(path.join(work, 'tmp'));
  git(root, 'worktree', 'add', '--quiet', '--detach', tree, 'HEAD');
  try {
    if (news) startMerge(tree, target);
    const { launcherVersions } = require(path.join(tree, 'server', 'android-launcher.js'));
    if (!launcherVersions.includes(app)) throw new Stop(`The app is version ${app} and our server knows ${launcherVersions.join(', ')}. Check server/android-launcher.js with the new app first.`);
    if (!news && stamp?.launcher === app && !different(device, tree, tracked(tree, ...CODE)).length) {
      if (!replace(device, tree, [], backups, say)) say('The app already has our version.');
    } else {
      copyData(device, tree);
      if (news) finishMerge(tree, pkg);
      say('Running the tests. This takes a few minutes...');
      await test(tree, target, say);
      if (place() !== start) throw new Stop('Your checkout changed while the tests ran. Run this again.');
      if (news) { git(root, 'merge', '--quiet', '--ff-only', git(tree, 'rev-parse', 'HEAD')); say(`The official changes are now in your branch: "Merge official package ${pkg}".`); }
      install(device, tree, { package: pkg, official: target, launcher: app }, backups, say);
    }
    if (newer) say(newer);
  } finally {
    // a suite that just ended can still hold a file. What stays behind must not hide how the update went
    try { git(root, 'worktree', 'remove', '--force', tree); } catch { /* git forgets it all the same, and the folder goes next */ }
    try { fs.rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch { say(`Some files are still in use. You can delete this folder later: ${work}`); }
  }
}

/** back to the last backup. The present state is kept first, so that a second undo takes this one back */
function undo({ backups = BACKUPS, device, saves = false, legacy = false, say = console.log }) {
  const last = (fs.existsSync(backups) ? fs.readdirSync(backups).sort() : []).findLast((n) => !n.startsWith('.pending-') && (versioned(n) || fs.existsSync(path.join(backups, n, 'backup.json'))));
  if (!last) throw new Stop('There is no backup to go back to.');
  const folder = path.join(backups, last), kept = contents(device, folder, legacy, say);
  closed(device);
  // stopped first: the launcher cannot start the game and change a save while the recovery backup copies it
  device.stop();
  let recovery, game, now;
  try { recovery = backup(device, [...kept.had, ...kept.lacked], backups, kept.game && device.readGame()); } catch (e) { device.start(); throw e; }
  try {
    game = putBack(device, folder, kept);
    if (saves) device.push('data/saves', kept.saves, path.join(folder, 'saves'));
  } catch (e) {
    say(`This broke off. Run it again to finish it. The files and saves from before are in ${recovery}.`);
    throw e;
  }
  device.start();
  const done = `Back to ${folder}: ${kept.had.length} server files${game ? ', the program of the game' : ''}${saves ? ` and ${kept.saves.filter((n) => n.endsWith('/player.json')).length} saves` : ', saves as they were'}.`;
  try { now = publish(recovery); } catch (e) {
    const name = `${new Date().toISOString().replace(/[:.]/g, '-')}-v1`;
    throw new Stop(`${done}\nThe files and saves it replaced are in ${recovery}, but that folder could not be renamed (${e.code || e.message}), so a next --undo will not take it. Do not run this again. To be able to undo this restore, rename that folder to ${name}.`);
  }
  say(`${done}\nWhat they replaced is in ${now}.`);
}

async function main() {
  let o;
  try {
    const flag = { type: 'boolean' }, value = { type: 'string' };
    const args = parseArgs({ tokens: true, options: { check: flag, undo: flag, saves: flag, legacy: flag, apk: value, commit: value, serial: value } });
    o = args.values;
    if (args.tokens.length !== Object.keys(o).length || Object.values(o).some((v) => typeof v === 'string' && (!v.trim() || v.startsWith('-'))) ||
        (o.undo && (o.check || o.commit)) || (!o.undo && (o.saves || o.legacy)) || (o.apk && (!o.check || o.commit))) throw new Error('Invalid or conflicting options.');
  } catch (e) {
    throw new Stop(`${e.message}\nUsage: node tools/android/update.js [--check] [--commit <id>] [--serial <device>]\n       node tools/android/update.js --check --apk <path> [--serial <device>]\n       node tools/android/update.js --undo [--saves] [--legacy] [--serial <device>]`);
  }
  if (o.apk) {
    let reason;
    try {
      const file = path.resolve(o.apk);
      if (!fs.statSync(file, { throwIfNoEntry: false })?.isFile()) throw new Stop(`Not an APK file: ${file}`);
      reason = checkApk(connect(o.serial), file);
    } catch (e) { reason = `Signer: unknown. ${e.message}`; }
    const advice = `Back up /storage/emulated/0/Android/data/${APP}/files/data/saves off-device and verify the copy before any manual replacement. Do not uninstall the game or clear app data.`;
    if (reason) throw new Stop(`${reason}\nDo not replace the game with this APK. ${advice}`);
    console.log(`This check does not guarantee installation. ${advice} Use the Android installer manually for an in-place update only.`);
    return;
  }
  const device = connect(o.serial);
  if (o.undo) undo({ device, saves: o.saves, legacy: o.legacy }); else await update({ device, commit: o.commit, check: o.check });
}
if (require.main === module) main().catch((e) => { console.error(e instanceof Stop ? e.message : e.stderr || e.stack); process.exitCode = 1; });

module.exports = { update, undo, Stop };
