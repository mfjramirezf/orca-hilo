// Del Markdown que escribe Claude (formato en `~/.claude/hooks/hilo-chat.mjs`) a las partes que
// dibuja el panel.
/** `open`: una pregunta o un problema sin resolver; Claude lo marca con «[?]», a veces al final. */
export type Step = { text: string; open: boolean }

export type Thread = {
  goal: string | null
  now: string | null
  /** Lo que espera del usuario; null si no espera nada. */
  yours: string | null
  /** El trabajo está detenido hasta que el usuario responda («Te toca ya»). */
  blocked: boolean
  parked: string[]
  /** Del más antiguo al más reciente. */
  steps: Step[]
}

const plain = (text: string) => text.replace(/\*\*|`/g, '').trim()

function field(markdown: string, label: string): string | null {
  const value = markdown.match(new RegExp(`^- \\*\\*${label}:\\*\\*[ \\t]*(\\S.*)$`, 'm'))?.[1]
  return value ? plain(value) : null
}

/** Los pasos tal como están escritos, del más antiguo al más reciente. */
export function stepLines(markdown: string): string[] {
  return markdown.split(/\r?\n/).flatMap((line) => line.match(/^\d+\. +(.+)$/)?.[1] ?? [])
}

/** null si el texto no tiene el formato del hilo: el panel lo muestra entonces tal cual. */
export function parseThread(markdown: string): Thread | null {
  const lines = markdown.split(/\r?\n/)
  const steps = stepLines(markdown).map((line) => ({
    text: plain(line.replace(/\s*\[\?\]/g, '')),
    open: line.includes('[?]')
  }))
  const goal = field(markdown, 'Objetivo')
  if (goal === null && steps.length === 0) return null
  const parkedAt = lines.findIndex((line) => /^\*\*Aparcado\*\*/.test(line))
  const parked = parkedAt < 0 ? [] : lines.slice(parkedAt).flatMap((line) => line.match(/^- +(.+)$/)?.[1] ?? [])
  const urgent = field(markdown, 'Te toca ya')
  const asked = urgent ?? field(markdown, 'Te toca')
  const yours = asked && /^nada\.?$/i.test(asked) ? null : asked
  return {
    goal,
    now: field(markdown, 'Vamos en'),
    yours,
    blocked: urgent !== null && yours !== null,
    parked: parked.map(plain),
    steps
  }
}
