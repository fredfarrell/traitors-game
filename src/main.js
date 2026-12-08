import Phaser from "phaser";
import { api } from "./api.js";
import BootScene from "./scenes/BootScene.js";
import TitleScene from "./scenes/TitleScene.js";
import CastleScene from "./scenes/CastleScene.js";
import TableScene from "./scenes/TableScene.js";
import GameOverScene from "./scenes/GameOverScene.js";
import UIScene from "./scenes/UIScene.js";

document.getElementById("restart-btn").addEventListener("click", async () => {
  if (!window.confirm("Abandon this game and start a new one?")) return;
  try { await api.reset(); } catch {}
  location.reload();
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
