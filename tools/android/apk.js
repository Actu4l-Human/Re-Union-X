// Read-only game APK preflight for update.js. Android's build-tools read the manifest and verify both APKs.
'use strict';
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const APP = 'org.reunionx.app', GAME = 'org.reunionx.game';
const win = process.platform === 'win32';
const exe = (name) => win ? `${name}.exe` : name;

// The same SDK search for platform-tools and build-tools. Prefer an explicit location over Studio settings.
function* sdks() {
  for (const dir of [process.env.ANDROID_HOME, process.env.ANDROID_SDK_ROOT]) if (dir) yield dir;
  if (process.env.APPDATA) {
    const studio = path.join(process.env.APPDATA, 'Google');
    for (const d of fs.existsSync(studio) ? fs.readdirSync(studio).filter((n) => n.startsWith('AndroidStudio')).sort().reverse() : []) {
      const f = path.join(studio, d, 'options', 'android.sdk.path.xml');
      const sdk = fs.existsSync(f) && /androidSdkAbsolutePath" value="([^"]+)"/.exec(fs.readFileSync(f, 'utf8'))?.[1];
      if (sdk) yield sdk;
    }
  }
  if (process.env.LOCALAPPDATA) yield path.join(process.env.LOCALAPPDATA, 'Android', 'Sdk');
  yield path.join(os.homedir(), 'Android', 'Sdk');
  yield path.join(os.homedir(), 'Library', 'Android', 'sdk');
}

function findAdb() {
  for (const dir of sdks()) {
    const adb = path.join(dir, 'platform-tools', exe('adb'));
    if (fs.existsSync(adb)) return adb;
  }
  return exe('adb');
}

function java() {
  const studio = process.env.ProgramFiles && path.join(process.env.ProgramFiles, 'Android', 'Android Studio', 'jbr');
  for (const dir of [process.env.JAVA_HOME, studio]) {
    if (dir && fs.existsSync(path.join(dir, 'bin', exe('java')))) return path.join(dir, 'bin', exe('java'));
  }
  return exe('java');
}

function buildTools() {
  for (const sdk of sdks()) {
    const builds = path.join(sdk, 'build-tools');
    if (!fs.existsSync(builds)) continue;
    for (const version of fs.readdirSync(builds).sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))) {
      const dir = path.join(builds, version), aapt = path.join(dir, exe('aapt2'));
      if (!fs.existsSync(aapt)) continue;
      const signer = path.join(dir, 'apksigner'), jar = path.join(dir, 'lib', 'apksigner.jar');
      if (!win && fs.existsSync(signer)) return { aapt, signer: [signer] };
      // On Windows use the jar, not cmd.exe with an APK path in a command string.
      if (fs.existsSync(jar)) return { aapt, signer: [java(), '-jar', jar] };
    }
  }
  throw new Error('Install Android SDK Build-Tools with aapt2 and apksigner and set ANDROID_HOME to the SDK folder.');
}

function run(tool, args) {
  return execFileSync(tool, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
}

function metadata(aapt, file) {
  let row;
  try { row = /^package: .+$/m.exec(run(aapt, ['dump', 'badging', file]))?.[0]; }
  catch { throw new Error('aapt2 could not read the candidate. Check that it is a game APK, not a bundle or an archive.'); }
  const field = (key) => new RegExp(` ${key}='([^'\\x00-\\x1f]+)'`).exec(row)?.[1];
  const pkg = field('name'), name = field('versionName'), code = field('versionCode');
  if (!pkg || !name || !/^\d+$/.test(code) || Number(field('versionCodeMajor') || 0) !== 0) throw new Error('Missing or unsupported APK package/version metadata from aapt2.');
  return { pkg, name, code };
}

// Only leaf signer certificates count. A public key, source stamp or just one of several signers is not a match.
function certificates([tool, ...args], api, file) {
  let output;
  try { output = run(tool, [...args, 'verify', '--verbose', '--print-certs', '--min-sdk-version', api, '--max-sdk-version', api, file]); }
  catch { throw new Error(`apksigner could not verify ${path.basename(file)} for API ${api}. Check Java, the SDK Build-Tools and the APK signature.`); }
  const count = /^Number of signers: (\d+)\s*$/m.exec(output)?.[1];
  const digests = new Map();
  for (const line of output.split(/\r?\n/)) {
    const match = /^Signer #(\d+) certificate SHA-256 digest:\s*(.*?)\s*$/.exec(line);
    if (!match) continue;
    const id = Number(match[1]), digest = match[2].toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(digest) || digests.has(id) || id !== digests.size + 1) throw new Error('Invalid apksigner certificate SHA-256 output.');
    digests.set(id, digest);
  }
  if (!digests.size || (count && digests.size !== Number(count))) throw new Error('Incomplete apksigner certificate SHA-256 output.');
  return [...new Set(digests.values())].sort();
}

/** A reason to refuse, or an empty string. A failed read or verification is unknown, not a mismatch. */
function checkApk(device, file) {
  const app = device.launcher, game = device.gameVersion(), pkg = device.package();
  console.log(`Launcher ${APP} ${app.name} (versionCode ${app.code || 'unknown'}) on ${device.name}, package ${pkg || 'unknown'}.`);
  console.log(`Installed game ${GAME} ${game.name || 'unknown'} (versionCode ${game.code || 'unknown'}).`);
  const { aapt, signer } = buildTools();
  const candidate = metadata(aapt, file);
  console.log(`Candidate ${candidate.pkg} ${candidate.name} (versionCode ${candidate.code}).`);
  if (!app.code || !pkg) throw new Error('Check the launcher installation and download its server package first.');
  if (!game.name || !game.code) throw new Error('Cannot identify the installed game. Start it from the launcher first.');
  const api = device.apiLevel();
  if (!/^[1-9]\d*$/.test(api)) throw new Error('Cannot read the Android API level from the device.');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'reunionx-apk-'));
  try {
    const base = path.join(dir, 'base.apk');
    device.pullGameApk(base);
    const installed = certificates(signer, api, base), next = certificates(signer, api, file);
    const match = installed.join() === next.join();
    console.log(`Signer: ${match ? 'match' : 'mismatch'} for API ${api}. Certificate SHA-256:\n  Installed: ${installed.join(', ')}\n  Candidate: ${next.join(', ')}`);
    const problems = [];
    if (candidate.pkg !== GAME) problems.push(`Wrong package. Choose ${GAME}.`);
    if (BigInt(candidate.code) < BigInt(game.code)) problems.push('Downgrade. Choose a game with the same or higher versionCode.');
    if (!match) problems.push('Choose an APK signed by the installed game signer(s).');
    return problems.join(' ');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

module.exports = { APP, GAME, findAdb, checkApk };
