# Year review 2026

## Goal

A public year review of the community at /blog/jahresrueckblick-2026/ with charts, plus a short Discord message that links to it.

## State

Waiting for the user's go. The branch `feat/jahresrueckblick-2026` is pushed, not merged and not deployed. Nothing was posted and IndexNow was not pinged. Publishing needs the user's explicit go.

After the go: merge through the gate, deploy, check the live page, ping IndexNow, post the Discord message.

## Sources of the numbers

The Methodik section of `dl-landing/blog/jahresrueckblick-2026/index.html` names the sources and counting rules. Period: 1 January to 31 December 2026, 18:00, totals only. All values live in `data.js` and are rendered through `fill.js`.

- Members: Discord account count, history recalculated from joins and leaves, without bots and five days with join waves.
- Voice and messages: time per person while at least two people with an open microphone share a channel; parts of one day are missing in August and December.
- Twitch: successful raids from the bot's raid history; viewers are the numbers reported at raid time, not distinct people; automatic bans are recorded since 12 June.
- Tournaments and coaching: tournament system teams, coaching sessions with at least ten minutes of shared voice time, scrims with a published match ID.
- Code: commits on the main line of 12 projects, without merges, duplicate copies and automatic dependency updates.

## Open points before publishing

- The monthly and the hourly voice tables each add up to 54,377 hours, the headline says 54,378 (rounding, no total row is shown).
- The timeline says "14 Berichten". The blog index listed 14 reports before this post and lists 15 with it.
- The Discord draft ends with `@everyone`; that needs the user's explicit go as well.

## Discord draft (not posted)

```text
Freunde der Sonne 🌞

das Jahr ist fast rum und ich hatte euch noch was versprochen: einmal zum Nachlesen, was hier 2026 alles passiert ist. Ich hab die Zahlen zusammengekratzt und war selber kurz baff:

- **54.378 Stunden** habt ihr zusammen im Voice gehockt. Das sind über 6 Jahre am Stück, geht mal raus :)
- **Über 2.500 Leute** sind dieses Jahr dazugekommen und immer noch da
- **2.818 Raids** haben sich unsere Streamer gegenseitig geschickt
- **4 Turniere**, darunter der erste Deutsche Deadlock Cup

Und im Hintergrund wurde gebastelt: über 16.500 Änderungen am Code, an 342 von 365 Tagen. Daraus sind unter anderem die Turnierseite, das Coaching, Deadlock Brain und Wrapped geworden.

Alles mit Graphen und noch mehr Zahlen gibt es hier:
https://deutsche-deadlock-community.de/blog/jahresrueckblick-2026/

Das Wichtigste seid aber ihr. Danke an alle, die hier zocken, quatschen, streamen, coachen, Turniere stemmen, Bugs melden oder den Server unterstützen. Ohne euch wär das nur ein Haufen Code ❤️

Ich freu mich aufs nächste Jahr mit euch. Wenn euch was fehlt, sagt Bescheid, sonst kann ich nichts ändern :)

Kommt gut rüber!
Liebe Grüße, Nani 💜

@everyone
```

## Gate round 1 (BLOCK) and sweep

- Class "page missing from the visual check catalog": pattern `git diff --name-only origin/main...HEAD -- dl-landing`, 6 UI files. The five files of the new page are covered by the new `blog-jahresrueckblick` entry (claude-config branch `feat/sichtpruefung-jahresrueckblick`), `blog/index.html` was covered before. Page walk at 390 and 1280 px: OK, 0 missing.
- Timeline and October wording: the timeline names the day raids and chat protection were presented to all streamers; the October sentence was replaced in round 2.

## Gate round 2 (BLOCK) and sweep

- Class "sentence explains a count differently from the data": the round 1 fix claimed the curve leaves out people who left later. The curve shows month-end values, so they are included until they left. October: 1,019 joins minus 284 leaves is the rise of 735 (1,833 to 2,568).
- Pattern: `git diff origin/main...HEAD | grep -niE "oktober|kurve|austritt|beitritt|noch da"`. Members: lede (fixed), chart note, Methodik card, "neu_geblieben" sentence, `llms-full.txt` (all consistent with month-end values and with people who joined in 2026 and are still here).
