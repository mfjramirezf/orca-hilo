# Hilo del chat

Un panel de Orca que muestra, en pocas líneas, el hilo de la conversación con Claude: objetivo, en
qué va, qué le toca al usuario, el camino recorrido y lo aparcado.

- Se activa solo desde el primer mensaje que escribe el usuario. Claude crea el hilo cuando ya se sabe
  qué se quiere lograr (una pregunta suelta no lo necesita) y después solo lo toca cuando algo cambia
  el rumbo. Los bots, las automatizaciones y los chats que abren otros agentes no se siguen solos.
- Junto al título «Hilo» dice hace cuánto se envió el primer mensaje de la conversación.
- El panel muestra el chat del espacio de trabajo que está a la vista. Orca no le dice a un plugin
  qué pestaña se está mirando: con varios chats en el espacio aparece el del mensaje más reciente y
  un botón por cada uno para elegir otro.
- Arriba queda fijo de qué se trata (objetivo, en qué va, qué toca y lo aparcado); al medio, con
  scroll, el hilo como línea de tiempo con lo más reciente primero; al pie, fijo, el botón de pausa.
- El punto de cada paso es verde si es una respuesta o algo resuelto, y amarillo si es una pregunta o
  un problema que sigue abierto. Al resolverse, Claude reescribe ese paso y el punto pasa a verde.
- A la derecha de cada paso dice hace cuánto fue. La hora la anotan el hook y el plugin a partir de
  cuándo se escribió el archivo; Claude no la escribe, así que no gasta tokens. Si el hilo se escribió
  entero de una vez, los pasos anteriores al último no llevan hora.
- «Te toca» va en gris. Pasa a «Te toca ya», en amarillo, solo si el trabajo está detenido hasta que
  el usuario responda, y se apaga en cuanto escribe en ese chat.
- En pausa, el botón «Reanudar el hilo» va en amarillo.
- Una conversación sin hilo muestra una silueta de la línea de tiempo. Si no se sigue sola, el botón
  **Seguir el hilo** la activa.
- **Pausar el hilo** detiene las actualizaciones y conserva el hilo escrito.
- El hilo tiene un tope de 15 pasos de una línea. Si no caben a lo alto, se juntan hasta un mínimo antes de
  que aparezca el scroll. Si se pasa, se le avisa a Claude en el siguiente
  mensaje para que lo recorte.
- Tras una compactación, o al reanudar el chat, Claude recibe el hilo de vuelta.
- Mientras carga, el panel muestra su silueta (escrita en `index.html`).
- Mostrar el panel no gasta tokens; escribir el hilo sí, porque cada cambio es un paso de Claude.
- Solo aplica a los chats de Claude en Orca, en este equipo.

## Cómo funciona

Son dos piezas que comparten la carpeta `~/.hilo-chat`; cada archivo tiene un solo autor:

| Archivo | Lo escribe | Contiene |
|---|---|---|
| `chats/<id>.json` | el hook | la sesión de Claude que corresponde a cada chat de Orca, la hora del primer mensaje y la de cada paso, y si se sigue solo |
| `elegidos.json` | este plugin | los chats que el usuario siguió o pausó con el botón |
| `hilos/<id>.md` | Claude | el hilo |

El hook es `~/.claude/hooks/hilo-chat.mjs` (eventos `UserPromptSubmit` y `SessionStart`, respaldado
aparte). El formato y los topes del hilo están ahí. `<id>` es el identificador
del chat en Orca, porque el de Claude cambia al reanudar.

## Accesos

- `workspace:read`: saber qué espacio está a la vista.
- `agent:read`: saber qué chats hay en ese espacio.

## Diseño del panel

Es una página propia (`src/panel/`) y no componentes de Orca: estos no bajan de 12 px ni llegan a los
bordes. Copia las medidas de la barra lateral de Orca (títulos de 12, texto secundario de 11, tiempos
de 10) y toma los colores del tema. Si Orca cambia su estilo, se ajusta a mano en `base.css`.
`base.css`, `dom.ts` y `mount.ts` son iguales en `hilo-chat` y `recap-chat`: un cambio va en ambos.

## Créditos

- Íconos de [Lucide](https://lucide.dev) (licencia ISC).
- Tipografía [Geist](https://github.com/vercel/geist-font) (SIL OFL 1.1, en `src/panel/fonts/OFL.txt`).

## Desarrollo

`orca plugin test .` y `orca plugin validate .`. Tras un cambio, commitear y volver a instalar
desde una copia limpia, nunca desde esta carpeta:

```sh
rm -rf .orca/instalable && mkdir -p .orca/instalable
git archive HEAD | tar -x -C .orca/instalable
orca plugin install .orca/instalable
```

Orca revisa todos los archivos instalados antes de abrir el panel. Con `node_modules` adentro (1364
archivos que solo usan las pruebas) esa revisión tardaba de 3 a 13 segundos, con el panel en negro;
sin ella, unos 0,05.

Un aviso de Orca (como el de cambio de espacio) solo llega si está declarado en `contributes.events` de
`orca-plugin.json`. Si falta, no hay error a la vista: el panel sigue funcionando con su revisión cada
5 segundos, pero lento.

En las pruebas, el Orca simulado puede llamar dos veces a la misma función: si una prueba retiene respuestas,
hay que soltarlas todas o se queda colgada sin decir por qué.

Antes de dar por bueno un cambio, medir en Orca, con la versión instalada, cuánto tarda en abrir el
panel y en cambiar de chat. Las pruebas y las capturas no detectan esas demoras.

## Desinstalar

1. `orca plugin uninstall local.hilo-chat`
2. Quitar las entradas `hilo-chat.mjs` de `UserPromptSubmit` y `SessionStart` en
   `~/.claude/settings.json`.
3. Borrar `~/.claude/hooks/hilo-chat.mjs` y la carpeta `~/.hilo-chat`.
