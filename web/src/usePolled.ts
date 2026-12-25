import { useCallback, useEffect, useState } from 'react';
import { api } from './api.ts';

export function usePolled<T>(path: string | null, seconds = 10) {
  const [result, setResult] = useState<{ path: string; data: T }>();
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    if (!path) return;
    try {
      setResult({ path, data: await api<T>(path) });
      setError('');
    } catch (e) {
      setError((e as Error).message);
    }
  }, [path]);
  useEffect(() => {
    void load();
    const id = setInterval(load, seconds * 1000);
    return () => clearInterval(id);
  }, [load, seconds]);
  // Never show data fetched for a different path, such as another wallet's balances.
  return { data: result && result.path === path ? result.data : undefined, error, reload: load };
}
