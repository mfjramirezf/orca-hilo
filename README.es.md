# Hilo

Un panel para [Orca](https://github.com/stablyai/orca) que mantiene a la vista el hilo de tu chat con Claude, para
volver después de una hora o una semana y saber dónde ibas.

[English](README.md)

> **Beta.** Funciona y se usa a diario, pero es nuevo. [Reporta un problema](https://github.com/mfjramirezf/orca-hilo/issues/new?template=problem.yml).

![Hilo junto a un chat](media/cover.png)

- **Objetivo, en qué va y qué te toca**, siempre arriba.
- **El camino recorrido**, como línea de tiempo: verde lo resuelto, amarillo lo que sigue abierto.
- **«Te toca ya»** en amarillo solo cuando el trabajo está detenido hasta que respondas.
- **Sobrevive a la compactación**: cuando el contexto de Claude se resume o retomas el chat, recibe el hilo de vuelta.
- **Se pausa** en cualquier chat. No sigue bots, automatizaciones ni chats que Orca abre para otros agentes, salvo que lo pidas.
- **11 idiomas**, los mismos de Orca. El hilo se escribe en el idioma en que le hablas a Claude.

## Instalar

1. En Orca, abre Ajustes → Plugins, busca **Hilo** e instálalo. O ejecuta `orca plugin install mfjramirezf/orca-hilo`.
2. Abre el panel **Hilo** en la barra lateral derecha y aprieta **Conectar con Claude**.
3. Envía un mensaje en un chat nuevo. Los chats que ya estaban abiertos hay que volver a abrirlos.

Necesita [Node.js](https://nodejs.org) 18 o posterior, y funciona con los chats de Claude en este equipo (no por SSH ni en WSL).

## Qué hace en tu equipo

Los plugins de Orca no pueden hablarle a Claude, así que **Conectar con Claude** agrega un pequeño plugin de Claude
Code en `~/.claude/skills/orca-hilo`. No toca tus ajustes de Claude. Hilo administra esa
carpeta: lo que edites ahí se sobrescribe. Ese plugin le cuenta a Claude, en cada mensaje
de un chat de Orca, que sigues el hilo y en qué archivo llevarlo.

- **Datos**: todo queda en `~/.hilo-chat`, en tu equipo: los hilos, los primeros 60 caracteres del primer mensaje de
  cada chat (para nombrarlo), los pasos vistos y sus fechas. Hilo no envía nada a ninguna parte; Claude lee y escribe el hilo como parte de tu chat.
- **Tokens**: mostrar el panel no gasta. En un chat que sigues, cada mensaje lleva una nota de unos 1.500 caracteres
  para Claude, y escribir el hilo es un paso más de Claude cuando algo cambia el rumbo; en
  nuestro uso, en una semana, escribirlo fue el 2,4 % del total.
- **Accesos**: `workspace:read` para saber qué espacio está a la vista y `agent:read` para saber qué chats tiene.

## Quitar

Desinstálalo desde Orca. El plugin de Claude Code lo nota en tu siguiente mensaje en un chat de Orca y se borra solo. Si lo
instalaste desde una carpeta local que sigue en el disco, desconéctalo antes: esa desinstalación no se nota. Si
solo apagas Hilo, deja de actuar en tres días a lo más. Para quitarlo de inmediato sin desinstalar, usa **Hilo: disconnect from Claude** en la paleta de comandos. Tus hilos quedan en `~/.hilo-chat` hasta
que borres esa carpeta.
