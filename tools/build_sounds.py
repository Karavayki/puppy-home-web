"""Cut, clean and compress the recorded sound effects into public/sounds/.

Sources (all fetched from GitHub, licenses checked in each source):
  oculus/  Oculus Audio Pack 01 (CC BY 4.0) from github.com/facebookincubator/Meta-open-sound
  fsl/     CC0 packs from github.com/Robj1925/free-sfx-library (lavender.pet collection, Kenney, ...)
  vcsl/    Versilian Community Sample Library (CC0) from github.com/sgossner/VCSL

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
clip("bark1", "fsl/80-CC0-creature-SFX__barking_01.ogg", 0.0, 0.34, "highpass=f=180")
clip("bark2", "fsl/80-CC0-creature-SFX__barking_02.ogg", 0.0, 0.32, "highpass=f=180")
clip("bark3", "oculus/ANMLDog_DogBark_OS_01.ogg", 0.0, 0.32, "highpass=f=180")
clip("bark4", "oculus/ANMLDog_DogBark_OS_02.ogg", 0.0, 0.36, "highpass=f=180")
# --- cats -----------------------------------------------------------------
FF = "fsl/Micro_Pack_-_Cat_Meows__Cat_Meows_-_Feeding_Frenzy.wav"
FT = "fsl/Micro_Pack_-_Cat_Meows__Cat_Meows_-_Food_Time_{}.wav"
clip("mew1", FF, 7.55, 7.92, CAT)
clip("mew2", FF, 6.60, 7.20, CAT)
clip("mew3", FT.format(12), 0.04, 0.70, CAT)
clip("mew4", FT.format(9), 0.13, 0.88, CAT)
clip("mrrp1", FF, 7.92, 8.24, CAT)
clip("mrrp2", FF, 8.67, 9.04, CAT)
clip("mrraow1", FT.format(4), 0.02, 0.86, CAT, 0.08)
clip("mrraow2", FT.format(13), 0.04, 1.04, CAT, 0.08)
clip("mrraow3", FF, 5.07, 5.76, CAT, 0.08)
clip("mrraow4", FF, 3.59, 4.52, CAT, 0.08)
# --- farm -----------------------------------------------------------------
clip("oink1", "oculus/ANMLFarm_PigSqueal_OS_01.ogg", 0.0, 0.42, "lowpass=f=3800", 0.08)
clip("oink2", "oculus/ANMLFarm_PigSqueal_OS_02.ogg", 0.01, 0.42, "lowpass=f=3800", 0.08)
clip("baa1", "oculus/ANMLFarm_Sheep_OS_01.ogg", 0.03, 0.82, "", 0.1)
clip("baa2", "oculus/ANMLFarm_Sheep_OS_02.ogg", 0.0, 0.78, "", 0.1)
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
