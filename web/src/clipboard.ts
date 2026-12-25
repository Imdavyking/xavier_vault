// Wallet in-app browsers can block the Clipboard API, or leave its promise
// pending forever, so try the selection-based copy first and never wait long.
function copyBySelection(text: string): boolean {
  const area = document.createElement('textarea');
  area.value = text;
  area.readOnly = true; // keeps the phone keyboard closed
  area.style.position = 'fixed';
  area.style.top = '0';
  area.style.opacity = '0';
  document.body.appendChild(area);
  try {
    area.focus({ preventScroll: true });
    area.select();
    area.setSelectionRange(0, text.length); // iOS ignores select() alone
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    area.remove();
  }
}

/** Always settles, and reports whether the text was copied. */
export async function copy(text: string): Promise<boolean> {
  // Runs before any await, while the browser still counts this as the user's tap.
  if (copyBySelection(text)) return true;
  if (!navigator.clipboard) return false;
  return Promise.race([
    navigator.clipboard.writeText(text).then(() => true, () => false),
    new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 1500)),
  ]);
}
