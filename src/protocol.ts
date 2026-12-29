// Contrato entre el panel y el worker: ambos leen este archivo.
import type { ConnectFailure } from './claude'

/** Un chat de Claude del espacio que está a la vista. */
export type Chat = {
  /** Identificador del chat en Orca. */
  id: string
  /** El objetivo del hilo, o el comienzo del primer mensaje visto; null si no hay ninguno. */
  title: string | null
  followed: boolean
  /** Cuándo se envió el primer mensaje; null si aún no se sabe. */
  since: number | null
  /** El hilo en Markdown; null si todavía no se ha escrito. */
  thread: string | null
  /** El usuario escribió en el chat después de la última versión del hilo. */
  answered: boolean
  /** Cuándo apareció cada paso, en el orden del hilo; null si no se sabe. */
  stepTimes: (number | null)[]
}

export type View = {
  /** Claude ya sabe llevar el hilo: está puesta la pieza de `claude/`. */
  connected: boolean
  /** Nombre del espacio a la vista; null si no hay ninguno. */
  space: string | null
  /** Del que tuvo un mensaje más reciente al más antiguo. */
  chats: Chat[]
}

declare module 'orca' {
  interface PluginRequests {
    /** Los chats del espacio a la vista, con su hilo. */
    'view.get': { output: View }
    /** Pone la pieza de Claude. `failure` dice qué lo impide. */
    'claude.connect': { output: { view: View; failure: ConnectFailure | null } }
    /** Dónde queda esa pieza, para decirlo antes de ponerla. */
    'claude.folder': { output: string }
    /** Empieza o deja de seguir el hilo de un chat. */
    'chat.follow': { input: { id: string; followed: boolean }; output: View }
  }
  interface PluginPanelEvents {
    /** Cambió el espacio a la vista, sus chats o un hilo. */
    'view.changed': View
    /** Se pasó a otro espacio y su hilo aún no llega: el que está a la vista ya no corresponde. */
    'view.loading': null
  }
}
