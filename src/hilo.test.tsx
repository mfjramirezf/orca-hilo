import { mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, assert, beforeEach, hostError, mockHost, mount, mountWorker, test } from 'orca/testing'
import * as panel from './panel'
import type { View } from './protocol'
import { parseThread } from './thread'
import { goalOf, stepTimes } from './threads'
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
    assert.deepEqual(followed.chats, [{ id: 'a', title: 'Título a', followed: true, thread: null, answered: false, stepTimes: [] }])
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
  const chat = { id: 'a', title: 'Primer chat', followed: false, thread: null, answered: false, stepTimes: [] }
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
  const two = { id: 'roto', title: 'Segundo chat', followed: true, thread: '- **Objetivo:** dos', answered: false, stepTimes: [] }
  await view.post('view.changed', { space: 'E', chats: [one, two] })
  assert.ok(view.find({ text: 'uno' }))
  await view.press({ type: 'Button', text: 'Segundo chat' })
  assert.ok(view.find({ text: 'dos' }))
  await view.press({ type: 'Button', text: 'Pausar el hilo' })
  assert.ok(view.find({ type: 'Callout' }))

  await view.post('view.changed', { space: 'Otro', chats: [] })
  assert.equal(view.find({ type: 'EmptyState' })?.props.title, 'Sin conversación que seguir')
  assert.equal(view.find({ type: 'Callout' }), null)
  assert.deepEqual([...view.errors, ...view.warnings], [])
  await view.unmount()
})

const WRITTEN = `- **Objetivo:** no perder el hilo
- **Vamos en:** el \`rediseño\`
- **Te toca:** nada

**Hilo**

1. Primer paso.
2. Segundo paso.

**Aparcado**

- Medir el gasto
`

test('las partes del hilo se separan; "nada" no es una tarea', () => {
  assert.deepEqual(parseThread(WRITTEN), {
    goal: 'no perder el hilo',
    now: 'el rediseño',
    yours: null,
    blocked: false,
    parked: ['Medir el gasto'],
    steps: [
      { text: 'Primer paso.', open: false },
      { text: 'Segundo paso.', open: false }
    ]
  })
  assert.deepEqual(parseThread(WRITTEN.replaceAll('\n', '\r\n')), parseThread(WRITTEN))
  assert.equal(parseThread('Un texto suelto'), null)
})

test('el panel muestra lo último arriba y, si no reconoce el formato, el texto tal cual', async () => {
  const chat = { id: 'a', title: 'x', followed: true, thread: WRITTEN, answered: false, stepTimes: [] }
  const requests = { 'view.get': (): View => ({ space: 'E', chats: [chat] }) }
  const view = await mount(panel, { host: mockHost({ requests }) })
  for (const text of ['Objetivo', 'Vamos en', 'Aparcado', 'Medir el gasto']) assert.ok(view.find({ text }), text)
  assert.equal(view.find({ text: 'Te toca' }), null)
  const texts = view.findAll({ type: 'Text' }).map((node) => node.text)
  assert.ok(texts.indexOf('Segundo paso.') < texts.indexOf('Primer paso.'))
  await view.post('view.changed', { space: 'E', chats: [{ ...chat, thread: 'Un texto suelto' }] })
  assert.equal(view.find({ type: 'Markdown' })?.props.content, 'Un texto suelto')
  assert.deepEqual([...view.errors, ...view.warnings], [])
  await view.unmount()
})

test('un mensaje posterior al hilo cuenta como respuesta', async () => {
  register('a', 's1', 2_000)
  mkdirSync(join(folder, 'hilos'))
  const path = join(folder, 'hilos', 'a.md')
  writeFileSync(path, WRITTEN)
  const worker = await workerIn(['s1'])
  try {
    utimesSync(path, 1, 1)
    assert.equal((await worker.request('view.get')).chats[0].answered, true)
    utimesSync(path, 3, 3)
    assert.equal((await worker.request('view.get')).chats[0].answered, false)
  } finally {
    await worker.deactivate()
  }
})

test('"Te toca" va en amarillo solo si el trabajo está detenido y sin responder', async () => {
  const chat = { id: 'a', title: 'x', followed: true, answered: false, stepTimes: [] }
  const asking = (label: string) => WRITTEN.replace('**Te toca:** nada', `**${label}:** elegir el color`)
  const requests = { 'view.get': (): View => ({ space: 'E', chats: [{ ...chat, thread: asking('Te toca ya') }] }) }
  const view = await mount(panel, { host: mockHost({ requests }) })
  assert.equal(view.find({ text: 'Te toca ya' })?.props.tone, 'warning')
  for (const calm of [
    { ...chat, thread: asking('Te toca ya'), answered: true },
    { ...chat, thread: asking('Te toca') }
  ]) {
    await view.post('view.changed', { space: 'E', chats: [calm] })
    assert.ok(view.find({ text: 'elegir el color' }))
    assert.notEqual(view.find({ text: 'Te toca' })?.props.tone, 'warning')
  }
  assert.deepEqual([...view.errors, ...view.warnings], [])
  await view.unmount()
})

test('la hora de cada paso sale de lo anotado y ninguno es posterior al siguiente', () => {
  const thread = (...steps: string[]) => steps.map((step, index) => `${index + 1}. ${step}`).join('\n')
  // Hilo recién escrito de una vez: solo se conoce la hora del último paso.
  assert.deepEqual(stepTimes(thread('a', 'b', 'c'), {}, 90), [null, null, 90])
  assert.deepEqual(stepTimes(thread('a', 'b', 'c'), { a: null, b: 20 }, 90), [null, 20, 90])
  // Un paso antiguo reescrito toma como tope la hora del que le sigue.
  assert.deepEqual(stepTimes(thread('a y b', 'c', 'd'), { a: 10, b: 20, c: 30 }, 90), [30, 30, 90])
})

test('el panel dice hace cuánto fue cada paso, si lo sabe', async () => {
  const at = Date.now() - 3 * 3_600_000
  const chat = { id: 'a', title: 'x', followed: true, thread: WRITTEN, answered: false, stepTimes: [null, at] }
  const view = await mount(panel, { host: mockHost({ requests: { 'view.get': (): View => ({ space: 'E', chats: [chat] }) } }) })
  assert.deepEqual(view.findAll({ type: 'RelativeTime' }).map((node) => node.props.at), [at])
  assert.deepEqual([...view.errors, ...view.warnings], [])
  await view.unmount()
})

test('lo que sigue abierto va en amarillo y sin su marca; lo resuelto, en verde', async () => {
  const thread = WRITTEN.replace('2. Segundo', '2. [?] Segundo')
  assert.deepEqual(parseThread(thread)?.steps[1], { text: 'Segundo paso.', open: true })
  const chat = { id: 'a', title: 'x', followed: true, thread, answered: false, stepTimes: [] }
  const view = await mount(panel, { host: mockHost({ requests: { 'view.get': (): View => ({ space: 'E', chats: [chat] }) } }) })
  const dots = view.findAll({ type: 'Box' }).filter((node) => node.props.radius === 'full')
  assert.deepEqual(dots.map((node) => node.props.border), ['warning', 'success'])
  assert.ok(view.find({ text: 'Segundo paso.' }))
  assert.deepEqual([...view.errors, ...view.warnings], [])
  await view.unmount()
})
