import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api } from '../api.ts';
import { Button, Card } from './ui.tsx';

const SUGGESTIONS = ['Why did the vault last trade?', 'How is the vault doing?'];

export function Ask({ address }: { address: string | null }) {
  const [question, setQuestion] = useState('');
  const [log, setLog] = useState<{ me: boolean; text: string }[]>([]);
  const [waiting, setWaiting] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    box.current?.scrollTo({ top: box.current.scrollHeight });
  }, [log, waiting]);

  async function send(q: string) {
    if (!q.trim() || waiting) return;
    setLog((l) => [...l, { me: true, text: q }]);
    setQuestion('');
    setWaiting(true);
    let text: string;
    try {
      text = (await api<{ answer: string }>('ask', { question: q, address })).answer;
    } catch (e) {
      text = (e as Error).message;
    }
    setLog((l) => [...l, { me: false, text }]);
    setWaiting(false);
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    void send(question.trim());
  }

  return (
    <Card title="Ask Xavier">
      <div ref={box} className="mb-3 max-h-72 space-y-2 overflow-y-auto" aria-live="polite">
        {log.map((m, i) => (
          <p key={i} className={`w-fit max-w-[90%] rounded-xl px-3 py-2 text-sm whitespace-pre-wrap ${m.me ? 'ml-auto bg-ink text-white' : 'bg-paper'}`}>
            {m.text}
          </p>
        ))}
        {waiting && <p className="w-fit rounded-xl bg-paper px-3 py-2 text-sm text-soft">Thinking</p>}
      </div>
      {log.length === 0 && (
        <div className="mb-3 flex flex-wrap gap-2">
          {SUGGESTIONS.map((s) => (
            <button key={s} className="rounded-full border border-line px-3 py-1.5 text-sm hover:border-ink" onClick={() => void send(s)}>
              {s}
            </button>
          ))}
        </div>
      )}
      <form onSubmit={submit} className="flex gap-2">
        <input
          aria-label="Your question"
          placeholder="Ask about the vault"
          maxLength={1000}
          className="min-h-11 w-full min-w-0 rounded-lg border border-line px-3 text-sm"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
        />
        <Button disabled={waiting || !question.trim()}>Ask</Button>
      </form>
    </Card>
  );
}
