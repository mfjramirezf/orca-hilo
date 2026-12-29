import { mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, assert, beforeEach, mockHost, mountWorker, test } from 'orca/testing'
import { goalOf, parseThread } from './thread'
import { stepTimes } from './threads'
import * as main from './worker'

let folder = ''
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'hilo-chat-'))
  process.env.HILO_CHAT_DIR = folder
  process.env.ORCA_PLUGIN_CLAUDE_SKILLS = join(folder, 'skills')
})
afterEach(() => {
  delete process.env.HILO_CHAT_DIR
  delete process.env.ORCA_PLUGIN_CLAUDE_SKILLS
  rmSync(folder, { recursive: true })
})

function register(id: string, session: string, at: number, more = {}): void {
  mkdirSync(join(folder, 'chats'), { recursive: true })
  writeFileSync(join(folder, 'chats', `${id}.json`), JSON.stringify({ session, title: `Título ${id}`, at, ...more }))
}

const agent = (sessionId: string | null) => ({
  terminalId: null,
  title: sessionId === 's2' ? 'Nombre de la pestaña' : null,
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
    assert.deepEqual(view.chats.map(({ title }) => title), ['Nombre de la pestaña', 'Título viejo'])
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
    assert.deepEqual(followed.chats, [{ id: 'a', title: 'Título a', followed: true, since: null, thread: null, answered: false, stepTimes: [] }])
    assert.deepEqual(JSON.parse(readFileSync(join(folder, 'elegidos.json'), 'utf8')), { a: true })

    writeFileSync(join(folder, 'hilos', 'a.md'), '- **Objetivo:** no perder el hilo\n')
    const paused = await worker.request('chat.follow', { id: 'a', followed: false })
    assert.equal(paused.chats[0].followed, false)
    assert.equal(paused.chats[0].title, 'no perder el hilo')
    assert.deepEqual(JSON.parse(readFileSync(join(folder, 'elegidos.json'), 'utf8')), { a: false })
  } finally {
    await worker.deactivate()
  }
})

test('un chat del usuario se sigue solo, y pausarlo manda', async () => {
  register('propio', 's1', 2, { auto: true, since: 1 })
  register('de-un-bot', 's2', 1, { auto: false })
  const worker = await workerIn(['s1', 's2'])
  try {
    const seen = (await worker.request('view.get')).chats
    assert.deepEqual(seen.map(({ followed, since }) => [followed, since]), [[true, 1], [false, null]])
    const paused = await worker.request('chat.follow', { id: 'propio', followed: false })
    assert.equal(paused.chats[0].followed, false)
  } finally {
    await worker.deactivate()
  }
})

test('al cambiar de espacio retira el hilo anterior sin esperar a Orca', async () => {
  register('a', 's1', 1)
  register('b', 's2', 2)
  let answer = () => {}
  let slow = false
  const context = (workspaceId: string) => ({ workspaceId, branch: '', displayName: workspaceId, terminals: [] })
  const worker = await mountWorker(main, {
    host: mockHost({
      results: {
        'workspace.readContext': context('e1'),
        'agents.list': async ({ workspaceId }: { workspaceId: string }) => {
          if (slow) await new Promise<void>((resolve) => (answer = resolve))
          return { agents: [agent(workspaceId === 'e1' ? 's1' : 's2')] }
        }
      }
    })
  })
  const last = () => {
    const { event, payload } = worker.posts.at(-1) as { event: string; payload: { chats: { id: string }[] } | null }
    return [event, payload?.chats.map(({ id }) => id)]
  }
  const tick = () => new Promise((resolve) => setTimeout(resolve, 5))
  try {
    await worker.request('view.get')
    slow = true
    void worker.emit('workspace.changed', { context: context('e2') })
    await tick()
    assert.deepEqual(last(), ['view.loading', undefined])
    answer()
    await tick()
    assert.deepEqual(last(), ['view.changed', ['b']])
    // El primero ya se conoce: su hilo aparece antes de que Orca responda.
    void worker.emit('workspace.changed', { context: context('e1') })
    await tick()
    assert.deepEqual(last(), ['view.changed', ['a']])
    answer()
    await tick()
  } finally {
    await worker.deactivate()
  }
})

test('un registro dañado no deja sin hilo a los demás', async () => {
  register('a', 's1', 1_000)
  writeFileSync(join(folder, 'chats', 'b.json'), '{"session":')
  const worker = await workerIn(['s1'])
  try {
    assert.deepEqual((await worker.request('view.get')).chats.map(({ id }) => id), ['a'])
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

const WRITTEN = `- **Objetivo:** no perder el hilo
- **Vamos en:** el \`rediseño\`
- **Te toca:** nada

**Hilo**

1. Primer paso.
2. Segundo paso.

**Aparcado**

- Medir el gasto
`

test('las etiquetas fijas valen con el contenido en cualquier idioma', () => {
  const thread = '- **goal:** 保持脉络\n- **now:** テスト\n- **blocked:** répondre\n\n**thread**\n\n1. один\n2. [?] zwei\n\n**parked**\n\n- üç\n'
  assert.deepEqual(parseThread(thread), {
    goal: '保持脉络',
    now: 'テスト',
    yours: 'répondre',
    blocked: true,
    parked: ['üç'],
    steps: [{ text: 'один', open: false }, { text: 'zwei', open: true }]
  })
  // Claude varía la puntuación: nada de lo escrito se pierde.
  const loose = '* **Goal**: a\n- now: b\n- **blocked** : c\n\n**thread**\n\n1) uno\n2) [?] dos\n'
  assert.deepEqual(parseThread(loose), {
    goal: 'a', now: 'b', yours: 'c', blocked: true, parked: [], steps: [{ text: 'uno', open: false }, { text: 'dos', open: true }]
  })
  assert.equal(parseThread('- **goal:** a\n- **blocked:** **decide**')?.yours, 'decide')
  assert.equal(parseThread('- **goal:** a\n- Entscheidung: decide'), null)
  assert.equal(parseThread('- **goal:** etwas\n- **Du bist dran:** antworten\n\n1. eins'), null)
  // Con etiquetas traducidas se muestra el texto completo, en vez de perder partes en silencio.
  assert.equal(parseThread('- **Ziel:** etwas\n\n1. eins'), null)
})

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
  for (const marked of ['[?] Segundo paso.', 'Segundo paso. [?]', 'Segundo paso [?].']) {
    const steps = parseThread(WRITTEN.replace('2. Segundo paso.', `2. ${marked}`))?.steps
    assert.deepEqual(steps?.[1], { text: 'Segundo paso.', open: true })
  }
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

test('la hora de cada paso sale de lo anotado y ninguno es posterior al siguiente', () => {
  const thread = (...steps: string[]) => steps.map((step, index) => `${index + 1}. ${step}`).join('\n')
  // Hilo recién escrito de una vez: solo se conoce la hora del último paso.
  assert.deepEqual(stepTimes(thread('a', 'b', 'c'), {}, 90), [null, null, 90])
  assert.deepEqual(stepTimes(thread('a', 'b', 'c'), { a: null, b: 20 }, 90), [null, 20, 90])
  // Un paso antiguo reescrito toma como tope la hora del que le sigue.
  assert.deepEqual(stepTimes(thread('a y b', 'c', 'd'), { a: 10, b: 20, c: 30 }, 90), [30, 30, 90])
})

test('el formulario para reportar un problema propone la versión actual', () => {
  const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
  const { version } = JSON.parse(read('orca-plugin.json'))
  const form = read('.github/ISSUE_TEMPLATE/problem.yml')
  assert.ok(form.includes(`The latest is ${version}.`))
  assert.match(form, new RegExp(`options:\\s+- ${version.replaceAll('.', '\\.')} \\(latest\\)`))
})
