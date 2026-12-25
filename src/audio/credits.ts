/** Where each recording comes from. Every clip's source file is in clips.json. */
export interface Credit {
  /** the start of the source path in tools/build_sounds.py */
  prefix: string;
  work: string;
  author: string;
  license: "CC0 1.0" | "CC BY 4.0";
  link: string;
  /** where the files were fetched from */
  via: string;
}

export const CREDITS: Credit[] = [
  {
    prefix: "oculus/",
    work: "Oculus Audio Pack 01",
    author: "Oculus VR, LLC",
    license: "CC BY 4.0",
    link: "https://developers.meta.com/vr/downloads/package/oculus-audio-pack-1/",
    via: "https://github.com/facebookincubator/Meta-open-sound",
  },
  {
    prefix: "fsl/Micro_Pack_-_Cat_Meows",
    work: "Micro Pack - Cat Meows",
    author: "Ben Burnes (Abstraction)",
    license: "CC0 1.0",
    link: "https://abstractionmusic.com",
    via: "https://github.com/Robj1925/free-sfx-library",
  },
  {
    prefix: "fsl/80-CC0-creature-SFX",
    work: "80 CC0 creature SFX",
    author: "collected by lavender.pet",
    license: "CC0 1.0",
    link: "https://github.com/Robj1925/free-sfx-library/blob/main/LICENSE-NOTES.md",
    via: "https://github.com/Robj1925/free-sfx-library",
  },
  {
    prefix: "fsl/40-cc0-water-splash-slime-sfx",
    work: "40 CC0 water, splash and slime SFX",
    author: "collected by lavender.pet",
    license: "CC0 1.0",
    link: "https://github.com/Robj1925/free-sfx-library/blob/main/LICENSE-NOTES.md",
    via: "https://github.com/Robj1925/free-sfx-library",
  },
  {
    prefix: "fsl/MMRetroArcadeSoundsPack",
    work: "Retro Arcade Sounds Pack",
    author: "The Motion Monkey",
    license: "CC0 1.0",
    link: "https://github.com/Robj1925/free-sfx-library/blob/main/LICENSE-NOTES.md",
    via: "https://github.com/Robj1925/free-sfx-library",
  },
  {
    prefix: "fsl/kenney_impactsounds",
    work: "Impact Sounds",
    author: "Kenney",
    license: "CC0 1.0",
    link: "https://kenney.nl",
    via: "https://github.com/Robj1925/free-sfx-library",
  },
  {
    prefix: "vcsl/",
    work: "Versilian Community Sample Library",
    author: "Versilian Studios and contributors (Sam Gossner)",
    license: "CC0 1.0",
    link: "https://github.com/sgossner/VCSL",
    via: "https://github.com/sgossner/VCSL",
  },
];

export const creditFor = (source: string): Credit | undefined => CREDITS.find((c) => source.startsWith(c.prefix));
