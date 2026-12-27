// I-495 (issue #11): Dark Road scenes of one save played in another. The client keeps the Quest whose last scene it still owes in its own
// preferences (one file for every save), and the next Dark Road login plays it whatever save is open. When GET /dark/user names a
// boss stage to resume (darkStageResumption.bossStageId not 0) the client clears that value, sends POST /dark/stage/boss/retire and
// opens Dark Road as usual (found and tried on two saves by Actu4l-Human). So: the save that starts a Quest leaves its mark in a
// file of this device, next to the resource state; another save gets one answer that clears the value, and its retire takes the
// mark away. The save that started the Quest still sees its own scene.
'use strict';
const fs = require('fs');
const crypto = require('crypto');

function darkScene({ file, log = console.log }) {
  let clearing = false; // the last GET /dark/user asked the client to clear the value: the retire that follows is not a player's
  const read = () => { try { return String(JSON.parse(fs.readFileSync(file, 'utf8')).save || ''); } catch { return ''; } };
  const write = (save) => { try { if (save) fs.writeFileSync(file, JSON.stringify({ save })); else fs.rmSync(file, { force: true }); } catch (e) { log(`[dark] scene mark not written: ${e.message}`); } };
  // before the Dark Road answer: dark = player.dark of the open save. -> true when a retire only confirms the clearing
  function before(method, path, dark) {
    if (method !== 'POST') return false;
    if (path === '/dark/stage/boss/start') {
      clearing = false;
      dark.sceneMark ||= crypto.randomBytes(8).toString('hex');
      if (read() !== dark.sceneMark) write(dark.sceneMark);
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
    clearing = !!mark && mark !== dark.sceneMark;
    if (clearing) { log('[dark] the pending scene belongs to another save: cleared'); body.darkStageResumption.bossStageId = 1; }
    return body;
  }
  return { before, after };
}

module.exports = { darkScene };
