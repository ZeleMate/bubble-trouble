import "../../src/app/styles/fonts.css";
import "../../src/app/styles/macShell.css";
import "./style.css";
import { createClassicMacGameHost } from "../../src/app/gameHost.js";
import { PEARL_GARDEN } from "./level.js";
import { ReefRenderer } from "./reefRenderer.js";

const root = document.getElementById("app");
if (!root) {
  throw new Error("Missing #app mount container");
}

const host = createClassicMacGameHost({
  container: root,
  levels: [PEARL_GARDEN],
  seed: Date.now() >>> 0,
  // Keep prototype scores out of the real game's high score.
  storage: null,
  createRendererImpl: () => Promise.resolve(new ReefRenderer()),
});

void host.start();
