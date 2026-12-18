// AZAHAR dev - EXPLOSION LAB page: the playable street of the game (night, rain, the game's camera) with the explosion
// proposals of src/destruct/booms (see boom_lab.js for the parameters).
//   node tools/build.cjs --entry src/dev/boom_lab_entry.js --template src/dev/blank.html --out out/boom_lab.html
//   open out/boom_lab.html?boom=A&loop=1          (loop=all: A..F one after another; boom=0: today's explosion)
//   node tools/boom_clips.cjs --boom A             (frames, MP4 and strip: ref/explosiones/)
import './boom_lab.js';      // first: it catches window.__azahar as play_entry.js sets it
import './play_entry.js';
