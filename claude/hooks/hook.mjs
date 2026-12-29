// UserPromptSubmit y SessionStart: en los chats de Orca, le cuentan a Claude que el usuario sigue la
// conversación en el panel «Hilo» y dónde está el archivo que ese panel muestra.
// La copia que corre está en la carpeta de skills de Claude; la pone y la quita el plugin de Orca.
// La carpeta de datos tiene cuatro piezas, cada una con un solo autor: chats/<id>.json (este hook),
// hilos/<id>.md (Claude), y elegidos.json y plugin.json (el plugin).
// <id> es el identificador del chat en Orca: el de Claude cambia al reanudar o limpiar.
import {
  closeSync,
  existsSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  renameSync,
  rmdirSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

const MAX_STEPS = 20
const MAX_LINE = 110
/** Sin señales del plugin por este tiempo, está apagado: nadie mira el hilo y escribirlo gasta. */
const SILENT_AFTER_MS = 3 * 24 * 60 * 60 * 1000

/**
 * Lo que llega como un mensaje más sin que lo escriba el usuario: avisos de tareas, tareas programadas,
 * automatizaciones, reportes de otros agentes y el encargo con que Orca abre uno. Orca también antepone
 * notas «[Orca: …]» a mensajes que sí son del usuario, así que esas cuentan.
 */
const AUTOMATIC = new RegExp(
  [
    '^\\s*(<(task-notification|scheduled-task)\\b',
    '\\[Orca sent this automation run\\b',
    '─{2,} From: ',
    'You are working inside Orca, a multi-agent IDE\\. You are a dispatched worker\\.)'
  ].join('|')
)

const root = process.env.HILO_CHAT_DIR ?? join(homedir(), '.hilo-chat')

function readOrNull(path) {
  try {
    return readFileSync(path, 'utf8')
  } catch (error) {
    if (error.code === 'ENOENT') return null
    throw error
  }
}

/** Lo que identifica a esta pieza en su manifiesto. */
const NAME = 'orca-hilo'
const HOMEPAGE = 'https://github.com/mfjramirezf/orca-hilo'

/** Si el plugin se desinstaló, esta copia se borra sola: Orca no avisa al desinstalar. */
function removeItself() {
  // La ruta con que Claude lo llamó: `import.meta.url` ya viene con los enlaces resueltos.
  const folder = dirname(dirname(process.argv[1]))
  // Con un enlace de por medio, borrar aquí borraría en otra parte.
  if (['.', '.claude-plugin', 'hooks'].some((part) => lstatSync(join(folder, part)).isSymbolicLink())) return
  const found = JSON.parse(readFileSync(join(folder, '.claude-plugin', 'plugin.json'), 'utf8'))
  if (found.name !== NAME || found.homepage !== HOMEPAGE) return // no es la nuestra
  for (const file of ['.claude-plugin/plugin.json', 'hooks/hooks.json', 'hooks/hook.mjs']) {
    rmSync(join(folder, file), { force: true })
  }
  for (const empty of ['.claude-plugin', 'hooks', '.']) {
    try {
      rmdirSync(join(folder, empty))
    } catch {
      return // alguien guardó algo más ahí, o Windows tiene la carpeta en uso: queda sin efecto igual
    }
  }
}

/** El plugin anota dónde está instalado y cuándo corrió por última vez. */
function pluginIsOn() {
  const text = readOrNull(join(root, 'plugin.json'))
  if (text === null) return false
  const { home, at } = JSON.parse(text)
  if (!existsSync(home)) {
    if (existsSync(dirname(home))) removeItself() // si falta también la de arriba, el disco no está a mano
    return false
  }
  return Date.now() - at < SILENT_AFTER_MS
}

/**
 * La hora del primer mensaje según el registro de la conversación: cubre los chats que ya existían
 * cuando se conectó el plugin. Basta el comienzo del archivo, que puede pesar decenas de MB.
 */
function firstMessageTime(transcript) {
  let file
  try {
    file = openSync(transcript, 'r')
  } catch (error) {
    if (error.code === 'ENOENT') return null // chat recién abierto
    throw error
  }
  try {
    const head = Buffer.alloc(512 * 1024)
    const lines = head.toString('utf8', 0, readSync(file, head, 0, head.length, 0)).split('\n')
    const first = lines.find((line) => line.includes('"type":"user"') && line.includes('"timestamp":"'))
    return Date.parse(first?.match(/"timestamp":"([^"]+)"/)[1]) || null
  } finally {
    closeSync(file)
  }
}

/** Cuándo se abrió la conversación; si el registro no se puede leer, se intenta en el próximo mensaje. */
function openedAt(transcript, written) {
  try {
    return (transcript && firstMessageTime(transcript)) || (written ? Date.now() : undefined)
  } catch (error) {
    process.stderr.write(`hilo: could not read when the chat started: ${error.message}\n`)
    return undefined
  }
}

/**
 * Cuándo apareció cada paso del hilo, para que el panel diga hace cuánto fue sin que Claude escriba
 * horas. Corre en cada mensaje, así que un paso nuevo es de la última escritura del archivo. De un
 * hilo escrito entero de una vez solo se conoce la hora del último paso.
 */
function datedSteps(id, before) {
  const path = join(root, 'hilos', `${id}.md`)
  const thread = readOrNull(path)
  if (thread === null) return before
  const steps = thread.split(/\r?\n/).flatMap((line) => line.match(/^\d+[.)] +(.+)$/)?.[1] ?? [])
  if (steps.length === 0) return before // a medio reescribir: no se pierden las horas
  const written = Math.round(statSync(path).mtimeMs)
  const fresh = !steps.some((step) => Object.hasOwn(before, step))
  return Object.fromEntries(
    steps.map((step, index) => {
      if (Object.hasOwn(before, step)) return [step, before[step]]
      return [step, fresh && index < steps.length - 1 ? null : written]
    })
  )
}

function save(path, chat) {
  mkdirSync(join(root, 'chats'), { recursive: true })
  const temporary = `${path}.${process.pid}.tmp`
  writeFileSync(temporary, `${JSON.stringify(chat)}\n`)
  try {
    renameSync(temporary, path)
  } catch (error) {
    rmSync(temporary, { force: true })
    throw error
  }
}

/** Lo ya anotado del chat; un registro dañado se empieza de nuevo. */
function recordOf(path) {
  try {
    return JSON.parse(readOrNull(path) ?? '{}') ?? {}
  } catch (error) {
    if (error instanceof SyntaxError) return {}
    throw error
  }
}

/** Anota qué sesión de Claude corresponde a este chat, para que el plugin lo ubique en su espacio. */
function register(id, input) {
  const path = join(root, 'chats', `${id}.json`)
  const before = recordOf(path)
  const written = typeof input.prompt === 'string' && !AUTOMATIC.test(input.prompt)
  const opening = written ? input.prompt.replace(/\s+/g, ' ').trim().slice(0, 60) : ''
  const bot = /[\\/]\.orca[\\/]bots[\\/]/.test(input.cwd ?? '')
  const chat = {
    session: input.session_id,
    title: before.title || opening,
    // Solo cuenta lo que escribe el usuario: el panel lo compara con el hilo para saber si ya respondió.
    at: written ? Date.now() : (before.at ?? Date.now()),
    since: before.since ?? openedAt(input.transcript_path, written),
    auto: before.auto || (written && !bot),
    steps: datedSteps(id, before.steps ?? {})
  }
  try {
    save(path, chat)
  } catch (error) {
    // Windows puede tener el archivo ocupado un instante: el chat se anota en el próximo mensaje,
    // y este no se queda sin su hilo.
    process.stderr.write(`hilo: could not record the chat: ${error.message}\n`)
  }
  return chat
}

/** Lo que se pasó del tope, en palabras; vacío si el hilo está dentro. */
function excess(thread) {
  const lines = thread.split(/\r?\n/)
  const steps = lines.filter((line) => /^\d+[.)] /.test(line)).length
  const long = lines.filter((line) => line.length > MAX_LINE).length
  return [
    steps > MAX_STEPS ? `it has ${steps} steps and the limit is ${MAX_STEPS}` : '',
    long > 0 ? `it has ${long} lines over ${MAX_LINE} characters` : ''
  ]
    .filter(Boolean)
    .join(' and ')
}

/** Un hilo pasado de largo pierde el medio: el objetivo está al comienzo y lo último, al final. */
const shortened = (thread) => (thread.length > 6000 ? `${thread.slice(0, 2000)}\n…\n${thread.slice(-4000)}` : thread)

// Redactado como afirmación y no como orden: las órdenes inyectadas disparan las defensas
// anti-inyección de Claude y acaban mostrándose al usuario.
function instruction(path, thread, asked) {
  const over = thread === null ? '' : excess(thread)
  return [
    `The user follows the thread of this conversation in a panel that shows the file ${path}.`,
    thread === null
      ? asked
        ? 'The file does not exist yet: it is created in this reply, covering the conversation so far.'
        : 'The file does not exist yet: it is created in the reply where it becomes clear what the user wants to achieve, even if that is the first one; a one-off question settled in a single reply does not need it.'
      : 'It is updated only when something changes the course (a decision, something finished, something discarded, a finding), in a single write at the end of the work; other messages leave it alone.',
    'The labels are always these English words, because the panel reads them; everything after them is in the language of the conversation, in plain product language, without file or function names. Its content is exactly: bullets that get rewritten, "- **goal:** …", "- **now:** …" (where things stand) and, only if something is expected from the user, "- **yours:** …" (the label becomes "- **blocked:** …" only if the work is stopped until they answer, not for trying something, giving an opinion or deciding without hurry); the title "**thread**" with numbered steps "1. …", one line of about 12 words each, newest last (a question or problem still open carries the mark "[?]": "3. [?] …"; once settled, that same step is rewritten with the outcome and without the mark); and, if there are postponed topics, the title "**parked**" with up to 4 one-line bullets.',
    `The limit is ${MAX_STEPS} steps: past it, the oldest ones are merged into one. If the conversation changed topic, the thread starts over.`,
    // El panel da por respondida la espera con cualquier mensaje; reescribirla la vuelve a mostrar.
    thread !== null && /^[-*] +\*{0,2}(blocked|Te toca ya)\*{0,2} ?[:：]/im.test(thread)
      ? 'It is marked as blocked: this reply rewrites that line, removing it if the user has answered or writing it again if the work is still stopped.'
      : '',
    over ? `Right now ${over}: it is trimmed in this reply.` : '',
    'The reply does not mention the thread.'
  ]
    .filter(Boolean)
    .join(' ')
}

function main() {
  const id = process.env.ORCA_AGENT_SESSION_ID
  if (process.env.CLAUDE_CODE_ENTRYPOINT !== 'orca' || !id || !pluginIsOn()) return
  if (!/^[\w-]+$/.test(id)) throw new Error(`unknown chat id: ${id.slice(0, 60)}`)
  const input = JSON.parse(readFileSync(0, 'utf8'))
  const { auto } = register(id, input)
  const chosen = JSON.parse(readOrNull(join(root, 'elegidos.json')) ?? '{}')
  if (!(chosen[id] ?? auto)) return
  const path = join(root, 'hilos', `${id}.md`)
  const thread = readOrNull(path)
  // Al empezar, reanudar o compactar, Claude recupera el hilo; en cada mensaje basta con las reglas.
  const starting = input.hook_event_name === 'SessionStart'
  if (starting && thread === null) return
  if (thread === null) mkdirSync(join(root, 'hilos'), { recursive: true })
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: input.hook_event_name,
        additionalContext: starting
          ? `Thread of this conversation so far (file ${path}):\n\n${shortened(thread)}`
          : instruction(path, thread, chosen[id] === true)
      }
    })
  )
}

try {
  main()
} catch (error) {
  // Código 1 no bloquea: el mensaje del usuario sigue su curso y el error queda en el registro.
  process.stderr.write(`hilo: ${error.message}\n`)
  process.exitCode = 1
}
