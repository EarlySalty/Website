# Deadlock Wrapped: background music

The music in `dl-wrapped/assets/audio/` comes from the GameBanana sound mod "Old Deadlock (2024) Music" by Mene1: https://gamebanana.com/sounds/92520

- File: `deadlock_2024_music_alt.zip` ("Alternate version (Complete Old Theme)"), containing `pak01_dir.vpk`
- Track: `sounds/music/music_title_155bpm.vsnd_c`, the old Deadlock (2024) main menu theme, 247 s
- Extraction: Source2Viewer-CLI 21.2 (ValveResourceFormat, `cli-linux-x64.zip`), `-i pak01_dir.vpk -f sounds/music/music_title -d`
- ffmpeg processing: trimmed to 0.30 s to 241.60 s (leading and trailing silence removed), 3 s fade-out at the end for a clean loop, linear loudness normalisation to -16 LUFS (true peak -1.5 dBTP), 48 kHz stereo
- Output: `wrapped-theme.ogg` (Opus, about 96 kbit/s VBR, 3.2 MB) and `wrapped-theme.m4a` (AAC-LC 96 kbit/s, 2.8 MB, fallback for older Safari)

The player fetches the file only after the first tap, click or key press (`preload="none"`), fades in, loops and pauses while the tab is hidden. The "Ton aus"/"Ton an" button in the film header stores the choice in `localStorage` under `wrapped-muted`.

The CSP for `deutsche-deadlock-community.de` sets no `media-src`, so `default-src 'self'` applies and same-origin audio is allowed.
