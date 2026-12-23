import type { GameShellHandle } from "../shell.js";

const STRATEGY_PROMPT_SELECTOR = '[data-testid="agent-strategy-prompt"]';

/** What the player had open or was typing when the Retro and Modern shells swap. */
export interface ShellCarryOver {
  /** The strategy prompt, if the player was editing it. */
  readonly promptDraft: string | null;
  reopenDrawers(shell: GameShellHandle): void;
  /** Call after the new shell shows the current prompt, or the selection is lost. */
  restoreFocus(): void;
}

/** Remember the state of a shell that is about to be disposed. */
export function captureShellCarryOver(
  shell: GameShellHandle,
  container: HTMLElement,
): ShellCarryOver {
  const doc = container.ownerDocument;
  const settingsOpen = shell.isSettingsOpen();
  const agentOpen = shell.isAgentDrawerOpen();
  const replayOpen = shell.isReplayOpen();
  const levelBoardOpen = shell.isLevelBoardOpen();
  const focused = doc.activeElement;
  const editor =
    focused instanceof HTMLTextAreaElement &&
    focused.matches(STRATEGY_PROMPT_SELECTOR)
      ? {
          value: focused.value,
          selectionStart: focused.selectionStart,
          selectionEnd: focused.selectionEnd,
          selectionDirection: focused.selectionDirection,
          scrollTop: focused.scrollTop,
        }
      : null;

  return {
    promptDraft: editor?.value ?? null,
    reopenDrawers(next) {
      next.setSettingsOpen(settingsOpen);
      next.setAgentDrawerOpen(agentOpen);
      next.setReplayOpen(replayOpen);
      next.setLevelBoardOpen(levelBoardOpen);
    },
    restoreFocus() {
      if (editor === null) {
        if (levelBoardOpen) {
          // It has taken the focus when it was opened again.
          return;
        }
        const active = doc.activeElement;
        if (active instanceof HTMLElement && active !== doc.body) {
          active.blur();
        }
        return;
      }
      const textarea = container.querySelector(STRATEGY_PROMPT_SELECTOR);
      if (textarea instanceof HTMLTextAreaElement) {
        textarea.focus();
        textarea.setSelectionRange(
          editor.selectionStart,
          editor.selectionEnd,
          editor.selectionDirection,
        );
        textarea.scrollTop = editor.scrollTop;
      }
    },
  };
}
