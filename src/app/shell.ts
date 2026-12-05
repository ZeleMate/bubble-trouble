import { getSimBootstrapInfo } from "../sim/index.js";

/** Mount the minimal M0 browser host shell into the provided root element. */
export function mountBootstrapShell(container: HTMLElement): HTMLElement {
  const info = getSimBootstrapInfo();

  const section = document.createElement("section");
  section.className = "bootstrap-shell";

  const heading = document.createElement("h1");
  heading.className = "bootstrap-title";
  heading.textContent = info.title;

  const status = document.createElement("p");
  status.className = "bootstrap-meta";
  status.textContent = `Core ready · ${String(info.tickRateHz)} Hz · v${info.rulesVersion}`;

  section.append(heading, status);
  container.replaceChildren(section);

  return section;
}
