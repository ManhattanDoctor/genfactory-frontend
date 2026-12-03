export function observeComposerPanelRoom(form: HTMLFormElement | null) {
  const main = form?.closest('main');
  if (!form || !main) return;
  const viewport = window.visualViewport;
  const fit = () => {
    const top = Math.max(main.getBoundingClientRect().top, viewport?.offsetTop ?? 0);
    const room = form.getBoundingClientRect().top - top - 16;
    main.style.setProperty('--composer-panel-room', Math.max(0, room) + 'px');
  };
  fit();
  const observer = new ResizeObserver(fit);
  observer.observe(form);
  observer.observe(main);
  viewport?.addEventListener('resize', fit);
  viewport?.addEventListener('scroll', fit);
  return () => {
    observer.disconnect();
    viewport?.removeEventListener('resize', fit);
    viewport?.removeEventListener('scroll', fit);
    main.style.removeProperty('--composer-panel-room');
  };
}
