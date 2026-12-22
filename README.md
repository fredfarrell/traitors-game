# Traitors at Glenmorrow Castle

A social deduction game: you and eight AI guests, three of them traitors.
Missions that can be sabotaged (Avalon), a round table that banishes one
guest a day (The Traitors), and free-text conversations with every guest.

## Running it

    npm install
    npm run dev          # game server on :5300 + Vite on :5173
    # open http://localhost:5173

If the server has no `ANTHROPIC_API_KEY` (in its environment or `.env`),
the browser asks for one on first load, kept only in that browser's
localStorage. To put the game online for friends, with invite codes and a
daily spending cap, see DEPLOY.md. The AI players default to `claude-opus-5-5`;
set `TRAITORS_MODEL` on the server, or `localStorage.setItem("traitors-model",
"claude-sonnet-5-5")` in the browser, to change it. For variety two of the
eight guests (chosen at random each game) are played by `claude-sonnet-5-5`
instead; `TRAITORS_ALT_SEATS` and `TRAITORS_ALT_MODEL` change how many and
which, `TRAITORS_ALT_SEATS=0` turns it off.

To change or clear a stored key, run `localStorage.removeItem("traitors-api-key")`
in the browser console and reload. For a production build: `npm run build`
then `npm start` and open http://localhost:5300.

Controls: arrows or WASD to move, E to talk or ring the bell, J for the
journal (Tab turns its pages), M to turn the sound off and on.

Hard mode: on the title screen press Tab (or click the line under your
name) to make the other guests sharp. They are then given the strategy
notes in `server/ai/strategy.js`, lessons from the playtests, as advice.
Remembered between visits; `TRAITORS_HARD=1` or autoplay `--hard` turn it
on for every new game. At the table nothing moves on until you
press space or enter (or click), including the end of the night. Esc steps
out of a conversation.

## Playing

- Morning: walk the castle and talk privately to any guest. While you
  talk, a close-up of them against the room you are in sits above the
  conversation: they blink, their lips move as their words type out, and
  they look down while thinking of a reply (`src/portrait.js`; open
  `/closeups.html` on the dev server to see every guest in every room).
  The guests also pair off and talk to each other, in real time as you walk; a pair
  standing together with "…" over them is mid-conversation, and if you
  stand close you catch the line being said (it goes in your journal). The
  guests know that voices carry, so traitors keep their plans for the
  conclave. When ready, ring the bell in the Great Hall.
- Mission: the leader proposes a team, everyone votes at the same time
  (the leader's own vote is always approve; `TRAITORS_LEADER_APPROVES=0`
  lets them vote), the team plays success or sabotage cards in secret.
  One sabotage fails the mission. A rejected proposal passes the lead on; if three proposals in a row are
  rejected the castle has failed to agree and the traitors win outright
  (`TRAITORS_REJECTIONS_WIN=0` makes it a failed mission instead).
- Round table: everyone speaks in turn, then votes. Most votes is banished
  and their role revealed. Ties go to a revote between the tied guests,
  then lots.
- Night: every AI guest goes back over the day alone (its "dream": where
  words and votes disagree, which theories survive, what to look for
  tomorrow), then the traitors meet in the turret. If you are a traitor
  with a fellow still in the castle you go up too: your fellows open,
  you type what you say (up to five lines, each answered by every fellow,
  Esc when you are done), they each have a last word, and the whole
  meeting goes in your journal and their notebooks. If you are loyal, or
  the last traitor, the AI traitors meet without you (two rounds) or not
  at all.
- While the night runs (it takes a minute or so) the screen looks in on
  the living guests getting ready for bed, one at a time: reading, in the
  bath, tea by the fire, writing up the day, watching the storm. Each
  guest keeps the same scene for the whole game (dealt from the game's
  seed), and guests appear whatever their side, so it gives nothing away.
  Beside it is a reminder of every mission so far (leader, team, result)
  and who has left the castle. The vignettes are painted in `src/night.js`.
- Murder: every night, starting with the first (after the first mission
  and banishment), the traitors kill one loyal guest, who is found at dawn
  (so the table knows the victim was loyal). Each traitor names a guest and
  the most named dies; if you are a traitor, your fellows advise and you
  choose, by clicking the guest at the table. No murder once it would leave fewer than four
  guests, which with nine at the table means two murders in a game that
  lasts. To play without murders put `TRAITORS_MURDERS=0` in `.env` (or the
  shell) before starting a new game; `TRAITORS_MURDER_FIRST_NIGHT=2` holds
  them off until the second night.
- First to three missions wins. The game also ends, as a loyal win, the
  moment the last traitor is banished (`TRAITORS_GONE_WIN=0` plays on to
  three missions instead). If you are a traitor, it also ends as a traitor
  win the moment the traitors are as many as the loyal guests left; a loyal
  player plays that out, and may not notice the table is lost. The
  "concede" button (top right, while playing) gives the game to the other
  side and shows who was who. If you are banished you watch the rest.
- Missions take three guests until only three are left, then two.
- The table seats nine (you and eight guests); `TRAITORS_PLAYERS=8` sets
  the old eight-seat table. On the bots, nine seats with murders from the
  first night come out at about 44% loyal wins, eight seats with murders
  from the second night at about 50%.

Music and sound are made in the browser (`src/audio.js`, Web Audio, no
sound files): a chiptune track for each scene (title, castle, mission,
round table, night, turret, victory, defeat), effects for the bell, votes,
cards, banishments and murders, and a voice for every guest: a short beep
per letter at that guest's own pitch while their words type out, as in
Phoenix Wright. The browser allows sound only after the first key press
or click. `node scripts/audio-render.mjs` renders every track and effect
to WAV files in `scripts/sounds/` to listen to or check levels.

The journal (J) has three pages: the record; the table, a grid of every
proposal and vote per guest plus a suspicion score of your own per guest
(↑↓ pick a guest, ←→ adjust; nobody else sees it); and whispers, what you
have overheard and, for a traitor, the conclaves.

## Other commands

    npm test                      # rules tests
    npm run sim -- 4000           # balance simulator with scripted bots
    npm run autoplay              # a whole game in the terminal: AI guests,
                                  # your seat played by the scripted bot
    npm run autoplay -- --ai      # every seat AI (Isla takes yours)
    npm run autoplay -- --ai --games 3 --quiet   # several, summary table only
    npm run autoplay -- --mock    # no API calls at all (bots stand in)
    npm run autoplay -- --ai --no-murders        # the same without night murders
    npm run sim -- 4000 heuristic heuristic murders=0   # balance without murders
    node scripts/replay.mjs data/games/<file>.json   # record + AI notebooks
    node scripts/probe.mjs 3      # send one round-table question repeatedly
                                  # and print refusal details
    node scripts/cacheprobe.mjs   # check what breaks the prompt cache
    node scripts/smoke.mjs 2      # browser smoke test against npm run dev
                                  # (set TRAITORS_MOCK=1 on the server first)

A second server for testing can run beside your game: `PORT=5311
TRAITORS_MOCK=1 TRAITORS_DATA=<some empty dir> node server/index.js`
serves the built client (`npm run build`) on that port with its own save,
and `node scripts/smoke.mjs 2 http://localhost:5311/` drives it.

Autoplay needs `ANTHROPIC_API_KEY` (unless `--mock`): put a line
`ANTHROPIC_API_KEY=sk-ant-...` in a `.env` file in the project root (it is
gitignored and read by the server and autoplay alike), or set it in the shell. Every
finished game, in the browser or autoplay, is kept under `data/games/` as
JSON plus a readable transcript. `TRAITORS_EFFORT` (default `low`) sets
the one effort level used for every AI call. Prompts are cached for an hour
by default (`TRAITORS_CACHE_TTL=5m` for the cheaper short cache, which
autoplay uses). Each day costs about 20 to 25 calls for the table plus,
since M3, roughly 16 for the morning conversations, one dream per guest and
up to 6 for the conclave; see the figure printed at the end of an autoplay
game for the current cost on Opus 5.5 (about $4 to $5 a game).

## Playing with Claude Code subagents (the bridge)

For playtesting on a Claude Code subscription instead of API credits, the
AI seats can be played by Claude Code subagents. With `TRAITORS_BRIDGE=<dir>`
set, nothing goes to the API: every question an AI guest would be asked is
written to a file under `<dir>` and the game waits for an answer file (up to
`TRAITORS_BRIDGE_TIMEOUT` seconds, default 1200, then the heuristic bot
answers). Each seat is served by its own agent, which knows only what its
guest knows. The procedure, from a Claude Code session in this directory:

1. Pick an empty directory for the bridge and start the game in the
   background:

       TRAITORS_BRIDGE=<dir> node server/autoplay.js --ai

2. Spawn one agent per seat (Agnes, Bram, Cora, Dougal, Elspeth, Fergus,
   Greer, Hamish and the stand-in, Isla) with the prompt in
   `scripts/bridge-agent.md`. Each agent runs `scripts/bridge-wait.mjs`,
   which blocks until its seat's next question, prints it (the character and
   rules once, then the record, notebook and question), and says where to
   write the answer; the agent answers in character and loops until the
   script prints OUT (the seat has left the castle) or OVER.
3. When the game ends the agents each give a short report: how the game went
   from their side, the decisions they were unsure of, anything unclear in the
   prompts. The transcript and notebooks are saved under `data/games/` as for
   any autoplay game, and `<dir>/log.jsonl` has the wait time of every question.
   If you kill the game early, create a file `<dir>/over` so the agents stop.

A game takes an hour or two this way, against under ten minutes on the API,
because the table talk is sequential and each answer is a full agent turn.
The questions the agents see are the same prompts the API gets, rendered as
text; what differs is that the agents have no structured output or effort
setting, so it is a playtest of the game's reasoning, not an exact
reproduction of the API players.

## Layout

    server/index.js          Express API, serves dist/ in production
    server/game/rules.js     pure game rules (the single source of truth)
    server/game/session.js   one running game: AI players, events, pending input,
                             the morning conversations, the night (dreams, conclave)
    server/game/narrate.js   the public record as prose (journal + AI prompts)
    server/game/bots.js      scripted bots: balance testing and fallbacks
    server/ai/               LLM wrapper, prompts, the AI player + notebook,
                             the subagent bridge (bridge.js)
    server/personas/*.md     the guests (edit freely); Isla only plays in autoplay --ai
    src/                     Phaser client: castle, table, UI, title, game over
    src/night.js             the night reel: bedtime vignettes + mission summary
    src/portrait.js          the close-up of a guest you are talking to
    server/players.js        invite codes and sign-in when online (DEPLOY.md)
    server/ai/spend.js       the daily spending cap on the server's key
    src/audio.js             music, effects and the dialogue voices (Web Audio)
    data/save.json           the current game (deleted on "new game")
