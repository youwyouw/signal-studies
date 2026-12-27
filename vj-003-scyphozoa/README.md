# VJ-003 / Scyphozoa

[Signal Studies](../) · Aurelia · Corona · Specimen · Alarm · Chrysaora · Phyllorhiza

A browser instrument for bare hands and a webcam. Pinch for intensity, turn the palm for tone, close a fist to sink the music. The sound is synthesized live from a mains hum and the body contracts on its kick.

![Aurelia, Spiral and Chrysaora contracting on the kick](preview.gif)

## Play

[Open it in the browser](https://youwyouw.github.io/signal-studies/vj-003-scyphozoa/), turn the sound on and allow the camera. Laptop Chrome tracks hands best. On a phone, use headphones for the low end.

- **Tutorial** demonstrates six gestures with drawn hands. The camera checks each one before the next appears.
- **Start** opens the instrument directly. Without a camera, the sliders cover the same controls.
- **Auto** walks through the pictures while no hand is in view.
- **Line in** and **Load track** replace the built-in score. The picture then follows the attacks in your audio.
- On a touchscreen, tap the canvas to contract, drag with one finger to tilt, pinch with two fingers for intensity, and hold two fingers to sink.

Hand tracking runs on the device. No camera frame leaves the browser.

## Gestures

| Gesture | Action |
| --- | --- |
| Thumb and index | Pinch for quiet, spread for full intensity |
| Palm | Thin and crisp |
| Back of the hand | Heavy kick and noise |
| Fist | Hold to sink the music |
| Open hand | Surface on the next half bar |
| Two hands apart | Lengthen the echo |
| Two hands tilted | Sweep filter cutoff, body twist and lamp rotation |
| Two fists, open both | Change to another picture on the beat |

## Keys

| Key | Action |
| --- | --- |
| 1 – 6 | Aurelia / Corona / Specimen / Alarm / Chrysaora / Phyllorhiza |
| Q / W / E / R / T / Y / U / O | Film / rays / rings / spiral / matrix / trace / metal / polar |
| X | Shuffle |
| D | Hold to sink |
| I | Negative or positive |
| G | Hold for a glitch burst |
| K | Quantize on or off |
| B | Toggle blackout |
| A / N | Automatic sequence / new individual |
| M / F / H | Mute / fullscreen / hide controls |
| Space | Pause |

## Run locally

From the repository root, start a static server.

```sh
python3 -m http.server 8000 --bind 127.0.0.1
```

Open [localhost:8000/vj-003-scyphozoa/](http://localhost:8000/vj-003-scyphozoa/). If hand tracking does not start on Windows, run `python serve.py` in this folder instead.

## Source

| File | Purpose |
| --- | --- |
| `index.html` | Cover, controls and responsive layout |
| `main.js` | Timing, transitions, audio graph and input |
| `sound.js` | Hum, kick, clicks, noise, dub chord, tape echo and room |
| `hands.js`, `ride.js` | Hand reading, smoothing and gesture detection |
| `lesson.js`, `lines.js` | Tutorial logic and the drawn hands |
| `body.js`, `fields.js` | Canal, muscle and tentacle patterns for the six animals |
| `gel.js` | Liquid metal simulation |
| `screen.js` | Grain, glyphs, echo layers and scan-line displacement |
| `hand/` | MediaPipe hand landmarker |

The mains frequency sets both pitch and tempo: 128.57 BPM at 60 Hz, 125 BPM at 50 Hz. Nineteen clicks sit around the rim, one per segment, and repeat against a sixteen-step bar. Third-party files are listed in [NOTICE.txt](NOTICE.txt).
