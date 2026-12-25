"""Cut, clean and compress the recorded sound effects into public/sounds/.

Sources (all fetched from GitHub, licenses checked in each source):
  oculus/  Oculus Audio Pack 01 (CC BY 4.0) from github.com/facebookincubator/Meta-open-sound
  fsl/     CC0 packs from github.com/Robj1925/free-sfx-library (lavender.pet collection, Kenney, ...)
  vcsl/    Versilian Community Sample Library (CC0) from github.com/sgossner/VCSL
  freesound/<id>_<user>.mp3  the public high-quality preview of each Freesound sound (CC0 or
           CC BY 4.0, each checked on its page and credited in src/audio/credits.ts); only
           recordings of real animals, no imitations

Usage: python3 tools/build_sounds.py RAW_DIR
Writes public/sounds/<id>.mp3 and src/audio/clips.json (lengths, for the tests).
"""
import json, os, subprocess, sys, tempfile
import numpy as np

RAW = sys.argv[1]
OUT = os.path.join(os.path.dirname(__file__), "..", "public", "sounds")
CAT = "highpass=f=260,afftdn=nr=14:nf=-42"
# id: (source file, start s, end s or None, extra filter, fade out s, kbps)
C = {}
def clip(id, src, a=0.0, b=None, af="", fade=0.04, kbps=64):
    C[id] = (src, a, b, af, fade, kbps)

# --- the puppy: yips and barks of small dogs -----------------------------
att = "oculus/ANMLDog_DogAttention_OS_01.ogg"
for i, (a, b) in enumerate([(0.02, 0.20), (0.27, 0.46), (0.55, 0.74), (0.83, 0.99), (1.14, 1.29)], 1):
    clip(f"yip{i}", att, a - 0.01, b + 0.06, "highpass=f=180")
POM = "freesound/608732_yunjish.mp3"  # a Pomeranian
for i, (a, b) in enumerate([(6.93, 7.17), (8.23, 8.46), (11.68, 11.91), (12.84, 13.08), (13.92, 14.16)], 1):
    clip(f"pom{i}", POM, a, b, "highpass=f=180")
clip("maltipoo", "freesound/625274_YUXUANZHAO.mp3", 0.20, 0.49, "highpass=f=180")
clip("terrier", "freesound/630648_haulaway.mp3", 0.73, 0.96, "highpass=f=180")
clip("yelp", "freesound/452180_kyles.mp3", 0.76, 1.16, "highpass=f=180", 0.06)
clip("whine", "freesound/350593_AustinXYZ.mp3", 0.0, 0.63, "highpass=f=180", 0.1)
clip("whimper1", "freesound/452202_kyles.mp3", 3.58, 3.90, "highpass=f=250", 0.06)
# --- cats -----------------------------------------------------------------
FF = "fsl/Micro_Pack_-_Cat_Meows__Cat_Meows_-_Feeding_Frenzy.wav"
FT = "fsl/Micro_Pack_-_Cat_Meows__Cat_Meows_-_Food_Time_{}.wav"
clip("mew1", FF, 7.55, 7.92, CAT)
clip("mew2", FF, 6.60, 7.20, CAT)
clip("mew3", FT.format(12), 0.04, 0.70, CAT)
clip("mew4", FT.format(9), 0.13, 0.88, CAT)
clip("trill1", "freesound/668825_MBPL.mp3", 0.03, 0.86, "highpass=f=200", 0.08)
clip("trill2", "freesound/850104_CatPhony.mp3", 0.19, 0.74, "highpass=f=200", 0.08)
clip("trill3", "freesound/850103_CatPhony.mp3", 0.49, 0.79, "highpass=f=200", 0.06)
HISS = "highpass=f=300"
clip("hiss1", "freesound/485952_aunrea.mp3", 0.0, 0.67, HISS, 0.12)
clip("hiss2", "freesound/146963_Zabuhailo.mp3", 0.33, 1.20, HISS, 0.15)
clip("hiss3", "freesound/386738_ken788.mp3", 101.20, 102.06, HISS, 0.15)
clip("hiss4", "freesound/803589_designerschoice.mp3", 0.02, 0.90, HISS, 0.15)
clip("hiss5", "freesound/620962_cdonahueucsd.mp3", 0.0, 0.53, HISS, 0.1)
clip("mrraow1", FT.format(4), 0.02, 0.86, CAT, 0.08)
clip("mrraow2", FT.format(13), 0.04, 1.04, CAT, 0.08)
clip("mrraow3", FF, 5.07, 5.76, CAT, 0.08)
clip("mrraow4", FF, 3.59, 4.52, CAT, 0.08)
# --- farm -----------------------------------------------------------------
clip("squeal", "oculus/ANMLFarm_PigSqueal_OS_01.ogg", 0.0, 0.42, "lowpass=f=3800", 0.08)
PIG = "freesound/158746_felix.blume.mp3"  # a real pig, recorded in the Limousin
for i, (a, b) in enumerate([(3.02, 3.80), (4.84, 5.28), (10.29, 10.98), (21.44, 21.92)], 1):
    clip(f"grunt{i}", PIG, a, b, "highpass=f=60", 0.1)
clip("grunt5", "freesound/536746_egomassive.mp3", 0.12, 1.16, "highpass=f=60", 0.08)
clip("baa1", "oculus/ANMLFarm_Sheep_OS_01.ogg", 0.03, 0.82, "", 0.1)
clip("baa2", "oculus/ANMLFarm_Sheep_OS_02.ogg", 0.0, 0.78, "", 0.1)
clip("baa3", "freesound/414541_emilyws.mp3", 1.55, 2.56, "", 0.15)
clip("baa4", "freesound/414541_emilyws.mp3", 3.44, 3.90, "", 0.1)
clip("baa5", "freesound/692900_satoristudios3.mp3", 0.24, 1.16, "lowpass=f=7000", 0.2)
clip("baa6", "freesound/692900_satoristudios3.mp3", 2.59, 3.33, "lowpass=f=7000", 0.15)
clip("baa7", "freesound/677221_satoristudios3.mp3", 0.02, 0.96, "", 0.2)
clip("baa8", "freesound/669872_SergioJbs.mp3", 1.07, 1.61, "", 0.12)
# --- movement and things ----------------------------------------------------
for i in (1, 2, 3):
    clip(f"whoosh{i}", f"oculus/WHSH_WhooshSmall_OS_0{i}.ogg", 0.0, None, "", 0.03)
for i, b in zip((1, 2, 3, 4), (0.55, 0.6, 0.85, 0.6)):
    clip(f"boing{i}", f"oculus/TOONBoing_BounceCartoony_OS_0{i}.ogg", 0.0, b, "", 0.15)
clip("zap1", "fsl/MMRetroArcadeSoundsPack1_0_5__Electric3.ogg", 0.0, None, "lowpass=f=6000", 0.06)
clip("zap2", "fsl/MMRetroArcadeSoundsPack1_0_5__Electric2.ogg", 0.0, 0.45, "lowpass=f=6000", 0.1)
for i, n in zip((1, 2, 3), ("000", "002", "004")):
    clip(f"wood{i}", f"fsl/kenney_impactsounds__impactWood_light_{n}.ogg", 0.0, None, "", 0.05)
for i, (n, a, b) in enumerate([("02", 0.02, 0.30), ("03", 0.01, 0.20), ("04", 0.01, 0.32), ("01", 0.0, 0.46)], 1):
    clip(f"crunch{i}", f"fsl/80-CC0-creature-SFX__eat_{n}.ogg", a, b, "highpass=f=150", 0.05)
for i, (n, b) in enumerate([("02", 0.56), ("06", 0.42), ("14", 0.46), ("15", 0.42)], 1):
    clip(f"splash{i}", f"fsl/40-cc0-water-splash-slime-sfx__splash_{n}.ogg", 0.0, b, "", 0.12)
clip("door", "oculus/DOORWood_FrontDoorClose_OS_01.ogg", 0.0, 0.5, "lowpass=f=7000", 0.1)
clip("tick", "oculus/UIClick_WoodBack_OS_01.ogg", 0.0, 0.2, "", 0.05)
clip("tock", "oculus/UIClick_WoodConfirm_OS_01.ogg", 0.0, 0.22, "", 0.05)
# --- music: a real glockenspiel and bell tree (VCSL), and mallet stings ---------
for n in ("G5", "C6", "G6", "C7"):
    clip(f"glock{n}", f"vcsl/glock_medium_{n}_01.wav", 0.0, 1.2, "", 0.5, 80)
for n in ("E5", "F#5", "G#5"):
    clip(f"belltree{n.replace('#', 's')}", f"vcsl/BellTree_Hit_{n}_rr1_Mid.wav", 0.0, 0.8, "highpass=f=400", 0.3, 80)
clip("victory", "oculus/MUSCStngr_VictoryMallet_OS_01.ogg", 0.0, 2.6, "", 0.6, 80)
clip("levelup", "oculus/MUSCStngr_LevelUpMallet_OS_01.ogg", 0.0, 2.1, "", 0.5, 80)
clip("loss", "oculus/MUSCStngr_LossMallet_OS_01.ogg", 0.0, 3.0, "", 0.6, 80)

def run(*a):
    subprocess.run(a, check=True, capture_output=True)

def load(path):
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-ac", "1", "-ar", "44100", "-f", "f32le", "-"], capture_output=True, check=True).stdout
    return np.frombuffer(raw, dtype=np.float32)

os.makedirs(OUT, exist_ok=True)
meta = {}
with tempfile.TemporaryDirectory() as tmp:
    for id, (src, a, b, af, fade, kbps) in C.items():
        wav = os.path.join(tmp, id + ".wav")
        args = ["ffmpeg", "-y", "-v", "error", "-ss", str(a)]
        if b is not None:
            args += ["-to", str(b)]
        args += ["-i", os.path.join(RAW, src), "-ac", "1", "-ar", "44100"]
        if af:
            args += ["-af", af]
        run(*args, wav)
        x = load(wav)
        n = len(x)
        # short fades so no clip starts or ends with a click, then peak to -3 dBFS
        fi = min(int(0.004 * 44100), n // 4)
        fo = min(int(fade * 44100), n // 2)
        g = np.ones(n, dtype=np.float32)
        g[:fi] = np.linspace(0, 1, fi)
        g[n - fo:] *= np.linspace(1, 0, fo) ** 2
        x = x * g
        x = x / (np.abs(x).max() + 1e-9) * 0.708
        raw = os.path.join(tmp, id + ".f32")
        x.astype(np.float32).tofile(raw)
        mp3 = os.path.join(OUT, id + ".mp3")
        run("ffmpeg", "-y", "-v", "error", "-f", "f32le", "-ar", "44100", "-ac", "1", "-i", raw, "-c:a", "libmp3lame", "-b:a", f"{kbps}k", mp3)
        meta[id] = {"length": round(n / 44100, 3), "bytes": os.path.getsize(mp3), "source": src}
        print(f"{id:12s} {n / 44100:5.2f}s {os.path.getsize(mp3) / 1024:5.1f} KB  <- {src}")
json.dump(meta, open(os.path.join(os.path.dirname(__file__), "..", "src", "audio", "clips.json"), "w"), indent=1, sort_keys=True)
print(f"{len(meta)} clips, {sum(m['bytes'] for m in meta.values()) / 1024:.0f} KB in all")
