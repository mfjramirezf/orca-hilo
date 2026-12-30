// Panel lateral: el hilo de la conversación del espacio que está a la vista, en tres zonas: arriba,
// fijo, de qué se trata; al medio, con scroll, la línea de tiempo; al pie, fijo, la pausa. Es una
// página y no componentes de Orca porque estos no bajan de 12 px ni llegan a los bordes. Sin paso de
// compilación: Orca quita los tipos al cargarlo.
import type { PluginBridgeApi } from 'orca/host'
import type { Chat, View } from '../protocol'
import { parseThread, type Step, type Thread } from '../thread.ts'
import { button, el, empty, icon, redraw, refreshTimes, speak, timeSince, type IconName } from './dom.ts'
import { fill } from './locale.ts'
import { messagesFor } from './messages.ts'

export type Bridge = Pick<PluginBridgeApi, 'request' | 'on'>

/** Los textos en el idioma de Orca; los elige `start`. */
let say = messagesFor('en')

function fact(name: IconName, label: string, content: Node | string, urgent = false): HTMLElement {
  return el('div', urgent ? 'fact urgent' : 'fact', icon(name), el('div', '', el('div', 'label', label), content))
}

/** Lo que se lee al volver a la conversación. El amarillo es solo para un trabajo detenido sin respuesta. */
function summary(thread: Thread, answered: boolean): HTMLElement {
  const urgent = thread.blocked && !answered
  return el(
    'section',
    'summary',
    thread.goal ? fact('flag', say.goal, thread.goal) : null,
    thread.now ? fact('play', say.now, thread.now) : null,
    thread.yours ? fact('bell', urgent ? say.blocked : say.yours, thread.yours, urgent) : null,
    thread.parked.length > 0
      ? fact('package', say.parked, el('ul', 'parked', ...thread.parked.map((topic) => el('li', '', topic))))
      : null
  )
}

/** La separación entre dos pasos es un elemento porque se encoge cuando no caben todos. */
function gap(tag = 'li'): HTMLElement {
  const node = el(tag, 'gap')
  node.setAttribute('aria-hidden', 'true')
  return node
}

/** Un salto mayor que este entre el inicio y el primer paso con fecha se dibuja punteado. */
const LONG_GAP = 86_400_000

/**
 * Donde partió la conversación; queda a la vista aunque la línea tenga scroll. Los pasos antiguos se
 * juntan, así que puede quedar lejos del primero que se ve.
 */
function origin(since: number, times: Chat['stepTimes']): HTMLElement[] {
  const age = timeSince(since)
  age.title = fill(say.firstMessage, { date: age.title })
  const first = times.find((at) => at !== null) ?? since
  const row = el('div', 'step', el('span', 'dot'), el('span', '', say.start), age)
  if (first - since <= LONG_GAP) return times.length > 0 ? [gap(), el('li', 'origin', gap('div'), row)] : [el('li', 'origin', row)]
  const dots = el('div', 'long')
  dots.title = say.mainSteps
  return [el('li', 'origin', dots, row)]
}

/** Amarillo, lo que sigue abierto; verde, lo resuelto. Lo más reciente va arriba y el inicio, al final. */
function timeline(steps: Step[], { stepTimes: times, since }: Chat): HTMLElement {
  const rows = steps.map((step, index) => {
    const at = times[index] ?? null
    const latest = index === steps.length - 1
    const dot = el('span', 'dot')
    dot.setAttribute('role', 'img')
    dot.setAttribute('aria-label', step.open ? say.open : say.resolved)
    return el(
      'li',
      `step${latest ? ' latest' : ''}${step.open ? ' open' : ''}`,
      dot,
      el('span', '', step.text),
      at === null ? null : timeSince(at)
    )
  })
  const path = rows.reverse().flatMap((row, index) => (index === 0 ? [row] : [gap(), row]))
  if (since !== null) path.push(...origin(since, steps.length > 0 ? times : []))
  const list = el('ol', 'steps scroll', ...path)
  list.setAttribute('reversed', '')
  list.setAttribute('aria-label', say.steps)
  list.tabIndex = 0
  list.dataset.key = 'steps'
  list.addEventListener('scroll', pin, { passive: true })
  return list
}

/** Elige el paso que queda pegado al pie: el primero que no cabe. Los siguientes esperan su turno ocultos. */
function pin(): void {
  const rows = [...document.querySelectorAll<HTMLElement>('.steps > .step')]
  const boxes = rows.map((row) => row.getBoundingClientRect())
  // El último siempre está al pie: pegado o, con el scroll al final, en su propio lugar.
  const foot = (boxes.at(-1)?.bottom ?? 0) - 0.5
  const pinned = boxes.findIndex(({ bottom }) => bottom >= foot)
  rows.forEach((row, index) => {
    row.classList.toggle('waiting', index > pinned)
    row.classList.toggle('pinned', index === pinned)
    row.classList.toggle('covering', index === pinned && index > 0 && boxes[index - 1].bottom > boxes[index].top)
  })
}

function written(markdown: string, chat: Chat): Node[] {
  const thread = parseThread(markdown)
  // Si Claude no respetó el formato, se muestra lo que escribió.
  if (thread === null) return [el('div', 'raw scroll', markdown)]
  return [summary(thread, chat.answered), el('header', '', el('h2', '', say.thread)), timeline(thread.steps, chat)]
}

/** La línea de tiempo en silueta. */
function sketch(): HTMLElement {
  const lines = el('div', 'sketch', ...[0, 1, 2].map(() => el('span', '', el('i', 'dot'))))
  lines.setAttribute('aria-hidden', 'true')
  return lines
}

/** Una conversación que aún no tiene nada escrito: la silueta de lo que habrá, y el botón a mano. */
function blank(followed: boolean, toggle: HTMLElement): HTMLElement {
  return el(
    'section',
    'blank',
    sketch(),
    el('strong', '', followed ? say.startingTitle : say.unfollowedTitle),
    el('p', '', followed ? say.startingText : say.unfollowedText),
    toggle
  )
}

export function start(bridge: Bridge, locale: string): () => void {
  say = messagesFor(locale)
  speak(locale)
  /** La silueta de index.html, que vuelve cada vez que se pasa a un espacio sin leer. */
  const skeleton = document.querySelector<HTMLElement>('.skeleton')
  skeleton?.setAttribute('aria-label', say.loading)
  let view: View | null = null
  let failure: string | null = null
  /** El chat elegido a mano; si no está en el espacio a la vista, se muestra el más reciente. */
  let chosen: string | null = null
  /** Dónde quedaría la pieza de Claude, y por qué no se pudo poner. */
  let folder = ''
  let refusal: string | null = null

  const show = (next: View) => {
    view = next
    failure = null
    draw()
  }
  const fail = (error: unknown) => {
    failure = error instanceof Error ? error.message : String(error)
    draw()
  }
  const follow = (chat: Chat, followed: boolean) => {
    bridge.request('chat.follow', { id: chat.id, followed }).then(show).catch(fail)
  }

  /** Con varios chats en el espacio, Orca no dice cuál está a la vista: se elige aquí. */
  const choices = (chats: Chat[], current: Chat) =>
    el(
      'nav',
      'chats',
      ...chats.map((chat) => {
        const choice = button(`chat:${chat.id}`, '', () => {
          chosen = chat.id
          draw()
        }, chat.title ?? say.untitled)
        choice.title = chat.title ?? say.untitled
        choice.setAttribute('aria-pressed', String(chat.id === current.id))
        return choice
      })
    )

  const conversation = (chat: Chat): Node[] => {
    const started = chat.followed || chat.thread !== null
    const toggle = button(
      'follow',
      started && !chat.followed ? 'follow paused' : 'follow',
      () => follow(chat, !chat.followed),
      icon(chat.followed ? 'pause' : 'play'),
      chat.followed ? say.pause : started ? say.resume : say.follow
    )
    if (started) {
      toggle.title = chat.followed ? say.pauseHint : say.resumeHint
    }
    if (chat.thread === null) return [blank(chat.followed, toggle)]
    return [...written(chat.thread, chat), el('footer', '', toggle)]
  }

  /** Antes de la primera vez: qué se agrega a Claude y dónde. Nada se pone sin este clic. */
  const connecting = (): HTMLElement => {
    const connect = button('connect', 'follow', () => {
      bridge
        .request('claude.connect')
        .then((answer) => {
          refusal =
            answer.failure === null
              ? null
              : answer.failure === 'node-missing'
                ? say.nodeMissing
                : fill(say.folderTaken, { path: folder })
          show(answer.view)
        })
        .catch(fail)
    }, icon('play'), say.connect)
    const warning = refusal ? el('p', 'refusal', refusal) : null
    warning?.setAttribute('role', 'alert')
    return el(
      'section',
      'blank',
      sketch(),
      el('strong', '', say.connectTitle),
      el('p', '', fill(say.connectText, { path: folder })),
      warning,
      connect
    )
  }

  function draw(): void {
    if (view === null) {
      // Mientras no llega la primera respuesta queda la silueta de index.html.
      if (failure) redraw(empty('warning', say.readFailed, failure))
      return
    }
    const { chats } = view
    const notice = failure ? el('p', 'notice', fill(say.actionFailed, { error: failure })) : null
    notice?.setAttribute('role', 'alert')
    if (!view.connected) {
      redraw(notice, connecting())
      return
    }
    const current = chats.find(({ id }) => id === chosen) ?? chats[0]
    if (!current) {
      redraw(empty('flag', say.nothingTitle, say.nothingText))
      return
    }
    redraw(notice, chats.length > 1 ? choices(chats, current) : null, ...conversation(current))
    pin()
  }

  const subscriptions = [
    bridge.on('view.changed', show),
    bridge.on('view.loading', () => {
      view = null
      failure = null
      redraw(skeleton)
    })
  ]
  Promise.all([bridge.request('view.get'), bridge.request('claude.folder')])
    .then(([first, path]) => {
      folder = path
      show(first)
    })
    .catch(fail)
  const clock = setInterval(refreshTimes, 1_000)
  window.addEventListener('resize', pin)
  document.fonts?.ready.then(pin) // con la letra definitiva cambia el alto de los pasos
  return () => {
    window.removeEventListener('resize', pin)
    clearInterval(clock)
    for (const subscription of subscriptions) subscription.dispose()
  }
}
