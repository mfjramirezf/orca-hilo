// Panel lateral: el hilo de la conversación del espacio que está a la vista, en tres zonas: arriba,
// fijo, de qué se trata; al medio, con scroll, la línea de tiempo; al pie, fijo, la pausa. Sin paso
// de compilación: Orca quita los tipos y compila el JSX al cargar el panel.
import {
  atom,
  Box,
  Button,
  Callout,
  EmptyState,
  Image,
  List,
  ListItem,
  Markdown,
  plugin,
  read,
  RelativeTime,
  Row,
  Separator,
  set,
  Spinner,
  Stack,
  Text,
  type IconName,
  type PanelContext
} from 'orca'
import type { Chat, View } from './protocol'
import { parseThread, type Step, type Thread } from './thread'

/** Lo que Orca reserva a la derecha de un panel para su barra; se repite a la izquierda para centrar. */
const PANEL_GUTTER = 10

/** Lo último que respondió el worker; null hasta la primera respuesta. */
const view = atom<View | null>(null)
const failure = atom<string | null>(null)
/** El chat elegido a mano; si no está en el espacio a la vista, se muestra el más reciente. */
const chosen = atom<string | null>(null)

function show(next: View): void {
  set(view, next)
  set(failure, null)
}

const fail = (error: unknown) => set(failure, String(error))

export function setup(ctx: PanelContext): void {
  ctx.subscriptions.push(plugin.on('view.changed', show))
  plugin.request('view.get').then(show).catch(fail)
}

const follow = (chat: Chat, followed: boolean) =>
  plugin.request('chat.follow', { id: chat.id, followed }).then(show).catch(fail)

/** Con varios chats en el espacio, Orca no dice cuál está a la vista: se elige aquí. */
function Choices({ chats, current }: { chats: Chat[]; current: Chat }) {
  return (
    <Row gap="xs" wrap>
      {chats.map((chat) => (
        <Button
          key={chat.id}
          size="xs"
          variant={chat.id === current.id ? 'solid' : 'outline'}
          tooltip={chat.title}
          onPress={() => set(chosen, chat.id)}
        >
          {chat.title.length > 28 ? `${chat.title.slice(0, 27)}…` : chat.title}
        </Button>
      ))}
    </Row>
  )
}

type FactProps = {
  icon: IconName
  label: string
  lines: string[]
  urgent?: boolean
  bullets?: boolean
}

function Fact({ icon, label, lines, urgent, bullets }: FactProps) {
  return (
    <ListItem icon={icon}>
      <Stack gap="none">
        <Text size="xs" weight="medium" muted={!urgent} tone={urgent ? 'warning' : undefined}>
          {label}
        </Text>
        {lines.map((line, index) => (
          <Box key={index} direction="row" gap="xs">
            {bullets ? (
              <Text size="xs" muted>
                •
              </Text>
            ) : null}
            <Box grow minWidth={0}>
              <Text size="xs">{line}</Text>
            </Box>
          </Box>
        ))}
      </Stack>
    </ListItem>
  )
}

/** Lo que se lee al volver a la conversación. El amarillo es solo para un trabajo detenido sin respuesta. */
function Summary({ thread, answered }: { thread: Thread; answered: boolean }) {
  const urgent = thread.blocked && !answered
  return (
    <List>
      {thread.goal ? <Fact icon="flag" label="Objetivo" lines={[thread.goal]} /> : null}
      {thread.now ? <Fact icon="play" label="Vamos en" lines={[thread.now]} /> : null}
      {thread.yours ? (
        <Fact
          icon="bell"
          label={urgent ? 'Te toca ya' : 'Te toca'}
          lines={[thread.yours]}
          urgent={urgent}
        />
      ) : null}
      {thread.parked.length > 0 ? <Fact icon="package" label="Aparcado" lines={thread.parked} bullets /> : null}
    </List>
  )
}

/** Amarillo, lo que sigue abierto; verde, lo resuelto. Lo más reciente va arriba: un panel de Orca no puede abrir su scroll al final. */
function Timeline({ steps, times }: { steps: Step[]; times: Chat['stepTimes'] }) {
  return (
    <Box>
      {[...steps].reverse().map((step, index) => {
        const latest = index === 0
        const oldest = index === steps.length - 1
        const at = times[steps.length - 1 - index] ?? null
        return (
          <Box key={steps.length - index} direction="row" gap="sm" align="stretch">
            <Box width={10} shrink={false} align="center">
              <Box height={4} shrink={false} />
              {/* Una imagen, porque el fondo de un Box es solo un tinte del color. */}
              <Box width={8} height={8} shrink={false}>
                <Image src={step.open ? 'assets/punto-abierto.png' : 'assets/punto-resuelto.png'} alt="" size="full" />
              </Box>
              {oldest ? null : <Box width={1} grow border="neutral" />}
            </Box>
            <Box grow minWidth={0}>
              <Text size="xs" muted={!latest}>
                {step.text}
              </Text>
              {oldest ? null : <Box height={12} shrink={false} />}
            </Box>
            {at === null ? null : (
              <Box shrink={false}>
                <Text size="xs" muted>
                  <RelativeTime at={at} format="duration" muted />
                </Text>
              </Box>
            )}
          </Box>
        )
      })}
    </Box>
  )
}

/** El margen que Orca deja a cada lado del contenido de un panel. */
const PANEL_PADDING = 12

/**
 * La línea entre las zonas: sobresale del texto a ambos lados, como las de la barra lateral de Orca.
 * Un Box no admite márgenes negativos: cada extremo mide cero y su línea se asoma sobre el margen.
 */
function Divider() {
  const end = (
    <Box width={PANEL_PADDING} shrink={false}>
      <Separator />
    </Box>
  )
  return (
    <Box direction="row" shrink={false}>
      <Box direction="row" justify="end" width={0} shrink={false}>
        {end}
      </Box>
      <Box grow minWidth={0}>
        <Separator />
      </Box>
      <Box direction="row" width={0} shrink={false}>
        {end}
      </Box>
    </Box>
  )
}

function Written({ markdown, chat }: { markdown: string; chat: Chat }) {
  const thread = parseThread(markdown)
  if (thread === null) {
    return (
      <Box grow minHeight={0} scroll="y">
        <Markdown content={markdown} />
      </Box>
    )
  }
  return (
    <Box grow minHeight={0} gap="lg">
      <Box shrink={false}>
        <Summary thread={thread} answered={chat.answered} />
      </Box>
      <Divider />
      <Box grow minHeight={0} gap="md">
        <Text size="xs" weight="medium" muted>
          Hilo
        </Text>
        <Box grow minHeight={0} scroll="y">
          <Box direction="row" gap="sm">
            <Box grow minWidth={0}>
              <Timeline steps={thread.steps} times={chat.stepTimes} />
            </Box>
            {/* Separa los tiempos de la barra de desplazamiento. */}
            <Box width={2} shrink={false} />
          </Box>
        </Box>
      </Box>
    </Box>
  )
}

function Conversation({ chat }: { chat: Chat }) {
  if (!chat.followed && chat.thread === null) {
    return (
      <Stack gap="sm">
        <Text muted size="xs">
          {`Sin hilo: ${chat.title}`}
        </Text>
        <Button size="xs" icon="play" onPress={() => follow(chat, true)}>
          Seguir el hilo
        </Button>
      </Stack>
    )
  }
  return (
    <Box grow minHeight={0} gap="md">
      {chat.thread === null ? (
        <Box grow>
          <Text muted size="xs">
            El hilo aparece aquí con la respuesta a tu próximo mensaje.
          </Text>
        </Box>
      ) : (
        <Written markdown={chat.thread} chat={chat} />
      )}
      <Box shrink={false}>
        <Button
          size="xs"
          variant="outline"
          icon={chat.followed ? 'pause' : 'play'}
          tooltip={chat.followed ? 'Claude deja de actualizarlo; lo escrito se conserva' : 'Claude vuelve a actualizarlo'}
          onPress={() => follow(chat, !chat.followed)}
        >
          {chat.followed ? 'Pausar el hilo' : 'Reanudar el hilo'}
        </Button>
      </Box>
    </Box>
  )
}

export default function Panel() {
  const now = read(view)
  const error = read(failure)
  const picked = read(chosen)
  if (now === null) {
    if (error) return <EmptyState icon="warning" title="No se pudo leer el hilo" description={error} />
    return <Spinner label="Buscando el hilo" />
  }
  const current = now.chats.find(({ id }) => id === picked) ?? now.chats[0]
  if (!current) {
    return (
      <EmptyState
        icon="flag"
        title="Sin conversación que seguir"
        description="Aparece aquí cuando envías un mensaje a Claude en un chat de este espacio."
      />
    )
  }
  return (
    <Box direction="row" height="100%" align="stretch">
      <Box width={PANEL_GUTTER} shrink={false} />
      <Box grow minWidth={0} minHeight={0} gap="md">
        {error ? (
          <Callout tone="warning" title="No se pudo completar la acción">
            {error}
          </Callout>
        ) : null}
        {now.chats.length > 1 ? <Choices chats={now.chats} current={current} /> : null}
        <Conversation chat={current} />
      </Box>
    </Box>
  )
}
