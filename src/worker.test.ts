import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { mock } from 'node:test'
import { afterEach, assert, beforeEach, mockHost, mountWorker, test } from 'orca/testing'
import * as main from './worker'

let folder = ''
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'hilo-chat-'))
  process.env.HILO_CHAT_DIR = folder
  process.env.ORCA_PLUGIN_CLAUDE_SKILLS = join(folder, 'skills')
  mkdirSync(join(folder, 'chats'))
  for (const [id, session] of [['a', 's1'], ['b', 's2']]) {
    writeFileSync(join(folder, 'chats', `${id}.json`), JSON.stringify({ session, title: id, at: 1 }))
  }
})
afterEach(() => {
  delete process.env.HILO_CHAT_DIR
  delete process.env.ORCA_PLUGIN_CLAUDE_SKILLS
  rmSync(folder, { recursive: true })
})

const context = (workspaceId: string) => ({ workspaceId, branch: '', displayName: workspaceId, terminals: [] })
const agents = (sessionId: string) => ({
  agents: [
    { terminalId: null, title: null, agent: 'claude', state: 'done', stateStartedAt: 0, sessionId, task: null }
  ]
})
const tick = () => new Promise((resolve) => setTimeout(resolve, 5))

test('una lectura vieja que termina tarde entrega el espacio a la vista, no el anterior', async () => {
  const waiting: (() => void)[] = []
  let held = true
  const worker = await mountWorker(main, {
    host: mockHost({
      results: {
        'workspace.readContext': context('e1'),
        'agents.list': async ({ workspaceId }: { workspaceId: string }) => {
          if (workspaceId === 'e2') return agents('s2')
          if (held) await new Promise<void>((resolve) => waiting.push(resolve))
          return agents('s1')
        }
      }
    })
  })
  try {
    const slow = worker.request('view.get')
    while (waiting.length === 0) await tick()
    void worker.emit('workspace.changed', { context: context('e2') })
    await tick()
    held = false
    for (const release of waiting) release()
    assert.equal((await slow).space, 'e2')
  } finally {
    await worker.deactivate()
  }
})

test('tras un fallo de lectura, la siguiente lectura buena se avisa aunque nada haya cambiado', async () => {
  let broken = false
  const worker = await mountWorker(main, {
    host: mockHost({
      results: {
        'workspace.readContext': context('e1'),
        'agents.list': async () => {
          if (broken) throw new Error('no disponible')
          return agents('s1')
        }
      }
    })
  })
  try {
    await worker.request('view.get')
    broken = true
    await assert.rejects(worker.request('view.get'))
    broken = false
    const before = worker.posts.length
    void worker.emit('workspace.changed', { context: context('e1') })
    await tick()
    assert.equal(worker.posts.length, before + 1)
  } finally {
    await worker.deactivate()
  }
})

test('la revisión periódica no reemplaza una lectura lenta que sigue en curso', async () => {
  mock.timers.enable({ apis: ['setInterval'] })
  const waiting: (() => void)[] = []
  const worker = await mountWorker(main, {
    host: mockHost({
      results: {
        'workspace.readContext': context('e1'),
        'agents.list': async () => {
          await new Promise<void>((resolve) => waiting.push(resolve))
          return agents('s1')
        }
      }
    })
  })
  try {
    const slow = worker.request('view.get')
    while (waiting.length === 0) await tick()
    await tick()
    const before = waiting.length
    mock.timers.tick(main.POLL_MS * 3)
    await tick()
    assert.equal(waiting.length, before)
    for (const release of waiting) release()
    assert.equal((await slow).space, 'e1')
  } finally {
    mock.timers.reset()
    for (const release of waiting) release()
    await worker.deactivate()
  }
})
