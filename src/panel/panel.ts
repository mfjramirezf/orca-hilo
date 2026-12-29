// Panel lateral: el hilo de la conversación del espacio que está a la vista, en tres zonas: arriba,
// fijo, de qué se trata; al medio, con scroll, la línea de tiempo; al pie, fijo, la pausa. Es una
// página y no componentes de Orca porque estos no bajan de 12 px ni llegan a los bordes. Sin paso de
// compilación: Orca quita los tipos al cargarlo.
import type { PluginBridgeApi } from 'orca/host'
import type { Chat, View } from '../protocol'
import { parseThread, type Step, type Thread } from '../thread.ts'
import { button, el, empty, icon, redraw, refreshTimes, timeSince, type IconName } from './dom.ts'

export type Bridge = Pick<PluginBridgeApi, 'request' | 'on'>

function fact(name: IconName, label: string, content: Node | string, urgent = false): HTMLElement {
  return el('div', urgent ? 'fact urgent' : 'fact', icon(name), el('div', '', el('div', 'label', label), content))
}

/** Lo que se lee al volver a la conversación. El amarillo es solo para un trabajo detenido sin respuesta. */
function summary(thread: Thread, answered: boolean): HTMLElement {
  const urgent = thread.blocked && !answered
  return el(
    'section',
    'summary',
    thread.goal ? fact('flag', 'Objetivo', thread.goal) : null,
    thread.now ? fact('play', 'Vamos en', thread.now) : null,
    thread.yours ? fact('bell', urgent ? 'Te toca ya' : 'Te toca', thread.yours, urgent) : null,
    thread.parked.length > 0
      ? fact('package', 'Aparcado', el('ul', 'parked', ...thread.parked.map((topic) => el('li', '', topic))))
      : null
  )
}

/** La separación entre dos pasos es un elemento porque se encoge cuando no caben todos. */
function gap(): HTMLElement {
  const node = el('li', 'gap')
  node.setAttribute('aria-hidden', 'true')
  return node
}

/** Amarillo, lo que sigue abierto; verde, lo resuelto. Lo más reciente va arriba. */
function timeline(steps: Step[], times: Chat['stepTimes']): HTMLElement {
  const rows = steps.map((step, index) => {
    const at = times[index] ?? null
    const latest = index === steps.length - 1
    const dot = el('span', 'dot')
    dot.setAttribute('role', 'img')
    dot.setAttribute('aria-label', step.open ? 'Abierto' : 'Resuelto')
    return el(
      'li',
      `step${latest ? ' latest' : ''}${step.open ? ' open' : ''}`,
      dot,
      el('span', '', step.text),
      at === null ? null : timeSince(at)
    )
  })
  const list = el('ol', 'steps scroll', ...rows.reverse().flatMap((row, index) => (index === 0 ? [row] : [gap(), row])))
  list.setAttribute('reversed', '')
  list.setAttribute('aria-label', 'Pasos, del más reciente al más antiguo')
  list.tabIndex = 0
  list.dataset.key = 'steps'
  return list
}

/** El título y hace cuánto se abrió la conversación. */
function heading(since: number | null): HTMLElement {
  if (since === null) return el('header', '', el('h2', '', 'Hilo'))
  const age = timeSince(since)
  age.title = `Primer mensaje: ${age.title}`
  return el('header', '', el('h2', '', 'Hilo'), el('span', 'age', 'abierto hace ', age))
}

function written(markdown: string, chat: Chat): Node[] {
  const thread = parseThread(markdown)
  // Si Claude no respetó el formato, se muestra lo que escribió.
  if (thread === null) return [el('div', 'raw scroll', markdown)]
  return [summary(thread, chat.answered), heading(chat.since), timeline(thread.steps, chat.stepTimes)]
}

/** Una conversación que aún no tiene nada escrito: la silueta de lo que habrá, y el botón a mano. */
function blank(followed: boolean, toggle: HTMLElement): HTMLElement {
  const sketch = el('div', 'sketch', ...[0, 1, 2].map(() => el('span', '', el('i', 'dot'))))
  sketch.setAttribute('aria-hidden', 'true')
  return el(
    'section',
    'blank',
    sketch,
    el('strong', '', followed ? 'El hilo está por empezar' : 'Esta conversación no tiene hilo'),
    el(
      'p',
      '',
      followed
        ? 'Aparece aquí en cuanto la conversación tenga un rumbo.'
        : 'Síguela para ver aquí en qué va, qué te toca y el camino recorrido.'
    ),
    toggle
  )
}

export function start(bridge: Bridge): () => void {
  /** La silueta de index.html, que vuelve cada vez que se pasa a un espacio sin leer. */
  const skeleton = document.querySelector<HTMLElement>('.skeleton')
  let view: View | null = null
  let failure: string | null = null
  /** El chat elegido a mano; si no está en el espacio a la vista, se muestra el más reciente. */
  let chosen: string | null = null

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
        }, chat.title)
        choice.title = chat.title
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
      chat.followed ? 'Pausar el hilo' : started ? 'Reanudar el hilo' : 'Seguir el hilo'
    )
    if (started) {
      toggle.title = chat.followed
        ? 'Claude deja de actualizarlo; lo escrito se conserva'
        : 'Claude vuelve a actualizarlo'
    }
    if (chat.thread === null) return [blank(chat.followed, toggle)]
    return [...written(chat.thread, chat), el('footer', '', toggle)]
  }

  function draw(): void {
    if (view === null) {
      // Mientras no llega la primera respuesta queda la silueta de index.html.
      if (failure) redraw(empty('warning', 'No se pudo leer el hilo', failure))
      return
    }
    const { chats } = view
    const current = chats.find(({ id }) => id === chosen) ?? chats[0]
    if (!current) {
      redraw(
        empty(
          'flag',
          'Sin conversación que seguir',
          'Aparece aquí cuando envías un mensaje a Claude en un chat de este espacio.'
        )
      )
      return
    }
    const notice = failure ? el('p', 'notice', `No se pudo completar la acción: ${failure}`) : null
    notice?.setAttribute('role', 'alert')
    redraw(notice, chats.length > 1 ? choices(chats, current) : null, ...conversation(current))
  }

  const subscriptions = [
    bridge.on('view.changed', show),
    bridge.on('view.loading', () => {
      view = null
      failure = null
      redraw(skeleton)
    })
  ]
  bridge.request('view.get').then(show).catch(fail)
  const clock = setInterval(refreshTimes, 1_000)
  return () => {
    clearInterval(clock)
    for (const subscription of subscriptions) subscription.dispose()
  }
}
