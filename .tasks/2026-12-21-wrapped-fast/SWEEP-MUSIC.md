# Sweep, music gate round 1

## Class A: an async completion cancels a shared timer without re-reading the desired track
Pattern: every caller of `fadeTo` in `createMusic` (4 members).
1. `settle`: fixed, compares `next` with `track` and swaps otherwise (used by `play` and by the resolved `audio.play()`).
2. `swap`: fixed, loads only and stays silent when the player was paused during the fade.
3. `stop`: exempt, muting ends in a pause and `play` returns early while muted.
4. `visibilitychange` (`clearInterval` without `fadeTo`): exempt, pauses; the return path goes through `play`.

## Class B: a non-gesture path starts audio the listener paused
Pattern: every caller of `play()` and `start()` (5 members).
1. scene callback: fixed, only loads the track while paused.
2. `visibilitychange`: fixed, resumes only if the player was running when the tab was hidden.
3. `swap`: fixed, see class A.
4. `onGesture`: exempt, a tap or key press by the listener.
5. `btn-sound` click: exempt, explicit sound button.
