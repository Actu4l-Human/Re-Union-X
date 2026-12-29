// node tools/android/test-update.js
// Small git repositories stand for the official project and for ours, and a folder for the app. The adb side is tried on a real emulator.
'use strict';
const assert = require('assert');
const { execFileSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { update, undo, Stop } = require('./update');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'reunionx-test-'));
process.on('exit', () => fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
const git = (dir, ...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const write = (dir, files) => { for (const [f, text] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), text); } };
const read = (dir, f) => (fs.existsSync(path.join(dir, f)) ? fs.readFileSync(path.join(dir, f), 'utf8').replace(/\r/g, '') : null);
const commit = (dir, message, files) => { write(dir, files); git(dir, 'add', '-A'); git(dir, 'commit', '--quiet', '-m', message); return git(dir, 'rev-parse', 'HEAD'); };
const packages = (...ids) => ({ 'docs/site/updates.json': JSON.stringify({ updates: ids.map((id) => ({ id })) }, null, 1) });
const walk = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => path.relative(dir, path.join(e.parentPath, e.name)).replace(/\\/g, '/')) : []);
/** server.js with another first or last line: changes to the one merge with changes to the other */
const server = (first, last) => ({ 'server/server.js': `${first}\ntwo\nthree\nfour\nfive\n${last}\n` });

/** the places of game-fix.js in the program of the game: [place in the file, instruction of the original, instruction of the fix] */
const PLACES = [[17781884, '9169d397', '1f2003d5'], [17781984, '3b0300b4', '3b0b00b4'], [17782092, 'f61300f9', 'f51300f9'], [17782100, '6f64d397', '1f2003d5']];
const ORIGINAL = 1, FIXED = 2;
/** a program of the game; `build` stands for all the rest of it */
const program = (which, build = 1) => { const b = Buffer.alloc(17782200, build); for (const p of PLACES) b.write(p[which], p[0], 'hex'); return b; };

const OLD = '2026-12-01.1000', NEW = '2026-12-09.1200';
const base = path.join(TMP, 'base');
fs.mkdirSync(path.join(base, 'official'), { recursive: true });
git(path.join(base, 'official'), 'init', '--quiet', '-b', 'main');
for (const [k, v] of [['user.name', 'Test'], ['user.email', 'test@example.invalid'], ['commit.gpgsign', 'false'], ['core.autocrlf', 'false']]) git(path.join(base, 'official'), 'config', k, v);
commit(path.join(base, 'official'), 'first package', {
  ...packages(OLD), ...server('one', 'six'),
  '.gitignore': 'server/master_data/\nserver/save/\n',
  'server/notices.txt': 'official notice\n\n\n\n',
  'docs/NOTICES.md': 'official notice\n\n\n\n', 'docs/notices/index.html': '<p>official notice\n\n\n\n',
  // like the real one it needs the game's data
  'server/export-notices.js': "const fs = require('fs'); fs.readFileSync('server/master_data/table.json'); const t = fs.readFileSync('server/notices.txt', 'utf8'); fs.writeFileSync('docs/NOTICES.md', t); fs.writeFileSync('docs/notices/index.html', '<p>' + t);\n",
  'server/test-data.js': "require('fs').readFileSync('server/master_data/table.json'); require('fs').readFileSync('server/save/maxpower.json');\n",
  'server/test-private.js': "console.log('needs a private file'); process.exit(1);\n",
  'README.md': 'official\n',
});
fs.cpSync(path.join(base, 'official'), path.join(base, 'ours'), { recursive: true });
commit(path.join(base, 'ours'), 'our work', {
  ...server('one ours', 'six'), 'server/ours.js': 'new module\n',
  'server/android-launcher.js': fs.readFileSync(path.join(__dirname, '../../server/android-launcher.js'), 'utf8'),
  // like some real ones it leaves files in its temp folders. It also changes a file of the project, which must not get into the app
  'server/test-ours.js': "const fs = require('fs'), dirs = [process.env.KHUX_TMP, require('os').tmpdir()]; for (const d of dirs) fs.writeFileSync(require('path').join(d, 'reunionx-left-over'), '');\n"
    + "fs.appendFileSync('server/ours.js', 'a test was here\\n');\n"
    + "process.exit(fs.readFileSync('server/server.js', 'utf8').includes('broken') ? 1 : 0);\n",
});

let count = 0;
/** a fresh copy of everything: both repositories, the app with the old package and one save, and a folder for backups */
function setup() {
  const dir = path.join(TMP, String(++count));
  fs.cpSync(base, dir, { recursive: true });
  const official = path.join(dir, 'official'), root = path.join(dir, 'ours'), app = path.join(dir, 'app'), backups = path.join(dir, 'backups');
  const hash = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
  const device = {
    name: 'test', version: '0.2.33', open: false, calls: [], root: true, game: null,
    appVersion: () => device.version, package: () => read(app, 'package.id'), playing: () => device.open,
    installed: () => JSON.parse(read(app, 'pkg/server/installed.json')),
    stop: () => device.calls.push('stop'), start: () => device.calls.push('start'),
    list: (at, dirs, skip = []) => dirs.flatMap((d) => walk(path.join(app, at, d)).map((f) => path.posix.join(d, f))).filter((f) => !skip.includes(path.extname(f).slice(1))),
    hashes: (at, names) => new Map(names.filter((n) => read(path.join(app, at), n) !== null).map((n) => [n, hash(path.join(app, at, n))])),
    pull: (at, names, to) => { for (const n of names) write(to, { [n]: fs.readFileSync(path.join(app, at, n)) }); },
    push: (at, names, from) => { device.calls.push(`push ${at}`); for (const n of names) { if (n === device.breaksAt) { device.breaksAt = null; throw new Error('cable out'); } write(path.join(app, at), { [n]: fs.readFileSync(path.join(from, n)) }); } },
    remove: (at, names) => { for (const n of names) fs.rmSync(path.join(app, at, n), { force: true }); },
    rooted: () => device.root, readGame: () => device.game,
    writeGame: (b, was) => {
      if (device.breaksAt === 'game') { device.breaksAt = null; throw new Error('cable out'); }
      if (was && !device.game.equals(was)) throw new Error('another game');
      device.calls.push('game'); device.game = Buffer.from(b);
    },
  };
  const game = (which, build) => assert.ok(device.game.equals(program(which, build)), `expected the ${which === FIXED ? 'fixed' : 'original'} program`);
  const said = [], say = (l) => said.push(l), t = { dir, official, root, app, backups, device, game, said, head: () => git(root, 'rev-parse', 'HEAD') };
  t.run = (o = {}) => update({ root, official, backups, device, say, ...o });
  t.undo = (o = {}) => undo({ backups, device, say, ...o });
  t.server = () => Object.fromEntries(walk(path.join(app, 'pkg')).map((f) => [f, read(app, `pkg/${f}`)]));
  /** the app takes a package made of the official folder as it is now. It is made on Windows, and all of the old code goes */
  t.take = (id) => {
    for (const f of walk(path.join(app, 'pkg/server')).filter((n) => !n.startsWith('master_data/'))) fs.rmSync(path.join(app, 'pkg/server', f));
    for (const f of git(official, 'ls-files', 'server').split('\n')) write(app, { [`pkg/${f}`]: read(official, f).replace(/\n/g, '\r\n') });
    write(app, { 'package.id': id });
  };
  /** the official project commits some work and lists it as a package, and the app takes it */
  t.publish = (files) => { commit(official, 'next work', files); t.take(NEW); return commit(official, 'the site lists the package', packages(NEW, OLD)); };
  t.take(OLD);
  write(app, { 'pkg/start-save.json': '{}', 'pkg/server/master_data/table.json': '[]', 'pkg/server/master_data/big.png': 'picture', 'data/saves/s1/player.json': '{"level":7}', 'data/saves/s1/meta.properties': 'name=save' });
  return t;
}
/** runs `go`, which has to stop with a message like `words`, and checks that the checkout and the app are as before */
async function stops(t, words, go = () => t.run()) {
  const before = [t.head(), t.server(), git(t.root, 'status', '--porcelain')];
  await assert.rejects(async () => go(), (e) => { assert.ok(e instanceof Stop, e.stack); assert.match(e.message, words); return true; });
  assert.deepStrictEqual([t.head(), t.server(), git(t.root, 'status', '--porcelain')], before);
  assert.strictEqual(git(t.root, 'worktree', 'list').split('\n').length, 1, 'a worktree is left over');
}
const merged = (t) => git(t.root, 'log', '-1', '--format=%s %P');

const tests = {
  async 'takes in the package the app has, and nothing after it'() {
    const t = setup(), sha = t.publish({ ...server('one', 'six official'), 'server/theirs.js': 'their module\n' });
    commit(t.official, 'work for the package after it', server('one', 'six later'));
    await t.run();
    assert.strictEqual(merged(t), `Merge official package ${NEW} ${git(t.root, 'rev-parse', 'HEAD^1')} ${sha}`);
    assert.strictEqual(git(t.root, 'status', '--porcelain'), '');
    const s = t.server();
    assert.strictEqual(s['server/server.js'], server('one ours', 'six official')['server/server.js']);
    assert.deepStrictEqual([s['server/ours.js'], s['server/theirs.js'], s['server/master_data/big.png']], ['new module\n', 'their module\n', 'picture']);
    assert.deepStrictEqual(t.device.calls, ['stop', 'push pkg', 'start']);
    assert.match(t.said.join('\n'), /2 of 3 test suites pass.*1 that fail with the official version/);
  },
  async 'recognizes mixed line endings in a shipped script, not different code'() {
    const t = setup(), sha = t.publish(server('one', 'six official'));
    write(t.app, { 'pkg/server/server.js': 'one\r\ntwo\nthree\r\nfour\nfive\nchanged\r\n' });
    await stops(t, /server\/server\.js/);
    write(t.app, { 'pkg/server/server.js': 'one\r\ntwo\nthree\r\nfour\nfive\nsix official\r\n' });
    await t.run();
    assert.strictEqual(t.device.installed().official, sha);
  },
  // on 23-12-2026 the site listed three packages hours before their code was pushed
  async 'finds the code of a package that was pushed after the site listed it'() {
    const t = setup();
    commit(t.official, 'the site lists the package', packages(NEW, OLD));
    commit(t.official, 'the first half', { 'server/theirs.js': 'their module\n' });
    commit(t.official, 'the second half', server('one', 'six official')); t.take(NEW);
    const sha = commit(t.official, 'hand-off', { 'README.md': 'package published\n' });
    commit(t.official, 'work for the package after it', server('one', 'six later'));
    await t.run();
    assert.ok(merged(t).endsWith(` ${sha}`), git(t.root, 'log', '--graph', '--oneline'));
    assert.strictEqual(t.server()['server/server.js'], server('one ours', 'six official')['server/server.js']);
  },
  async 'waits for the code of a package, unless told which commit to take'() {
    const t = setup(), sha = commit(t.official, 'most of the package', { ...packages(NEW, OLD), 'server/theirs.js': 'their module\n' });
    write(t.official, server('one', 'not pushed yet')); t.take(NEW);
    await stops(t, new RegExp(`server/server\\.js[^]*--commit ${sha.slice(0, 8)}`));
    git(t.official, 'checkout', '--quiet', '.');
    await t.run({ commit: sha.slice(0, 8) });
    assert.ok(merged(t).endsWith(` ${sha}`));
  },
  async 'installs our version on an older package, and says that a newer one is out'() {
    const t = setup(); commit(t.official, 'next package', { ...packages(NEW, OLD), ...server('one', 'six official') });
    const head = t.head();
    await t.run();
    assert.deepStrictEqual([t.head(), t.server()['server/server.js']], [head, server('one ours', 'six')['server/server.js']]);
    assert.match(t.said.at(-1), new RegExp(`${NEW}.*Check for updates`));
  },
  async 'does not give a device with an older package the code of a newer one'() {
    const t = setup(); await t.run();                          // our version on the old package
    t.publish(server('one', 'six official')); await t.run();   // the branch takes in the new one
    write(t.app, { 'package.id': OLD, 'pkg/server/installed.json': JSON.stringify({ official: git(t.official, 'rev-parse', 'HEAD~2'), installed: 'then' }) });
    await stops(t, new RegExp(`after package ${OLD}[^]*Check for updates`));
  },
  async 'leaves nothing of the tests on the PC'() {
    const t = setup(), before = fs.readdirSync(os.tmpdir());
    await t.run();
    assert.deepStrictEqual(fs.readdirSync(os.tmpdir()).filter((n) => n.startsWith('reunionx-') && !before.includes(n)), []);
  },
  async 'marks each install, so that the server lets the game load its tables again'() {
    const t = setup();
    await t.run();
    const first = t.device.installed();
    assert.deepStrictEqual([first.version, first.package, first.official, first.launcher], [t.head(), OLD, git(t.official, 'rev-parse', 'HEAD'), '0.2.33']);
    commit(t.root, 'more of ours', { 'server/ours.js': 'better module\n' });
    await t.run();
    assert.notStrictEqual(t.device.installed().installed, first.installed);
    assert.strictEqual(t.server()['server/ours.js'], 'better module\n');
  },
  async 'does nothing when the app already has our version'() {
    const t = setup();
    await t.run(); const before = t.server(); t.device.calls.length = 0;
    await t.run();
    assert.deepStrictEqual([t.server(), t.device.calls, fs.readdirSync(t.backups).length], [before, [], 1]);
  },
  async 'writes the notices again after a merge, also when both sides changed them'() {
    const t = setup();
    commit(t.root, 'our notice', { 'server/notices.txt': 'official notice\n\n\nour notice\n', 'docs/NOTICES.md': 'official notice\n\n\nour notice\n', 'docs/notices/index.html': '<p>all in one line, ours' });
    t.publish({ 'server/notices.txt': 'better official notice\n\n\n\n', 'docs/NOTICES.md': 'better official notice\n\n\n\n', 'docs/notices/index.html': '<p>all in one line, theirs' });
    await t.run();
    assert.strictEqual(read(t.root, 'docs/notices/index.html'), '<p>better official notice\n\n\nour notice\n');
  },
  async 'stops at a conflict'() {
    const t = setup(); t.publish(server('one theirs', 'six'));
    await stops(t, /server\/server\.js[^]*git merge/);
  },
  async 'stops at a test that fails only with our changes'() {
    const t = setup(); t.publish(server('one', 'six broken'));
    await stops(t, /server\/test-ours\.js/);
  },
  async 'judges a suite alone, so that load cannot hide what we broke'() {
    const t = setup(), pair = (me, other, ms) => `const fs = require('fs'), f = (n) => require('path').join(process.env.KHUX_TMP, n); if (fs.existsSync('server/ours.js')) { for (const end = Date.now() + ${ms}; Date.now() < end;); process.exit(1); }
fs.writeFileSync(f('${me}'), ''); setTimeout(() => { const crowded = fs.existsSync(f('${other}')); setTimeout(() => { fs.rmSync(f('${me}')); process.exit(crowded ? 1 : 0); }, 400); }, 400);\n`;
    t.publish({ 'server/test-a.js': pair('a', 'b', 500), 'server/test-b.js': pair('b', 'a', 0) });   // test-a fails last and is still named first
    await stops(t, /server\/test-a\.js[^]*server\/test-b\.js/);
  },
  async 'refreshes the launcher version after an app-only update'() {
    const t = setup(); await t.run();
    t.device.version = '0.2.34'; await t.run();
    assert.strictEqual(t.device.installed().launcher, '0.2.34');
  },
  async 'does not install on an app version our server does not know'() {
    const t = setup(); t.device.version = '0.2.35';
    await stops(t, /0\.2\.35[^]*0\.2\.34/);
  },
  async 'leaves a game that is open alone'() {
    const t = setup(); t.device.open = true;
    await stops(t, /game is open/);
    t.device.open = false; await t.run(); t.device.open = true;
    await stops(t, /game is open/, () => t.undo());
  },
  async 'does not install on a package that arrives while the tests run'() {
    const t = setup(), { pull } = t.device;
    t.device.pull = (...a) => { pull(...a); write(t.app, { 'package.id': NEW }); };
    await stops(t, /again/);
    assert.deepStrictEqual(t.device.calls, []);
  },
  async 'does not merge into another branch chosen while the tests run'() {
    const t = setup(), { pull } = t.device; t.publish({ 'server/theirs.js': 'their module\n' });
    git(t.root, 'branch', 'other', 'HEAD~1');
    t.device.pull = (...a) => { pull(...a); git(t.root, 'checkout', '--quiet', 'other'); };
    await assert.rejects(t.run(), (e) => e instanceof Stop && /again/.test(e.message));
    assert.deepStrictEqual([git(t.root, 'log', '-1', '--format=%s', 'other'), git(t.root, 'log', '-1', '--format=%s', 'main'), t.device.calls], ['first package', 'our work', []]);
    git(t.root, 'checkout', '--quiet', '--detach', 'main');
    await stops(t, /branch/);
  },
  async 'leaves other worktrees alone, also one whose folder is away'() {
    const t = setup();
    git(t.root, 'worktree', 'add', '--quiet', '--detach', path.join(t.dir, 'other')); fs.renameSync(path.join(t.dir, 'other'), path.join(t.dir, 'away'));
    await t.run();
    assert.strictEqual(git(t.root, 'worktree', 'list').split('\n').length, 2);
  },
  async 'asks for a commit first'() {
    const t = setup(); write(t.root, { 'server/ours.js': 'half done\n' });
    await stops(t, /[Cc]ommit/);
  },
  async 'only looks with --check'() {
    const t = setup(); t.publish({ 'server/theirs.js': 'their module\n' });
    t.device.gameVersion = () => ({ name: '4.3.1', code: '431' });
    const before = [t.head(), t.server()];
    await t.run({ check: true });
    assert.deepStrictEqual([[t.head(), t.server()], t.device.calls, fs.existsSync(t.backups)], [before, [], false]);
    assert.match(t.said.join('\n'), new RegExp(`${NEW}.*official commits.* 2`));
    assert.match(t.said.join('\n'), /4\.3\.1.*431/);
  },
  async 'puts the old files back when an install breaks off'() {
    const t = setup(), before = t.server(); t.device.breaksAt = 'server/server.js';
    await assert.rejects(t.run(), /cable out/);
    assert.deepStrictEqual(t.server(), before);
  },
  async 'refuses a damaged backup before stopping the app, even when saves were not requested'() {
    const t = setup(); t.device.game = program(ORIGINAL);
    await t.run(); t.device.calls.length = 0;
    const folder = path.join(t.backups, fs.readdirSync(t.backups)[0]), before = t.server();
    const manifest = JSON.parse(read(folder, 'backup.json'));
    const files = ['pkg/server/server.js', 'saves/s1/player.json', 'saves/s1/meta.properties', 'libcocos2dcpp.so'];
    for (const file of files) {
      const data = fs.readFileSync(path.join(folder, file));
      assert.strictEqual(manifest.sha256[file], crypto.createHash('sha256').update(data).digest('hex'));
      write(folder, { [file]: 'changed' });
      assert.throws(() => t.undo(), /backup/i);
      fs.unlinkSync(path.join(folder, file));
      assert.throws(() => t.undo({ saves: true }), /backup/i);
      write(folder, { [file]: data });
    }
    for (const bad of ['{', null, { ...manifest, version: 999 }, { ...manifest, sha256: {} }, { ...manifest, version: undefined },
      { ...manifest, sha256: undefined }, { ...manifest, saves: [] }, { ...manifest, lacked: ['server/unrelated.js'] }]) {
      write(folder, { 'backup.json': typeof bad === 'string' ? bad : JSON.stringify(bad) });
      assert.throws(() => t.undo({ legacy: true, saves: true }), /backup/i);
    }
    assert.deepStrictEqual([t.device.calls, t.server(), fs.readdirSync(t.backups).length], [[], before, 1]);
    t.game(FIXED);
  },
  async 'verifies a new backup against the device before installing'() {
    const t = setup(), before = t.server(), { pull } = t.device;
    t.device.pull = (at, names, to) => {
      pull(at, names, to);
      if (at === 'data/saves') write(to, { 's1/player.json': 'truncated' });
    };
    await assert.rejects(t.run(), /backup/i);
    assert.deepStrictEqual([t.server(), t.device.calls], [before, []]);
    assert.throws(() => t.undo(), /no backup/);
  },
  async 'refuses a corrupt backup during automatic rollback'() {
    const t = setup();
    t.device.push = () => {
      t.device.calls.push('interrupted');
      const folder = path.join(t.backups, fs.readdirSync(t.backups)[0]);
      write(folder, { 'pkg/server/server.js': 'changed' });
      throw new Error('cable out');
    };
    await assert.rejects(t.run(), /backup/i);
    assert.deepStrictEqual(t.device.calls, ['stop', 'interrupted']);
  },
  async 'requires explicit consent for old backups and rejects unsafe names even with consent'() {
    const t = setup(), folder = path.join(t.backups, '2026-12-26T00-00-00-000Z');
    const old = { package: OLD, had: ['server/server.js'], lacked: [], saves: ['s1/player.json'] };
    const manifest = (data) => write(folder, { 'backup.json': JSON.stringify(data) });
    write(folder, { 'pkg/server/server.js': 'old', 'saves/s1/player.json': '{"level":2}' });
    manifest(old);
    assert.throws(() => t.undo(), /--legacy/);
    for (const change of [{ lacked: ['../saves/x'] }, { lacked: ['server/../package.env'] }, { lacked: ['server\\bad'] },
      { lacked: ["server/not'quoted"] }, { lacked: ['server/server.js'] }, { lacked: ['package.env'] }, { saves: ['/absolute'] },
      { saves: ['C:/bad'] }, { saves: ['s1/missing'] }, { game: true }, { game: 'false' }, { sha256: null }]) {
      manifest({ ...old, ...change });
      assert.throws(() => t.undo({ legacy: true }), /backup/i);
    }
    assert.deepStrictEqual(t.device.calls, []);
    manifest({ ...old, game: false });
    t.undo({ legacy: true, saves: true });
    assert.match(t.said.join('\n'), /unverified/i);
    assert.deepStrictEqual([t.server()['server/server.js'], read(t.app, 'data/saves/s1/player.json')], ['old', '{"level":2}']);
  },
  async 'never overwrites a backup or falls back to an older one when the newest manifest is missing'() {
    const t = setup(), before = t.server(), DateClass = Date;
    try {
      global.Date = class extends DateClass { constructor() { super('2026-12-29T00:00:00.000Z'); } };
      await t.run(); const after = t.server();
      t.undo(); assert.deepStrictEqual(t.server(), before);
      t.undo(); assert.deepStrictEqual(t.server(), after);
    } finally { global.Date = DateClass; }
    const dirs = fs.readdirSync(t.backups).sort();
    assert.strictEqual(dirs.length, 3);
    fs.unlinkSync(path.join(t.backups, dirs.at(-1), 'backup.json'));
    t.device.calls.length = 0;
    assert.throws(() => t.undo(), /backup/i);
    assert.deepStrictEqual(t.device.calls, []);
  },
  async 'undoes an install, and the undo'() {
    const t = setup(), before = t.server();
    await t.run(); const after = t.server();
    write(t.app, { 'data/saves/s1/player.json': '{"level":9}' });
    t.undo();
    assert.deepStrictEqual([t.server(), read(t.app, 'data/saves/s1/player.json')], [before, '{"level":9}']);
    t.undo();
    assert.deepStrictEqual(t.server(), after);
  },
  async 'finishes an undo that broke off with the next one'() {
    const t = setup(), before = t.server();
    await t.run(); t.device.breaksAt = 'server/server.js';
    assert.throws(() => t.undo(), /cable out/);
    assert.strictEqual(walk(t.backups).filter((n) => n.endsWith('/backup.json')).length, 2, 'the recovery backup is still usable');
    t.undo();
    assert.deepStrictEqual(t.server(), before);
  },
  async 'gives the saves of the backup back only when asked'() {
    const t = setup();
    await t.run();
    write(t.app, { 'data/saves/s1/player.json': '{"level":9}', 'data/saves/s2/player.json': '{"level":1}' });
    t.undo({ saves: true });
    assert.deepStrictEqual([read(t.app, 'data/saves/s1/player.json'), read(t.app, 'data/saves/s2/player.json')], ['{"level":7}', '{"level":1}']);
    t.undo({ saves: true });
    assert.strictEqual(read(t.app, 'data/saves/s1/player.json'), '{"level":9}');
  },
  async 'does not put code of another package back'() {
    const t = setup();
    await t.run(); t.publish({ 'server/theirs.js': 'their module\n' });
    await stops(t, new RegExp(OLD), () => t.undo());
  },
  async 'fixes the loading screen of the game too, and gives the original back'() {
    const t = setup(); t.device.game = program(ORIGINAL);
    const before = t.server();
    await t.run(); t.game(FIXED);
    assert.deepStrictEqual(t.device.calls, ['stop', 'push pkg', 'game', 'start']);
    const after = t.server();
    t.undo(); t.game(ORIGINAL); assert.deepStrictEqual(t.server(), before);
    t.undo(); t.game(FIXED); assert.deepStrictEqual(t.server(), after);
  },
  async 'fixes a game the app built again, without the tests and without a new install of the server'() {
    const t = setup(); t.device.game = program(ORIGINAL);
    await t.run(); const before = t.server();
    t.device.game = program(ORIGINAL, 2); t.device.calls.length = t.said.length = 0;
    await t.run(); t.game(FIXED, 2);
    assert.deepStrictEqual([t.server(), t.device.calls, t.said.some((l) => /tests/.test(l))], [before, ['stop', 'game', 'start'], false]);
    t.undo(); t.game(ORIGINAL, 2); assert.deepStrictEqual(t.server(), before);
  },
  async 'does nothing to a game that has the fix'() {
    const t = setup(); t.device.game = program(FIXED);
    await t.run(); t.device.calls.length = 0;
    await t.run(); t.game(FIXED);
    assert.deepStrictEqual([t.device.calls, t.said.at(-1)], [[], 'The app already has our version.']);
  },
  async 'leaves a game it does not know alone, and says so'() {
    const t = setup(), other = program(ORIGINAL); other.write('00000000', PLACES[2][0], 'hex'); t.device.game = Buffer.from(other);
    await t.run();
    assert.ok(t.device.game.equals(other)); assert.match(t.said.join('\n'), /loading screen/);
    assert.strictEqual(t.server()['server/ours.js'], 'new module\n');
  },
  async 'installs the server on an emulator without root rights, and says what stays'() {
    const t = setup(); t.device.game = program(ORIGINAL); t.device.root = false;
    await t.run(); t.game(ORIGINAL);
    assert.match(t.said.join('\n'), /loading screen[^\n]*root/);
    assert.strictEqual(t.server()['server/ours.js'], 'new module\n');
    t.undo(); t.game(ORIGINAL);
  },
  async 'installs the server also when the game cannot be changed'() {
    const t = setup(), before = t.server(); t.device.game = program(ORIGINAL); t.device.breaksAt = 'game';
    await t.run(); t.game(ORIGINAL);
    assert.match(t.said.join('\n'), /loading screen[^\n]*cable out/);
    assert.strictEqual(t.server()['server/ours.js'], 'new module\n');
    t.undo(); t.game(ORIGINAL); assert.deepStrictEqual(t.server(), before);
  },
  async 'leaves a game alone that the app builds again during the install'() {
    const t = setup(), { pull } = t.device; t.device.game = program(ORIGINAL);
    await t.run(); t.device.game = program(ORIGINAL); t.said.length = 0;
    t.device.pull = (...a) => { pull(...a); t.device.game = program(ORIGINAL, 2); };   // while the saves are copied
    await t.run(); t.game(ORIGINAL, 2);
    assert.match(t.said.join('\n'), /loading screen[^\n]*another game/);
    t.device.pull = pull; t.undo(); t.game(ORIGINAL, 2);
    await t.run(); t.game(FIXED, 2);
  },
  async 'does not put the program of an older game into a newer one'() {
    const t = setup(), before = t.server(); t.device.game = program(ORIGINAL);
    await t.run(); t.device.game = program(ORIGINAL, 2);
    t.undo(); t.game(ORIGINAL, 2); assert.deepStrictEqual(t.server(), before);
  },
  async 'only names the loading screen with --check'() {
    const t = setup(); t.device.game = program(ORIGINAL);
    await t.run({ check: true }); t.game(ORIGINAL);
    assert.deepStrictEqual([t.device.calls, fs.existsSync(t.backups)], [[], false]);
    assert.match(t.said.join('\n'), /loading screen/);
  },
  async 'does not install when the game is opened during the backup'() {
    const t = setup(), before = t.server(), { pull } = t.device;
    t.device.pull = (at, ...a) => { pull(at, ...a); if (at === 'data/saves') t.device.open = true; };
    await assert.rejects(t.run(), (e) => e instanceof Stop && /game is open/.test(e.message));
    assert.deepStrictEqual([t.server(), t.device.calls], [before, []]);
  },
  async 'stops the app before the undo copies the saves, and starts it again when that copy fails'() {
    const t = setup(), before = t.server();
    await t.run(); const after = t.server(); t.device.calls.length = 0;
    const { pull } = t.device;
    t.device.pull = (at, names, to) => { t.device.calls.push(`pull ${at}`); if (at === 'data/saves') write(to, { 's1/player.json': 'truncated' }); else pull(at, names, to); };
    assert.throws(() => t.undo(), /backup/i);
    assert.deepStrictEqual([t.server(), t.device.calls], [after, ['stop', 'pull pkg', 'pull data/saves', 'start']]);
    t.device.pull = pull;
    t.undo();
    assert.deepStrictEqual(t.server(), before);
  },
  async 'says a restore is done when only its recovery backup cannot be named'() {
    const t = setup(), before = t.server();
    await t.run(); t.device.calls.length = 0;
    const rename = fs.renameSync;
    fs.renameSync = (from, to) => { if (path.basename(from).startsWith('.pending-')) throw Object.assign(new Error('busy'), { code: 'EBUSY' }); return rename(from, to); };
    try {
      assert.throws(() => t.undo(), (e) => e instanceof Stop && /^Back to /.test(e.message) && /\.pending-/.test(e.message) && /Do not run this again/.test(e.message));
    } finally { fs.renameSync = rename; }
    assert.deepStrictEqual([t.server(), t.device.calls.at(-1)], [before, 'start']);
  },
  async 'has nothing to undo before the first install'() {
    const t = setup();
    await stops(t, /no backup/, () => t.undo());
  },
};

(async () => {
  let failed = 0;
  const filter = new RegExp(process.argv[2] || '');
  const selected = Object.entries(tests).filter(([name]) => filter.test(name));
  assert.ok(selected.length, 'no test names matched');
  for (const [name, go] of selected) {
    try { await go(); console.log(`ok ${name}`); } catch (e) { failed++; console.log(`FAIL ${name}: ${e.stack}`); }
  }
  console.log(failed ? `${failed} FAIL` : 'all ok');
  process.exitCode = failed ? 1 : 0;
})();
