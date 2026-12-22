// La carpeta de los hilos, compartida con el hook `~/.claude/hooks/hilo-chat.mjs`. Cada pieza tiene
// un solo autor: chats/<id>.json el hook, hilos/<id>.md Claude y seguidos.json este plugin.
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { Chat } from './protocol'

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

type Registered = { id: string; session: string; title: string; at: number }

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

export function followedChats(): string[] {
  return JSON.parse(readOrNull(join(root(), 'seguidos.json')) ?? '[]') as string[]
}

export function setFollowed(id: string, followed: boolean): void {
  const others = followedChats().filter((other) => other !== id)
  const path = join(root(), 'seguidos.json')
  const temporary = `${path}.${process.pid}.tmp`
  mkdirSync(root(), { recursive: true })
  // La carpeta de los hilos queda lista para que Claude escriba el primero.
  mkdirSync(join(root(), 'hilos'), { recursive: true })
  writeFileSync(temporary, `${JSON.stringify(followed ? [...others, id] : others)}\n`)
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

/** Los chats que corresponden a esas sesiones de Claude, del mensaje más reciente al más antiguo. */
export function chatsOf(sessions: ReadonlySet<string>): Chat[] {
  const followed = new Set(followedChats())
  return registeredChats()
    .filter(({ session }) => sessions.has(session))
    .sort((a, b) => b.at - a.at)
    .map(({ id, title, at }) => {
      const path = join(root(), 'hilos', `${id}.md`)
      const thread = readOrNull(path)
      return {
        id,
        title: goalOf(thread) ?? (title || 'Chat sin título'),
        followed: followed.has(id),
        thread,
        answered: at > (statSync(path, { throwIfNoEntry: false })?.mtimeMs ?? Infinity)
      }
    })
}
