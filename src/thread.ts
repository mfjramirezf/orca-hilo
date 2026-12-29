// Del Markdown que escribe Claude (formato en `claude/hooks/hook.mjs`) a las partes que dibuja el panel.
// Las etiquetas son fijas para que el panel las lea en cualquier idioma; el contenido va en el del usuario.
/** `open`: una pregunta o un problema sin resolver; Claude lo marca con «[?]», a veces al final. */
export type Step = { text: string; open: boolean }

export type Thread = {
  goal: string | null
  now: string | null
  /** Lo que espera del usuario; null si no espera nada. */
  yours: string | null
  /** El trabajo está detenido hasta que el usuario responda. */
  blocked: boolean
  parked: string[]
  /** Del más antiguo al más reciente. */
  steps: Step[]
}

/** La etiqueta y la que usaban los hilos escritos antes de la versión 0.10. */
const LABELS = {
  goal: 'goal|Objetivo',
  now: 'now|Vamos en',
  yours: 'yours|Te toca',
  blocked: 'blocked|Te toca ya',
  parked: 'parked|Aparcado'
}

const plain = (text: string) => text.replace(/\*\*|`/g, '').trim()

function field(markdown: string, label: keyof typeof LABELS): string | null {
  const value = markdown.match(new RegExp(`^[-*] +\\*{0,2}(?:${LABELS[label]})\\*{0,2} ?[:：] ?\\*{0,2}[ \\t]*([^\\s*].*)$`, 'im'))?.[1]
  if (!value) return null
  const text = plain(value)
  return text === '' || /^(nada|nothing|none|-|—)\.?$/i.test(text) ? null : text
}

/** El objetivo que declara un hilo, para nombrar el chat. */
export function goalOf(markdown: string | null): string | null {
  return markdown === null ? null : field(markdown, 'goal')
}

/** Los pasos tal como están escritos, del más antiguo al más reciente. */
export function stepLines(markdown: string): string[] {
  return markdown.split(/\r?\n/).flatMap((line) => line.match(/^\d+[.)] +(.+)$/)?.[1] ?? [])
}

/** Arriba del primer título solo van las partes fijas: otra etiqueta es una que no se sabría mostrar. */
function hasUnknownLabel(lines: string[]): boolean {
  const known = new RegExp(`^(?:${Object.values(LABELS).join('|')})$`, 'i')
  const end = lines.findIndex((line) => /^(\*\*|#|\d+[.)] )/.test(line))
  return lines.slice(0, end < 0 ? undefined : end).some((line) => {
    const label = line.match(/^[-*] +\*\*([^*:：]+)(?:\*\*)? ?[:：]/)?.[1]
    return label !== undefined && !known.test(label.trim())
  })
}

/** null si el texto no tiene el formato del hilo: el panel lo muestra entonces tal cual. */
export function parseThread(markdown: string): Thread | null {
  const lines = markdown.split(/\r?\n/)
  const steps = stepLines(markdown).map((line) => ({
    text: plain(line.replace(/\s*\[\?\]/g, '')),
    open: line.includes('[?]')
  }))
  // Sin objetivo legible (por ejemplo, etiquetas traducidas) se perderían partes sin que nadie lo note.
  const goal = field(markdown, 'goal')
  if (goal === null || hasUnknownLabel(lines)) return null
  const parkedTitle = new RegExp(`^\\*\\*(?:${LABELS.parked})\\*\\*`, 'i')
  const parkedAt = lines.findIndex((line) => parkedTitle.test(line))
  const parked = parkedAt < 0 ? [] : lines.slice(parkedAt).flatMap((line) => line.match(/^- +(.+)$/)?.[1] ?? [])
  const urgent = field(markdown, 'blocked')
  return {
    goal,
    now: field(markdown, 'now'),
    yours: urgent ?? field(markdown, 'yours'),
    blocked: urgent !== null,
    parked: parked.map(plain),
    steps
  }
}
