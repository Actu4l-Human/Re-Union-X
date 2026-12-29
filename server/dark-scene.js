// I-495 (issue #11): Dark Road scenes of one save played in another. The client keeps the Quest whose last scene it still owes in its own
// preferences (one file for every save), and the next Dark Road login plays it whatever save is open. When GET /dark/user names a
// boss stage to resume (darkStageResumption.bossStageId not 0) the client clears that value, sends POST /dark/stage/boss/retire and
// opens Dark Road as usual (found and tried on two saves by Actu4l-Human). So: the save that starts a Quest leaves its mark in a
// file of this device, next to the resource state; another save gets one answer that clears the value, and its retire takes the
// mark away. The save that started the Quest still sees its own scene.
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// saveFile: the save this server has open. The fork's dark.scene, beside the mark, held the path of the save that owed the scene: it
// becomes { path } once, and the next Quest started replaces it with a mark
function darkScene({ file, saveFile, log = console.log }) {
  let clearing = false; // the last GET /dark/user asked the client to clear the value: the retire that follows is not a player's
  const legacy = path.join(path.dirname(file), 'dark.scene');
  try {
    if (!fs.existsSync(file) && fs.existsSync(legacy)) fs.writeFileSync(file, JSON.stringify({ path: fs.readFileSync(legacy, 'utf8') }));
    fs.rmSync(legacy, { force: true });
  } catch (e) { log(`[dark] old scene owner not carried over: ${e.message}`); }
  const read = () => { try { return JSON.parse(fs.readFileSync(file, 'utf8')) || {}; } catch { return {}; } };
  // The launcher copies sceneMark too. Distinguish its slots without keeping the player's file name in the device state.
  const slot = saveFile && crypto.createHash('sha256').update(path.resolve(saveFile)).digest('hex');
  const owns = (mark, dark) => mark.save ? mark.save === dark.sceneMark && (!mark.slot || mark.slot === slot) : mark.path === saveFile;
  const write = (save) => { try { if (save) fs.writeFileSync(file, JSON.stringify({ save, slot })); else fs.rmSync(file, { force: true }); } catch (e) { log(`[dark] scene mark not written: ${e.message}`); } };
  // before the Dark Road answer: dark = player.dark of the open save. -> true when a retire only confirms the clearing
  function before(method, path, dark) {
    if (method !== 'POST') return false;
    if (path === '/dark/stage/boss/start') {
      clearing = false;
      dark.sceneMark ||= crypto.randomBytes(8).toString('hex');
      const mark = read();
      if (mark.save !== dark.sceneMark || mark.slot !== slot) write(dark.sceneMark);
    } else if (path === '/dark/stage/boss/retire' && clearing) {
      clearing = false;
      write('');
      return true;
    }
    return false;
  }
  // after it: the answer of GET /dark/user
  function after(method, path, dark, body) {
    if (method !== 'GET' || path !== '/dark/user' || !body || !body.darkStageResumption) return body;
    const mark = read();
    clearing = Boolean(mark.save || mark.path) && !owns(mark, dark);
    if (clearing) { log('[dark] the pending scene belongs to another save: cleared'); body.darkStageResumption.bossStageId = 1; }
    return body;
  }
  return { before, after };
}

module.exports = { darkScene };
