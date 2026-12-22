import Phaser from "phaser";
import { api } from "./api.js";
import BootScene from "./scenes/BootScene.js";
import TitleScene from "./scenes/TitleScene.js";
import CastleScene from "./scenes/CastleScene.js";
import TableScene from "./scenes/TableScene.js";
import GameOverScene from "./scenes/GameOverScene.js";
import UIScene from "./scenes/UIScene.js";
import { toggleSound, renderTrack, renderSfx, soundStatus } from "./audio.js";
import { isTyping } from "./input.js";

document.getElementById("restart-btn").addEventListener("click", async () => {
  if (!window.confirm("Abandon this game and start a new one?")) return;
  try { await api.reset(); } catch {}
  location.reload();
});

// Concede: the other side wins and the game-over screen shows the roles.
const concedeBtn = document.getElementById("concede-btn");
concedeBtn.addEventListener("click", async () => {
  if (!window.confirm("Concede this game? The other side wins, and you will see who was who.")) return;
  concedeBtn.disabled = true;
  try { await api.concede(); } catch {}
  location.reload(); // the boot scene finds the game over and shows the result
});

window.__game = new Phaser.Game({
  type: Phaser.AUTO,
  parent: "game",
  width: 960,
  height: 640,
  backgroundColor: "#0d0d12",
  pixelArt: true,
  roundPixels: true,
  physics: { default: "arcade" },
  scene: [BootScene, TitleScene, CastleScene, TableScene, GameOverScene, UIScene],
});

// The concede button shows only while a game is being played.
setInterval(() => {
  const playing = ["castle", "table"].some((k) => window.__game.scene.isActive(k));
  concedeBtn.style.display = playing ? "block" : "none";
}, 500);

// For scripts/audio-render.mjs: the tracks and effects as WAV files.
window.__audio = { renderTrack, renderSfx, status: soundStatus };

// M turns the music and sound on and off (remembered between visits).
window.addEventListener("keydown", (e) => {
  if (e.key !== "m" && e.key !== "M") return;
  if (isTyping() || (document.activeElement && /^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName))) return;
  const on = toggleSound();
  window.__game.events.emit("ui:toast", on ? "Sound on (M to turn it off)." : "Sound off (M to turn it on).");
});
