import { assert, test } from 'orca/testing'
import type { Chat, View } from '../protocol'
import { ago } from './dom.ts'
import { choose } from './locale.ts'
import { LANGUAGES } from './messages.ts'
import { mountPanel } from './mount.ts'
import { start } from './panel.ts'

const WRITTEN = `- **Objetivo:** no perder el hilo
- **Vamos en:** el \`rediseño\`
- **Te toca:** nada

**Hilo**

1. Primer paso.
2. [?] Segundo paso.
3. Tercer paso.

**Aparcado**

- Medir el gasto
`
const chat: Chat = { id: 'a', title: 'Primer chat', followed: true, since: null, thread: WRITTEN, answered: false, stepTimes: [] }
const folder = { 'claude.folder': () => '~/x' }
const seeing = (...chats: Chat[]): View => ({ connected: true, space: 'E', chats })
const mounting = (...chats: Chat[]) => mountPanel(start, { ...folder, 'view.get': () => seeing(...chats) })

test('activa el hilo, deja elegir entre chats y avisa si algo falla', async () => {
  const fresh: Chat = { ...chat, followed: false, thread: null }
  const view = await mountPanel(start, {
    ...folder,
    'view.get': () => seeing(fresh),
    'chat.follow': ({ id, followed }: { id: string; followed: boolean }) => {
      if (id === 'roto') throw new Error('sin permiso')
      return seeing({ ...fresh, followed })
    }
  })
  assert.ok(view.text().includes('Esta conversación no tiene hilo'))
  assert.deepEqual(view.all('.paused'), [])
  await view.press('button', 'Seguir el hilo')
  assert.ok(view.text().includes('Aparece aquí en cuanto la conversación tenga un rumbo.'))

  const two: Chat = { ...chat, id: 'roto', title: 'Segundo chat', thread: '- **Objetivo:** dos' }
  view.post('view.changed', seeing(chat, two))
  assert.ok(view.text().includes('no perder el hilo'))
  await view.press('button', 'Segundo chat')
  assert.deepEqual(view.texts('[aria-pressed=true]'), ['Segundo chat'])
  await view.press('button', 'Pausar el hilo')
  assert.ok(view.texts('.notice')[0]?.includes('sin permiso'))

  view.post('view.changed', seeing({ ...chat, followed: false }))
  assert.deepEqual(view.texts('.paused'), ['Reanudar el hilo'])

  view.post('view.changed', seeing())
  assert.ok(view.text().includes('Sin conversación que seguir'))
  assert.deepEqual(view.all('.notice'), [])
  view.unmount()
})

test('al pasar a un espacio sin leer vuelve la silueta de carga', async () => {
  const view = await mountPanel(start, { ...folder, 'view.get': () => seeing(chat) }, '<main class="skeleton">silueta</main>')
  assert.deepEqual(view.all('.skeleton'), [])
  view.post('view.loading', null)
  assert.equal(view.text(), 'silueta')
  view.post('view.changed', seeing(chat))
  assert.deepEqual(view.all('.skeleton'), [])
  assert.ok(view.text().includes('no perder el hilo'))
  view.unmount()
})

test('lo último va arriba; el último paso y lo abierto se destacan', async () => {
  const at = Date.now() - 3 * 3_600_000
  const view = await mounting({ ...chat, stepTimes: [null, at, at] })
  assert.deepEqual(view.texts('.label'), ['Objetivo', 'Vamos en', 'Aparcado'])
  assert.deepEqual(view.texts('.step'), ['Tercer paso.3h', 'Segundo paso.3h', 'Primer paso.'])
  const marks = (node: Element) => ['latest', 'open'].filter((name) => node.classList.contains(name)).join()
  assert.deepEqual(view.all('.step').map(marks), ['latest', 'open', ''])
  assert.deepEqual(view.all('.dot').map((node) => node.getAttribute('aria-label')), ['Resuelto', 'Abierto', 'Resuelto'])
  view.unmount()
})

test('la línea termina en el inicio de la conversación, punteada si el primer paso con fecha quedó lejos', async () => {
  const day = 86_400_000
  const since = Date.now() - 14 * day
  const view = await mounting({ ...chat, since, stepTimes: [null, since + 8 * day, since + 9 * day] })
  assert.deepEqual(view.texts('header'), ['Hilo'])
  assert.deepEqual(view.texts('.step').slice(-2), ['Primer paso.', 'Inicio de la conversación14d'])
  assert.deepEqual(view.all('.gap').map((node) => node.className), ['gap', 'gap'])
  assert.equal(view.all('.origin .long')[0].title, 'Aquí se muestran solo los pasos principales')

  // Cerca, sin fechas o sin pasos no hay salto que mostrar.
  for (const stepTimes of [[since + day, null, null], [null, null, null]]) {
    view.post('view.changed', seeing({ ...chat, since, stepTimes }))
    assert.equal(view.all('.steps > .gap').length, 3)
    assert.deepEqual(view.all('.long'), [])
  }
  view.post('view.changed', seeing({ ...chat, since, thread: '- **Objetivo:** uno' }))
  assert.deepEqual(view.texts('.steps li'), ['Inicio de la conversación14d'])
  view.post('view.changed', seeing(chat))
  assert.deepEqual(view.all('.origin'), [])
  view.unmount()
})

test('al pie queda pegado el primer paso que no cabe, y cambia al bajar', async () => {
  const view = await mounting(chat)
  const list = view.all('.steps')[0]
  /** El borde de arriba y el de abajo de cada paso; el simulador no calcula medidas. */
  const scrolled = (...boxes: [number, number][]) => {
    view.all('.steps > .step').forEach((row, index) => {
      const [top, bottom] = boxes[index]
      row.getBoundingClientRect = () => ({ top, bottom }) as DOMRect
    })
    list.dispatchEvent(new window.Event('scroll'))
    return ['pinned', 'covering', 'waiting'].map((name) => view.texts(`.steps > .${name}`))
  }
  assert.deepEqual(scrolled([0, 15], [20, 50], [35, 50]), [['Segundo paso.'], [], ['Primer paso.']])
  assert.deepEqual(scrolled([-20, -5], [10, 40], [35, 50]), [['Primer paso.'], ['Primer paso.'], []])
  assert.deepEqual(scrolled([-40, -25], [-10, 20], [35, 50]), [['Primer paso.'], [], []])
  view.unmount()
})

test('"Te toca" va en amarillo solo si el trabajo está detenido y sin responder', async () => {
  const asking = (label: string, answered = false): Chat => ({
    ...chat,
    answered,
    thread: WRITTEN.replace('**Te toca:** nada', `**${label}:** elegir el color`)
  })
  const view = await mounting(asking('Te toca ya'))
  assert.deepEqual(view.texts('.urgent .label'), ['Te toca ya'])
  for (const calm of [asking('Te toca ya', true), asking('Te toca')]) {
    view.post('view.changed', seeing(calm))
    assert.ok(view.text().includes('Te tocaelegir el color'))
    assert.deepEqual(view.all('.urgent'), [])
  }
  view.unmount()
})

test('el texto de Claude nunca se interpreta como HTML, y sin formato se muestra tal cual', async () => {
  const view = await mounting({ ...chat, thread: '- **Objetivo:** <img src=x>\n\n1. <b>uno</b>' })
  assert.deepEqual(view.all('img, b'), [])
  assert.deepEqual(view.texts('.step'), ['<b>uno</b>'])
  view.post('view.changed', seeing({ ...chat, thread: 'Un texto suelto' }))
  assert.deepEqual(view.texts('.raw'), ['Un texto suelto'])
  view.unmount()
})

test('al redibujarse conserva el scroll y el foco', async () => {
  const view = await mounting(chat)
  view.all('.steps')[0].scrollTop = 40
  view.all('.follow')[0].focus()
  view.post('view.changed', seeing({ ...chat, answered: true }))
  assert.equal(view.all('.steps')[0].scrollTop, 40)
  assert.equal(document.activeElement, view.all('.follow')[0])
  view.unmount()
})

test('si el hilo no se puede leer, el panel lo dice', async () => {
  const view = await mountPanel(start, {
    ...folder,
    'view.get': () => {
      throw new Error('no disponible')
    }
  })
  assert.ok(view.text().includes('No se pudo leer el hilo'))
  view.unmount()
})

test('el tiempo se abrevia como en la barra lateral de Orca', () => {
  const since = (ms: number) => ago(0, ms)
  assert.deepEqual([-5, 59_999, 60_000, 3_600_000, 86_400_000 * 24].map(since), ['0s', '59s', '1m', '1h', '24d'])
})

test('sin conectar explica qué se agrega y dónde, y solo lo pone con un clic', async () => {
  let failure: string | null = 'node-missing'
  const view = await mountPanel(start, {
    ...folder,
    'view.get': () => ({ ...seeing(chat), connected: false }),
    'claude.connect': () => ({ view: { ...seeing(chat), connected: failure === null }, failure })
  })
  assert.ok(view.text().includes('~/x'))
  assert.deepEqual(view.all('.steps'), [])
  await view.press('button', 'Conectar con Claude')
  assert.ok(view.texts('.refusal')[0]?.includes('Node.js'))
  failure = null
  await view.press('button', 'Conectar con Claude')
  assert.equal(view.all('.steps').length, 1)
  view.unmount()
})

test('el panel habla el idioma de Orca, e inglés si no lo tiene', async () => {
  const languages = ['es-CL', 'zh-CN', 'zh-TW', 'zh-Hant', 'pt-BR', 'it', 'constructor'].map((tag) => choose(tag, LANGUAGES))
  assert.deepEqual(languages, ['es', 'zh', 'zh-Hant', 'zh-Hant', 'pt', 'en', 'en'])
  const view = await mountPanel(start, { ...folder, 'view.get': () => seeing(chat) }, '', 'de')
  assert.deepEqual(view.texts('.label'), ['Ziel', 'Aktueller Stand', 'Zurückgestellt'])
  view.unmount()
  // Un dato que falte en un idioma no daría error: se vería el hueco.
  const holes = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort().join()
  for (const [language, messages] of Object.entries(LANGUAGES)) {
    for (const [key, text] of Object.entries(messages)) {
      assert.equal(holes(text), holes(LANGUAGES.en[key as keyof typeof messages]), `${language}.${key}`)
    }
  }
})
