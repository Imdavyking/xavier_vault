import '@fontsource-variable/bricolage-grotesque';
import '@fontsource-variable/public-sans';
import { Buffer } from 'buffer';
import { lazy, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { Docs } from './pages/Docs.tsx';
import { Home } from './pages/Home.tsx';
import './index.css';
import { addThemeSwitch } from './theme.ts';

(globalThis as { Buffer?: typeof Buffer }).Buffer ??= Buffer;

// The wallet and Stellar libraries are large, so only the app page downloads them.
const App = lazy(() => import('./App.tsx').then((m) => ({ default: m.App })));

const path = location.pathname.replace(/\/+$/, '');
const page = path === '/app' ? <App /> : path === '/docs' ? <Docs /> : <Home />;
if (path === '/app') document.title = 'Xavier app';
if (path === '/docs') document.title = 'How Xavier works';

addThemeSwitch();

// Public pages only. The app page holds wallet details and changes as you use it,
// which translation would send to Google and can break.
if (path !== '/app') {
  const box = document.body.appendChild(document.createElement('div'));
  box.id = 'translate';
  box.style.cssText = 'position:fixed;right:12px;bottom:12px;z-index:20;background:var(--color-white);padding:4px 8px;border-radius:8px';
  const w = window as unknown as { google?: any; startTranslate?: () => void };
  w.startTranslate = () => new w.google.translate.TranslateElement({ pageLanguage: 'en' }, box.id);
  const script = document.createElement('script');
  script.src = 'https://translate.google.com/translate_a/element.js?cb=startTranslate';
  document.head.appendChild(script);
}

createRoot(document.getElementById('root')!).render(
  <Suspense fallback={<p className="p-6 text-soft">Loading the vault…</p>}>{page}</Suspense>,
);
