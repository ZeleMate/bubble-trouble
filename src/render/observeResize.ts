/** Call `onResize` whenever the container changes its size, until the returned function is called. */
export function observeResize(
  container: HTMLElement,
  onResize: () => void,
): () => void {
  if (typeof ResizeObserver === "undefined") {
    return () => undefined;
  }
  const observer = new ResizeObserver(() => {
    onResize();
  });
  observer.observe(container);
  return () => {
    observer.disconnect();
  };
}
