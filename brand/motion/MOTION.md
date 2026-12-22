# Seki motion

One timeline drives every file here, so the videos, Lottie, CSS and Android versions move the same way. Each step starts only when the one before it has finished: nothing overlaps.

## The logo build (1.84 s)

| Step | Time | Easing |
|---|---|---|
| Base draws out from the post's foot | 0.00 to 0.28 s | ease-out, cubic-bezier(0.33, 1, 0.68, 1) |
| Post rises | 0.28 to 0.60 s | ease-out |
| Arm draws, raised at 32° | 0.60 to 0.92 s | ease-out |
| Arm lowers into place | 0.92 to 1.36 s | ease-in-out, cubic-bezier(0.65, 0, 0.35, 1) |
| The call drops in and rests on the barrier | 1.36 to 1.84 s | ease-out; fades in over its first 40% |

Lockup reveal adds, after a 0.16 s pause: letters s, e, k, i rise and fade in one after another (0.14 s each), then a 0.20 s pause and the tagline fades up (0.45 s).

Held-call loop (3.0 s, seamless): the call drops in (0.00 to 0.48 s), waits, dims to 40% and back once (0.60 to 1.40 s), then is let through to the right and fades (1.70 to 2.30 s), and the barrier stays empty until the loop restarts.

App splash: the logo build at 0.55× speed (1.01 s), a 0.34 s hold, then a 0.25 s fade with a 4% settle.

## Files

| File | Use |
|---|---|
| `*-light.mp4`, `*-dark.mp4` | Decks, social, the website hero. 60 fps, H.264. |
| `*-transparent-black.webm`, `*-transparent-white.webm` | Over any background (black mark for light pages, white for dark). VP9 with alpha; plays in Chrome, Firefox and Edge. Safari ignores WebM transparency, so use Lottie or the CSS version there. |
| `lottie/*.json` | Website and apps through lottie-web, lottie-react-native, lottie-android or lottie-ios. Checked frame by frame against the videos with the rlottie player. |
| `web/seki-logo-animated.snippet.html` | The animated header logo: paste the style and svg. No JavaScript. Colour follows `currentColor`; it shows the finished logo when the visitor prefers reduced motion. |
| `web/seki-logo-animated.html` | A demo page with a Replay button. |
| `android/avd_seki_splash.xml` | Android 12+ splash icon (920 ms) for dark mode; `avd_seki_splash_light.xml` for light mode. Put them in `res/drawable/` and use `splash_theme_snippet.xml`. Not yet tried on a device. |

Rebuild everything: `cd ../source-scripts && python3 -I render_motion.py && python3 -I lottie_export.py && python3 -I web_export.py && python3 -I android_export.py && python3 -I build_brandbook.py && python3 -I generate.py`
