export const creditsBuyParam = 'creditsBuy';
export const topUpEvent = 'genfactory:open-top-up';
export const conversationTopUpEvent = 'genfactory:conversation-top-up';
export type SelectTeamPayer = (teamId: number) => void | Promise<void>;

export function openPersonalTopUp(onSelectTeam?: SelectTeamPayer): void {
  window.dispatchEvent(new CustomEvent(topUpEvent, { detail: onSelectTeam }));
}

export function openConversationTopUp(id: number): void {
  const event = new CustomEvent(conversationTopUpEvent, { detail: id, cancelable: true });
  if (window.dispatchEvent(event)) openPersonalTopUp();
}
