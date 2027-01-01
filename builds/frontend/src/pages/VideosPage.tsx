import { type CSSProperties, type FormEvent, type ReactNode, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { apiBase, readSignal } from '@/api/base'
import { failedWithoutData } from '@/api/queryView'
import { agentErrorText, allOrRefusal, isNotFound, parseErrorResponse } from '@/api/refusal'
import { useFirstSettle } from '@/api/useFirstSettle'
import { useRepeatingLoad } from '@/api/useRepeatingLoad'
import { DdlQueryNotice } from '@/components/DdlRefusalPanel'
import { WorldPage } from '@/components/DdlShell'
import { useAuth } from '@/context/AuthContext'
import '@/styles/ddl.css'

const api = `${apiBase}/videos`
const WORLD = import.meta.env.MODE === 'ddl'

const look = (classic: string, world: string) => WORLD ? world : classic
const worldOnly = (name: string) => WORLD ? name : undefined
const classicStyle = (style: CSSProperties) => WORLD ? undefined : style

const BUTTON = look('ddl-btn', 'app-button app-button--primary')
const BUTTON_MINI = look('ddl-btn mini', 'app-button')
const GHOST = look('ddl-btn-ghost', 'app-button')
const GHOST_MINI = look('ddl-btn-ghost mini', 'app-button')
const FIELD = look('ddl-field', 'app-input')
const SELECT = look('ddl-select', 'app-input videos-select')
const MUTED = look('ddl-muted', 'app-muted')
const EMPTY = look('ddl-empty', 'app-state')
const LABEL = look('ddl-label', 'videos-label')
const HEADING = look('ddl-h2', 'app-backer')
const SUBHEADING = look('ddl-h3', 'videos-subheading')
const AREA = look('ddl-panel ddl-corners', 'videos-area')
const ROW = look('ddl-row', 'app-row')
const ROW_MAIN = look('grow', 'app-row__main')
const ROW_NAME = look('name', 'videos-name')
const ROW_TITLE = look('grow name', 'app-row__main videos-name')

type Video = { id: number; yt_video_id: string; title: string; description: string; thumbnail_url: string; published_at: string; status?: string }
type Taxonomy = { id: number; dimension: 'type' | 'hero' | 'level'; name: string; slug: string }
type Playlist = { id: string; owner_discord_id: number; title: string; description: string; featured: boolean; source: 'manual' | 'yt'; yt_playlist_id?: string; videos?: Video[] }
type Channel = { id: number; youtube_channel_id: string; youtube_url: string; title: string; active: boolean }
type PlaylistDraft = { id?: string; title: string; description: string; source: 'manual' | 'yt'; ytPlaylist: string; videoIds: number[]; featured: boolean }
type PlaylistMutationResult = { sync_failed: boolean; sync_error?: string | null }

const emptyPlaylist: PlaylistDraft = { title: '', description: '', source: 'manual', ytPlaylist: '', videoIds: [], featured: false }

const dimensionLabels: Record<Taxonomy['dimension'], string> = { type: 'Typ', hero: 'Held', level: 'Level' }
const dimensionFilterLabels: Record<Taxonomy['dimension'], string> = { type: 'Alle Typen', hero: 'Alle Helden', level: 'Alle Level' }
const statusLabels: Record<string, string> = { pending: 'Wartet auf Freigabe', live: 'Öffentlich', hidden: 'Versteckt' }

async function getJson<T>(url: string): Promise<T> {
  const response = await fetch(url, { credentials: 'include', signal: readSignal() })
  if (!response.ok) throw await parseErrorResponse(response)
  return response.json()
}

async function sendJson<T = unknown>(url: string, method: string, body?: unknown): Promise<T> {
  const response = await fetch(url, {
    method,
    credentials: 'include',
    headers: body === undefined ? undefined : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (!response.ok) {
    throw await parseErrorResponse(response)
  }
  return response.json()
}

type Library = { taxonomy: Taxonomy[]; playlists: Playlist[] }
type Creator = { videos: Video[]; channels: Channel[] }
type Profile = { name?: string; avatar_url?: string; youtube_url: string; videos: Video[]; playlists: Playlist[] }

const loadFeed = (query: string) => getJson<Video[]>(`${api}?${query}`)
const loadPlaylist = (id: string) => getJson<Playlist>(`${api}/playlists/${id}`)
const loadProfile = (id: string) => getJson<Profile>(`${api}/creators/${id}`)

async function loadLibrary(): Promise<Library> {
  const [taxonomy, playlists] = await allOrRefusal<[Taxonomy[], Playlist[]]>([getJson<Taxonomy[]>(`${api}/taxonomy`), getJson<Playlist[]>(`${api}/playlists`)])
  return { taxonomy, playlists }
}

async function loadCreator(): Promise<Creator> {
  const [videos, channels] = await allOrRefusal<[Video[], Channel[]]>([getJson<Video[]>(`${api}/mine`), getJson<Channel[]>(`${api}/channels`)])
  return { videos, channels }
}

function hasSettled(query: { data: unknown; error: unknown }) {
  return query.data !== undefined || query.error !== null
}

function playlistId(value: string) {
  try {
    return new URL(value).searchParams.get('list') || value.trim()
  } catch {
    return value.trim()
  }
}

function Corners() {
  return WORLD ? null : <i className="c" aria-hidden />
}

function Kicker({ children }: { children: ReactNode }) {
  return WORLD ? null : <p className="ddl-kicker">{children}</p>
}

function Divider() {
  return WORLD ? null : (
    <div className="ddl-divider" aria-hidden>
      <span />
    </div>
  )
}

function Field({ label, grow = false, children }: { label: string; grow?: boolean; children: ReactNode }) {
  return WORLD
    ? <label className={grow ? 'app-field app-field--grow' : 'app-field'}><span>{label}</span>{children}</label>
    : children
}

function RowActions({ children }: { children: ReactNode }) {
  return WORLD ? <div className="app-row__actions">{children}</div> : children
}

function PlayMark() {
  return WORLD
    ? <span className="videos-play__mark"><svg viewBox="0 0 24 24" aria-hidden><path d="M7 4v16l13-8z" /></svg></span>
    : <span className="ring"><span>▶</span></span>
}

function VideoCard({ video }: { video: Video }) {
  const [active, setActive] = useState(false)
  return (
    <article className={look('ddl-card', 'videos-card')}>
      <div className={look('thumb', 'videos-card__thumb')}>
        {active ? (
          <iframe src={`https://www.youtube-nocookie.com/embed/${video.yt_video_id}?autoplay=1`} title={video.title} allow="autoplay; encrypted-media; picture-in-picture" referrerPolicy="strict-origin-when-cross-origin" allowFullScreen />
        ) : (
          <button type="button" className={look('ddl-play', 'videos-play')} onClick={() => setActive(true)} aria-label={look('Video abspielen', `Video abspielen: ${video.title}`)}>
            <img src={video.thumbnail_url || `https://i.ytimg.com/vi/${video.yt_video_id}/hqdefault.jpg`} alt="" loading="lazy" style={classicStyle({ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' })} />
            <PlayMark />
          </button>
        )}
      </div>
      <div className={look('meta', 'videos-card__copy')}>
        <p className={look('date', 'videos-card__date')}>{new Date(video.published_at).toLocaleDateString('de-DE')}</p>
        <h2 className={look('title', 'videos-card__title')}>{video.title}</h2>
        <p className={look('desc', 'videos-card__text')}>{video.description}</p>
      </div>
    </article>
  )
}

function VideoTagEditor({ videoId, taxonomy, onNotice }: { videoId: number; taxonomy: Taxonomy[]; onNotice: (message: string) => void }) {
  const [selected, setSelected] = useState<number[]>([])
  const [freeTags, setFreeTags] = useState('')
  const toggle = (id: number) => setSelected(ids => ids.includes(id) ? ids.filter(value => value !== id) : [...ids, id])
  const save = async () => {
    try {
      await sendJson(`${api}/${videoId}/tags`, 'PUT', { taxonomy_ids: selected, free_tags: freeTags.split(',').map(tag => tag.trim()).filter(Boolean) })
      onNotice('Tags gespeichert.')
    } catch (error) {
      onNotice(agentErrorText(error, 'Tags konnten nicht gespeichert werden.'))
    }
  }
  const editor = (
    <div className={worldOnly('videos-tags')} style={classicStyle({ marginTop: '1.1rem', borderTop: '1px solid var(--line)', paddingTop: '1.1rem', display: 'grid', gap: '.9rem' })}>
      {(['type', 'hero', 'level'] as const).map(dimension => (
        <fieldset key={dimension} className={worldOnly('videos-fieldset')} style={classicStyle({ border: 0, padding: 0, margin: 0 })}>
          <legend className={LABEL}>{dimensionLabels[dimension]}</legend>
          <div className={worldOnly('app-segment')} style={classicStyle({ display: 'flex', flexWrap: 'wrap', gap: '.45rem' })}>
            {taxonomy.filter(tag => tag.dimension === dimension).map(tag => (
              <button type="button" key={tag.id} aria-pressed={selected.includes(tag.id)} onClick={() => toggle(tag.id)} className={look('ddl-chip', 'app-segment__button')}>{tag.name}</button>
            ))}
          </div>
        </fieldset>
      ))}
      <div className={worldOnly('videos-form')} style={classicStyle({ display: 'flex', flexWrap: 'wrap', gap: '.6rem' })}>
        <Field label="Freie Tags" grow>
          <input value={freeTags} onChange={event => setFreeTags(event.target.value)} className={FIELD} style={classicStyle({ flex: 1, minWidth: 'min(100%, 220px)' })} placeholder={look('Freie Tags, mit Komma getrennt', 'Mit Komma getrennt')} />
        </Field>
        <button type="button" onClick={save} className={BUTTON_MINI}>Tags speichern</button>
      </div>
    </div>
  )
  if (!WORLD) return editor
  return (
    <details className="app-fold videos-fold">
      <summary className="app-fold__summary">Tags bearbeiten</summary>
      {editor}
    </details>
  )
}

function PlaylistManager({ playlists, ownVideos, onChanged, onNotice }: { playlists: Playlist[]; ownVideos: Video[]; onChanged: () => void; onNotice: (message: string) => void }) {
  const [draft, setDraft] = useState<PlaylistDraft>(emptyPlaylist)
  const toggleVideo = (id: number) => setDraft(value => ({ ...value, videoIds: value.videoIds.includes(id) ? value.videoIds.filter(videoId => videoId !== id) : [...value.videoIds, id] }))
  const move = (index: number, offset: number) => setDraft(value => {
    const next = [...value.videoIds]
    const target = index + offset
    if (target < 0 || target >= next.length) return value
    ;[next[index], next[target]] = [next[target], next[index]]
    return { ...value, videoIds: next }
  })
  const edit = async (playlist: Playlist) => {
    try {
      const detail = await getJson<Playlist>(`${api}/playlists/${playlist.id}`)
      setDraft({ id: playlist.id, title: playlist.title, description: playlist.description, source: playlist.source, ytPlaylist: playlist.yt_playlist_id || '', videoIds: detail.videos?.map(video => video.id) || [], featured: playlist.featured })
    } catch (error) {
      onNotice(agentErrorText(error, 'Playlist konnte nicht geladen werden.'))
    }
  }
  const save = async (event: FormEvent) => {
    event.preventDefault()
    const payload = {
      title: draft.title,
      description: draft.description,
      source: draft.source,
      yt_playlist_id: draft.source === 'yt' ? playlistId(draft.ytPlaylist) : null,
      video_ids: draft.source === 'manual' ? draft.videoIds : [],
      featured: draft.featured,
    }
    try {
      const result = await sendJson<PlaylistMutationResult>(draft.id ? `${api}/playlists/${draft.id}` : `${api}/playlists`, draft.id ? 'PUT' : 'POST', payload)
      setDraft(emptyPlaylist)
      onChanged()
      onNotice(result.sync_failed
        ? 'Playlist gespeichert. Die Videos von YouTube konnten wir gerade nicht laden, wir versuchen es automatisch weiter.'
        : 'Playlist gespeichert.')
    } catch (error) {
      onNotice(agentErrorText(error, 'Playlist konnte nicht gespeichert werden.'))
    }
  }
  const remove = async (id: string) => {
    try {
      await sendJson(`${api}/playlists/${id}`, 'DELETE')
      if (draft.id === id) setDraft(emptyPlaylist)
      onChanged()
      onNotice('Playlist gelöscht.')
    } catch (error) {
      onNotice(agentErrorText(error, 'Playlist konnte nicht gelöscht werden.'))
    }
  }
  return (
    <div style={classicStyle({ marginTop: '2rem', borderTop: '1px solid var(--line)', paddingTop: '2rem' })} className={look('ddl-playlist-manager', 'videos-manager')}>
      <div>
        {WORLD ? <h3 className={SUBHEADING}>Deine Playlists</h3> : <p className="ddl-label">Deine Playlists</p>}
        <div style={classicStyle({ display: 'grid', gap: '.8rem', marginTop: '.9rem' })}>
          {playlists.map(playlist => (
            <div key={playlist.id} className={ROW} style={classicStyle({ flexDirection: 'column', alignItems: 'stretch' })}>
              <p className={ROW_NAME}>{playlist.title}</p>
              <p className={look('ddl-label', 'app-muted')} style={classicStyle({ marginBottom: 0 })}>{playlist.source === 'yt' ? 'YouTube-Sync' : 'Manuell gepflegt'}</p>
              <div className={worldOnly('app-row__actions')} style={classicStyle({ display: 'flex', gap: '.5rem', flexWrap: 'wrap' })}>
                <button type="button" onClick={() => edit(playlist)} className={GHOST_MINI}>Bearbeiten</button>
                <button type="button" onClick={() => remove(playlist.id)} className={GHOST_MINI}>Löschen</button>
              </div>
            </div>
          ))}
          {playlists.length === 0 && <p className={MUTED}>Noch keine Playlist angelegt.</p>}
        </div>
      </div>
      <form onSubmit={save} className={worldOnly('videos-stack')} style={classicStyle({ display: 'grid', gap: '1rem', alignContent: 'start' })}>
        <h3 className={SUBHEADING}>{draft.id ? 'Playlist bearbeiten' : 'Neue Playlist'}</h3>
        <Field label="Titel">
          <input required value={draft.title} onChange={event => setDraft({ ...draft, title: event.target.value })} className={FIELD} placeholder={look('Titel', '')} />
        </Field>
        <Field label="Beschreibung (optional)">
          <textarea value={draft.description} onChange={event => setDraft({ ...draft, description: event.target.value })} className={look('ddl-textarea', 'app-input videos-textarea')} placeholder={look('Beschreibung (optional)', '')} />
        </Field>
        <div className={worldOnly('app-segment')} style={classicStyle({ display: 'grid', gap: '.7rem', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 15rem), 1fr))' })}>
          <button type="button" aria-pressed={draft.source === 'manual'} onClick={() => setDraft({ ...draft, source: 'manual' })} className={look(draft.source === 'manual' ? 'ddl-btn mini' : 'ddl-btn-ghost mini', 'app-segment__button')}>Videos selbst auswählen</button>
          <button type="button" aria-pressed={draft.source === 'yt'} onClick={() => setDraft({ ...draft, source: 'yt' })} className={look(draft.source === 'yt' ? 'ddl-btn mini' : 'ddl-btn-ghost mini', 'app-segment__button')}>YouTube-Playlist verknüpfen</button>
        </div>
        {draft.source === 'yt' ? (
          <Field label="YouTube-Playlist">
            <input required value={draft.ytPlaylist} onChange={event => setDraft({ ...draft, ytPlaylist: event.target.value })} className={FIELD} placeholder={look('YouTube-Playlist-Link oder ID', 'Link oder ID')} />
          </Field>
        ) : (
          <div className={worldOnly('videos-stack')} style={classicStyle({ display: 'grid', gap: '.8rem' })}>
            <p className={LABEL} style={classicStyle({ marginBottom: 0 })}>Videos auswählen und ordnen</p>
            <div className={worldOnly('videos-picker')} style={classicStyle({ display: 'grid', gap: '.5rem', maxHeight: '13rem', overflowY: 'auto', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 12rem), 1fr))' })}>
              {ownVideos.length === 0 && <p className={MUTED}>Noch keine eigenen Videos vorhanden.</p>}
              {ownVideos.map(video => (
                <label key={video.id} className={look('ddl-row', 'videos-pick')} style={classicStyle({ cursor: 'pointer', padding: '.6rem .8rem' })}>
                  <input type="checkbox" checked={draft.videoIds.includes(video.id)} onChange={() => toggleVideo(video.id)} style={classicStyle({ accentColor: 'var(--gold)' })} />
                  <span className={look('grow name', '')} style={classicStyle({ fontSize: '.85rem', whiteSpace: 'normal' })}>{video.title}</span>
                </label>
              ))}
            </div>
            <ol className={worldOnly('videos-order')} style={classicStyle({ display: 'grid', gap: '.5rem', padding: 0, margin: 0, listStyle: 'none' })}>
              {draft.videoIds.map((id, index) => {
                const video = ownVideos.find(item => item.id === id)
                return (
                  <li key={id} className={ROW} style={classicStyle({ padding: '.55rem .8rem' })}>
                    <span className={ROW_TITLE} style={classicStyle({ fontSize: '.85rem' })}>{video?.title}</span>
                    <button type="button" onClick={() => move(index, -1)} className={GHOST_MINI}>Hoch</button>
                    <button type="button" onClick={() => move(index, 1)} className={GHOST_MINI}>Runter</button>
                  </li>
                )
              })}
            </ol>
          </div>
        )}
        <div className={worldOnly('app-row__actions')} style={classicStyle({ display: 'flex', gap: '.7rem', flexWrap: 'wrap' })}>
          <button className={BUTTON}>Playlist speichern</button>
          {draft.id && <button type="button" onClick={() => setDraft(emptyPlaylist)} className={GHOST}>Abbrechen</button>}
        </div>
      </form>
    </div>
  )
}

function DetailFallback({ query, kind, missing, failed, loading }: { query: { data: unknown; error: unknown; isError: boolean; refetch: () => unknown }; kind: string; missing: string; failed: string; loading: string }) {
  const content = (
    <>
      {isNotFound(query.error)
        ? <p className={EMPTY}>{missing}</p>
        : <DdlQueryNotice queries={[query]} message={failed} />}
      {!query.isError && <p className={MUTED}>{loading}</p>}
    </>
  )
  if (WORLD) return <WorldPage back invitation="Video-Bibliothek" title={kind}><div className={query.isError ? undefined : 'videos-loading'}>{content}</div></WorldPage>
  return (
    <section className={query.isError ? 'ddl-status' : 'ddl-status ddl-loading'}>
      <Link to="/videos" className="ddl-link">← Zurück zur Bibliothek</Link>
      {content}
    </section>
  )
}

function VideoGrid({ videos, empty }: { videos: Video[]; empty: string }) {
  return videos.length > 0
    ? <div className={look('ddl-grid two ddl-reveal d1', 'videos-grid')}>{videos.map(video => <VideoCard key={video.id} video={video} />)}</div>
    : <p className={EMPTY}>{empty}</p>
}

function PlaylistDetail({ id }: { id: string }) {
  const query = useRepeatingLoad(id, loadPlaylist)
  const playlist = query.data
  if (!playlist) return <DetailFallback query={query} kind="Playlist" missing="Diese Playlist gibt es nicht oder nicht mehr." failed="Die Playlist konnte nicht geladen werden." loading="Playlist wird geladen …" />
  const kind = playlist.featured ? 'Lernpfad' : 'Playlist'
  const videos = <VideoGrid videos={playlist.videos ?? []} empty="In dieser Playlist gibt es noch keine Videos." />
  if (WORLD) return (
    <WorldPage back invitation={kind} title={playlist.title}>
      {playlist.description && <p className="videos-lead">{playlist.description}</p>}
      {videos}
    </WorldPage>
  )
  return (
    <section style={{ display: 'grid', gap: '2rem' }}>
      <div className="ddl-reveal ddl-detail-head">
        <Link to="/videos" className="ddl-link">← Zurück zur Bibliothek</Link>
        <p className="ddl-kicker" style={{ marginTop: '1.4rem' }}>{kind}</p>
        <h1 className="ddl-h1">{playlist.title}</h1>
        <p className="ddl-lead">{playlist.description}</p>
      </div>
      <Divider />
      {videos}
    </section>
  )
}

function CreatorProfile({ id }: { id: string }) {
  const query = useRepeatingLoad(id, loadProfile)
  const profile = query.data
  if (!profile) return <DetailFallback query={query} kind="Creator-Profil" missing="Dieses Creator-Profil gibt es nicht oder nicht mehr." failed="Das Creator-Profil konnte nicht geladen werden." loading="Creator-Profil wird geladen …" />
  const videos = <VideoGrid videos={profile.videos} empty="Von diesem Creator gibt es noch keine Videos." />
  if (WORLD) return (
    <WorldPage back invitation="Creator" title={profile.name || 'Creator-Profil'}>
      <div className="videos-creator">
        {profile.avatar_url && <img src={profile.avatar_url} alt="" width="64" height="64" />}
        <a className="app-button" href={profile.youtube_url} target="_blank" rel="noreferrer">Zum YouTube-Kanal</a>
      </div>
      {videos}
    </WorldPage>
  )
  return (
    <section style={{ display: 'grid', gap: '2rem' }}>
      <div className="ddl-reveal ddl-detail-head">
        <Link to="/videos" className="ddl-link">← Zurück zur Bibliothek</Link>
        <div style={{ display: 'flex', alignItems: 'center', gap: '1.3rem', marginTop: '1.4rem', borderLeft: '2px solid var(--gold)', paddingLeft: '1.3rem' }}>
          {profile.avatar_url && <img src={profile.avatar_url} alt="" style={{ width: 84, height: 84, objectFit: 'cover', border: '1px solid var(--line-strong)' }} />}
          <div>
            <p className="ddl-kicker">Creator</p>
            <h1 className="ddl-h1" style={{ marginTop: '.5rem', fontSize: 'clamp(1.7rem, 4vw, 2.6rem)' }}>{profile.name}</h1>
            <a className="ddl-link" href={profile.youtube_url} target="_blank" rel="noreferrer">Zum YouTube-Kanal ↗</a>
          </div>
        </div>
      </div>
      <Divider />
      {videos}
    </section>
  )
}

function AdminPanel({ taxonomy, playlists, refresh, onNotice }: { taxonomy: Taxonomy[]; playlists: Playlist[]; refresh: () => void; onNotice: (message: string) => void }) {
  const [draft, setDraft] = useState<{ id?: number; dimension: Taxonomy['dimension']; name: string; slug: string }>({ dimension: 'hero', name: '', slug: '' })
  const save = async (event: FormEvent) => {
    event.preventDefault()
    try {
      await sendJson(draft.id ? `${apiBase}/admin/videos/taxonomy/${draft.id}` : `${apiBase}/admin/videos/taxonomy`, draft.id ? 'PUT' : 'POST', draft)
      setDraft({ dimension: 'hero', name: '', slug: '' })
      refresh()
      onNotice('Eintrag gespeichert.')
    } catch (error) {
      onNotice(agentErrorText(error, 'Eintrag konnte nicht gespeichert werden.'))
    }
  }
  const deactivate = async (id: number) => {
    try {
      await sendJson(`${apiBase}/admin/videos/taxonomy/${id}`, 'DELETE')
      refresh()
      onNotice('Eintrag deaktiviert.')
    } catch (error) {
      onNotice(agentErrorText(error, 'Eintrag konnte nicht deaktiviert werden.'))
    }
  }
  const toggleFeatured = async (playlist: Playlist) => {
    try {
      await sendJson(`${api}/playlists/${playlist.id}`, 'PUT', { title: playlist.title, description: playlist.description, source: playlist.source, yt_playlist_id: playlist.yt_playlist_id || null, featured: !playlist.featured })
      refresh()
      onNotice('Lernpfad-Status geändert.')
    } catch (error) {
      onNotice(agentErrorText(error, 'Lernpfad-Status konnte nicht geändert werden.'))
    }
  }
  return (
    <section className={AREA}>
      <Corners />
      <Kicker>Admin-Bereich</Kicker>
      <h2 className={HEADING}>Filter-Vokabular und Lernpfade verwalten</h2>
      <form onSubmit={save} className={worldOnly('app-panel')} style={classicStyle({ display: 'grid', gap: '.7rem', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 180px), 1fr))', marginTop: '1.4rem' })}>
        <Field label="Art">
          <select value={draft.dimension} onChange={event => setDraft({ ...draft, dimension: event.target.value as Taxonomy['dimension'] })} className={SELECT}>
            <option value="type">Typ</option>
            <option value="hero">Held</option>
            <option value="level">Level</option>
          </select>
        </Field>
        <Field label="Anzeigename" grow>
          <input required value={draft.name} onChange={event => setDraft({ ...draft, name: event.target.value })} placeholder={look('Anzeigename', '')} className={FIELD} />
        </Field>
        <Field label="Kennung" grow>
          <input required value={draft.slug} onChange={event => setDraft({ ...draft, slug: event.target.value })} placeholder={look('Kennung, z.B. neuer-held', 'z. B. neuer-held')} className={FIELD} />
        </Field>
        <button className={BUTTON_MINI}>Speichern</button>
      </form>
      <div className={worldOnly('videos-list')} style={classicStyle({ display: 'grid', gap: '.5rem', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 240px), 1fr))', marginTop: '1.4rem' })}>
        {taxonomy.map(tag => (
          <div key={tag.id} className={ROW} style={classicStyle({ padding: '.55rem .8rem' })}>
            <span className={ROW_TITLE} style={classicStyle({ fontSize: '.85rem' })}>{tag.name}</span>
            <RowActions>
              <button type="button" onClick={() => setDraft(tag)} className={GHOST_MINI}>Bearbeiten</button>
              <button type="button" onClick={() => deactivate(tag.id)} className={GHOST_MINI}>Deaktivieren</button>
            </RowActions>
          </div>
        ))}
      </div>
      <h3 className={SUBHEADING} style={classicStyle({ marginTop: '2rem' })}>Lernpfade festlegen</h3>
      <div className={worldOnly('videos-list')} style={classicStyle({ display: 'grid', gap: '.7rem', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 300px), 1fr))', marginTop: '.9rem' })}>
        {playlists.map(playlist => (
          <div key={playlist.id} className={ROW}>
            <span className={ROW_TITLE}>{playlist.title}</span>
            <button type="button" onClick={() => toggleFeatured(playlist)} className={look(playlist.featured ? 'ddl-btn mini' : 'ddl-btn-ghost mini', 'app-button')}>{playlist.featured ? 'Lernpfad entfernen' : 'Zum Lernpfad machen'}</button>
          </div>
        ))}
      </div>
    </section>
  )
}

export default function VideosPage({ view = 'feed' }: { view?: 'feed' | 'playlist' | 'creator' }) {
  const { id = '' } = useParams()
  if (view === 'playlist') return <PlaylistDetail key={id} id={id} />
  if (view === 'creator') return <CreatorProfile key={id} id={id} />
  return <VideoFeed />
}

function VideoFeed() {
  const { user, isAdmin, isLoading: authLoading } = useAuth()
  const [filters, setFilters] = useState({ type: '', hero: '', level: '', q: '' })
  const [channel, setChannel] = useState('')
  const [notice, setNotice] = useState('')
  const filterQuery = useMemo(() => new URLSearchParams(Object.entries(filters).filter(([, value]) => value)).toString(), [filters])
  const feed = useRepeatingLoad(filterQuery, loadFeed)
  const library = useRepeatingLoad('library', loadLibrary)
  const creator = useRepeatingLoad(user?.id ?? null, loadCreator)
  const ready = useFirstSettle(!authLoading && hasSettled(feed) && hasSettled(library) && (!user || hasSettled(creator)))

  const register = async (event: FormEvent) => {
    event.preventDefault()
    try {
      await sendJson(`${api}/channels`, 'POST', { channel })
      setChannel('')
      creator.refetch()
      setNotice('Kanal registriert. Deine Videos tauchen in den nächsten Minuten hier auf.')
    } catch (error) {
      setNotice(agentErrorText(error, 'Kanal konnte nicht registriert werden. Prüf den Link, vielleicht ist der Kanal auch schon vergeben.'))
    }
  }
  const disconnect = async (id: number) => {
    try {
      await sendJson(`${api}/channels/${id}`, 'DELETE')
      creator.refetch()
      setNotice('Kanal getrennt.')
    } catch (error) {
      setNotice(agentErrorText(error, 'Kanal konnte nicht getrennt werden.'))
    }
  }
  const moderate = async (id: number, action: 'approve' | 'hide') => {
    try {
      await sendJson(`${api}/${id}/${action}`, 'POST')
      creator.refetch()
      setNotice(action === 'approve' ? 'Video ist jetzt öffentlich.' : 'Video versteckt.')
    } catch (error) {
      setNotice(agentErrorText(error, 'Status konnte nicht geändert werden.'))
    }
  }
  const taxonomy = library.data?.taxonomy
  const playlists = library.data?.playlists
  const options = (dimension: Taxonomy['dimension']) => taxonomy?.filter(tag => tag.dimension === dimension) ?? []
  const noticeLine = notice && <p className={look('ddl-notice', 'videos-notice')} role="status" style={classicStyle({ marginTop: '1.1rem' })}>{notice}</p>

  const frame = (content: ReactNode) => WORLD
    ? <WorldPage invitation="Guides, Gameplay und Analysen auf Deutsch" title="Die Video-Bibliothek unserer Creator">{content}</WorldPage>
    : content

  if (!ready) return frame(
    <section className={look('ddl-status ddl-loading', 'videos-loading')}>
      <p className={MUTED}>Videos werden geladen …</p>
    </section>
  )

  return frame(
    <>
      {!WORLD && (
        <header className="ddl-panel ddl-corners ddl-hero ddl-reveal">
          <Corners />
          <p className="ddl-kicker">Deutsche Deadlock Community</p>
          <h1 className="ddl-h1">Die Video-Bibliothek unserer Creator</h1>
          <p className="ddl-lead">Guides, Gameplay und Analysen aus der deutschen Deadlock-Community, chronologisch und filterbar. Neu im Spiel? Die Lernpfade führen dich Schritt für Schritt rein.</p>
        </header>
      )}

      <DdlQueryNotice queries={[feed, library, creator]} message="Ein Teil der Video-Bibliothek konnte nicht geladen werden." />

      {feed.everLoaded && (
      <section className={look('ddl-reveal d1', 'app-panel')} aria-label="Videofilter" style={classicStyle({ display: 'grid', gap: '.7rem', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 200px), 1fr))' })}>
        <Field label="Suche" grow>
          <input className={FIELD} value={filters.q} onChange={event => setFilters({ ...filters, q: event.target.value })} placeholder={look('Suchen, z.B. Lash oder Farming', 'z. B. Lash oder Farming')} />
        </Field>
        {(['type', 'hero', 'level'] as const).filter(dimension => options(dimension).length > 0).map(dimension => (
          <Field key={dimension} label={dimensionLabels[dimension]}>
            <select className={SELECT} value={filters[dimension]} onChange={event => setFilters({ ...filters, [dimension]: event.target.value })}>
              <option value="">{dimensionFilterLabels[dimension]}</option>
              {options(dimension).map(tag => <option key={tag.id} value={tag.slug}>{tag.name}</option>)}
            </select>
          </Field>
        ))}
      </section>
      )}

      {playlists && playlists.length > 0 && (
        <section className={look('ddl-reveal d2', 'videos-area')}>
          <Kicker>Kuratiert</Kicker>
          <h2 className={HEADING}>Lernpfade und Playlists</h2>
          {WORLD && playlists.some(playlist => playlist.featured) && <p className="videos-lead">Neu im Spiel? Die Lernpfade führen dich Schritt für Schritt rein.</p>}
          <div className={look('ddl-grid three', 'videos-grid')} style={classicStyle({ marginTop: '1.4rem' })}>
            {playlists.map(playlist => (
              <Link key={playlist.id} to={`/videos/playlists/${playlist.id}`} className={look(playlist.featured ? 'ddl-path featured' : 'ddl-path', 'videos-path')}>
                <span className={look('tag', 'app-muted')}>{playlist.featured ? 'Lernpfad' : 'Playlist'}</span>
                <h3 className={look('title', 'videos-card__title')}>{playlist.title}</h3>
                <p className={look('desc', 'videos-card__text')}>{playlist.description}</p>
              </Link>
            ))}
          </div>
        </section>
      )}

      {!failedWithoutData(feed) && (
        <>
          <Divider />

          <section className={look('ddl-reveal d3', 'videos-area')}>
            <Kicker>Chronologisch</Kicker>
            <h2 className={HEADING}>Neueste Videos</h2>
            {feed.data ? (
              <div className={look('ddl-grid three', 'videos-grid')} style={classicStyle({ marginTop: '1.4rem' })}>
                {feed.data.map(video => <VideoCard key={video.id} video={video} />)}
              </div>
            ) : (
              <p className={MUTED} style={classicStyle({ marginTop: '1.4rem' })}>Videos werden geladen …</p>
            )}
            {feed.data?.length === 0 && (
              <p className={EMPTY} style={classicStyle({ marginTop: '1.4rem' })}>
                {filterQuery ? 'Keine passenden Videos gefunden. Probier andere Filter.' : 'In der Bibliothek gibt es noch keine Videos.'}
              </p>
            )}
          </section>
        </>
      )}

      {user && creator.data && (
        <section className={AREA}>
          <Corners />
          <Kicker>Creator-Bereich</Kicker>
          <h2 className={HEADING}>Deine Kanäle, Videos und Playlists</h2>
          <form onSubmit={register} className={worldOnly('app-panel')} style={classicStyle({ display: 'flex', flexWrap: 'wrap', gap: '.7rem', marginTop: '1.4rem' })}>
            <Field label="YouTube-Kanal" grow>
              <input required value={channel} onChange={event => setChannel(event.target.value)} className={FIELD} style={classicStyle({ flex: 1, minWidth: 'min(100%, 260px)' })} placeholder={look('YouTube-Kanal-Link oder Channel-ID', 'Link oder Channel-ID')} />
            </Field>
            <button className={BUTTON}>Kanal registrieren</button>
          </form>
          <div className={worldOnly('videos-list')} style={classicStyle({ display: 'grid', gap: '.7rem', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 280px), 1fr))', marginTop: '1rem' })}>
            {creator.data.channels.map(item => (
              <div key={item.id} className={ROW}>
                <div className={ROW_MAIN}>
                  <p className={ROW_NAME}>{item.title || item.youtube_channel_id}</p>
                  <span className={look(item.active ? 'ddl-badge live' : 'ddl-badge hidden', 'app-muted')}>{item.active ? 'Verbunden' : 'Getrennt'}</span>
                </div>
                {item.active && <button type="button" onClick={() => disconnect(item.id)} className={GHOST_MINI}>Kanal trennen</button>}
              </div>
            ))}
          </div>
          {noticeLine}
          <div className={worldOnly('videos-list')} style={classicStyle({ display: 'grid', gap: '1rem', marginTop: '1.8rem' })}>
            {creator.data.videos.map(video => (
              <article key={video.id} className={look('ddl-row', 'videos-own')} style={classicStyle({ flexDirection: 'column', alignItems: 'stretch', padding: '1.1rem 1.2rem' })}>
                <div className={worldOnly('videos-own__head')} style={classicStyle({ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '.8rem' })}>
                  <div className={ROW_MAIN}>
                    <p className={ROW_NAME}>{video.title}</p>
                    <span className={look(`ddl-badge ${video.status === 'live' ? 'live' : video.status === 'hidden' ? 'hidden' : ''}`, 'app-muted')}>{statusLabels[video.status ?? ''] ?? video.status}</span>
                  </div>
                  <RowActions>
                    {video.status === 'pending' && <button type="button" onClick={() => moderate(video.id, 'approve')} className={BUTTON_MINI}>Freigeben</button>}
                    <button type="button" onClick={() => moderate(video.id, 'hide')} className={GHOST_MINI}>Verstecken</button>
                  </RowActions>
                </div>
                {taxonomy && <VideoTagEditor videoId={video.id} taxonomy={taxonomy} onNotice={setNotice} />}
              </article>
            ))}
          </div>
          {playlists && (
            <PlaylistManager playlists={playlists.filter(playlist => String(playlist.owner_discord_id) === user.id)} ownVideos={creator.data.videos} onChanged={library.refetch} onNotice={setNotice} />
          )}
        </section>
      )}

      {!(user && creator.data) && noticeLine}

      {isAdmin && taxonomy && playlists && <AdminPanel taxonomy={taxonomy} playlists={playlists} refresh={library.refetch} onNotice={setNotice} />}
    </>
  )
}
