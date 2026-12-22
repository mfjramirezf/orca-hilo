// La carpeta de los hilos, compartida con el hook `~/.claude/hooks/hilo-chat.mjs`. Cada pieza tiene
// un solo autor: chats/<id>.json el hook, hilos/<id>.md Claude y elegidos.json este plugin.
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { Chat } from './protocol'
import { stepLines } from './thread'

function root(): string {
  return process.env.HILO_CHAT_DIR ?? join(homedir(), '.hilo-chat')
}

function readOrNull(path: string): string | null {
  try {
    return readFileSync(path, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
}

/**
 * `since` es la hora del primer mensaje; `auto`, que el usuario escribió en él y no es de un bot: se
 * sigue sin pedirlo; `steps`, la hora de cada paso que el hook ya vio.
 */
type Registered = {
  id: string
  session: string
  title: string
  at: number
  since?: number
  auto?: boolean
  steps?: Record<string, number | null>
}

function registeredChats(): Registered[] {
  let names: string[]
  try {
    names = readdirSync(join(root(), 'chats'))
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [] // ningún chat ha escrito aún
    throw error
  }
  return names
    .filter((name) => name.endsWith('.json'))
    .flatMap((name) => {
      const text = readOrNull(join(root(), 'chats', name))
      return text === null ? [] : [{ id: name.slice(0, -'.json'.length), ...JSON.parse(text) }]
    })
}

/** Lo que el usuario decidió con el botón, por chat; sin decisión vale `auto` (misma regla que el hook). */
function choices(): Record<string, boolean> {
  return JSON.parse(readOrNull(join(root(), 'elegidos.json')) ?? '{}') as Record<string, boolean>
}

export function setFollowed(id: string, followed: boolean): void {
  const next = { ...choices(), [id]: followed }
  const path = join(root(), 'elegidos.json')
  const temporary = `${path}.${process.pid}.tmp`
  mkdirSync(root(), { recursive: true })
  // La carpeta de los hilos queda lista para que Claude escriba el primero.
  mkdirSync(join(root(), 'hilos'), { recursive: true })
  writeFileSync(temporary, `${JSON.stringify(next)}\n`)
  try {
    renameSync(temporary, path) // el hook nunca lee el archivo a medio escribir
  } catch (error) {
    rmSync(temporary, { force: true })
    throw error
  }
}

/** El objetivo que declara un hilo, para nombrar el chat. */
export function goalOf(thread: string | null): string | null {
  return thread?.match(/^- \*\*Objetivo:\*\*[ \t]*(\S.*)$/m)?.[1].trim() ?? null
}

/**
 * La hora de cada paso: la que anotó el hook o, si es de la respuesta en curso, la de la última
 * escritura (misma regla que `datedSteps` del hook). Ningún paso es posterior al que le sigue: así
 * uno reescrito o fundido no parece recién ocurrido.
 */
export function stepTimes(thread: string, known: Record<string, number | null>, written: number): (number | null)[] {
  const steps = stepLines(thread)
  const fresh = !steps.some((step) => Object.hasOwn(known, step))
  let limit = Infinity
  return steps
    .map((step, index) => {
      if (Object.hasOwn(known, step)) return known[step]
      return fresh && index < steps.length - 1 ? null : written
    })
    .reverse()
    .map((time) => {
      if (time === null) return null
      limit = Math.min(limit, time)
      return limit
    })
    .reverse()
}

/**
 * Los chats de esas sesiones de Claude (con el nombre de su pestaña), del mensaje más reciente al más
 * antiguo. Sin objetivo ni nombre de pestaña, queda el comienzo del primer mensaje.
 */
export function chatsOf(sessions: ReadonlyMap<string, string | null>): Chat[] {
  const chosen = choices()
  return registeredChats()
    .filter(({ session }) => sessions.has(session))
    .sort((a, b) => b.at - a.at)
    .map(({ id, session, title, at, since, auto, steps }) => {
      const path = join(root(), 'hilos', `${id}.md`)
      const thread = readOrNull(path)
      const written = Math.round(statSync(path, { throwIfNoEntry: false })?.mtimeMs ?? Infinity)
      return {
        id,
        title: goalOf(thread) || sessions.get(session) || title || 'Chat sin título',
        followed: chosen[id] ?? auto ?? false,
        since: since ?? null,
        thread,
        answered: at > written,
        stepTimes: thread === null ? [] : stepTimes(thread, steps ?? {}, written)
      }
    })
}
