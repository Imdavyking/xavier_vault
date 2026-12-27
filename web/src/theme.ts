// Light or dark. Follows the device until the visitor chooses.
export function addThemeSwitch() {
  const root = document.documentElement;
  const button = document.body.appendChild(document.createElement('button'));
  button.type = 'button';
  button.className = 'fixed bottom-3 left-3 z-[5] min-h-11 rounded-full border border-line bg-white px-4 text-sm font-semibold';
  const label = () => (button.textContent = root.classList.contains('dark') ? 'Light mode' : 'Dark mode');
  button.onclick = () => {
    const dark = root.classList.toggle('dark');
    try {
      localStorage.setItem('xavier-theme', dark ? 'dark' : 'light');
    } catch {
      // Blocked storage: the choice lasts until the page is left.
    }
    label();
  };
  label();
}
