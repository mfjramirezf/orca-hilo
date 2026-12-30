# Changelog

Versions before 0.10.0 were personal builds, renumbered here from their original 1.x and 2.x. Dates and changes are
the real ones. They needed a hand-installed hook, so only 0.11.0 and later are published.

## 0.12.0 — 2026-12-29

- When the timeline scrolls, the latest step stays at the top, as the start does at the bottom, and the rest fade behind them.
- The dotted stretch has three dots, and there is no divider above the start.

## 0.11.0 — 2026-12-29

First public version (beta).

- The timeline ends where the conversation started, with its date. The title no longer says how long ago that was.
- That start stays in view when the timeline scrolls, and the limit is now 20 steps.
- A dotted stretch shows that the first dated step came more than a day after the start.

## 0.10.1 — 2026-12-29

- The panel reads the thread even if Claude varies the format a little, and shows the original text rather than hide a part.
- "Waiting for you" comes back if the work is still stopped after your message.
- One damaged record no longer leaves the panel without threads.
- A very long thread keeps its latest steps when the chat is resumed.
- Uninstalling removes only what Hilo put there.

## 0.10.0 — 2026-12-29

- Works on its own: **Connect with Claude** adds what Claude needs, and uninstalling removes it.
- Panel in the 11 languages of Orca; the thread is written in the language of the conversation.

## 0.9.0 to 0.9.4 — 2026-12-28 and 29

- Steps move closer together before a scrollbar appears; the limit is 15 steps.
- Outline of the panel while it loads, which now takes a fraction of a second.
- Switching workspaces removes the previous thread at once.
- A slow, late or failed read no longer leaves the panel out of date.

## 0.6.0 to 0.8.0 — 2026-12-22

- The panel is its own page, with the measurements of Orca's sidebar.
- The thread starts by itself with the first message and says how long ago the conversation was opened.
- Its own empty state; pause in yellow.

## 0.3.0 to 0.5.0 — 2026-12-22

- Each step says how long ago it was.
- The dot of each step tells what is open from what is settled.

## 0.2.0 to 0.2.3 — 2026-12-22

- Three areas: summary on top, timeline in the middle, pause at the bottom.
- "Waiting for you" only when the work is stopped.

## 0.1.0 — 2026-12-22

- First version: a panel with the thread of the conversation in view.
