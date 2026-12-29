'use strict';
// Synthetic launcher state. Each process gets a fresh environment and log streams.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const assert = require('node:assert/strict');
const { test } = require('node:test');

const baseEnv = 'KHUX_RESOURCE_KEY=fixture-not-a-real-key\nKHUX_REVISION=123\nRX_PACKAGE=fixture-package\nRX_RESOURCES=fixture-resources\nKHUX_PET=1\n';

function withFixture(fn, env = baseEnv, installedVersion) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rx-avd-test-'));
  try {
    const pkg = path.join(root, 'pkg'), server = path.join(pkg, 'server');
    const data = path.join(root, 'data'), state = path.join(data, 'server.state');
    const saveA = path.join(data, 'saves', 's100', 'player.json');
    const saveB = path.join(data, 'saves', 's200', 'player.json');
    fs.mkdirSync(server, { recursive: true });
    fs.mkdirSync(path.dirname(saveA), { recursive: true });
    fs.mkdirSync(path.dirname(saveB), { recursive: true });
    fs.mkdirSync(path.join(data, 'logs'), { recursive: true });
    fs.writeFileSync(saveA, '{"fixture":"A"}');
    fs.writeFileSync(saveB, '{"fixture":"B"}');
    fs.writeFileSync(state, saveA);
    fs.writeFileSync(path.join(pkg, 'package.env'), env);
    fs.writeFileSync(path.join(data, 'settings.properties'), 'freeAp=true\njpVoices=false\n');
    const main = path.join(server, 'server.js');
    const report = "\nconsole.log(JSON.stringify({save:process.env.KHUX_SAVE,port:process.env.KHUX_HTTP_PORT,https:process.env.KHUX_HTTPS_PORT,dns:process.env.KHUX_DNS,bind:process.env.KHUX_BIND_HOST,url:process.env.KHUX_PUBLIC_URL,session:process.env.KHUX_SESSION_BASE,logs:process.env.KHUX_LOG_DIR,resource:process.env.KHUX_RESOURCE_STATE,pet:process.env.KHUX_PET,revision:process.env.KHUX_REVISION,app:process.env.RX_APP_VERSION,free:process.env.KHUX_FREE_AP_REFILL,jp:process.env.KHUX_JP_VOICES}));";
    fs.copyFileSync(path.join(__dirname, 'android-launcher.js'), path.join(server, 'android-launcher.js'));
    const pin = path.join(data, 'launcher-package.sha256');
    fs.writeFileSync(main, `'use strict';\nrequire('./android-launcher').configureAndroidLauncher(${JSON.stringify(installedVersion)});\n` + report);
    const serverLog = path.join(data, 'logs', 'server.log');
    function run(overrides = {}, preload = null) {
      const childEnv = { ...process.env };
      for (const key of Object.keys(childEnv)) if (/^(KHUX|RX)_/.test(key)) delete childEnv[key];
      // Fixtures intentionally emulate the broken native environment.
      Object.assign(childEnv, { KHUX_HTTP_PORT: '80', KHUX_DNS: '1', KHUX_BIND_HOST: '0.0.0.0' }, overrides);
      const before = fs.existsSync(serverLog) ? fs.statSync(serverLog).size : 0;
      const child = spawnSync(process.execPath, preload ? ['-r', preload, main] : [main],
        { encoding: 'utf8', env: childEnv, timeout: 5000 });
      const log = fs.existsSync(serverLog) ? fs.readFileSync(serverLog).subarray(before).toString('utf8') : '';
      const reportLine = (child.stdout + '\n' + log).split('\n').filter(line => line.startsWith('{"save":')).at(-1);
      return { ...child, log, report: child.status === 0 && reportLine ? JSON.parse(reportLine) : null };
    }
    fn({root,pkg,data,state,saveA,saveB,run,serverLog,main,pin});
  } finally { fs.rmSync(root, {recursive:true,force:true}); }
}

test('package.env alone leaves desktop or LDPlayer settings and streams alone', () => withFixture(f => {
  fs.unlinkSync(f.state);
  const r = f.run({ KHUX_SAVE: 'desktop.json', KHUX_HTTP_PORT: '9010' });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.report, {save:'desktop.json',port:'9010',dns:'1',bind:'0.0.0.0'});
  assert.equal(fs.existsSync(f.serverLog), false);
  assert.equal(fs.existsSync(f.pin), false);
}));
test('valid updates take effect on the next launch without writing a pin', () => withFixture(f => {
  assert.equal(f.run().report.revision, '123');
  assert.equal(fs.existsSync(f.pin), false);
  const updated = baseEnv.replace('KHUX_REVISION=123', 'KHUX_REVISION=124').replace('KHUX_PET=1', 'KHUX_PET=0');
  fs.writeFileSync(path.join(f.pkg, 'package.env'), updated + 'KHUX_DNS=1\n');
  const r = f.run();
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.report.revision, '124');
  assert.equal(r.report.pet, '0');
  assert.equal(r.report.dns, '0');
  assert.equal(r.report.save, f.saveA);
  assert.equal(fs.existsSync(f.pin), false);
}));
test('legacy fingerprints are ignored and left untouched', () => withFixture(f => {
  for (const marker of ['0'.repeat(64) + '\n', 'invalid', 'x'.repeat(80)]) {
    fs.writeFileSync(f.pin, marker);
    const r = f.run();
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.report.revision, '123');
    assert.equal(fs.readFileSync(f.pin, 'utf8'), marker);
  }
}));
test('missing package.env with a selected save cannot start desktop mode', () => withFixture(f => {
  fs.unlinkSync(path.join(f.pkg, 'package.env'));
  const r = f.run();
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /package\.env/);
  assert.equal(fs.existsSync(f.pin), false);
}));
test('real entry point checks the AVD package before loading application modules', () => withFixture(f => {
  assert.equal(f.run().status, 0);
  fs.copyFileSync(path.join(__dirname, 'server.js'), f.main);
  fs.appendFileSync(path.join(f.pkg, 'package.env'), 'PATH=unexpected\n');
  const r = f.run();
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /Unexpected package.env key/);
  assert.doesNotMatch(r.stderr + r.log, /fixture-not-a-real-key/);
}));
test('package revision must be numeric', () => withFixture(f => {
  const r = f.run();
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /KHUX_REVISION/);
}, baseEnv.replace('KHUX_REVISION=123', 'KHUX_REVISION=invalid')));

test('exact network configuration, selected save, package state and settings', () => withFixture(f => {
  const r = f.run();
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.report, {
    save:f.saveA,port:'8080',https:'8443',dns:'0',bind:'127.0.0.1',
    url:'http://127.0.0.1:8080',session:'http://127.0.0.1:8080',
    logs:path.join(f.data,'logs'),resource:path.join(f.data,'resource.state'),
    pet:'1',revision:'123',free:'1',jp:'0'
  });
  assert.ok(!r.stdout.includes('fixture-not-a-real-key'));
}));
test('dynamic save switching uses current server.state every launch', () => withFixture(f => {
  assert.equal(f.run().report.save, f.saveA);
  fs.writeFileSync(f.state, f.saveB);
  assert.equal(f.run().report.save, f.saveB);
  assert.equal(fs.readFileSync(f.saveA,'utf8'),'{"fixture":"A"}');
  assert.equal(fs.readFileSync(f.saveB,'utf8'),'{"fixture":"B"}');
}));
test('new save allowed only in valid existing directory', () => withFixture(f => {
  fs.unlinkSync(f.saveB);
  fs.writeFileSync(f.state,f.saveB);
  assert.equal(f.run().report.save,f.saveB);
  assert.ok(!fs.existsSync(f.saveB));
}));
test('empty launcher selection never starts the desktop server', () => withFixture(f => {
  fs.writeFileSync(f.state, '');
  const r = f.run();
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /Invalid server.state/);
}));
test('missing selected save directory fails', () => withFixture(f => {
  fs.rmSync(path.dirname(f.saveB),{recursive:true});fs.writeFileSync(f.state,f.saveB);
  assert.notEqual(f.run().status,0);
  assert.equal(fs.existsSync(f.pin), false);
}));
test('reject external, legacy, relative and malformed save paths', () => withFixture(f => {
  for (const value of [path.join(f.root,'player.json'),path.join(f.data,'save','player.json'),
    's100/player.json',path.join(path.dirname(f.saveA),'meta.properties'),f.saveA+'\n'+f.saveB]) {
    fs.writeFileSync(f.state,value); const r=f.run();assert.notEqual(r.status,0,value);
  }
}));
test('reject symlinked save file', { skip: process.platform==='win32' }, () => withFixture(f => {
  fs.unlinkSync(f.saveA);fs.symlinkSync(f.saveB,f.saveA);assert.notEqual(f.run().status,0);
}));
test('reject symlinked save directory', { skip: process.platform==='win32' }, () => withFixture(f => {
  fs.rmSync(path.dirname(f.saveA),{recursive:true});fs.symlinkSync(path.dirname(f.saveB),path.dirname(f.saveA));
  assert.notEqual(f.run().status,0);
}));
test('reject unsupported package env key', () => withFixture(f => {
  const r=f.run();assert.notEqual(r.status,0);assert.match(r.stderr,/Unexpected package.env key/);
}, baseEnv+'PATH=/unsafe\n'));
test('missing required package variables fail closed', () => withFixture(f => {
  assert.notEqual(f.run().status,0);
}, 'KHUX_REVISION=123\n'));
test('known different launcher version fails closed', () => withFixture(f => {
  const r=f.run({RX_APP_VERSION:'0.2.35'});assert.notEqual(r.status,0);assert.match(r.stderr,/Launcher version changed/);
}));
test('use the installed version when translation loses it, but prefer a live launcher after an upgrade', () => withFixture(f => {
  assert.equal(f.run().report.app, '0.2.33');
  assert.equal(f.run({RX_APP_VERSION:'0.2.34'}).report.app, '0.2.34');
}, baseEnv, '0.2.33'));
test('package cannot override the declared launcher version', () => withFixture(f => {
  assert.equal(f.run().report.app, '0.2.34');
  const r = f.run({RX_APP_VERSION:'0.2.33'});
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /Launcher version changed/);
}, baseEnv + 'RX_APP_VERSION=0.2.34\n'));
test('an unsupported package version also fails without a live version', () => withFixture(f => {
  const r = f.run();
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /Launcher version changed/);
}, baseEnv + 'RX_APP_VERSION=0.2.35\n'));
test('settings follow updated application settings without editing file', () => withFixture(f => {
  const file=path.join(f.data,'settings.properties');fs.writeFileSync(file,'freeAp=false\njpVoices=true\n');
  assert.equal(f.run().report.free,'0');assert.equal(f.run().report.jp,'1');
  assert.equal(fs.readFileSync(file,'utf8'),'freeAp=false\njpVoices=true\n');
}));

test('late logging captures marker and report in both native output and server.log', () => withFixture(f => {
  const r = f.run();
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.log, /Launcher logging: late-tee/);
  assert.match(r.stdout, /Launcher logging: late-tee/);
  assert.equal(r.log, r.stdout);
  assert.ok(!r.log.includes('fixture-not-a-real-key'));
}));
test('late logger preserves stderr, Buffer, encoding and callback behavior', () => withFixture(f => {
  fs.appendFileSync(f.main, "\nprocess.stderr.write(Buffer.from('buffer-stderr\\n')); process.stdout.write('6865780a', 'hex', () => console.error('callback-ran'));");
  const r = f.run();
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.log, /buffer-stderr/);
  assert.match(r.stderr, /buffer-stderr/);
  assert.match(r.log, /hex\n/);
  assert.match(r.stdout, /hex\n/);
  assert.match(r.log, /callback-ran/);
  assert.match(r.stderr, /callback-ran/);
}));
test('unexpected existing logger refuses to double-wrap', () => withFixture(f => {
  const partial = path.join(f.root, 'partial-preload.js');
  fs.writeFileSync(partial, "process.stdout._rxOrig = process.stdout.write;");
  const r = f.run({}, partial);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /Partial preload logger/);
}));
test('active launcher logger is not replaced or duplicated', () => withFixture(f => {
  const preload = path.join(f.root, 'active.js');
  fs.writeFileSync(preload, `
    for (const stream of [process.stdout, process.stderr]) {
      stream._rxOrig = stream.write;
      stream.write = chunk => { require('fs').appendFileSync(process.env.RX_LOG, chunk); return true; };
    }
  `);
  const r = f.run({RX_LOG:f.serverLog}, preload);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, '');
  assert.equal(r.report.save, f.saveA);
  assert.equal((r.log.match(/Launcher logging: preload/g) || []).length, 1);
}));
test('existing logger with a different path refuses to double-wrap', () => withFixture(f => {
  const existing = path.join(f.root, 'existing-preload.js');
  fs.writeFileSync(existing, "for(const s of [process.stdout, process.stderr]) s._rxOrig = s.write;");
  const r = f.run({RX_LOG:path.join(f.root,'unexpected.log')}, existing);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /Existing preload logger targets an unexpected path/);
}));
const actualPreload = process.env.RX_PRELOAD_TEST_FILE;
test('launcher preload: missing RX_LOG repaired without replay', { skip: !actualPreload }, () => withFixture(f => {
  const r = f.run({}, actualPreload);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.log, /Launcher logging: late-tee/);
  assert.equal(r.report.save, f.saveA);
  assert.equal(r.log, r.stdout);
}));
test('launcher preload: active logger retained, duplicate output avoided', { skip: !actualPreload }, () => withFixture(f => {
  const r = f.run({RX_LOG:f.serverLog}, actualPreload);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.log, /Launcher logging: preload/);
  assert.equal(r.report.save, f.saveA);
  assert.equal(r.stdout, '');
  assert.equal((r.log.match(/Launcher logging:/g) || []).length, 1);
}));
