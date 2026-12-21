# Putting the game online for friends

The game runs as one always-on Node server (it keeps thinking between
requests and saves games to disk), so it goes on a small container host
rather than on Cloudflare Pages or Workers. Cloudflare stays in front for
the domain. These steps use Railway, which works from a browser (or a
phone); any host that runs a Dockerfile with a persistent volume will do.

## What the server needs

| Variable | Value |
|---|---|
| `ANTHROPIC_API_KEY` | your key (keep it in the host's secret variables, never in the repo) |
| `TRAITORS_INVITES` | `name:code` pairs, comma separated, e.g. `fred:oak-lantern-42,alice:grey-heron-17` |
| `TRAITORS_SECRET` | a long random string (signs the sign-in cookie; changing it signs everyone out) |
| `TRAITORS_DAILY_CAP` | dollars per day (UTC) the server's key may spend, e.g. `15`; a game costs about $3 |

The Dockerfile sets `TRAITORS_DATA=/data` and `PORT=8080`. Mount a volume
at `/data`: each friend's game is in `/data/players/<name>/save.json`,
finished games under `games/` beside it, and the day's spend in
`/data/spend.json`. Do not set `TRAITORS_MOCK` or `TRAITORS_BRIDGE`.

Friends open the site, enter their code once, and the browser remembers
them. Each name has its own game. To let someone in, add a pair to
`TRAITORS_INVITES`; to lock them out, remove it (both take effect after
the service restarts, which the host does on any variable change). When the
daily cap is reached the guests fall silent: the game carries on with the
scripted bots, and a conversation says the castle has gone quiet until
tomorrow.

## Railway

1. Sign up at railway.com with GitHub; the Hobby plan (about $5 a month)
   is plenty.
2. New project, Deploy from GitHub repo, pick `traitors-game`. It finds
   the Dockerfile and builds it.
3. In the service: Variables, add the four above. Settings, Volumes (or
   right-click the service, Attach volume), mount path `/data`.
4. Settings, Networking: Generate Domain to test on `*.up.railway.app`,
   then Custom Domain, `traitors.fredfarrell.com`, port 8080. Railway
   shows the DNS record(s) to add.
5. In Cloudflare, DNS for fredfarrell.com: add the CNAME `traitors`
   pointing at the target Railway gave (and its TXT verification record
   if it shows one). Leave the proxy on (orange cloud) and check SSL/TLS
   is set to Full, not Flexible.
6. Every push to `main` redeploys. Games survive redeploys on the volume.

## Checks after deploying

- `https://traitors.fredfarrell.com/api/config` shows `"hosted":true`.
- A private window asks for an invite code; a wrong code is refused.
- Start a game and talk to a guest: a real reply means the key works.

## Notes

- Cloudflare cuts a request off after 100 seconds. The longest wait (the
  night, while the guests reflect and the traitors meet) is well under a
  minute at low effort, but a very slow API day could hit it; the client
  simply asks again.
- Your local copy is unaffected: with no `TRAITORS_INVITES` it is the
  single-player game in `data/save.json`, as before.
