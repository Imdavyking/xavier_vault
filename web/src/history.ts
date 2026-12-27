// Saved chats, kept in this browser and separated by wallet address. They are not
// kept on the server: an address is public, so it cannot prove who is asking.
export interface Turn { me: boolean; text: string }
export interface Chat { id: string; thread?: string; log: Turn[] }

const MAX_CHATS = 20;
const key = (address: string | null) => `xavier-chats:${address ?? 'guest'}`;

export function loadChats(address: string | null): Chat[] {
  try {
    const saved = JSON.parse(localStorage.getItem(key(address)) ?? '[]');
    return Array.isArray(saved) ? saved.filter((c) => c?.id && Array.isArray(c.log) && c.log.length) : [];
  } catch {
    return [];
  }
}

/** Puts the chat first and returns the new list. */
export function saveChat(address: string | null, chat: Chat): Chat[] {
  const chats = [chat, ...loadChats(address).filter((c) => c.id !== chat.id)].slice(0, MAX_CHATS);
  try {
    localStorage.setItem(key(address), JSON.stringify(chats));
  } catch {
    // Storage is full or blocked: the chat still works, it is just not kept.
  }
  return chats;
}

/** Deletes one chat, or all of this wallet's chats, and returns what is left. */
export function removeChats(address: string | null, id?: string): Chat[] {
  const chats = id ? loadChats(address).filter((c) => c.id !== id) : [];
  try {
    localStorage.setItem(key(address), JSON.stringify(chats));
  } catch {
    // Storage is blocked: there is nothing saved to remove.
  }
  return chats;
}

export const title = (chat: Chat) => (chat.log.find((t) => t.me)?.text ?? 'Chat').replace(/^> .*\n+/, '').slice(0, 40);
