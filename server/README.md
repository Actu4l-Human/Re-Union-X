# KHUX private server — phase B

> Historical page of phase B (October 2026: first boot with the physical phone). Today's server (LDPlayer bench,
> master, Shop, medals, traits...) is described in [HANDOFF.md](../HANDOFF.md) and in [docs/notes/](../docs/notes/):
> [server.md](../docs/notes/server.md), [banco.md](../docs/notes/banco.md), [medaglie.md](../docs/notes/medaglie.md), [shop.md](../docs/notes/shop.md).

Node, **zero dependencies**: `crypto` and `zlib` are built in, so AES-256-CBC and gzip
work without installing anything.

## Android launcher startup

The server detects the Android Studio launcher automatically. It supports **0.2.33** (133) and **0.2.34** (134) on Android 14 with ARM64 translation. This is a Node startup mode, not an APK build. It does not require a profile, an injector or an environment variable. Desktop and LDPlayer use their normal settings.

Ship the normal `pkg/server` files, including `server.js` and `android-launcher.js`, alongside `pkg/package.env`. Before starting Node, the launcher creates `data/logs` and writes the selected absolute `data/saves/<id>/player.json` path into `data/server.state`. `data` and `pkg` are siblings. The server reads the selection before importing application modules, binds HTTP to `127.0.0.1:8080`, disables DNS and uses the launcher log. Keep logs private.

The server reads `package.env` on every launch. Valid package updates take effect on the next start without manual approval. The server ignores any old `data/launcher-package.sha256` file and never creates one. Missing required settings, unexpected keys, a nonnumeric revision, an invalid save or a known incompatible launcher version still stop startup.

Do not combine these files with a previously injected `server.js`. The standalone 1.0.1 manager is available in Git revision `b3fc636` for restoring an old installation **before** switching to native startup. After switching, restore from a matching pre-migration backup instead. Preserve the current saves.

Run `node --test server/test-android-launcher.js` from the repository root for offline checks. Set `RX_PRELOAD_TEST_FILE` to a trusted local copy of the launcher preload to include its two optional tests.

## Take in an official update

The app updates its game data by itself, and that puts the official server in place of this one. `tools/android/update.js` brings the official changes into your branch and puts this version back:

1. For launcher **0.2.34**, install it over the old app and use the green **UPDATE** card to rebuild the game with your original 5.0.1 and 4.3.1 files. For game data, open **Settings**, tap **Check for updates** and take the update.
2. Close the game, and commit your changes.
3. Run `node tools/android/update.js` from the repository root.

The command compares the server files of the app with the official repository, and merges the commit they come from. It leaves out anything newer, because newer code can need data the app does not have yet. Then it runs all test suites with the app's own tables, which takes a few minutes. It copies the saves and the files it replaces to `%LOCALAPPDATA%\ReunionX\backups`, and installs the last commit. At the next **Play** the game asks to download its tables again. They come from the local server.

Launcher 0.2.34 builds the game with the loading-screen fix. The command leaves a fixed game alone. For an older game that still needs the fix, the emulator needs a system image without Google Play (`tools/android/game-fix.js`).

New Moogle Shop Scrooges come with maximum-level skills. Unlike the official December 28 update, this version keeps levels you already saved, including changes made in the save editor.

The code of a package can reach the official repository hours after the package. Until then the command stops and names the closest commit, and the app runs the official version. Run the command again later.

A conflict or a failing test changes nothing, neither in your branch nor in the app. If the copy to the app breaks off, the old files go back.

Before replacing a game APK, run `node tools/android/update.js --check --apk "game.apk"`. This separate check reads the launcher, game and package versions and compares the APK's package name, version code and signing certificates with the installed game. It needs Android SDK Build-Tools (`aapt2` and `apksigner`) and Java. It does not fetch Git history, change the device or install anything. A match does not guarantee installation. If the signers differ or cannot be verified, stop. Do not uninstall the game or clear its data.

Back up the game and launcher data separately before replacing an APK. The server updater backs up saves and the files it replaces, not the APKs or the entire game. It checks the manifest and SHA-256 hashes of new backups before restoring anything. If a check fails, keep the backup and recover an intact copy. An older backup without checksums requires `--legacy`; only use this for a copy you trust.

| Option | What it does |
|---|---|
| `--check` | Only says what is new. |
| `--check --apk <path>` | Checks a local game APK against the installed game instead of checking for server updates. |
| `--commit <id>` | Takes in this official commit instead of looking for the one of the package. |
| `--undo` | Puts the server files of the last backup back, and the program of the game if that run changed it. A second `--undo` reverses the first. |
| `--undo --saves` | Puts the saves of that backup back too. |
| `--undo --legacy` | Allows an older backup without checksums. Add `--saves` to restore its saves too. |
| `--serial <device>` | Chooses the device when more than one has the app. |

The command needs git, Node.js 22 or later and the platform tools of the Android SDK. It is tested on the Android Studio emulator only. `node tools/android/test-update.js` and `node tools/android/test-apk.js` test it without a device.

## What it does

It answers the two initial exchanges derived from the binary (see `../PHASE-A.md`) and
**logs everything else**.

| Exchange | Response |
|---|---|
| bootstrap | `{url, nativeToken}` (`maintenance` omitted: any value, even `0`, means maintenance) |
| session | `{nativeSessionId, sharedSecurityKey}` |

The key point: **we choose the `sharedSecurityKey`**, so from that moment on we
control the AES key of the whole channel. And the `url` we hand over becomes the
base of all subsequent calls — which is why there is no need to patch the binary.

### The logger is the real tool

The game endpoints cannot be enumerated from the binary's strings. But every
request the client sends us is logged in `logs/requests.ndjson` with
method, path, headers and **decrypted** body, and gets an empty but valid response
so that the client carries on and shows us the next call.

Discovering the sequence is worth more than answering a single call well.

## Note on the IV scheme

The payload format is documented (`JSON → base64 → AES-256-CBC → base64`), but
**we do not know how the IV is derived**. Instead of guessing, `khux-codec.js` tries
four strategies — zero IV, prepended IV, first 16 bytes of the key, last 16 — and
reports which one worked. The client's first real request will tell us by itself.

Round-trip verified on all four.

## Startup

```bash
KHUX_PUBLIC_URL="https://192.168.1.198" node server/server.js
```

| Variable | Default | Notes |
|---|---|---|
| `KHUX_PUBLIC_URL` | `https://127.0.0.1` | **The machine's IP on the LAN**, not localhost: it is what the phone must be able to reach |
| `KHUX_HTTP_PORT` | `80` | |
| `KHUX_HTTPS_PORT` | `443` | active only if the certificates exist |
| `KHUX_BIND_HOST` | `0.0.0.0` | address the HTTP, HTTPS, DNS and Photon listeners bind to; `127.0.0.1` keeps them off the network |
| `KHUX_DNS` | active | `0` to disable the resolver |
| `KHUX_DNS_PORT` | `53` | |
| `KHUX_DNS_UPSTREAM` | `1.1.1.1` | where to forward what we do not hijack |
| `KHUX_HIJACK` | `sqex-bridge.jp,kingdomhearts.com,square-enix.com` | suffixes to hijack |

Ports 80, 443 and 53 on Windows may require elevated privileges: for local
tests use `KHUX_HTTP_PORT=8080 KHUX_DNS_PORT=5355`.

## The DNS resolver

Built in, with no dependencies (`dgram` is built in). It does two things:

1. **Hijacks** the domains listed in `KHUX_HIJACK` to our IP. It answers only
   `A` queries; for `AAAA` it returns an empty but valid response, which pushes the
   client onto IPv4.
2. **Forwards everything else** upstream, so the phone stays usable while we
   use it as DNS.

And above all it **logs every query** in `logs/dns.ndjson`. This resolves the unknown
left over from phase A: we never extracted the bootstrap host from the binary —
it lives in a packed library — and we know it only from an external source. Whatever
name the client resolves at startup will appear in the log in clear text.

If after starting the game the DNS log shows a host we are not hijacking,
add it to `KHUX_HIJACK` and try again.

So on the phone it is enough to set the manual DNS to `192.168.1.198`: no apps and no
router changes.

## Full procedure with a physical phone

### 1. Certificate

```bash
./server/make-cert.sh 192.168.1.198
```

Generates a CA and a certificate valid for `*.sqex-bridge.jp`, `*.kingdomhearts.com` and
the given IP.

### 2. APK

Use the original APK as it is: a repackaged APK is refused by the game's protector
([protector.md](../docs/notes/protector.md)). Since Android 7 apps ignore user-installed CAs, so the
CA must be a **system** CA (on the LDPlayer bench `tools/ldplayer/phaseb-guest.sh` installs it).

### 3. On the device

1. Install the original APK
2. Install `server/certs/ca.crt` as a **system CA certificate**
3. Make `psg.sqex-bridge.jp` resolve to `192.168.1.198` — local DNS, or a
   resolver that accepts overrides

### 4. Start the server and open the game

Every request will appear in the console. Those marked `[?]` are endpoints we do not
handle yet: they are exactly what we want to discover.

## Warning: VPN

On this machine Appgate SDP and Connect Tunnel appear to be active. A VPN can
hijack the routing and prevent the phone from reaching the PC on the local network:
they almost certainly have to be disabled during tests.

## Files

| File | |
|---|---|
| `server.js` | HTTP/HTTPS server, routes, logger |
| `khux-codec.js` | payload codec, with detection of the IV strategy |
| `make-cert.sh` | generation of CA and certificate |
| `logs/requests.ndjson` | every request received — not versioned |
