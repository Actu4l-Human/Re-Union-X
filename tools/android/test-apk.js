// node tools/android/test-apk.js
// Run the CLI in a child with only the read-only SDK commands below available. No emulator, SDK, git or network.
'use strict';
const assert = require('assert');
const child = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const candidate = 'new game & test.apk', serial = 'emulator-1234', win = process.platform === 'win32';
const a = 'aa'.repeat(32), b = 'bb'.repeat(32), c = 'cc'.repeat(32);

// Loaded with --require before the updater. Unexpected commands (including git fetch) must fail the test, not just the check.
function tools() {
  const scenario = process.env.SCENARIO;
  const unexpected = (cmd) => { console.error(`Unexpected command: ${cmd}`); process.exit(2); };
  child.spawn = unexpected;
  child.execFileSync = (file, args) => {
    const cmd = args.join(' ');
    if (file === path.resolve('platform-tools', win ? 'adb.exe' : 'adb')) {
      if (cmd === 'devices') return `List of devices attached\n${serial}\tdevice\nother\tdevice\n`;
      if (args[0] !== '-s' || args[1] !== serial) return unexpected(cmd);
      const op = args.slice(2).join(' ');
      if (op === 'shell dumpsys package org.reunionx.app') return '    versionCode=134 minSdk=26\n    versionName=0.2.34\n';
      if (op === 'shell dumpsys package org.reunionx.game') return scenario === 'absent' ? '' : '    versionCode=431 minSdk=25\n    versionName=4.3.1\n';
      if (op.startsWith('shell sed ') && op.endsWith('/pkg/package.env')) return '2026-12-28.2253\n';
      if (op === 'shell getprop ro.build.version.sdk') return scenario === 'api' ? '' : '34\n';
      if (op === 'shell pm path org.reunionx.game') return 'package:/data/app/game/base.apk\npackage:/data/app/game/split_config.x86.apk\n';
      if (args[2] === 'pull' && args[3] === '/data/app/game/base.apk' && args.length === 5) {
        fs.writeFileSync(args[4], 'installed'); return '';
      }
    }
    if (file === path.resolve('build-tools', '36.0.0', win ? 'aapt2.exe' : 'aapt2')) {
      if (args.length !== 3 || args[0] !== 'dump' || args[1] !== 'badging') return unexpected(cmd);
      const current = fs.readFileSync(args[2], 'utf8') === 'installed';
      if (current) return "package: name='org.reunionx.game' versionCode='431' versionName='4.3.1'\n";
      const pkg = scenario === 'wrong' ? 'other.game' : 'org.reunionx.game';
      const code = scenario === 'downgrade' ? '99' : scenario === 'badging' ? '4xx' : '1000';
      return `package: name='${pkg}' versionCode='${code}' versionName='4.3.2' platformBuildVersionName='14'\n`;
    }
    if (path.basename(file).replace(/\.exe$/, '') === 'java' && args[0] === '-jar' && args[1] === path.resolve('build-tools', '36.0.0', 'lib', 'apksigner.jar')) {
      if (args[2] !== 'verify' || !args.includes('--print-certs') || !['--min-sdk-version', '--max-sdk-version'].every((k) => args[args.indexOf(k) + 1] === '34')) return unexpected(cmd);
      const current = fs.readFileSync(args.at(-1), 'utf8') === 'installed';
      if (!current && scenario === 'unsigned') throw new Error('verification failed');
      const signers = current ? [a, b] : scenario === 'different' ? [a, c] : scenario === 'partial' ? [a, ''] : [b.toUpperCase(), a];
      return 'Verifies\nNumber of signers: 2\n' + signers.map((hash, i) => `Signer #${i + 1} certificate SHA-256 digest: ${hash}\nSigner #${i + 1} public key SHA-256 digest: ${c}\n`).join('');
    }
    return unexpected(`${file} ${cmd}`);
  };
}

function test(dir) {
  const sdk = path.join(dir, 'build-tools', '36.0.0');
  fs.mkdirSync(path.join(sdk, 'lib'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'platform-tools'));
  fs.writeFileSync(path.join(sdk, 'lib', 'apksigner.jar'), '');
  fs.writeFileSync(path.join(sdk, win ? 'aapt2.exe' : 'aapt2'), '');
  fs.writeFileSync(path.join(dir, 'platform-tools', win ? 'adb.exe' : 'adb'), '');
  fs.writeFileSync(path.join(dir, candidate), 'candidate');
  const check = ['--check', '--apk', candidate, '--serial', serial];
  const run = (scenario, status, args = check) => {
    const env = { ...process.env, TEMP: dir, TMP: dir, TMPDIR: dir, APPDATA: dir, LOCALAPPDATA: dir, ANDROID_HOME: dir, ANDROID_SDK_ROOT: dir, JAVA_HOME: dir, ProgramFiles: dir, SCENARIO: scenario };
    const r = child.spawnSync(process.execPath, ['--require', __filename, path.join(__dirname, 'update.js'), ...args], { env, cwd: dir, encoding: 'utf8' });
    const out = r.stdout + r.stderr;
    assert.strictEqual(r.status, status, `${scenario}: ${out}`);
    assert.deepStrictEqual(fs.readdirSync(dir).sort(), ['build-tools', candidate, 'platform-tools']);
    return out;
  };
  const out = run('match', 0);
  for (const words of [/org\.reunionx\.app.*0\.2\.34.*134/, /org\.reunionx\.game.*4\.3\.1.*431/, /2026-12-28\.2253/, /org\.reunionx\.game.*4\.3\.2.*1000/, /signer.*\bmatch\b/i, /not.*guarantee/i, /back ?up/i, /manual/i]) assert.match(out, words);
  for (const [scenario, why] of [['wrong', /package/i], ['downgrade', /downgrade/i], ['different', /signer.*mismatch/i], ['partial', /signer.*unknown/i], ['unsigned', /signer.*unknown/i], ['absent', /installed game/i], ['badging', /versionCode|metadata/i], ['api', /API level/i]]) {
    const failure = run(scenario, 1);
    assert.match(failure, why); assert.match(failure, /back ?up/i);
  }
  assert.match(run('missing', 1, ['--check', '--apk', 'missing.apk', '--serial', serial]), /missing\.apk/);
  for (const args of [['--apk', candidate], ['--check', '--apk'], ['--check', '--apk='], [...check, '--commit', 'abc'], [...check, '--undo'], ['--undo', '--check'], ['--saves'], ['--legacy'], ['--undo', '--commit', 'abc'], [...check, '--serial', 'other']]) {
    assert.match(run('usage', 1, args), /Usage:.*update\.js/);
  }
  console.log('ok offline APK check, signer sets, refusal paths and CLI combinations');
}

if (require.main !== module) tools();
else {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'reunionx-apk-test-'));
  try { test(dir); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
