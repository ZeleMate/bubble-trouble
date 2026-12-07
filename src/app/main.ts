import "./styles/fonts.css";
import "./styles/macShell.css";
import "./styles/modernShell.css";
import { createClassicMacGameHost } from "./gameHost.js";

const root = document.getElementById("app");
if (!root) {
  throw new Error("Missing #app mount container");
}

const host = createClassicMacGameHost({
  container: root,
  seed: Date.now() >>> 0,
});

void host.start();
