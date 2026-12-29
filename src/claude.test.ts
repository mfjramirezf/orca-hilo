import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, assert, beforeEach, mockHost, mountWorker, test } from 'orca/testing'
import { claudeFolder, connected } from './claude'
import * as main from './worker'

let folder = ''
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'hilo claude '))
  process.env.HILO_CHAT_DIR = join(folder, 'datos')
  process.env.ORCA_PLUGIN_CLAUDE_SKILLS = join(folder, 'skills')
})
afterEach(() => {
  delete process.env.HILO_CHAT_DIR
  delete process.env.ORCA_PLUGIN_CLAUDE_SKILLS
  rmSync(folder, { recursive: true })
})

const mount = () =>
  mountWorker(main, {
    host: mockHost({
      results: {
        'workspace.readContext': { workspaceId: 'e1', branch: '', displayName: 'E', terminals: [] },
        'agents.list': { agents: [] }
      }
    })
  })
const data = (...path: string[]) => join(folder, 'datos', ...path)

/** Corre la copia puesta en la carpeta de Claude, como la correría Claude; devuelve lo que le agrega al chat. */
function hear(input: Record<string, unknown>, id = 'chat-1'): string {
  const out = execFileSync('node', [join(claudeFolder(), 'hooks', 'hook.mjs')], {
    env: { ...process.env, CLAUDE_CODE_ENTRYPOINT: 'orca', ORCA_AGENT_SESSION_ID: id },
    input: JSON.stringify({ session_id: 's1', hook_event_name: 'UserPromptSubmit', cwd: folder, ...input }),
    encoding: 'utf8'
  })
  return out && (JSON.parse(out) as { hookSpecificOutput: { additionalContext: string } }).hookSpecificOutput.additionalContext
}

test('nada se pone en Claude hasta conectar; desconectar lo quita y conserva lo ajeno', async () => {
  const worker = await mount()
  try {
    assert.equal((await worker.request('view.get')).connected, false)
    assert.equal(existsSync(claudeFolder()), false)
    const { view, failure } = await worker.request('claude.connect')
    assert.deepEqual([view.connected, failure], [true, null])
    writeFileSync(join(claudeFolder(), 'nota.txt'), 'del usuario')
    await worker.command('disconnect')
    assert.deepEqual(readdirSync(claudeFolder()), ['nota.txt'])
    assert.equal(connected(), false)
    assert.equal((await worker.request('claude.connect')).failure, 'folder-taken')
    assert.deepEqual(readdirSync(claudeFolder()), ['nota.txt'])
  } finally {
    await worker.deactivate()
  }
})

test('una carpeta que es un enlace no se escribe ni se borra', async () => {
  const worker = await mount()
  try {
    await worker.request('claude.connect')
    // La misma pieza, pero vista a través de un enlace: lo de más allá es del usuario.
    const real = join(folder, 'del usuario')
    cpSync(claudeFolder(), real, { recursive: true })
    rmSync(claudeFolder(), { recursive: true })
    symlinkSync(real, claudeFolder(), 'junction')
    assert.equal((await worker.request('claude.connect')).failure, 'folder-taken')
    await worker.command('disconnect')
    writeFileSync(data('plugin.json'), JSON.stringify({ home: join(folder, 'ya-no-esta'), at: Date.now() }))
    assert.equal(hear({ prompt: 'hola' }), '')
    assert.deepEqual(readdirSync(join(real, 'hooks')), ['hook.mjs', 'hooks.json'])
  } finally {
    await worker.deactivate()
  }
})

test('si no se puede escribir en la carpeta de datos, el panel igual abre', async () => {
  writeFileSync(join(folder, 'datos'), 'no es una carpeta')
  const worker = await mount()
  try {
    assert.equal(await worker.request('claude.folder'), claudeFolder())
  } finally {
    await worker.deactivate()
  }
})

test('al actualizar el plugin, quien ya conectó recibe la pieza nueva', async () => {
  const first = await mount()
  await first.request('claude.connect')
  await first.deactivate()
  const script = join(claudeFolder(), 'hooks', 'hook.mjs')
  const current = readFileSync(script, 'utf8')
  writeFileSync(script, '// versión anterior')
  const second = await mount()
  assert.equal(readFileSync(script, 'utf8'), current)
  await second.deactivate()
})

test('en un chat del usuario le explica a Claude el hilo; en uno automático o en pausa, no', async () => {
  const worker = await mount()
  try {
    await worker.request('claude.connect')
    assert.match(hear({ prompt: 'arma el informe' }), /is created in the reply/)
    assert.equal(hear({ prompt: '<task-notification>listo' }, 'chat-2'), '')
    assert.equal(hear({ prompt: 'hola', cwd: '/x/.orca/bots/uno' }, 'chat-3'), '')
    const chat = JSON.parse(readFileSync(data('chats', 'chat-1.json'), 'utf8')) as { session: string; title: string }
    assert.deepEqual([chat.session, chat.title], ['s1', 'arma el informe'])

    writeFileSync(data('hilos', 'chat-1.md'), `- **goal:** informe\n\n**thread**\n\n${Array.from({ length: 16 }, (_, i) => `${i + 1}. paso`).join('\n')}\n`)
    assert.match(hear({ prompt: 'sigue' }), /it has 16 steps and the limit is 15/)
    assert.match(hear({ hook_event_name: 'SessionStart' }), /^Thread of this conversation so far[\s\S]*informe/)

    await worker.request('chat.follow', { id: 'chat-1', followed: false })
    assert.equal(hear({ prompt: 'sigue' }), '')
  } finally {
    await worker.deactivate()
  }
})

test('una espera sin resolver se vuelve a escribir, y un registro dañado se empieza de nuevo', async () => {
  const worker = await mount()
  await worker.request('claude.connect')
  const id = 'chat-1'
  hear({ prompt: 'hola' })
  mkdirSync(data('hilos'), { recursive: true })
  writeFileSync(data(`hilos/${id}.md`), '- **goal:** a\n- **now:** b\n')
  assert.equal(hear({ prompt: 'hola' }).includes('marked as blocked'), false)
  writeFileSync(data(`hilos/${id}.md`), '- **goal:** a\n- blocked: b\n')
  writeFileSync(data(`chats/${id}.json`), '{"session":')
  assert.match(hear({ prompt: 'hola' }), /marked as blocked/)
  assert.equal(JSON.parse(readFileSync(data(`chats/${id}.json`), 'utf8')).title, 'hola')
  writeFileSync(data(`chats/${id}.json`), 'null')
  hear({ prompt: 'hola' })
  assert.equal(JSON.parse(readFileSync(data(`chats/${id}.json`), 'utf8')).title, 'hola')
  await worker.deactivate()
})

test('si el plugin lleva días apagado calla, y si se desinstaló se borra solo', async () => {
  const worker = await mount()
  await worker.request('claude.connect')
  await worker.deactivate()
  const signal = JSON.parse(readFileSync(data('plugin.json'), 'utf8')) as { home: string; at: number }
  assert.ok(existsSync(signal.home))

  writeFileSync(data('plugin.json'), JSON.stringify({ ...signal, at: Date.now() - 4 * 86_400_000 }))
  assert.equal(hear({ prompt: 'hola' }), '')
  assert.equal(connected(), true)

  // Sin la carpeta de arriba (un disco que no está a mano) calla, pero no se borra.
  writeFileSync(data('plugin.json'), JSON.stringify({ home: join(folder, 'sin-disco', 'autor.hilo'), at: Date.now() }))
  assert.equal(hear({ prompt: 'hola' }), '')
  assert.equal(connected(), true)

  mkdirSync(join(folder, 'autor.hilo'))
  writeFileSync(data('plugin.json'), JSON.stringify({ home: join(folder, 'autor.hilo'), at: Date.now() }))
  assert.notEqual(hear({ prompt: 'hola' }), '')
  rmSync(join(folder, 'autor.hilo'), { recursive: true })

  // Un manifiesto que no es el nuestro: no se toca nada.
  const manifest = join(claudeFolder(), '.claude-plugin', 'plugin.json')
  const ours = readFileSync(manifest, 'utf8')
  writeFileSync(manifest, JSON.stringify({ ...JSON.parse(ours), name: 'otro' }))
  assert.equal(hear({ prompt: 'hola' }), '')
  assert.equal(existsSync(manifest), true)
  writeFileSync(manifest, ours)
  assert.equal(hear({ prompt: 'hola' }), '')
  assert.equal(existsSync(claudeFolder()), false)
})
