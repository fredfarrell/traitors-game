# Traitors — a social deduction game with AI players

STATUS: M0-M4 built; night murders added 2026-12-03, the turret (the human
at the conclave) 2026-12-16 (see the results sections below). Next: polish
(portraits, walk-out cutscene, sound) and more playtesting.

## Pitch

One human and eight AI players are guests at a castle (seven until
2026-12-17). Three of the nine are traitors. Each day the group sends a team on a mission that traitors can
secretly sabotage (Avalon / The Resistance), then everyone sits at the round
table and votes one person out, whose role is revealed (The Traitors). In
between, the human walks the castle as a pixel sprite and talks to anyone
in private, free text, exactly like the advisor game.

No Merlin, no special roles in v1. Just loyal and traitor.

## Rules (v1, all numbers are knobs in `rules.js`)

- PLAYERS: 9 (1 human + 8 AI; was 8 until 2026-12-17). TRAITORS: 3. Traitors know each other.
- The human's role is random from M4 onward. Before that, always loyal.
- A DAY has four phases:
  1. MORNING — free roaming. Talk to anyone one-on-one. AI players also
     talk to each other (simulated). Ring the bell (walk to the hall) when
     ready.
  2. MISSION — the leader (rotating seat) proposes a team. Everyone votes
     approve / reject, votes public. Rejected: leadership passes; a third
     rejection in a row counts as a failed mission. Approved: team members
     secretly play SUCCESS or SABOTAGE. Loyal must play success. One
     sabotage fails the mission. The cards are revealed shuffled.
  3. ROUND TABLE — each player makes one public statement in seat order.
     Then everyone votes, publicly, with a one-line reason. Most votes is
     banished. A tie goes to a revote between the tied players, who do
     not vote; if that is tied too, one of them is drawn by lot. The
     banished player's role is revealed and they walk out.
  4. NIGHT — traitors meet in secret (the conclave) to plan the next day.
     If the human is a traitor this is a chat scene; otherwise it is
     simulated. No murders in v1.
- WIN: missions only. Loyal win when three missions succeed; traitors win
  when three missions fail. Banishments never end the game by themselves:
  they change who is left to propose, vote and sabotage. If every
  traitor is gone the game carries on regardless: nobody at the table
  knows it, so the suspicion and the banishments keep their bite. If
  traitors hold a majority they can simply vote their own teams through.
- TEAM SIZE by players remaining: 8→3, 7→3, 6→2, 5→2, 4→2.

Length: exactly as many days as it takes to reach three mission results,
so five days at most, with four to seven players left by the end.
Balance knobs to revisit after play: night murders, a Merlin-style seer,
parity as a traitor win, team sizes, two-sabotage missions.

## The AI players (the heart of it)

Each AI player is a persona sheet (name, temperament, voice, tells, sprite
palette) plus a hidden role plus a PRIVATE NOTEBOOK on the server:

- `ledger`: suspicion score and reasons per other player, updated after
  every public event and every private chat. This is the backbone: every
  decision reads the ledger, so behaviour stays consistent across calls
  instead of being re-derived from scratch each time.
- `chats`: transcripts of its private conversations (with the human and
  with other AI players).
- `plan` (traitors only): what the conclave agreed.

Every decision is one server-side call that returns JSON with a private
part (ledger updates, reasoning, which never reaches the screen) and a
public part (what is said or how it votes):

| Decision         | Who          | Output                              |
| ---------------- | ------------ | ----------------------------------- |
| private chat     | anyone       | reply text, ledger delta            |
| propose team     | leader       | team ids, public justification      |
| team vote        | everyone     | approve/reject, optional remark     |
| mission card     | traitors     | success/sabotage                    |
| statement        | everyone     | public statement, ledger delta      |
| banishment vote  | everyone     | target id, one-line reason          |
| conclave         | traitors     | who sabotages, who to pile on       |

Prompt = rules summary + persona + role (+ fellow traitors) + PUBLIC LOG
(missions, votes, statements, banishments, revealed roles) + its notebook
+ the specific question. The public log is the same text for everyone, so
AI deductions are grounded in exactly what the human saw.

AI-to-AI conversations: each morning a few random pairs talk for two or
three exchanges (one call per exchange). Both notebooks record it. Later
(M3) the human can overhear if standing nearby, and can ask "what did X
say to you", which the AI answers from its chats.

Traitor play needs a few explicit tactics in the prompt: sabotage only
when the cover is plausible, vote with the crowd, accuse a loyal player
who is already under suspicion, do not both sabotage the same mission.
Loyal play: trust the vote record over the talk.

Budget: roughly 25 to 35 calls per day with 7 AI players. Model is a
config value; default Sonnet 5.5 for statements and chats, with the
option of Haiku 5.5 for mechanical votes if cost bites. The notebook is
trimmed to a token budget the same way the advisor's NPC memory was.

## What the human sees

- CASTLE MAP (one screen-plus): great hall with the round table, long
  corridor, library, kitchens, chapel, garden, a few guest chambers. Same
  tile style as the advisor palace (`art.js` approach, new palette: cold
  stone, candlelight, tartan). Players wander between rooms during the
  morning and pair up when they are chatting.
- TALK: walk up, press E, free-text chat overlay. Reused from the advisor.
- MISSION SCENE: portraits in a row. If leader, click to pick the team.
  Vote buttons. If on the team, a success/sabotage card. Reveal animation.
- ROUND TABLE SCENE: everyone seated, statements typed out one by one,
  the human types theirs, then votes drop in one at a time, the banished
  player's role card flips and they walk out of the hall.
- JOURNAL (J): public log, plus a suspicion grid the human fills in.
- GAME OVER: who the traitors were, the full vote record.

## Tech stack

Same as the advisor, but a standalone project (no dependency on the
editor server):

- Client: Phaser 3 + Vite. `art.js`, `map.js`, movement, dialogue UI and
  chat overlay copied from `advisor/game` and adapted.
- Server: Express + `@anthropic-ai/sdk`. API key from the browser's
  localStorage prompt (as before) or `ANTHROPIC_API_KEY`.
- Save: one JSON file, written after every phase, so a refresh resumes.

```
traitors_game/
  package.json            one package: vite, phaser, express, sdk
  server/
    index.js              express + static + /api routes
    game/rules.js         PURE game logic: state machine, team sizes,
                          win checks. No I/O, unit-testable with node.
    game/engine.js        runs a day phase by phase, calls players
    ai/llm.js             Anthropic client, JSON parsing, model config
    ai/player.js          AI player: notebook, decide(question)
    ai/prompts.js         prompt builders per decision
    ai/bots.js            scripted bots (random / simple heuristics) for
                          balance testing without an API key
    personas/*.md         seven character sheets
  src/
    main.js, api.js, art.js, map.js
    scenes/CastleScene.js, MissionScene.js, RoundTableScene.js,
           ConclaveScene.js, UIScene.js, GameOverScene.js
  data/save.json
  PLAN.md
```

## Milestones (each one playable or runnable)

- M0 — RULES SIM. `rules.js` + scripted bots, run from node as a text
  simulation. Play 1000 games, check game length and win rates, tune
  player/traitor counts and team sizes. No art, no API. (A day's work,
  saves a lot of later arguing with the LLM about balance.)
- M1 — WALKING SKELETON. Castle map, seven NPC sprites with personas, the
  chat overlay wired to the server. You can walk and talk; no game yet.
- M2 — FULL LOOP, HUMAN LOYAL. Mission and round table scenes, AI players
  deciding through the LLM with notebooks, a game from start to game
  over. AI-to-AI chats simulated but not overhearable.
- M3 — SMART CASTLE. Overhearing, "what did X tell you", conclave
  planning, traitor tactics tuned, journal suspicion grid. This is where
  playtesting shows whether the AIs are fun to deceive and be deceived by.
- M4 — HUMAN AS TRAITOR. Random role, conclave chat scene, sabotage card,
  the lying side of the chat loop. Then polish: portraits, walk-out
  cutscene, sound.

## M0 results (2026-11-17)

Built: `server/game/rules.js` (pure rules), `suspicion.js` (public-record
suspicion model), `bots.js` (random and heuristic bots), `engine.js`
(runs a game by asking players), `sim.js` (CLI simulator), `rules.test.js`.

    npm test
    npm run sim -- 4000 heuristic heuristic [players=8 traitors=3 team8=2 lieLow=0.3 show=1 ...]

Heuristic bots: loyal trust the public record (failed missions blame
unrevealed team members, approving a failed team is mildly suspicious,
successes are weak evidence of loyalty), vote teams down when a top
suspect is aboard, and banish the top suspect with a shared tie-break.
Traitors propose themselves plus trusted loyals, reject traitor-free
teams three times in four, only one traitor per team sabotages, and
they pile banishment votes onto the most suspected loyal.

Default rules, 4000 games, heuristic vs heuristic:

| variant                         | loyal win | mean days | traitors caught |
| ------------------------------- | --------- | --------- | --------------- |
| 8 players, 3 traitors (default) | 65%       | 4.0       | 1.4             |
| teams of 2 while 7+ remain      | 81%       | 4.2       | 1.6             |
| traitors lie low 30% early      | 69%       | 4.2       | 1.2             |
| 9 players, 3 traitors           | 66%       | 4.0       | 1.4             |
| 5 rejections instead of 3       | 68%       | 4.0       | 1.3             |
| 8 players, 2 traitors           | 100%      | 4.2       | 1.4             |
| random bots both sides          | 40%       | 4.1       | 0.6             |

Reading: 8/3 is the right shape. Two traitors is hopeless once the loyal
side reads the record at all. The default is swingy: about 30% of games
are 0-3 traitor sweeps (the first team almost always carries a traitor)
and most of the rest are loyal wins by 3-1 or 3-2. Dramatic rather than
balanced, which suits a first playable; LLM players who talk and lie
will shift these numbers anyway. The human seat is banished before the
end in about a third of games, so the client needs a spectator mode.

## M1 + M2 status (2026-11-18)

Built and smoke-tested in a browser (Playwright against the dev servers,
with the AI replaced by scripted bots via TRAITORS_MOCK=1; the LLM path
has not yet been exercised with a real key on this machine):

- Castle: ten rooms, seven guests wandering their home rooms, free-text
  private conversation box, the bell in the Great Hall.
- Table: seated guests, leader marker, team rings, vote marks, mission
  card reveal, statements with typewriter, banishment votes with
  reasons, tie and revote, role reveal, empty chair for the banished.
- Human input: team picking by clicking seats, approve/reject, mission
  card (sabotage only if traitor), statement, banishment vote, optional
  remarks and reasons.
- Server: GameSession drives the rules; AI players answer through
  structured JSON outputs; every failure falls back to the heuristic bot
  so the game never stalls; save.json after every change, so a refresh
  resumes mid-day (today's events replay).
- Spectator mode when the human is banished.
- AI notebook: suspicion scores, notes, private chat transcripts, a
  "reflect" call after each conversation with the human.

Not yet (M3): AI-to-AI morning conversations, overhearing, the traitors'
conclave, a suspicion grid in the journal. Human-as-traitor already
works mechanically (random role) but has no conclave scene.

## M3 results (2026-11-18)

Built, in `session.js` with the client in `CastleScene.js`/`UIScene.js`:

- Morning conversations: each morning the living AIs are paired at random
  (avoiding yesterday's pairs) and given a room. Four lines per pair (open,
  answer, reply, close); each guest's second line also files a note and
  new suspicions, so there is no separate reflect call. They run in the
  background from the first `/api/morning` poll while the human walks, and
  the bell waits for them to finish (`settleMorning` before the proposal).
  Both notebooks get the transcript, so "what did X say to you" works
  through the ordinary chat.
- Overhearing: the pair stand together in their room with "…" over them;
  lines appear as they are generated, and the human within ~4 tiles of the
  speaker catches the current line (speech bubble + toast + journal). The
  AIs are not told they can be overheard.
- Night: a `night` event first (so the table can show it), then every AI
  "dreams" (one call: inconsistencies, which theories survive, what to
  look for tomorrow; traitors also check how they look from outside),
  kept in full as `notebook.dreams` (last two go in every prompt). Then
  the AI traitors hold a two-round conclave; the transcript goes in each
  traitor's notebook and the closing note becomes a "(plan)" note. The
  loyal dreams run alongside the conclave to keep the night short. A human
  traitor is "absent" from the conclave and reads it in the journal (M4
  gives them the scene).
- Journal: three pages (Tab): the record; the table (every proposal and
  banishment vote per guest, plus the human's own 0-10 suspicion per
  guest, kept server-side in `humanGrid`); whispers (overheard lines,
  conclaves for a traitor).
- Autoplay `--ai` runs all of it with the stand-in taking part; the saved
  transcript and `scripts/replay.mjs` print the conversations, conclaves
  and dreams.

Cost: roughly 25 extra calls a day (12 chat, 7 dream, up to 6 conclave).
Not done: the human joining the conclave or AI pairs; AIs knowing they
might be overheard (a design choice, revisit if traitor pairs are too
candid in corridors).

## Playtest 2026-12-03 and the changes it led to

Two human games running ended 3-0 to the loyal with no sabotage and the
human banished on day 1. Causes: the one traitor who got a seat played
success to bank trust and never got another; teams shrink to two, so the
table resends a proven pair; rejecting a team was the only day-one tell.

Changes:

- Night murders (`murders` in `rules.js`, on by default; off with
  `TRAITORS_MURDERS=0`, `--no-murders` in autoplay, `murders=0` in the
  sim). From the second night (`murderFirstNight`) the traitors kill one
  loyal guest, unless that would leave fewer than three guests
  (`murderMinGuests`) or fewer than two loyal ones (`murderMinLoyal`).
  Until 2026-12-18 the floor was simply four guests; after Fred's first
  human game (Cora, the last traitor, alone with three loyal guests and no
  murder) it became the loyal floor, so a lone traitor can kill down to
  three. Sim: loyal 44% -> 38% for the heuristic bots.
  Each living traitor names a guest after the conclave; most named dies,
  ties by lot; a human traitor votes too. With 8 guests that is one murder
  a game, on night 2.
- Traitor tactics reworded: a seat is a chance to sabotage, banking trust
  is a mistake, blame is a price worth paying, fail everything at 2-0.
- The two lines that made rejecting a team a tell are gone; the loyal are
  told the team vote is theirs to use.
- Guests know morning talk can be overheard; traitors are told to speak as
  loyal guests everywhere but the conclave.

Simulator, heuristic bots both sides, 4000 games each:

| variant                               | loyal win | murders |
| ------------------------------------- | --------- | ------- |
| no murders                            | 67%       | 0       |
| every night (down to 4 guests)        | 26%       | 2       |
| night 1 only                          | 46%       | 1       |
| from night 2 (default)                | 55%       | 1       |
| from night 2, down to 3 guests        | 47%       | 1.5     |

The LLM loyal have been stronger than the bot loyal (5 of 6 games), so
`TRAITORS_MURDER_FIRST_NIGHT=1` is the next thing to try if the loyal
still win too easily. Side effect to watch: a night with no murder while
murders are still possible tells the table every traitor is gone.

## Playtest 2026-12-16 and M4 (2026-12-16)

Human as traitor, loyal won 3-0 with no traitor ever on a team. Findings:
the table reached two rejections on day 3 and agreed the third proposal
out of fear; every AI said "nothing worth banishing tonight" on day 1 and
then voted anyway; the human rejected all five teams and was never
banished because they said why; with one AI traitor left there was no
conclave at all (it needed two AI traitors) and the human never saw the
turret. Changes: nothing at the table or the night reel advances without
a keypress; `rejectionsWin` (third rejection in a row ends the game for
the traitors); the prompts say a banishment happens every day without
exception.

M4, the turret: a human traitor with at least one living AI fellow joins
the conclave (`humanConclave` in `session.js`). The night step runs the
dreams, then `humanConclaveStep`: the fellows open, each typed line
(pending `conclave`, up to `CONCLAVE_TURNS` = 5) is answered by every
fellow, and when the human retires (Esc or an empty line) each fellow has
a last word with a plan note; the meeting is filed in the fellows'
notebooks and the human's journal, then the murder vote follows as
before. The client shows the turret (`TurretView` in `src/night.js`, the
fellows in their dressing gowns across a candlelit table) over the hall,
with the lines in the usual panel and the chat input for the human. The
stand-in of autoplay `--ai` still meets the others in `nightfall()`; bots
leave the turret at once. Cost: (turns + 2) calls per fellow per night.

## Autoplay 2026-12-17 (two real-AI games) and the changes it led to

Two `--ai` games, 118 and 131 calls, $2.90 and $3.55, no refusals. Game
1: loyal 3-0 on the same clean core, no traitor ever seated. Game 2: two
sabotages, two loyal banishments from the same "cover in early" line, the
record-reader murdered, then three traitors of five rejected every clean
team (including their own third proposal, "on second thought") and won
on rejections. Issues and what was done:

- The prompts never said votes are simultaneous; a guest accused two
  others of ignoring a vote line they could not have seen. The rules
  summary now says team and banishment votes are cast at the same time
  and read out in seat order.
- The night-1 conclave argued over a murder that could not happen. The
  conclave question now says there is no murder tonight when that is so.
- Morning chats planned three-seat teams on a two-seat day: the `day`
  event (and its record line) now names the day's leader and team size.
- A leader voting down their own proposal is a tell any human reads at
  once: `leaderApproves` (default on) makes the leader's vote approve
  without asking them.
- Traitor majority (3 of 5) is a dead state for the loyal; left as is,
  since the loyal do not know it and the day still plays.
- The table was eight copies of one voice, which made pile-ons easy: two
  AI seats per game are now played by a second model (`TRAITORS_ALT_MODEL`,
  default `claude-sonnet-5-5`; `TRAITORS_ALT_SEATS`, default 2). Usage is
  kept per model so the cost estimate stays right.

## Nine seats and a first-night murder (2026-12-17)

Playtest (human traitor, traitors won 3-2): the game was decided when the
table reached four guests with two traitors, and after night 2 no murder
could fall because the floor of four blocked it. The night-1 murder is not
blind: night 1 follows the first mission and the first banishment, so the
traitors can take a member of a clean team.

Decided: 9 players, 3 traitors, murders from night 1, team of 3 on day 1
(the fallback would have made it 4). Hamish takes the eighth AI seat; Isla
is the new stand-in for `autoplay --ai`. `TRAITORS_PLAYERS=8` and
`TRAITORS_MURDER_FIRST_NIGHT=2` restore the old table.

Simulator, heuristic bots, 4000 games each (rules as of this date, so the
8-seat baseline is lower than the 55% recorded for M3):

| variant                                   | loyal win | murders |
| ----------------------------------------- | --------- | ------- |
| 8 players, murders from night 2 (old)     | 50%       | 1       |
| 8 players, murders from night 1           | 25%       | 1.9     |
| 9 players, murders from night 2           | 48%       | 1.6     |
| 9 players, murders from night 1, team9=4  | 43%       | 2       |
| 9 players, murders from night 1, team9=3  | 44%       | 2       |

The real AI loyal have run ahead of the bots, so the extra pressure is
meant for them. Watch the first few games for the loyal win rate.

## Subagent playtests over the bridge (2026-12-18)

Every seat played by a Claude Code subagent (`TRAITORS_BRIDGE`, see the
README), nine seats, murders from night 1. No fallbacks in any game.

| Game | Seats  | Result     | Traitors banished | Time  | Questions |
|------|--------|------------|-------------------|-------|-----------|
| 2    | Opus   | loyal 3-0  | 2 of 3            | 334 s | 110       |
| 3    | Sonnet | loyal 3-1  | 2 of 3            | 427 s | 149       |
| 4    | Sonnet | loyal 3-1  | 3 of 3            | 385 s | 142       |
| 5    | human + API guests | loyal 2-2 | 3 of 3     |       |           |
| 6    | Sonnet | loyal 1-2  | 3 of 3            | 416 s | 127       |
| 7    | Sonnet | traitors 0-3 | 0 of 3          | 330 s | 124       |
| 8    | Sonnet, hard | loyal 3-1 | 2 of 3       | 439 s | 133       |
| 9    | Sonnet, hard | traitors 1-3 | 0 of 3    | 574 s | 164       |
| 10   | Sonnet, hard | loyal 2-2  | 3 of 3            | 577 s | 148       |
| 11   | Sonnet, hard | traitors 1-3 | 0 of 3          | 585 s | 156       |
| 12   | Sonnet, hard, teams of 3 | traitors 2-3 | 2 of 3 | 586 s | 152   |
| 13   | Sonnet, hard, teams of 3 | loyal 2-2 | 3 of 3     | 611 s | 148   |
| 14   | Sonnet, hard, teams of 3 | loyal 2-1 | 3 of 3     | 520 s | 121   |
| 15   | Sonnet, hard, teams of 3 | traitors 1-3 | 0 of 3  | 591 s | 159   |

Game 5 was Fred's own game, against the API guests. Games 6 and 7 used the
murder floor of two loyal guests (`murderMinLoyal`). Game 7 is the first
traitor win: two loyal guests banished from failed teams, two murdered,
and on day 3 the three traitors held three of five votes and approved
Dougal's team of himself and Fergus.

### Strategy notes for hard mode (2026-12-18)

The lessons from games 2-7 are in `server/ai/strategy.js`, one list per
side, given to the AI guests only in hard mode (title screen Tab,
`TRAITORS_HARD=1`, autoplay `--hard`). Written as advice, not orders. The
standard prompts are unchanged. Where they come from:

- Loyal: what a card proves (games 6, 7: clean mission at 2 failures
  clears the team; a failed team clears nobody); a loyal guest on a
  failed team knows the traitor is among the others (games 5, 7); first-day
  pile-ons on tone banished a loyal guest in games 3, 5 and 7; the voters
  on a loyal banishment are the best lead (game 7, Elspeth saw it and was
  murdered); count the table, since a traitor half wins (game 7); the
  seat-seeker and the serial rejecter (games 5, 6).
- Traitor: the "always sabotage" advice in the standard prompt cost a
  traitor's seat three times when the card could only be theirs (game 6
  Fergus leading, Greer on her own team; game 5 Greer on a pair); best
  days are loyal banishing loyal (game 7); never all three on one loyal
  name (games 2-4, 7); kill towards half the votes (game 7); a lone
  traitor's rejection and seat-seeking give them away (games 5, 6).

First hard-mode bridge games (8, 9; 2026-12-19): one win each, too few to
measure strength, but the notes visibly changed decisions:
- Used as meant: Cora refused Dougal's request for the deciding seat (game
  8); traitors split their votes and kept a loyal guest on each failing team,
  so the blame landed on loyal guests (game 9: Bram, then Dougal, banished).
- The pile-on warning cuts both ways. Game 9 day 1, Cora called the move on
  Greer a pile-on and led a counter-vote that banished Isla (loyal); in game
  8 it made Fergus vote against a correct table. Several loyal guests said it
  made them distrust right answers as well as wrong ones.
- The standard traitor line "always sabotage" still wins over the exception
  when a traitor is unsure (Hamish, game 8, day 1: led, sabotaged a team of
  three, banished at once). Agents call the two "in conflict".
- Both traitors on a team of two sabotaged in game 9 (2 cards on the
  winning failure). Harmless when it wins the game, but agents say the
  "earliest seat" rule has no clear tie-break and seat order is not shown.
- Unclear to agents: whether a murder needs all traitors to name the same
  victim; that a clean two-person team clears the partner.

Changes after games 8 and 9: the tactics for both sides (and the character
sheets) are now framed as advice the guest may set aside, with no orders
left in them; "always sabotage" became "usually right", with the one-card
case named; the pile-on note now says to judge a case by its facts, not its
speed, and that calling a pile-on is not evidence. The rules now say what a
clean card does and doesn't prove and how the murder vote is settled, and a
traitor sharing a team with a fellow is told so at the card, with the
"first named sabotages" convention as a default they may break.

Games 10 and 11 (2026-12-22, run side by side, the first with the
advice-framed prompts above): one win each again.
- Game 10, loyal 2-2: Agnes (loyal) banished day 1 from the failed team;
  Fergus caught day 2 after nudging the same name in private and at the
  table (Elspeth repeated the private chat); Greer caught day 3 for
  rejecting the clean teams beside Fergus; Isla, the last traitor, had to
  sabotage a team of two at 2-2 and was named by her partner's card.
  Hamish, on the day 1 team, knew Fergus once Agnes was shown loyal, and
  anchored the table on the record.
- Game 11, traitors 1-3: three loyal banishments in a row (Dougal, Cora,
  Fergus). Cora and Fergus were each on a failed small team and named the
  right traitor, but the table believed the traitor's word over theirs; no
  one followed Fergus's correct arithmetic (Bram and Elspeth). With three
  traitors in four guests the last team vote was theirs.
- Common to both, from the seats' reports: day 1 is still a forced vote on
  tone, and a loyal guest on a failed team of three is the usual casualty;
  several loyal seats echoed each other's words ("first to name a man"),
  which the others could not tell from coordination. Traitors found
  "vote apart from your fellows" wrong late on (with a majority, voting
  together wins) and "prefer one traitor per team" leaves a lone last
  traitor no way through a team of two. Small asks: say why there is no
  murder tonight (the loyal floor), and say how a tie at three is settled.

Teams of three down to four guests (2026-12-22, the user's idea: the team
of two made a sabotage the traitor's own and cost them their last
traitor in games 9 and 10). Two remains only at three guests, where three
would be the whole table. Bots: loyal 37% -> 28% (all-three everywhere
gave 16%, with the last day an automatic failure). Games 12 and 13, one
win each again:
- Game 12, traitors 2-3: Dougal and Fergus caught by day 2, then Isla, the
  last traitor, played success on a team of three at 5 guests and lived;
  the table banished loyal Cora. At 3 guests Isla sabotaged a pair with
  Bram and was believed over him. At two guests (Isla, Hamish) she
  rejected Hamish's solo team and he approved hers. One traitor against
  one loyal guest cannot lose: a 1-1 vote rejects, and rejections run out
  in the traitors' favour.
- Game 13, loyal 2-2: Dougal (loyal) banished for leading the failed day 1
  team; that left Agnes or Hamish, and Agnes went on day 2. Fergus
  sabotaged his own team of three at 5 guests and was banished; at 3
  guests Isla left Bram off the pair, the mission was clean, Bram went.
- After game 12 (the user's call): when the player is a traitor, the
  traitors win as soon as they match the loyal guests left (`parityWin`,
  checked after a banishment or a murder); a loyal player plays it out,
  since they may not see it, and has a concede button. Bots: no change in
  the win rate (it only ends games already lost).
- Seats' notes: "I know my own card" is now a stock line on both sides
  and carries nothing; a loyal guest on a failed team still has only
  their word.
- Game 14, loyal 2-1: Greer led and sabotaged her own day 1 team and went
  8-1; Dougal and Elspeth both rejected a clean day 2 team, Dougal went;
  Elspeth murdered Isla, who had named her, and went on day 3. No loyal
  guest banished.
- Game 15, traitors 1-3: Fergus sabotaged day 1 and the table banished
  loyal Hamish, then loyal Agnes (who knew from her own card it was
  Fergus), then loyal Elspeth. At 4 guests (3 traitors) every team of
  three held two traitors.
- Traitor seats in both games: "reject teams with no traitor on them"
  and "vote apart" pulled against each other and against "don't stand
  out"; a lone rejection got Dougal and Elspeth banished.

What decides it (`node scripts/game-stats.mjs`, the 14 subagent games
1-4 and 6-15; rules changed along the way, so a rough guide):
- Loyal wins (9) find a traitor early: always by day 2, mean day 1.4,
  banishments 79% right. In the 5 traitor wins only 2 of 15 banishments
  hit a traitor, and in 4 of the 5 no traitor was ever banished.
- Traitors almost never lie low: a team with a traitor on it failed 27
  times out of 29. So a failed team names a short list, and half of all
  traitor banishments came straight off one.
- Traitor-free teams: 2.4 per loyal win, 0.6 per traitor win.
- A day 1 failure decides nothing by itself (67% of loyal wins, 60% of
  traitor wins); what matters is whom the table banishes for it.
- Every traitor win came from three failed missions, never rejections.
  Loyal wins split 5 on missions, 4 by banishing all three traitors.
- Traitors vote against a fellow traitor about a quarter of the time in
  the games they lose (once exposed), almost never in the games they win.

(Game 1 stopped early when the Fable seats ran out of usage.) Loyal won
all three, against 44% on the bots. Findings from the seats' reports:

- Traitors give themselves away by voting alike. The traitor advice to
  reject teams without a traitor, given to all three at once, made them
  reject the same teams; the table used it in every game. A warning was
  added after game 2 (the user prefers warnings to instructions); Sonnet
  traitors still did it, and Sonnet reads advice more as orders than Opus.
- Day 1 is a forced guess: no evidence, no abstaining. Loyal seats said
  they named someone they did not believe in; it cost a loyal guest in
  game 3 and caught a traitor in game 4. Kept by design.
- The traitors murder whoever reads the record best, which works, but
  the table often reads the murder back to the traitor it protects.
- After the last traitor is banished the game went on until a third
  success (game 4); all four survivors were unsure it was intended. Since
  2026-12-18 banishing the last traitor ends the game as a loyal win
  (`traitorsGoneWin`, on by default; `TRAITORS_GONE_WIN=0` plays on).
  Bots: loyal 44% either way, games shorter (3.62 days against 3.86).
  The user considered a Traitors-style fire pit finale at four guests
  and dropped it as a poor fit with the mission win.
- Fixed in the bridge: whole-number suspicion scores, a seat told why it
  left and who won. Fixed in the prompts: the note is "one line unless the
  question asks for more".

## Pacing and effort (2026-12-20)

The server now runs one step ahead of the player: while the client shows
an event, the next guest is already answering. Measured with 2 s mock
calls and a 2.5 s reader, the wait before each round-table statement fell
from about 2 s to 30 ms. Mission cards are played at once. Since the night
event costs nothing, the run-ahead goes on into the guests' night while
the votes are read; the wait after the night text fell from 10-14 s to
about 1.5 s. The one wait left at the table is the guest who speaks after
the human, who has to hear them first.

Three real-API hard-mode games, two at low effort and one at medium
(autoplay now prints call times by kind):

| Effort | Result       | Calls | Cost  | Statement median (p90) | Banish vote median (p90) |
|--------|--------------|-------|-------|------------------------|--------------------------|
| medium | traitors 0-3 | 124   | $2.83 | 7.5 s (12.1)           | 5.4 s (10.5)             |
| low    | traitors 1-3 | 156   | $3.58 | 4.2 s (5.9)            | 2.5 s (3.8)              |
| low    | loyal 2-2    | 156   | $3.29 | 4.3 s (7.9)            | 2.6 s (5.7)              |

Low statements were shorter (about 400 output tokens against 680) with no
visible loss of reasoning: in the loyal win Bram saw that a clean mission
at two failures clears its team, and the table found all three traitors
from it; in the traitor win Isla caught Hamish's "to my ear" slip at once.
Low is the default since then (`TRAITORS_EFFORT=medium` restores it).
Still open: stream a statement as it is written, more Sonnet seats, and
folding the murder pick into the conclave's last line.

## Open questions

1. DECIDED: 8 players, 3 traitors, missions are the only win condition.
   Murders, Merlin and other drama to be judged after playtesting.
2. Reveal role on banishment: yes proposed (Traitors-style). Hiding it
   makes the game much harder and the AIs much weaker.
3. Night murders: added 2026-12-03 as a switch, see above.
4. Setting: a new one (a storm-bound Highland castle, guests of an absent
   host) rather than Velmaris, so the two games do not collide. Could be
   the same world with a different cast if preferred.
5. Human role: random from M4, loyal before that.
6. Vote-rejection limit: three in a row. Was a failed mission; since
   2026-12-16 an outright traitor win (`rejectionsWin`), after a playtest
   where a human traitor got two rejections on day 3 and the table only
   agreed on the third proposal.
