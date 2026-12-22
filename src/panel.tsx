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
  Markdown,
  plugin,
  read,
  Row,
  set,
  Spinner,
  Stack,
  Text,
  type PanelContext
} from 'orca'
import type { Chat, View } from './protocol'
import { parseThread, type Thread } from './thread'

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

/** Los íconos son archivos propios porque los de Orca no admiten color fuera de un botón. */
type FactProps = {
  icon: 'objetivo' | 'vamos-en' | 'te-toca' | 'te-toca-ya' | 'aparcado'
  label: string
  lines: string[]
  urgent?: boolean
  bullets?: boolean
}

function Fact({ icon, label, lines, urgent, bullets }: FactProps) {
  return (
    <Box direction="row" gap="sm" align="start">
      <Box width={16} shrink={false}>
        <Image src={`assets/${icon}.png`} alt="" size="xs" />
      </Box>
      <Box grow minWidth={0}>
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
      </Box>
    </Box>
  )
}

/** Lo que se lee al volver a la conversación. El amarillo es solo para un trabajo detenido sin respuesta. */
function Summary({ thread, answered }: { thread: Thread; answered: boolean }) {
  const urgent = thread.blocked && !answered
  return (
    <Box gap="sm">
      {thread.goal ? <Fact icon="objetivo" label="Objetivo" lines={[thread.goal]} /> : null}
      {thread.now ? <Fact icon="vamos-en" label="Vamos en" lines={[thread.now]} /> : null}
      {thread.yours ? (
        <Fact
          icon={urgent ? 'te-toca-ya' : 'te-toca'}
          label={urgent ? 'Te toca ya' : 'Te toca'}
          lines={[thread.yours]}
          urgent={urgent}
        />
      ) : null}
      {thread.parked.length > 0 ? <Fact icon="aparcado" label="Aparcado" lines={thread.parked} bullets /> : null}
    </Box>
  )
}

/** Lo más reciente va arriba: un panel de Orca no puede abrir su scroll al final. */
function Timeline({ steps }: { steps: string[] }) {
  return (
    <Box>
      {[...steps].reverse().map((step, index) => {
        const latest = index === 0
        const oldest = index === steps.length - 1
        return (
          <Box key={steps.length - index} direction="row" gap="sm" align="stretch">
            <Box width={10} shrink={false} align="center">
              <Box height={4} shrink={false} />
              <Box
                width={8}
                height={8}
                shrink={false}
                radius="full"
                background={latest ? 'accent' : 'none'}
                border="accent"
              />
              {oldest ? null : <Box width={1} grow border="neutral" />}
            </Box>
            <Box grow minWidth={0}>
              <Text size="xs" muted={!latest}>
                {step}
              </Text>
              {oldest ? null : <Box height={12} shrink={false} />}
            </Box>
          </Box>
        )
      })}
    </Box>
  )
}

function Written({ markdown, answered }: { markdown: string; answered: boolean }) {
  const thread = parseThread(markdown)
  if (thread === null) {
    return (
      <Box grow minHeight={0} scroll="y">
        <Markdown content={markdown} />
      </Box>
    )
  }
  return (
    <Box grow minHeight={0} gap="md">
      <Box shrink={false}>
        <Summary thread={thread} answered={answered} />
      </Box>
      <Box grow minHeight={0} gap="sm">
        <Text size="xs" weight="semibold">
          Hilo
        </Text>
        <Box grow minHeight={0} scroll="y">
          <Timeline steps={thread.steps} />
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
        <Written markdown={chat.thread} answered={chat.answered} />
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
    <Box height="100%" gap="md">
      {error ? (
        <Callout tone="warning" title="No se pudo completar la acción">
          {error}
        </Callout>
      ) : null}
      {now.chats.length > 1 ? <Choices chats={now.chats} current={current} /> : null}
      <Conversation chat={current} />
    </Box>
  )
}
