import type { OrcaWorkerApi } from 'orca/worker'
import type { View } from './protocol'
import { connect, connected, disconnect, shownFolder, updateConnection } from './claude'
import { chatsOf, setFollowed, signalOn } from './threads'

/** Cada cuánto se busca un hilo recién escrito, una vez que el panel se ha abierto. */
export const POLL_MS = 5_000
/** Cada cuánto se renueva la señal que lee el hook; él la da por perdida a los tres días. */
const SIGNAL_MS = 60 * 60_000

type Context = { workspaceId?: string; displayName: string } | null

let watcher: ReturnType<typeof setInterval> | undefined
let signal: ReturnType<typeof setInterval> | undefined

export default function activate(orca: OrcaWorkerApi): void {
  let posted = ''
  let latest = 0
  let newest: Promise<View>
  /** Hay una lectura en curso: la revisión periódica no la reemplaza, o una lenta nunca terminaría. */
  let busy = false
  /** El espacio que muestra el panel. */
  let shown: string | null = null
  /** Las sesiones de cada espacio ya visto, para mostrar su hilo sin esperar a Orca al volver. */
  const visited = new Map<string, Map<string, string | null>>()

  const post = (view: View) => {
    const signature = JSON.stringify(view)
    if (signature !== posted) orca.panels.post('view.changed', view)
    posted = signature
  }

  /** Al cambiar de espacio, el hilo anterior se retira de inmediato: Orca puede tardar en responder. */
  const leavePrevious = (id: string | null, space: string | null) => {
    if (id === shown) return
    shown = id
    const sessions = id === null ? undefined : visited.get(id)
    if (sessions) return post({ connected: connected(), space, chats: chatsOf(sessions) })
    posted = ''
    orca.panels.post('view.loading', null)
  }

  /** `known`: el contexto que trae el aviso de Orca, para no volver a pedirlo. */
  const read = async (turn: number, known?: Context): Promise<View> => {
    const context = known?.workspaceId ? known : await orca.host.call('workspace.readContext')
    const id = context?.workspaceId ?? null
    const space = id === null ? null : (context?.displayName ?? null)
    if (turn === latest) leavePrevious(id, space)
    let view: View = { connected: connected(), space, chats: [] }
    if (id !== null) {
      const { agents } = await orca.host.call('agents.list', { workspaceId: id })
      const sessions = new Map(
        agents.flatMap(({ sessionId, title }) => (sessionId ? [[sessionId, title] as const] : []))
      )
      visited.set(id, sessions)
      view = { ...view, chats: chatsOf(sessions) }
    }
    if (turn === latest) post(view)
    return view
  }
  /** Al cambiar rápido de espacio, una lectura vieja puede terminar después: vale siempre la última. */
  const refresh = (known?: Context): Promise<View> => {
    const turn = ++latest
    busy = true
    const reading: Promise<View> = read(turn, known).then(
      (view) => {
        if (turn !== latest) return newest
        busy = false
        return view
      },
      (error: unknown) => {
        if (turn !== latest) return newest
        busy = false
        posted = '' // el panel muestra el error: la próxima lectura buena se avisa aunque sea igual
        throw error
      }
    )
    newest = reading
    return reading
  }
  const refreshQuietly = (known?: Context) => {
    refresh(known).catch((error: unknown) => orca.log(`Could not read the thread: ${String(error)}`))
  }

  // Si algo de esto falla, el panel igual tiene que abrir.
  const signalQuietly = () => {
    try {
      signalOn()
    } catch (error) {
      orca.log(`Could not tell Claude that Hilo is on: ${String(error)}`)
    }
  }
  try {
    updateConnection()
  } catch (error) {
    orca.log(`Could not update what Claude uses: ${String(error)}`)
  }
  signalQuietly()
  clearInterval(signal) // de una activación anterior sin `deactivate`
  signal = setInterval(signalQuietly, SIGNAL_MS)
  signal.unref()

  orca.panels.handle('claude.folder', () => shownFolder())
  orca.panels.handle('claude.connect', async () => {
    const failure = await connect()
    return { view: await refresh(), failure }
  })
  orca.commands.register('disconnect', () => {
    disconnect()
    refreshQuietly()
    return 'Claude no longer keeps the thread. What was written stays in ~/.hilo-chat.'
  })
  orca.panels.handle('view.get', () => {
    if (watcher === undefined) {
      watcher = setInterval(() => {
        if (!busy) refreshQuietly()
      }, POLL_MS)
      watcher.unref()
      orca.events.on('workspace.changed', ({ context }) => refreshQuietly(context))
    }
    return refresh()
  })
  orca.panels.handle('chat.follow', ({ id, followed }) => {
    setFollowed(id, followed)
    return refresh()
  })
}

export function deactivate(): void {
  clearInterval(watcher)
  watcher = undefined
  clearInterval(signal)
  signal = undefined
}
