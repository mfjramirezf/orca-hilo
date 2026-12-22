// Panel lateral: el hilo de la conversación del espacio que está a la vista. Sin paso de
// compilación: Orca quita los tipos y compila el JSX al cargar el panel.
import {
  atom,
  Button,
  Callout,
  EmptyState,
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

function Thread({ chat }: { chat: Chat }) {
  if (!chat.followed && chat.thread === null) {
    return (
      <Stack gap="sm">
        <Text muted size="sm">
          {`Sin hilo: ${chat.title}`}
        </Text>
        <Button icon="play" onPress={() => follow(chat, true)}>
          Seguir el hilo
        </Button>
      </Stack>
    )
  }
  return (
    <Stack gap="md">
      {chat.thread === null ? (
        <Text muted size="sm">
          El hilo aparece aquí con la respuesta a tu próximo mensaje.
        </Text>
      ) : (
        <Markdown content={chat.thread} />
      )}
      <Row>
        <Button
          size="xs"
          variant="ghost"
          icon={chat.followed ? 'pause' : 'play'}
          onPress={() => follow(chat, !chat.followed)}
        >
          {chat.followed ? 'Dejar de seguir' : 'En pausa. Seguir el hilo'}
        </Button>
      </Row>
    </Stack>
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
  return (
    <Stack gap="md">
      {error ? (
        <Callout tone="warning" title="No se pudo completar la acción">
          {error}
        </Callout>
      ) : null}
      {current ? (
        <Stack gap="md">
          {now.chats.length > 1 ? <Choices chats={now.chats} current={current} /> : null}
          <Thread chat={current} />
        </Stack>
      ) : (
        <EmptyState
          icon="flag"
          title="Sin conversación que seguir"
          description="Aparece aquí cuando envías un mensaje a Claude en un chat de este espacio."
        />
      )}
    </Stack>
  )
}
