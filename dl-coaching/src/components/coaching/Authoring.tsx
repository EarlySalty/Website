const NO_PROFILE_NOTE = 'Neue Takeaways, Ziele und Termine legst du nur mit eigenem Coach-Profil an. Für dein Konto ist kein Coach eingetragen.'

export function NoProfileNote() {
  return <p className="route-notice mb-4" role="note">{NO_PROFILE_NOTE}</p>
}
