// The morning: walk the castle, talk to the guests, ring the bell. The
// guests also talk to each other in pairs (generated on the server as you
// walk); stand close and you catch the line being said.

import Phaser from "phaser";
import { MAP_ROWS, TILE, SOLID, PLAYER_START, BELL, HAUNTS, roomAt, roomNamed, walkable, standIn } from "../map.js";
import { paletteKey, T } from "../art.js";
import { api } from "../api.js";
import { isTyping } from "../input.js";
import { setSnap, COLORS, FONT } from "../state.js";
import { music, sfx } from "../audio.js";

const SPEED = 90;
const NPC_SPEED = 40;
const EARSHOT = 60;        // px: how close you must be to catch a line
const LINE_FRESH = 12000;  // ms: a line can still be overheard this long after it was said
const LINGER = 15000;      // ms: a pair stays together this long after their talk ends
const POLL_MS = 2500;

export default class CastleScene extends Phaser.Scene {
  constructor() { super("castle"); }

  create() {
    const snap = this.registry.get("snap");
    this.snap = snap;
    this.me = snap.me.id;
    this.registry.set("busy", false);
    this.registry.set("busyCooldownUntil", 0);
    this.registry.set("hud", { text: hudText(snap) });

    const grid = MAP_ROWS.map((row) => [...row].map((ch) => TILE[ch]));
    const map = this.make.tilemap({ data: grid, tileWidth: T, tileHeight: T });
    const tiles = map.addTilesetImage("tiles");
    const layer = map.createLayer(0, tiles, 0, 0);
    layer.setCollision(SOLID);

    this.player = this.physics.add.sprite(PLAYER_START.x * T + T / 2, PLAYER_START.y * T + T / 2, "char-player");
    this.player.body.setSize(10, 8).setOffset(3, 8);
    this.physics.add.collider(this.player, layer);

    this.npcs = this.physics.add.group();
    this.physics.add.collider(this.player, this.npcs);
    for (const p of snap.view.players) {
      if (p.id === this.me || !p.alive) continue;
      this.spawnNpc(p);
    }

    this.cameras.main.setBounds(0, 0, map.widthInPixels, map.heightInPixels);
    this.cameras.main.startFollow(this.player, true);
    this.cameras.main.setZoom(3);

    this.cursors = this.input.keyboard.createCursorKeys();
    this.wasd = this.input.keyboard.addKeys("W,A,S,D");
    // Interaction is event-driven (a flag consumed in update) so even the
    // briefest tap registers.
    this.interact = false;
    const req = () => { if (!isTyping()) this.interact = true; };
    this.input.keyboard.on("keydown-E", req);
    this.input.keyboard.on("keydown-SPACE", req);
    this.currentRoom = null;

    // the guests' own conversations
    this.chats = [];
    this.chatMeta = {};
    this.bubbles = {};
    this.dots = {};
    this.polling = false;
    this.pollMorning();
    this.time.addEvent({ delay: POLL_MS, loop: true, callback: () => this.pollMorning() });

    this.game.events.emit("ui:hint", "arrows/WASD move · E talk · J journal · M sound");
    music.play("castle");
    const day = snap.view.day;
    this.time.delayedCall(400, () => this.game.events.emit("ui:toast",
      day === 1 ? "Morning at Glenmorrow. Talk to the guests, then ring the bell in the Great Hall when you are ready."
        : `Day ${day}. The guests are about the castle. Ring the bell when you are ready for the mission.`));
  }

  spawnNpc(p) {
    const haunt = HAUNTS[(p.seat - 1 + HAUNTS.length) % HAUNTS.length];
    const spot = standIn(haunt);
    const sprite = this.npcs.create(spot.x * T + T / 2, spot.y * T + T / 2, "char-" + paletteKey(p.id));
    sprite.body.setImmovable(true);
    sprite.body.setSize(10, 8).setOffset(3, 8);
    sprite.npc = { id: p.id, room: haunt };
    sprite.waitUntil = 1000 + Math.random() * 3000;
    sprite.target = null;
    sprite.meeting = null;
    sprite.nameLabel = this.add.text(sprite.x, sprite.y - 2, p.id, { fontFamily: FONT, fontSize: "5px", color: COLORS.text })
      .setOrigin(0.5, 1).setResolution(8).setShadow(0, 1, "#101014", 0, true, true);
  }

  npcById(id) { return this.npcs.getChildren().find((s) => s.npc.id === id) || null; }

  // Pick a straight walk inside the guest's home room with a clear path.
  pickTarget(sprite) {
    const r = roomNamed(sprite.npc.room);
    const tx = Math.floor(sprite.x / T), ty = Math.floor(sprite.y / T);
    for (let tries = 0; tries < 8; tries++) {
      const [dx, dy] = [[1, 0], [-1, 0], [0, 1], [0, -1]][Math.floor(Math.random() * 4)];
      const len = 1 + Math.floor(Math.random() * 5);
      let ok = true;
      for (let i = 1; i <= len; i++) {
        const x = tx + dx * i, y = ty + dy * i;
        if (x < r.x1 || x > r.x2 || y < r.y1 || y > r.y2 || !walkable(x, y)) { ok = false; break; }
      }
      if (ok) return { x: (tx + dx * len) * T + T / 2, y: (ty + dy * len) * T + T / 2 };
    }
    return null;
  }

  // ---- the guests' conversations ----------------------------------------------

  async pollMorning() {
    if (this.polling) return;
    this.polling = true;
    try {
      const m = await api.morning();
      if (this.scene.isActive("castle") && m.day === this.snap.view.day) this.applyMorning(m.chats);
    } catch { /* the castle carries on without it */ }
    this.polling = false;
  }

  applyMorning(chats) {
    this.chats = chats;
    const now = this.time.now;
    chats.forEach((c, i) => {
      const meta = (this.chatMeta[i] ||= { placed: false, seen: 0, finishedAt: null, latest: null, released: false });
      const A = this.npcById(c.a), B = this.npcById(c.b);
      if (!A || !B) return;
      if (!meta.placed) {
        // The pair are already together when the morning opens.
        const [sa, sb] = meetingSpots(c.place);
        A.body.reset(sa.x * T + T / 2, sa.y * T + T / 2);
        B.body.reset(sb.x * T + T / 2, sb.y * T + T / 2);
        A.meeting = { chat: i, partner: B }; B.meeting = { chat: i, partner: A };
        A.target = B.target = null;
        A.setFlipX(A.x > B.x); B.setFlipX(B.x > A.x);
        meta.placed = true;
      }
      if (c.lines.length > meta.seen) {
        meta.seen = c.lines.length;
        meta.latest = { idx: c.lines.length - 1, at: now, heard: false };
      }
      if (c.done && meta.finishedAt == null) meta.finishedAt = now;
    });
  }

  updateChats(time) {
    this.chats.forEach((c, i) => {
      const meta = this.chatMeta[i];
      if (!meta || !meta.placed || meta.released) return;
      const A = this.npcById(c.a), B = this.npcById(c.b);
      if (!A || !B) return;
      const over = c.done && meta.finishedAt != null && time - meta.finishedAt > LINGER;
      if (over) {
        meta.released = true;
        for (const s of [A, B]) { s.meeting = null; s.npc.room = c.place; s.waitUntil = time + 1000 + Math.random() * 2000; }
        if (this.dots[i]) { this.dots[i].destroy(); delete this.dots[i]; }
        return;
      }
      // low voices: a marker between the two while they are still talking
      if (!c.done && !this.bubbles[i]) {
        const d = (this.dots[i] ||= this.add.text(0, 0, "…", { fontFamily: FONT, fontSize: "7px", color: COLORS.dim }).setOrigin(0.5, 1).setResolution(8).setDepth(5));
        d.setPosition((A.x + B.x) / 2, Math.min(A.y, B.y) - 14);
      } else if (this.dots[i]) { this.dots[i].destroy(); delete this.dots[i]; }
      // overhearing: the newest line, while it is still being said
      const L = meta.latest;
      if (L && !L.heard && time - L.at < LINE_FRESH) {
        const line = c.lines[L.idx];
        const speaker = this.npcById(line.speaker);
        if (speaker && Phaser.Math.Distance.Between(this.player.x, this.player.y, speaker.x, speaker.y) < EARSHOT) {
          L.heard = true;
          this.overhear(i, L.idx, c, line, speaker);
        }
      }
      const b = this.bubbles[i];
      if (b) b.setPosition(b.speaker.x, b.speaker.y - 14);
    });
  }

  overhear(chat, idx, c, line, speaker) {
    const old = this.bubbles[chat];
    if (old) old.destroy();
    const b = this.add.text(speaker.x, speaker.y - 14, line.text, {
      fontFamily: FONT, fontSize: "5px", color: "#15171e", backgroundColor: "#e8e4da", padding: { x: 2, y: 1 }, wordWrap: { width: 100 },
    }).setOrigin(0.5, 1).setResolution(8).setDepth(6);
    b.speaker = speaker;
    this.bubbles[chat] = b;
    this.tweens.add({ targets: b, alpha: 0, delay: 9000, duration: 600, onComplete: () => { if (this.bubbles[chat] === b) delete this.bubbles[chat]; b.destroy(); } });
    this.game.events.emit("ui:toast", `You overhear ${line.speaker}, to ${line.speaker === c.a ? c.b : c.a}: "${line.text}"`);
    const snap = this.registry.get("snap");
    (snap.whispers ||= []).push({ day: snap.view.day, chat, line: idx, place: c.place, speaker: line.speaker, to: line.speaker === c.a ? c.b : c.a, text: line.text });
    api.overhear(chat, idx);
  }

  // ---- the frame --------------------------------------------------------------

  update(time) {
    const busy = this.registry.get("busy") || this.registry.get("journal") || time < this.registry.get("busyCooldownUntil");

    const body = this.player.body;
    body.setVelocity(0);
    if (!busy) {
      const left = this.cursors.left.isDown || this.wasd.A.isDown;
      const right = this.cursors.right.isDown || this.wasd.D.isDown;
      const up = this.cursors.up.isDown || this.wasd.W.isDown;
      const down = this.cursors.down.isDown || this.wasd.S.isDown;
      if (left) body.setVelocityX(-SPEED); else if (right) body.setVelocityX(SPEED);
      if (up) body.setVelocityY(-SPEED); else if (down) body.setVelocityY(SPEED);
      body.velocity.normalize().scale(SPEED);
      this.player.setFlipX(left && !right);
    }

    this.updateChats(time);

    // guests wander their rooms, unless they are standing with someone
    for (const s of this.npcs.getChildren()) {
      s.nameLabel.setPosition(s.x, s.y - 10);
      if (busy || s.meeting) { s.body.setVelocity(0); s.target = null; s.waitUntil = time + 800; continue; }
      if (s.target) {
        const d = Phaser.Math.Distance.Between(s.x, s.y, s.target.x, s.target.y);
        if (d < 2) { s.body.reset(s.target.x, s.target.y); s.target = null; s.waitUntil = time + 1500 + Math.random() * 4000; }
        else {
          this.physics.moveTo(s, s.target.x, s.target.y, NPC_SPEED);
          s.setFlipX(s.body.velocity.x < 0);
        }
      } else if (time > s.waitUntil) {
        s.target = this.pickTarget(s);
        if (!s.target) s.waitUntil = time + 1000;
      }
    }

    const tx = Math.floor(this.player.x / T), ty = Math.floor(this.player.y / T);
    const room = roomAt(tx, ty);
    if (room !== this.currentRoom) { this.currentRoom = room; this.game.events.emit("ui:room", room); }

    let nearest = null, best = 24;
    for (const s of this.npcs.getChildren()) {
      const d = Phaser.Math.Distance.Between(this.player.x, this.player.y, s.x, s.y);
      if (d < best) { best = d; nearest = s; }
    }
    const atBell = Phaser.Math.Distance.Between(this.player.x, this.player.y, BELL.x * T + T / 2, BELL.y * T + T / 2) < 26;
    const talking = nearest && nearest.meeting && this.chats[nearest.meeting.chat] && !this.chats[nearest.meeting.chat].done;

    const prompt = busy ? null
      : nearest ? (talking ? `${nearest.npc.id} is deep in talk with ${nearest.meeting.partner.npc.id}` : `[E] Talk to ${nearest.npc.id}`)
      : atBell ? "[E] Ring the bell and call the mission" : null;
    this.game.events.emit("ui:prompt", prompt);

    if (!busy && this.interact) {
      if (nearest && !talking) this.talkTo(nearest);
      else if (atBell && !nearest) this.ringBell();
    }
    this.interact = false;
  }

  talkTo(sprite) {
    this.game.events.emit("ui:converse", {
      npcId: sprite.npc.id, speaker: sprite.npc.id,
      portraitKey: "char-" + paletteKey(sprite.npc.id), place: this.currentRoom || "corridor",
    });
  }

  async ringBell() {
    this.registry.set("busy", true);
    music.stop();
    sfx.bell();
    this.game.events.emit("ui:toast", "The bell rings through the castle. The guests make for the Great Hall.");
    try {
      const snap = await api.act({ type: "endMorning" });
      setSnap(this, snap);
      this.scene.start("table");
    } catch (e) {
      this.registry.set("busy", false);
      this.game.events.emit("ui:toast", "(" + e.message + ")");
    }
  }
}

// Two adjacent walkable tiles in a room, for a pair to stand together.
function meetingSpots(place) {
  const room = roomNamed(place) ? place : "Corridor";
  for (let i = 0; i < 60; i++) {
    const a = standIn(room);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const b = { x: a.x + dx, y: a.y + dy };
      if (walkable(b.x, b.y) && roomAt(b.x, b.y) === room) return [a, b];
    }
  }
  const a = standIn(room);
  return [a, a];
}

export function hudText(snap) {
  const v = snap.view;
  return `Day ${v.day} · missions ${v.score.loyal}-${v.score.traitor} · you are ${snap.me.role === "traitor" ? "a TRAITOR" : "LOYAL"}`;
}
