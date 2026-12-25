import '@fontsource-variable/bricolage-grotesque';
import '@fontsource-variable/public-sans';
import { Buffer } from 'buffer';
import { lazy, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { Docs } from './pages/Docs.tsx';
import { Home } from './pages/Home.tsx';
import './index.css';

(globalThis as { Buffer?: typeof Buffer }).Buffer ??= Buffer;

// The wallet and Stellar libraries are large, so only the app page downloads them.
const App = lazy(() => import('./App.tsx').then((m) => ({ default: m.App })));

const path = location.pathname.replace(/\/+$/, '');
const page = path === '/app' ? <App /> : path === '/docs' ? <Docs /> : <Home />;
if (path === '/app') document.title = 'Xavier app';
if (path === '/docs') document.title = 'How Xavier works';

createRoot(document.getElementById('root')!).render(
  <Suspense fallback={<p className="p-6 text-soft">Loading the vault…</p>}>{page}</Suspense>,
);
