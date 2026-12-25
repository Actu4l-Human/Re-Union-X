'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const pkg = path.dirname(__dirname);
const data = path.join(pkg, '..', 'data');
const logs = path.join(data, 'logs');
const logFile = path.join(logs, 'server.log');
const launcherVersion = '0.2.33';

function readConfig(filename, maxBytes, optional = false) {
  const stat = fs.lstatSync(filename, { throwIfNoEntry: !optional });
  if (!stat) return undefined;
  if (!stat.isFile() || stat.size > maxBytes) {
    throw new Error('[RX-AVD] Invalid or oversized ' + path.basename(filename));
  }
  return fs.readFileSync(filename);
}

function packageSettings(bytes) {
  const env = Object.create(null);
  for (const raw of bytes.toString('utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const at = line.indexOf('=');
    if (at <= 0) continue;
    const key = line.slice(0, at);
    if (!/^(KHUX|RX)_[A-Za-z0-9_]+$/.test(key)) throw new Error('[RX-AVD] Unexpected package.env key.');
    env[key] = line.slice(at + 1);
  }
  for (const key of ['KHUX_RESOURCE_KEY', 'KHUX_REVISION', 'RX_PACKAGE', 'RX_RESOURCES']) {
    if (!env[key]) throw new Error('[RX-AVD] Missing package setting: ' + key);
  }
  if (!/^\d+$/.test(env.KHUX_REVISION)) throw new Error('[RX-AVD] Invalid KHUX_REVISION.');
  if ([process.env.RX_APP_VERSION, env.RX_APP_VERSION].some(v => v && v !== launcherVersion)) {
    throw new Error('[RX-AVD] Launcher version changed.');
  }
  return env;
}

// Android user 0 exposes the same external files through several mount paths.
function externalPath(value) {
  return value.replace(/^\/(?:sdcard|storage\/self\/primary)(?=\/|$)/, '/storage/emulated/0');
}

function selectedSave(state) {
  const raw = state.toString('utf8').trim();
  const saves = path.join(data, 'saves');
  if (!path.isAbsolute(raw) || /[\r\n\0]/.test(raw)) throw new Error('[RX-AVD] Invalid server.state.');
  const parts = path.relative(externalPath(saves), externalPath(raw)).split(path.sep);
  if (parts.length !== 2 || !/^[A-Za-z0-9_-]+$/.test(parts[0]) || parts[1] !== 'player.json') {
    throw new Error('[RX-AVD] Expected saves/<id>/player.json.');
  }
  // Avoid realpath on Android FUSE. Only the player file may be absent for a new save.
  const dir = path.join(saves, parts[0]);
  if (!fs.lstatSync(saves).isDirectory() || !fs.lstatSync(dir).isDirectory()) {
    throw new Error('[RX-AVD] Invalid save directory.');
  }
  const file = path.join(dir, 'player.json');
  const stat = fs.lstatSync(file, { throwIfNoEntry: false });
  if (stat && !stat.isFile()) throw new Error('[RX-AVD] Invalid player file.');
  return file;
}

// The launcher's preload also installs polyfills. Never run it twice to recover logging.
function ensureLauncherLog() {
  const streams = [process.stdout, process.stderr];
  const hooked = streams.map(stream => typeof stream._rxOrig === 'function');
  if (hooked.every(Boolean)) {
    if (externalPath(process.env.RX_LOG || '') !== externalPath(logFile)) {
      throw new Error('[RX-AVD] Existing preload logger targets an unexpected path.');
    }
    return 'preload';
  }
  if (hooked.some(Boolean)) throw new Error('[RX-AVD] Partial preload logger detected.');
  const fd = fs.openSync(logFile, 'a');
  for (const stream of streams) {
    const original = stream.write;
    stream.write = function (chunk, encoding) {
      try {
        if (typeof chunk === 'string') {
          fs.writeSync(fd, chunk, null, typeof encoding === 'string' ? encoding : 'utf8');
        } else if (ArrayBuffer.isView(chunk)) {
          fs.writeSync(fd, chunk);
        }
      } catch { /* A log failure must not suppress native output or its callback. */ }
      return original.apply(this, arguments);
    };
  }
  return 'late-tee';
}

function configureAndroidLauncher() {
  if (path.basename(pkg) !== 'pkg') return false;
  const android = process.platform === 'android' || externalPath(pkg).endsWith('/Android/data/org.reunionx.app/files/pkg');
  if (android && !fs.existsSync('/system/lib64/libndk_translation.so')) return false;

  const pinFile = path.join(data, 'launcher-package.sha256');
  const pin = readConfig(pinFile, 65, true);
  const state = readConfig(path.join(data, 'server.state'), 4096, !android && !pin);
  if (!state) return false;
  const logMode = ensureLauncherLog();
  const bytes = readConfig(path.join(pkg, 'package.env'), 65536);
  const digest = crypto.createHash('sha256').update(bytes).digest('hex');
  if (pin) {
    const expected = pin.toString('utf8').trim();
    if (!/^[a-f0-9]{64}$/.test(expected)) throw new Error('[RX-AVD] Invalid launcher-package.sha256.');
    if (digest !== expected) throw new Error('[RX-AVD] Package configuration changed. Review package.env before re-enrolling.');
  }
  const config = packageSettings(bytes);
  const save = selectedSave(state);
  const settings = readConfig(path.join(data, 'settings.properties'), 65536, true);
  const props = Object.create(null);
  for (const line of (settings?.toString('utf8') || '').split(/\r?\n/)) {
    const match = /^\s*(freeAp|jpVoices)\s*[=:]\s*(true|false)\s*$/.exec(line);
    if (match) props[match[1]] = match[2];
  }
  Object.assign(config, {
    KHUX_HTTP_PORT: '8080', KHUX_HTTPS_PORT: '8443', KHUX_DNS: '0', KHUX_BIND_HOST: '127.0.0.1',
    KHUX_PUBLIC_URL: 'http://127.0.0.1:8080', KHUX_SESSION_BASE: 'http://127.0.0.1:8080',
    KHUX_SAVE: save, RX_APP_VERSION: launcherVersion, KHUX_LOG_DIR: logs,
    KHUX_RESOURCE_DIR: path.join(pkg, 'resources'), KHUX_RESOURCE_STATE: path.join(data, 'resource.state'),
    KHUX_RESOURCE_REMOTE: 'serrandapaladin/asset-mirror@pkg', KHUX_PYTHON: '/nonexistent',
    KHUX_FREE_AP_REFILL: props.freeAp === 'true' ? '1' : '0', KHUX_JP_VOICES: props.jpVoices === 'true' ? '1' : '0',
    TMPDIR: '/data/user/0/org.reunionx.app/cache', HOME: '/data/user/0/org.reunionx.app/files', RX_LOG: logFile,
  });

  // Java's Os.setenv may not reach the translated Node runtime. Set values before any app import.
  const changed = Object.keys(config).some(key => process.env[key] !== config[key]);
  for (const [key, value] of Object.entries(config)) {
    process.env[key] = value;
    if (process.env[key] !== value) throw new Error('[RX-AVD] Node did not retain configuration key: ' + key);
  }
  // Trust the first valid installation, never silently replace a previously recorded digest.
  if (!pin) fs.writeFileSync(pinFile, digest + '\n', {flag: 'wx', mode: 0o600});
  console.log('[RX-AVD] Launcher logging: ' + logMode + '.');
  console.log('[RX-AVD] ' + (changed ? 'Restored' : 'Verified') +
    ' launcher environment. HTTP 127.0.0.1:8080; DNS disabled; selected save validated.');
  return true;
}

module.exports = { configureAndroidLauncher };
