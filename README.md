# Hilo

*Hilo* is Spanish for *thread*. A panel for [Orca](https://github.com/stablyai/orca) that keeps the thread of
your Claude chat in view, so you can come back after an hour or a week and know where you were.

[Español](README.es.md)

> **Beta.** It works and is used daily, but it is young. [Report a problem](https://github.com/mfjramirezf/orca-hilo/issues/new?template=problem.yml).

![Hilo beside a chat](media/cover.png)

- **Goal, where it stands and what it needs from you**, always at the top.
- **The path so far**, as a timeline: green for what is settled, yellow for what is still open.
- **"Waiting for you"** in yellow only when the work is stopped until you answer.
- **Survives compaction**: when Claude's context is summarized or you resume the chat, it gets the thread back.
- **Pause it** in any chat. Bots, automations and chats that Orca opens for other agents are not followed unless you ask.
- **11 languages**, the same as Orca. The thread itself is written in the language you talk to Claude in.

## Install

1. In Orca, open Settings → Plugins, find **Hilo** and install it. Or run `orca plugin install mfjramirezf/orca-hilo`.
2. Open the **Hilo** panel on the right sidebar and press **Connect with Claude**.
3. Send a message in a new chat. Chats that were already open have to be reopened.

It needs [Node.js](https://nodejs.org) 18 or later, and works with Claude chats on this computer (not over SSH or in WSL).

## What it does on your computer

Orca plugins cannot talk to Claude, so pressing **Connect with Claude** adds a small Claude Code plugin in
`~/.claude/skills/orca-hilo`. Your Claude settings are not touched. Hilo manages that folder: edits made there are
overwritten. That plugin tells Claude, on each message in
an Orca chat, that you are following the thread and in which file to keep it.

- **Data**: everything lives in `~/.hilo-chat` on your computer: the threads, the first 60 characters of each chat's
  first message (to name it), the steps seen and their dates. Hilo sends nothing anywhere; Claude reads and writes the thread as part of your chat.
- **Tokens**: showing the panel is free. In a chat you follow, each message carries a note of about 1,500 characters
  for Claude, and writing the thread is one more step for Claude when something changes the
  course; in our own use, over a week, writing it was 2.4 % of the total.
- **Access**: `workspace:read` to know which workspace is in view, `agent:read` to know which chats it has.

## Remove

Uninstall it from Orca. The Claude Code plugin notices on your next message in an Orca chat and deletes itself. If you installed
Hilo from a local folder that stays on disk, disconnect first: that removal goes unnoticed. If you
only turn Hilo off, it goes quiet within three days. To remove it right away without uninstalling, run **Hilo: disconnect from Claude** from the command palette. Your threads stay in
`~/.hilo-chat` until you delete that folder.

## If the thread does not appear

- The chat was already open when you connected: reopen it.
- Hooks are disabled (`disableAllHooks`) or restricted by your organization: Hilo cannot work around that.
- You use a custom `CLAUDE_CONFIG_DIR` outside Orca's own profiles: copy `~/.claude/skills/orca-hilo` to its `skills` folder.
  Copy it again after each update, and delete it yourself when you disconnect.
- The workspace has several chats: Orca does not tell plugins which one is in view, so pick it at the top of the panel.

## Development

TypeScript with no build step. `npm install`, `orca plugin types .`, then `npm run typecheck`, `orca plugin test .`
and `orca plugin validate .`. `src/claude.ts` is
shared with [Recap](https://github.com/mfjramirezf/orca-recap) and, in `src/panel`, `base.css`, `dom.ts`, `locale.ts` and
`mount.ts` with [Loose Ends](https://github.com/mfjramirezf/orca-loose-ends): a change goes in both.

Texts are in `src/panel/messages.ts`. Corrections from native speakers are very welcome.

## Credits

[MIT](LICENSE). Icons from [Lucide](https://lucide.dev) (ISC). [Geist](https://github.com/vercel/geist-font) typeface (OFL 1.1).
