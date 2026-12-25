/** sounds.html: listen to every take of every sound, and see where each recording comes from. */
import { CREDITS } from "./audio/credits";
import CLIPS from "./audio/clips.json";
import { SOUNDS } from "./audio/samples";
import { decodeClips, fetchClips, playTake, VOLUME } from "./audio/sfx";
import { masterChain, playRecipe } from "./audio/synth";
import { SOUND_NAMES, type SoundName } from "./core/sounds";

const WHAT: Record<SoundName, string> = {
  bark: "Bark",
  stun: "A bark stuns a cat",
  jump: "Jump",
  boing: "Bounce off a pig or a cat",
  zap: "Electric fence",
  zapSmall: "A cat or a pig gets zapped",
  gate: "Gate",
  bone: "Bone (the note climbs with each bone)",
  bone5: "Fifth bone",
  caught: "Caught by a cat",
  baa: "Sheep (higher along the chain)",
  spotted: "A cat spots you",
  hiss: "Cats hiss at each other (made in the browser)",
  mrrp: "A sleepy cat is woken",
  mrraow: "Landing on a cat",
  oink: "Pig",
  splash: "Trough",
  start: "Start",
  pause: "Pause",
  unpause: "Go on",
  home: "Home",
  inside: "The puppy goes inside",
  star: "Results star (1, 2, 3)",
  extraLife: "Extra heart",
  gameover: "Game over",
};
const STEPS: Partial<Record<SoundName, number[]>> = { bone: [1, 2, 3, 4], baa: [1, 3, 6], star: [1, 2, 3], boing: [0, 1], oink: [0, 1] };

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
const bytes = fetchClips();
let buffers: Awaited<ReturnType<typeof decodeClips>> | null = null;
async function audio() {
  if (!ctx) {
    ctx = new AudioContext();
    master = masterChain(ctx, VOLUME);
  }
  await ctx.resume();
  buffers ??= await decodeClips(ctx, await bytes);
  return { ctx, master: master!, buffers };
}

const tbody = document.querySelector("#sounds tbody")!;
for (const name of SOUND_NAMES) {
  const def = SOUNDS[name];
  const tr = document.createElement("tr");
  const td0 = document.createElement("td");
  td0.textContent = WHAT[name];
  const td1 = document.createElement("td");
  for (const step of STEPS[name] ?? [1]) {
    const takes = def.synth ? [[]] : def.takes(step);
    takes.forEach((take, i) => {
      const b = document.createElement("button");
      b.textContent = STEPS[name] ? `${step}.${i + 1}` : `${i + 1}`;
      b.onclick = async () => {
        const a = await audio();
        if (def.synth) playRecipe(a.ctx, a.master, name, { t: a.ctx.currentTime, pan: 0, step, rnd: Math.random });
        else playTake(a.ctx, a.master, a.buffers, take, { t: a.ctx.currentTime, pan: 0, gain: def.gain, pitch: 1 });
      };
      td1.appendChild(b);
    });
  }
  tr.append(td0, td1);
  tbody.appendChild(tr);
}

const cbody = document.querySelector("#credits tbody")!;
for (const c of CREDITS) {
  const ids = Object.entries(CLIPS)
    .filter(([, m]) => m.source.startsWith(c.prefix))
    .map(([id]) => id);
  const tr = document.createElement("tr");
  const a = document.createElement("a");
  a.href = c.link;
  a.textContent = c.work;
  const cells = [a, document.createTextNode(c.author), document.createTextNode(c.license), document.createTextNode(ids.join(", "))];
  for (const n of cells) {
    const td = document.createElement("td");
    td.appendChild(n);
    tr.appendChild(td);
  }
  cbody.appendChild(tr);
}
