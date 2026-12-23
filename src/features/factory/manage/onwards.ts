/**
 * Does `work` for a button that its own work takes away. The focus then goes to the next button of its kind
 * (`data-act`), or to the head of the page.
 */
export async function onwards(button: HTMLElement, work: () => Promise<unknown>): Promise<void> {
  const page = button.closest<HTMLElement>("[data-page]");
  const alike = () => [...(page?.querySelectorAll<HTMLElement>(`[data-act="${button.dataset.act}"]`) ?? [])];
  const at = alike().indexOf(button);
  await work();
  setTimeout(() => {
    const { activeElement, body } = button.ownerDocument;
    if (button.isConnected || (activeElement && activeElement !== body)) return;
    const left = alike();
    (left[at] ?? left.at(-1) ?? page?.querySelector<HTMLElement>("h1"))?.focus({ preventScroll: true });
  });
}
