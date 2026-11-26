export function initPrivacyOverlay(): void {
  const dialog = document.querySelector<HTMLDialogElement>('#privacy-overlay');
  if (!dialog) return;

  let opener: HTMLAnchorElement | null = null;
  document.addEventListener('click', event => {
    const link = (event.target as Element | null)?.closest<HTMLAnchorElement>('[data-privacy-open]');
    if (!link || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (dialog.open) return;
    opener = link;
    dialog.classList.add('is-open');
    dialog.showModal();
    dialog.querySelector<HTMLElement>('.privacy-content')?.scrollTo(0, 0);
  });

  dialog.querySelectorAll('[data-privacy-close]').forEach(control => {
    control.addEventListener('click', () => dialog.close());
  });
  dialog.addEventListener('close', () => {
    dialog.classList.remove('is-open');
    if (opener?.isConnected) opener.focus({ preventScroll: true });
    opener = null;
  });
  document.addEventListener('daybook:before-swap', () => dialog.close());
}
