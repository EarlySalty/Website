# Wrapped feedback: proof

## 1. Save button
`shareImage` now uses the share sheet only when `isHandheld()` and `navigator.canShare({files})` are both true; otherwise it downloads the PNG.
`isHandheld()` = `navigator.userAgentData?.mobile === true` or `matchMedia('(pointer: coarse)')` (primary pointer).

Edge cases considered:
- Windows/macOS/Linux desktop with mouse or trackpad: primary pointer fine, `mobile` false: download, even when `canShare` is true (the reported bug).
- Windows touch laptop with trackpad (Surface with keyboard): primary pointer is fine: download.
- Windows 2-in-1 in tablet mode, no keyboard: primary pointer coarse: share sheet (tablet use).
- Android phone: `mobile` true and pointer coarse: share sheet.
- Android tablet: Chrome reports `mobile` false, so `mobile === false` is not trusted; pointer coarse: share sheet.
- iPhone and iPad Safari: no `userAgentData`; pointer coarse: share sheet. iPad with Magic Keyboard keeps coarse as primary pointer: share sheet (tablet).
- Any device where `canShare({files})` is false or missing (Firefox desktop, older browsers): download.
- Share cancelled (`AbortError`): nothing happens; other share errors fall through to download (unchanged).

## 2. Streak wording
`streak_days` comes from `builds/backend-rust/src/wrapped/sql/voice.sql`: longest run of consecutive calendar days with voice activity, across the whole year window (1 Jan to min(now, 1 Jan next year), Europe/Berlin). It counts voice days only, so the new text says so:
"Dein stärkster Monat war der April. Deine längste Serie im ganzen Jahr: 28 Tage am Stück im Voice."

## 3. Music
Source, extraction and processing: `docs/internal/wrapped.md`. Final files: -16.0 LUFS (m4a) and -15.9 LUFS (ogg), peak -1.2/-1.4 dBFS, 241.3 s.
SHA-256: ogg 74527d522c6a54c2545b06d72836390071eb1771fce40f156f35f73324cef3d1, m4a 9f7babd24892554cdbb422706af7eefbbc295add77ebe373bcee8c8b32babb16.
CSP: live header on https://deutsche-deadlock-community.de/wrapped/ has no `media-src`, `default-src 'self'` allows same-origin audio. No Caddy change needed. `/etc/mime.types` maps ogg to audio/ogg and m4a to audio/mp4.

## Browser check (T3 preview, stub on 127.0.0.1:8817, `?demo`)
- Before any gesture: `paused: true`, label "Ton aus".
- Click on next tapzone at 1280 px: after 2.2 s `paused: false`, `currentTime 2.19`, `volume 0.6` (faded in), source `wrapped-theme.ogg`.
- Mute click: `paused: true`, label "Ton an", `localStorage wrapped-muted = 1`, scene unchanged. Unmute: playing again, volume 0.6, stored 0.
- Reload with stored mute, then tap: stays paused, `is-muted` class set, label "Ton an".
- Simulated `visibilitychange` hidden: paused; visible again: resumes and fades to 0.6.
- 390x844: stepped through all 22 scenes, horizontal overflow 0 on each; sound button 31x31 px at x 303-334, next to pause at 343-374, no overlap with scene label (136-242); months lead text fits without overflow.
- 1280x800 summary, `canShare` forced to true: "Bild speichern" took the download path (`deadlock-wrapped-2026.png`); with `(pointer: coarse)` forced: share path.
- Limits: the preview window produced no screenshot frames and throttled `requestAnimationFrame` (about 1 frame per second), so scenes were advanced by clicks and the visual check is by measurement, not image. The fade therefore uses timers instead of rAF.
- `node --check dl-wrapped/wrapped.js`: OK.

## Notes
- iOS Safari ignores `audio.volume`, so there the fade-in is skipped and the track plays at full (normalised) level.
- The mute button keeps playing state independent of the film pause button.

## Round 1 fix
Class: player controls whose state or wiring does not match what actually happens, on every screen and in every playback state.

Members fixed (dl-wrapped/wrapped.js, index.html, wrapped.css):
- Sound button state: `render()` now shows "Ton aus" (speaker with waves) only while the audio really plays and is not muted; otherwise "Ton an" with the muted icon. It re-renders on the audio `play`, `playing`, `pause`, `ended` events and when `play()` is rejected. Static markup starts as "Ton an".
- Sound button tap: not muted and not playing starts the music (counts as the first gesture) without storing a preference; playing mutes and stores 1; muted unmutes, stores 0 and plays.
- Dead controls on gate screens: the sound button, the pause button, both tap zones and the desktop arrow deck start `hidden` in the markup and are revealed only where `createPlayer`/`createMusic` wires them. `.iconbtn[hidden], .deck[hidden]` keep `display: none` against their own display rules. No other page uses these ids.

Browser check (T3 preview, stub `wrapped_stub_r1.py` on 127.0.0.1:8831, year 2024 = 401, 2025 = 404; stopped afterwards):
- 401 login gate at 1280 and 390: sound, pause, tap zones, deck all hidden; login button is the top element at its centre; overflow 0.
- 404 gate at 1280 and 390: all controls hidden; overflow 0.
- Player `?demo` at 390, storage cleared: before any gesture "Ton an", muted icon, `paused` true. Real click on the sound button: after 2.2 s `paused` false, volume 0.6, "Ton aus", `wrapped-muted` not set, scene unchanged. Mute: `paused` true, "Ton an", stored 1. Unmute: playing, 0.6, stored 0.
- Reload with stored 1 at 390: "Ton an", paused; tap zone click advances the scene and stays silent; sound button click unmutes and plays, stored 0.
- Player at 1280: same first tap, mute and unmute results; deck visible; overflow 0.
- Rejected `play()` (prototype forced to reject NotAllowedError), click on the sound button: stays "Ton an", muted icon, `paused` true, nothing stored.
- `node --check dl-wrapped/wrapped.js`: OK.
