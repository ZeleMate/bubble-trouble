import "./styles/fonts.css";
import { mountBootstrapShell } from "./shell.js";

const root = document.getElementById("app");
if (!root) {
  throw new Error("Missing #app mount container");
}

mountBootstrapShell(root);
