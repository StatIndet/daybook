const closingSlides = new WeakMap<HTMLDialogElement, Animation>();

export function showSlidingDialog(panel: HTMLDialogElement, modal: boolean) {
  closingSlides.delete(panel);
  if (panel.open && panel.matches(":modal") === modal) return;

  const focused = panel.contains(document.activeElement) ? document.activeElement as HTMLElement : null;
  if (panel.open) panel.close();
  if (modal) {
    document.body.style.setProperty("--mobile-page-drawer-scroll", `${window.scrollY}px`);
    panel.showModal();
  } else panel.show();
  focused?.focus({ preventScroll: true });
}

export function closeSlidingDialog(panel: HTMLDialogElement, afterClose?: () => void) {
  panel.inert = true;
  // Keep the dialog and its backdrop in the top layer through the slide.
  const slide = panel.getAnimations().find(animation =>
    "transitionProperty" in animation && animation.transitionProperty === "transform",
  );
  if (!slide) {
    closingSlides.delete(panel);
    panel.close();
    afterClose?.();
    return;
  }

  closingSlides.set(panel, slide);
  const finish = () => {
    if (closingSlides.get(panel) !== slide) return;
    closingSlides.delete(panel);
    if (!panel.open) return;
    panel.close();
    afterClose?.();
  };
  void slide.finished.then(finish, finish);
}
