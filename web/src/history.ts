// Saved chats, kept in this browser and separated by vault and wallet address, so a
// redeploy starts fresh. They are not kept on the server: an address is public, so it
// cannot prove who is asking. With no owner (config still loading) nothing is stored.
export interface Turn { me: boolean; text: string }
export interface Chat { id: string; thread?: string; log: Turn[] }

const MAX_CHATS = 20;
const key = (owner: string) => `xavier-chats:${owner}`;

export const chatOwner = (vault: string | undefined, address: string | null) =>
  vault ? `${vault}:${address ?? 'guest'}` : null;

export function loadChats(owner: string | null): Chat[] {
  if (!owner) return [];
  try {
    const saved = JSON.parse(localStorage.getItem(key(owner)) ?? '[]');
    return Array.isArray(saved) ? saved.filter((c) => c?.id && Array.isArray(c.log) && c.log.length) : [];
  } catch {
    return [];
  }
}

/** Puts the chat first and returns the new list. */
export function saveChat(owner: string | null, chat: Chat): Chat[] {
  if (!owner) return [];
  const chats = [chat, ...loadChats(owner).filter((c) => c.id !== chat.id)].slice(0, MAX_CHATS);
  try {
    localStorage.setItem(key(owner), JSON.stringify(chats));
  } catch {
    // Storage is full or blocked: the chat still works, it is just not kept.
  }
  return chats;
}

/** Deletes one chat, or all of this owner's chats, and returns what is left. */
export function removeChats(owner: string | null, id?: string): Chat[] {
  if (!owner) return [];
  const chats = id ? loadChats(owner).filter((c) => c.id !== id) : [];
  try {
    localStorage.setItem(key(owner), JSON.stringify(chats));
  } catch {
    // Storage is blocked: there is nothing saved to remove.
  }
  return chats;
}

export const title = (chat: Chat) => (chat.log.find((t) => t.me)?.text ?? 'Chat').replace(/^> .*\n+/, '').slice(0, 40);
