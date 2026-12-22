import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, assert, beforeEach, hostError, mockHost, mount, mountWorker, test } from 'orca/testing'
import * as panel from './panel'
import type { View } from './protocol'
import { goalOf } from './threads'
import * as main from './worker'

let folder = ''
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'hilo-chat-'))
  process.env.HILO_CHAT_DIR = folder
})
afterEach(() => {
  delete process.env.HILO_CHAT_DIR
  rmSync(folder, { recursive: true })
})

function register(id: string, session: string, at: number): void {
  mkdirSync(join(folder, 'chats'), { recursive: true })
  writeFileSync(join(folder, 'chats', `${id}.json`), JSON.stringify({ session, title: `Título ${id}`, at }))
}

const agent = (sessionId: string | null) => ({
  terminalId: null,
  title: null,
  agent: 'claude',
  state: 'done',
  stateStartedAt: 0,
  sessionId,
  task: null
})

const workerIn = (sessions: (string | null)[]) =>
  mountWorker(main, {
    host: mockHost({
      results: {
        'workspace.readContext': { workspaceId: 'e1', branch: '', displayName: 'Espacio', terminals: [] },
        'agents.list': { agents: sessions.map(agent) }
      }
    })
  })

test('muestra solo los chats del espacio a la vista, el más reciente primero', async () => {
  register('viejo', 's1', 1)
  register('nuevo', 's2', 2)
  register('ajeno', 's3', 3)
  const worker = await workerIn(['s1', 's2', null])
  try {
    const view = await worker.request('view.get')
    assert.equal(view.space, 'Espacio')
    assert.deepEqual(view.chats.map(({ id }) => id), ['nuevo', 'viejo'])
    assert.deepEqual(worker.host.callsOf('agents.list')[0], { workspaceId: 'e1' })
    assert.deepEqual(worker.refusals, [])
  } finally {
    await worker.deactivate()
  }
})

test('seguir un chat lo anota para el hook y dejarlo conserva su hilo', async () => {
  register('a', 's1', 1)
  const worker = await workerIn(['s1'])
  try {
    const followed = await worker.request('chat.follow', { id: 'a', followed: true })
    assert.deepEqual(followed.chats, [{ id: 'a', title: 'Título a', followed: true, thread: null }])
    assert.deepEqual(JSON.parse(readFileSync(join(folder, 'seguidos.json'), 'utf8')), ['a'])

    writeFileSync(join(folder, 'hilos', 'a.md'), '- **Objetivo:** no perder el hilo\n')
    const paused = await worker.request('chat.follow', { id: 'a', followed: false })
    assert.equal(paused.chats[0].followed, false)
    assert.equal(paused.chats[0].title, 'no perder el hilo')
    assert.deepEqual(JSON.parse(readFileSync(join(folder, 'seguidos.json'), 'utf8')), [])
  } finally {
    await worker.deactivate()
  }
})

test('sin ningún chat registrado, la lista queda vacía', async () => {
  const worker = await workerIn(['s1'])
  try {
    assert.deepEqual((await worker.request('view.get')).chats, [])
  } finally {
    await worker.deactivate()
  }
})

test('el objetivo vacío no sirve de título', () => {
  assert.equal(goalOf('- **Objetivo:** \n- **Vamos en:** algo'), null)
  assert.equal(goalOf(null), null)
})

test('el panel activa el hilo, lo muestra y sigue al espacio a la vista', async () => {
  const chat = { id: 'a', title: 'Primer chat', followed: false, thread: null }
  const requests = {
    'view.get': (): View => ({ space: 'E', chats: [chat] }),
    'chat.follow': ({ id, followed }: { id: string; followed: boolean }): View => {
      if (id === 'roto') throw hostError('action_failed', 'sin permiso')
      return { space: 'E', chats: [{ ...chat, followed }] }
    }
  }
  const view = await mount(panel, { host: mockHost({ requests }) })
  await view.press({ type: 'Button', text: 'Seguir el hilo' })
  assert.ok(view.find({ text: 'El hilo aparece aquí con la respuesta a tu próximo mensaje.' }))

  const one = { ...chat, followed: true, thread: '- **Objetivo:** uno' }
  const two = { id: 'roto', title: 'Segundo chat', followed: true, thread: '- **Objetivo:** dos' }
  await view.post('view.changed', { space: 'E', chats: [one, two] })
  assert.equal(view.find({ type: 'Markdown' })?.props.content, one.thread)
  await view.press({ type: 'Button', text: 'Segundo chat' })
  assert.equal(view.find({ type: 'Markdown' })?.props.content, two.thread)
  await view.press({ type: 'Button', text: 'Dejar de seguir' })
  assert.ok(view.find({ type: 'Callout' }))

  await view.post('view.changed', { space: 'Otro', chats: [] })
  assert.equal(view.find({ type: 'EmptyState' })?.props.title, 'Sin conversación que seguir')
  assert.equal(view.find({ type: 'Callout' }), null)
  assert.deepEqual([...view.errors, ...view.warnings], [])
  await view.unmount()
})
