import "./styles/fonts.css";
import "./styles/shell.css";
import "./styles/retroLook.css";
import "./styles/modernLook.css";
import "./styles/macShell.css";
import "./styles/modernShell.css";
import "./styles/medals.css";
import "./styles/levelBoard.css";
import { createGameHost } from "./gameHost.js";

const root = document.getElementById("app");
if (!root) {
  throw new Error("Missing #app mount container");
}

const skipTitle =
  typeof window !== "undefined" &&
  new URLSearchParams(window.location.search).get("skipTitle") === "1";

const host = createGameHost({
  container: root,
  initialScreen: skipTitle ? "playing" : "title",
  seed: Date.now() >>> 0,
});

void host.start();
