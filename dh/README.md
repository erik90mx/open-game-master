# DH, a second game for the same table

DH plays a table by the rules of Daggerheart™ with the same kind of AI Game Master as the rest of this repository: the program rolls the dice and keeps Hope, Fear, Stress and damage, and the model only decides and tells the story. Players sign in with the account they already have. The AI, the voice, the permissions, friends, blocks and the bell are this server's own, and can be changed from either game.

It is a small server of its own, reached at `/dh` on the same address. Until `ODM_DH_URL` is set, nothing in the app changes.

An unofficial fan project, not affiliated with Darrington Press or Critical Role. See [NOTICE.md](NOTICE.md).

## Try it

With the root's packages already installed (`npm ci` at the root):

```bash
cd dh
npm ci             # the few packages the root does not have
npm run content    # the rules text, which is not in this repository (see below)
npm run build
GAME_URL=http://127.0.0.1:3000 npm start
```

And in another terminal, at the root:

```bash
ODM_DH_URL=http://127.0.0.1:3006 npm run dev
```

The home screen now offers **5e** and **DH**. `npm run mock` shows DH alone, with sample tables and no account or model.

## What it reuses

The battle grid, region map, story panels, notes, side chat, body figure and gear list, rulebook reader, message list, dialogs, 3D dice, portrait crop, narration player, account pages and model client are imported from `../src`. None of them is copied.

- `paths` in `tsconfig.json` is the one list of what DH replaces, each by a small file in `src/puertos/` ("ports"). Everything else under `@/` is the app's own module.
- `src/puertos/vite-motor.mjs` adjusts an address or a phrase inside some pieces while building. Each entry names the exact text and how often it appears, so a change in a piece stops DH's build instead of passing unnoticed.
- `tools/genera.mjs` takes from the app's stylesheets and catalogs only what those pieces use.

The rules, the sheet, the cards and the Game Master's tools are DH's own: the ones in `../src` are written for 5e.

## How the two servers talk

| Variable | Read by | What it is | Default |
|---|---|---|---|
| `ODM_DH_URL` | the app | Where DH listens. Setting it turns DH on | unset |
| `ODM_DH_SOCKET` | the app | The private socket it opens for DH | `data/dh.sock` |
| `ODM_PUENTE` | DH | The same socket | `data/dh.sock` |
| `GAME_URL` | DH | Where the app listens, to ask who is signed in | `http://127.0.0.1:3005` |
| `HOST`, `PORT` | DH | Where it listens | `127.0.0.1`, `3006` |
| `DATA_DIR` | DH | Its tables, characters and portraits | `dh/datos` |
| `LLM_EFFORT` | DH | How long the model may think, where it can be told: `none`, `low`, `medium`, `high` or `max` | the model's own |

- `src/proxy.ts` forwards `/dh`, and `src/components/GameSwitch.tsx` shows the switch on the home screen.
- `src/lib/dh-bridge.ts` answers on the socket: the model and speech settings with their keys, who is an admin and who blocked whom. It takes in notices for the bell and usage for the admin's Usage tab. Only the user running the app can open the socket, and the database key never crosses it.
- If the bridge does not answer, DH keeps the last settings it read. The app never waits for DH.

## The rules text is not in this repository

It comes from the Daggerheart System Reference Document, under the Darrington Press Community Gaming License. That is not MIT, so whoever runs DH downloads it, as with the Open5e pack. `npm run content` fetches the files named in `content/fuente.json` from [mesa-dh](https://github.com/erik90mx/mesa-dh) at one fixed commit, checks each against its SHA-256 and leaves them out of git.

**Read the licence before offering DH to others.** It lists the formats it allows, and games on the web are not among them. It does not mention AI either.

This folder holds the code that applies the rules, the screens, and the interface's own texts.

## The code

| Folder | What it is |
|---|---|
| `src/engine/` | The rules. No network, no disk, no clock: the same on the server and in the browser |
| `src/gm/` | The Game Master: context, tools, turns, memory |
| `src/server/`, `src/web/` | The server (Hono, SQLite) and the pages (React) |
| `src/puertos/` | What connects the app's pieces to this game |
| `content/idiomas/` | The interface in the app's other six languages; the source texts are Spanish |

Comments, tests and part of the names are in Spanish.

`npm run check && npm run lint && npm test` need the downloaded content.

## Not done

- No Docker image, and nothing for the desktop or Android apps.
- On Windows the two servers share no settings, because the bridge is a Unix socket. DH takes its model from its own `LLM_*` variables there.
- No scenario in `scripts/browser`.
- Each DH table is told in one language. The app's translation for each reader is not connected.
- Voice chat, generated pictures and agent programs stay in 5e.
- The admin's backup does not include DH's data.

## Where it comes from

This folder is written by `tools/original/exporta.mjs` in [mesa-dh](https://github.com/erik90mx/mesa-dh), which also runs beside a released version of the app. For now, changes are made there and exported again.
