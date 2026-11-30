import type { ContentPage } from './soLaeufts'

export const coachHilfe: ContentPage = {
  title: 'Coach-Hilfe',
  intro: 'Hier steht, was wir von dir als Coach erwarten und welche Werkzeuge du dafür hast.',
  sections: [
    {
      id: 'profil',
      title: 'Dein Profil',
      items: [
        'Trag in deinem Profil Main Heroes, Wunsch-Helden, Rangbereich, Erfahrung und Zeiten ein. Ob dir eine Anfrage vorgeschlagen wird, entscheiden deine Helden und dein Rangbereich.',
        'Eine Anfrage passt zu dir, wenn ihr Held in deinen Main Heroes oder Wunsch-Helden steht und ihr Rang in deinem Bereich liegt. Fehlt im Profil eines von beiden, zählt nur das andere.',
        'Erfahrung und Zeiten stehen in der Vorschlags-DM, entscheiden aber nicht über den Vorschlag.',
        'Mit leerem Profil bekommst du jede Anfrage vorgeschlagen, außer du bist im Urlaub oder gehörst zur Leitung. Ein unvollständiges Profil sperrt nichts, du kannst trotzdem Anfragen übernehmen.',
        'Alles außer Urlaub steht in deinem öffentlichen Coach-Profil.',
      ],
      links: [{ label: 'Mein Profil', to: '/coach/profil' }],
    },
    {
      id: 'urlaub',
      title: 'Urlaub',
      items: [
        'Bist du eine Weile weg, trag im Profil Urlaub mit Enddatum ein.',
        'In der Zeit bekommst du keine Vorschläge und keine Zuweisungen.',
        'Deinen Urlaub sehen nur du und die Leitung.',
      ],
      links: [{ label: 'Mein Profil', to: '/coach/profil' }],
    },
    {
      id: 'vorschlaege',
      title: 'Vorschläge per DM',
      items: [
        'Jede neue Anfrage erscheint als Karte in 🎓coaching-anfragen. Passt sie zu dir, bekommst du sofort zusätzlich eine DM. Passt eine Anfrage auf niemanden, geht die DM an alle Coaches. Coaches im Urlaub und die Leitung bekommen keine Vorschlags-DMs.',
        'Die DM nennt den Grund für den Vorschlag (Held, Rang, leeres Profil, Wunschcoach oder passt auf niemanden) und hat die Knöpfe „Coaching übernehmen“ und „Keine Zeit“.',
        'Vorschlags- und Zuweisungs-DMs bekommst du auch, wenn du dich von Bot-DMs abgemeldet hast. Sind deine DMs geschlossen, erwähnt dich der Bot stattdessen im 🏴‍☠️coach-chat.',
        'Hat dich ein Spieler als Wunschcoach angegeben, bekommst du eine eigene DM mit diesem Hinweis, außer du bist gerade im Urlaub oder gehörst zur Leitung. Vorrang hast du dadurch nicht, die Anfrage bleibt für alle anderen annehmbar.',
        'Hat der Spieler Steam verknüpft, stehen die Zahlen aus dem Pre-Check in der DM.',
      ],
    },
    {
      id: 'keine-zeit',
      title: '„Keine Zeit“',
      items: [
        '„Keine Zeit“ gilt nur für diese eine Anfrage. Dein Name steht dann auf der Karte und unter Offene Anfragen auf der Website.',
        'Für eine Anfrage, bei der du „Keine Zeit“ gedrückt hast, wirst du nicht zugewiesen.',
      ],
    },
    {
      id: 'uebernehmen',
      title: 'Anfrage übernehmen',
      items: [
        'Übernommen wird nur in Discord, über die Karte oder die DM. Auf der Website siehst du offene Anfragen zum Lesen, mit Link zur Karte.',
        'Wer zuerst „Coaching übernehmen“ drückt, bekommt die Anfrage. Alle späteren Klicks, auch auf ältere DMs, bekommen die Antwort „bereits vergeben“.',
      ],
      links: [{ label: 'Offene Anfragen', to: '/coach/anfragen' }],
    },
    {
      id: 'thread',
      title: 'Der Thread',
      items: [
        'Nach der Übernahme öffnet der Bot einen öffentlichen Thread im 💬coaching-chat, postet dort das Panel und erwähnt dich und den Spieler.',
        'Sprecht im Thread Termin und Ziele ab. Lesen kann ihn jeder, schreiben können darin nur Coaches und Spieler mit laufender Anfrage.',
        '„Coaching abgeschlossen“ im Panel ist der Ausweg, falls der automatische Abschluss nicht greift.',
        'Mit „Freigeben“ gibst du eine Anfrage ab, die du doch nicht machen kannst. Die Karte erscheint wieder in 🎓coaching-anfragen, du stehst bei dieser Anfrage unter „Keine Zeit“, und der nächste Coach macht im selben Thread weiter. Die Fristen beginnen dann neu.',
        '„Abbrechen (User meldet sich nicht)“ nutzt du, wenn der Spieler im Thread nicht mehr reagiert.',
      ],
    },
    {
      id: 'fristen',
      title: 'Fristen',
      items: [
        'Ist eine Anfrage 7 Tage offen, weist der Bot sie einem Coach zu. Zuerst kommen Coaches mit den wenigsten laufenden Coachings dran, bei Gleichstand entscheidet der Zufall. Wer Urlaub hat oder für diese Anfrage „Keine Zeit“ gedrückt hat, wird übersprungen.',
        'Nach einer Zuweisung hast du 24 Stunden. Drückst du „Keine Zeit“ oder reagierst nicht, ist der nächste Coach dran. Sind alle durch, landet die Anfrage bei der Leitung.',
        'Gab es 14 Tage nach der Übernahme noch kein gemeinsames Voice, erinnert der Bot dich und den Spieler im Thread.',
        'An Tag 21 geht die Anfrage an den nächsten Coach weiter, wieder mit 24 Stunden je Coach.',
        'An Tag 30 wird die Anfrage still geschlossen, der Thread gesperrt und archiviert. Tag 30 zählt ab der ersten Übernahme und bleibt auch nach einer Weitergabe bestehen. Nur „Freigeben“ startet die Fristen neu.',
        'Offene Anfragen laufen nie ab, und der Spieler wird nicht gefragt, ob er noch Interesse hat.',
      ],
    },
    {
      id: 'abschluss',
      title: 'Abschluss und Takeaways',
      items: [
        'Das Coaching ist abgeschlossen, wenn du und der Spieler nach der gemeinsamen Session im Coaching-Voice zehn Minuten lang getrennt seid. Danach wird der Thread gesperrt und archiviert.',
        'Du bekommst eine DM mit dem Link zum Eintragen der Key Takeaways. Sie sind freiwillig und für den Spieler, dich und die Leitung sichtbar.',
        'Fehlen die Takeaways nach 3 Tagen, erinnert dich der Bot einmal.',
        'Will der Spieler weitermachen, stellt er eine neue Anfrage.',
      ],
      links: [{ label: 'Meine Coachings', to: '/coach/coachings' }],
    },
    {
      id: 'pre-check',
      title: 'Pre-Check',
      items: [
        'Hat der Spieler Steam verknüpft, siehst du unter Offene Anfragen und auf der Seite des Coachings einen Pre-Check mit Zahlen und einer Matchliste aus deadlock-api, ohne KI.',
        'Den Pre-Check sehen nur Coaches. Matchdaten werden dabei nicht gespeichert, und der Pre-Check beeinflusst nicht, wem eine Anfrage vorgeschlagen wird.',
      ],
      links: [
        { label: 'Offene Anfragen', to: '/coach/anfragen' },
        { label: 'Meine Coachings', to: '/coach/coachings' },
      ],
    },
    {
      id: 'fragen',
      title: 'Fragen',
      items: ['Fragen rund ums Coachen stellst du im Coach-FAQ-Kanal im Discord.'],
    },
  ],
}
