"""Generate a soft, royalty-free ambient demo track for the site."""
import numpy as np
import wave

SR = 44100
DUR = 162.0
N = int(SR * DUR)
t = np.arange(N) / SR


def midi(n):
    return 440.0 * 2 ** ((n - 69) / 12.0)


def env_adsr(n, a, d, s, r, sr=SR):
    a = min(int(a * sr), n)
    d = min(int(d * sr), max(0, n - a))
    r = min(int(r * sr), max(0, n - a - d))
    e = np.ones(n)
    if a > 0:
        e[:a] = np.linspace(0, 1, a) ** 1.5
    if d > 0:
        e[a:a + d] = np.linspace(1, s, d)
    e[a + d:] = s
    if r > 0:
        r = min(r, n)
        e[-r:] *= np.linspace(1, 0, r) ** 1.2
    return e


def note(freq, start, length, amp=0.1, attack=0.01, release=0.3, detune=0.0):
    i0 = int(start * SR)
    i1 = min(N, i0 + int(length * SR))
    if i0 >= N or i1 <= i0:
        return np.zeros(N)
    n = i1 - i0
    tt = np.arange(n) / SR
    f = freq * (1 + detune)
    sig = (
        np.sin(2 * np.pi * f * tt)
        + 0.28 * np.sin(2 * np.pi * 2 * f * tt)
        + 0.10 * np.sin(2 * np.pi * 3 * f * tt)
    )
    e = env_adsr(n, attack, 0.6, 0.72, release)
    out = np.zeros(N)
    out[i0:i1] = sig * e * amp
    return out


def pad(freqs, start, length, amp=0.055):
    out = np.zeros(N)
    for k, f in enumerate(freqs):
        for det in (-0.0012, 0.0012):
            out += note(
                f, start, length,
                amp=amp / (len(freqs) * 2),
                attack=2.2, release=2.8,
                detune=det + k * 0.00007,
            )
    return out


# ---- chord bed -------------------------------------------------------------
progression = [
    [45, 52, 55, 59, 60],   # Am9
    [41, 48, 52, 57],       # Fmaj7
    [48, 55, 59, 64],       # Cmaj7
    [43, 50, 59, 64],       # G6
]
chord_len = 8.0
pad_mix = np.zeros(N)
bass_mix = np.zeros(N)
for bar in range(int(np.ceil(DUR / chord_len))):
    start = bar * chord_len
    chord = progression[bar % 4]
    pad_mix += pad([midi(n) for n in chord], start, chord_len + 1.2, amp=0.07)
    root = midi(chord[0] - 12)
    for p in range(2):
        bass_mix += note(root, start + p * 4.0, 3.9, amp=0.085, attack=0.35, release=1.4)

# ---- sparse melody ---------------------------------------------------------
rng = np.random.default_rng(7)
pent = [69, 72, 74, 76, 79, 81]  # A minor pentatonic
mel_mix = np.zeros(N)
mel_start = 10.0
while mel_start < DUR - 14:
    if rng.random() < 0.62:
        n = pent[int(rng.integers(0, len(pent)))]
        length = float(rng.choice([1.6, 2.2, 3.0]))
        amp = float(rng.uniform(0.028, 0.05))
        mel_mix += note(midi(n), mel_start, length, amp=amp, attack=0.008, release=length * 0.75)
    mel_start += float(rng.choice([3.0, 4.0, 4.0, 6.0]))

# ---- air / texture ---------------------------------------------------------
noise = rng.normal(0, 1, N)
air = np.zeros(N)
alpha = 0.02
acc = 0.0
for i in range(N):
    acc += alpha * (noise[i] - acc)
    air[i] = acc
air *= 0.35 / (np.max(np.abs(air)) + 1e-9)
lfo = 0.55 + 0.45 * np.sin(2 * np.pi * 0.035 * t + 1.2)
air *= lfo * 0.035

# ---- simple stereo + delay ------------------------------------------------
mono = pad_mix + bass_mix + mel_mix + air
delay = np.zeros(N)
for d_sec, gain in ((0.11, 0.30), (0.23, 0.20), (0.37, 0.13), (0.53, 0.08)):
    d = int(d_sec * SR)
    delay[d:] += mono[:-d] * gain
wet = mono + delay

left = wet.copy()
right = wet.copy()
haas = int(0.012 * SR)
left[haas:] += wet[:-haas] * 0.12
right[:-haas] += wet[haas:] * 0.12

# ---- fades + normalize ----------------------------------------------------
fade_in = int(2.5 * SR)
fade_out = int(6.0 * SR)
fade = np.ones(N)
fade[:fade_in] = np.linspace(0, 1, fade_in) ** 1.4
fade[-fade_out:] = np.linspace(1, 0, fade_out) ** 1.6
left *= fade
right *= fade

peak = max(np.max(np.abs(left)), np.max(np.abs(right)))
gain = 0.89 / peak
left *= gain
right *= gain

stereo = np.stack([left, right], axis=1)
pcm = np.clip(stereo * 32767, -32768, 32767).astype("<i2")

out_path = "/Users/kd/projects/limousine-music/assets/audio/demo-track.wav"
with wave.open(out_path, "wb") as w:
    w.setnchannels(2)
    w.setsampwidth(2)
    w.setframerate(SR)
    w.writeframes(pcm.tobytes())

print("wrote", out_path, "seconds:", DUR, "peak:", peak)
