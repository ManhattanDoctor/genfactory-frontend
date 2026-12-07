export const topUpEvent = 'genfactory:open-top-up';

export function openPersonalTopUp(): void {
  window.dispatchEvent(new Event(topUpEvent));
}
