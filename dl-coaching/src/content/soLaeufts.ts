export type ContentLink = {
  label: string
  to: string
}

export type ContentSection = {
  id: string
  title: string
  items: string[]
  links?: ContentLink[]
}

export type ContentPage = {
  title: string
  intro: string
  sections: ContentSection[]
}

export const soLaeufts: ContentPage = {
  title: "So läuft's",
  intro: 'Hier steht, wie ein Coaching bei uns abläuft, von deiner Anfrage bis zum Abschluss.',
  sections: [
    {
      id: 'anfrage',
      title: 'Deine Anfrage',
      items: [
        'Du stellst deine Anfrage hier auf der Website und meldest dich dafür mit Discord an.',
        'Deine Spielerfahrung und die Zeiten, zu denen du kannst, wählst du aus festen Antworten aus.',
        'Hast du schon einen Coach im Blick, kannst du ihn freiwillig als Wunschcoach angeben. Er bekommt dann eine eigene Nachricht, außer er ist gerade im Urlaub oder gehört zur Leitung. Vorrang hat er nicht, übernehmen kann deine Anfrage jeder Coach.',
        'Steam musst du für eine Anfrage nicht verknüpfen.',
      ],
      links: [{ label: 'Coaching anfragen', to: '/anfrage' }],
    },
    {
      id: 'warten',
      title: 'Bis ein Coach übernimmt',
      items: [
        'Deine Anfrage erscheint als Karte im Discord-Kanal 🎓coaching-anfragen. Die Karte sieht jeder, schreiben kann dort niemand.',
        'Gleichzeitig bekommst du die Coaching-Rolle. Sie bleibt, bis dein Coaching abgeschlossen oder beendet ist.',
        'Ein Coach übernimmt deine Anfrage in Discord. Bis dahin bleibt sie offen und läuft nicht ab.',
        'Du musst deine Anfrage nicht erneuern, und du wirst nicht gefragt, ob du noch Interesse hast.',
      ],
    },
    {
      id: 'thread',
      title: 'Dein Coaching-Thread',
      items: [
        'Sobald ein Coach deine Anfrage übernimmt, verschwindet die Karte. Der Bot öffnet einen öffentlichen Thread im 💬coaching-chat und erwähnt dich und deinen Coach.',
        'Im Thread sprecht ihr euch ab und findet einen Termin. Lesen kann den Thread jeder, schreiben können darin nur Coaches und Mitglieder mit laufender Coaching-Anfrage.',
        'Kann dein Coach doch nicht, gibt er deine Anfrage frei. Dann übernimmt ein anderer Coach und macht im selben Thread weiter. Eine neue Anfrage brauchst du dafür nicht.',
      ],
    },
    {
      id: 'abschluss',
      title: 'Abschluss',
      items: [
        'Die Session macht ihr gemeinsam im Coaching-Voice. Abgeschlossen ist das Coaching, wenn ihr danach zehn Minuten lang getrennt seid. Eine kurze Trennung beendet das Coaching also nicht.',
        'Nach dem Abschluss wird der Thread gesperrt und archiviert, lesen kannst du ihn weiterhin. Die Coaching-Rolle wird entfernt.',
        'Den Link zu Mein Coaching bekommst du per DM und im Thread. Dort stehen die Key Takeaways, sobald dein Coach welche einträgt.',
        'Möchtest du danach weitermachen, stellst du eine neue Anfrage.',
      ],
      links: [{ label: 'Mein Coaching', to: '/mein-coaching' }],
    },
  ],
}
