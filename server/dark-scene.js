// Whose unfinished Dark Road scene the phone remembers (official issue #11).
// The 4.3.1 client writes the quest it starts into its own data (dark_boss_movie_id, class SceneDarkroadHome) and sets it back to 0 after
// the last scene. At the next Dark Road login it plays what is left (SceneDarkroadNotice). All saves of a phone share that data, so a save
// at Quest 8 got the scene another one had left after Quest 75.
// The server cannot read it, but at the login the client clears it by itself when GET /dark/user names an unfinished boss battle
// (SceneTitle::callDarkLogin). It then gives that battle up (276), without a word to the player.
'use strict';
const fs = require('fs'), path = require('path');

/** Completes `answer`, what the server is about to send for the Dark Road request `apiPath` of the save in `saveFile`. The save that started
 *  the last quest is kept beside the file of KHUX_RESOURCE_STATE, with what belongs to the phone. Without that file there is one save only. */
function keepScene(apiPath, answer, saveFile) {
  const state = process.env.KHUX_RESOURCE_STATE;
  if (!state || (apiPath !== '/dark/stage/boss/start' && apiPath !== '/dark/user')) return;
  const file = path.join(path.dirname(state), 'dark.scene'), owner = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
  if (owner === saveFile) return;
  if (apiPath === '/dark/stage/boss/start') fs.writeFileSync(file, saveFile);
  else if (owner) answer.darkStageResumption.bossStageId = 1; // the client only asks whether it is 0
}

module.exports = { keepScene };
