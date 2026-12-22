import type { OrcaWorkerApi } from 'orca/worker'
import type { View } from './protocol'
import { chatsOf, setFollowed } from './threads'

/** Cada cuánto se busca un hilo recién escrito, una vez que el panel se ha abierto. */
export const POLL_MS = 5_000

let watcher: ReturnType<typeof setInterval> | undefined

export default function activate(orca: OrcaWorkerApi): void {
  let posted = ''
  let latest = 0

  const readView = async (): Promise<View> => {
    const context = await orca.host.call('workspace.readContext')
    if (!context?.workspaceId) return { space: null, chats: [] }
    const { agents } = await orca.host.call('agents.list', { workspaceId: context.workspaceId })
    const sessions = new Map(
      agents.flatMap(({ sessionId, title }) => (sessionId ? [[sessionId, title] as const] : []))
    )
    return { space: context.displayName, chats: chatsOf(sessions) }
  }

  const refresh = async (): Promise<View> => {
    const turn = ++latest
    const view = await readView()
    // Al cambiar rápido de espacio, una lectura vieja puede terminar después de la nueva.
    if (turn !== latest) return view
    const signature = JSON.stringify(view)
    if (signature !== posted) orca.panels.post('view.changed', view)
    posted = signature
    return view
  }
  const refreshQuietly = () => {
    refresh().catch((error: unknown) => orca.log(`No se pudo leer el hilo: ${String(error)}`))
  }

  orca.panels.handle('view.get', () => {
    if (watcher === undefined) {
      watcher = setInterval(refreshQuietly, POLL_MS)
      watcher.unref()
      orca.events.on('workspace.changed', refreshQuietly)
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
}
