import { useEffect, useRef, useState, type FormEvent } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { api } from "../api.ts";
import { Button, Card } from "./ui.tsx";

const SUGGESTIONS = [
  "Why did the vault last trade?",
  "How is the vault doing?",
];

// No raw HTML is enabled, so model output can only produce these elements.
const markdownParts: Components = {
  p: ({ children }) => <p className="mb-2 last:mb-0">{children}</p>,
  strong: ({ children }) => (
    <strong className="font-semibold">{children}</strong>
  ),
  em: ({ children }) => <em className="italic">{children}</em>,
  ul: ({ children }) => (
    <ul className="mb-2 list-disc space-y-1 pl-5 last:mb-0">{children}</ul>
  ),
  ol: ({ children }) => (
    <ol className="mb-2 list-decimal space-y-1 pl-5 last:mb-0">{children}</ol>
  ),
  li: ({ children }) => <li>{children}</li>,
  h1: ({ children }) => <p className="mb-1 font-bold">{children}</p>,
  h2: ({ children }) => <p className="mb-1 font-bold">{children}</p>,
  h3: ({ children }) => <p className="mb-1 font-semibold">{children}</p>,
  blockquote: ({ children }) => (
    <blockquote className="mb-2 border-l-2 border-line pl-3 text-soft last:mb-0">
      {children}
    </blockquote>
  ),
  code: ({ children }) => (
    <code className="rounded bg-line/60 px-1 py-0.5 font-mono text-[0.85em]">
      {children}
    </code>
  ),
  pre: ({ children }) => (
    <pre className="mb-2 overflow-x-auto rounded-lg bg-line/60 p-2 font-mono text-xs last:mb-0">
      {children}
    </pre>
  ),
  a: ({ href, children }) => (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="underline underline-offset-2"
    >
      {children}
    </a>
  ),
  table: ({ children }) => (
    <div className="mb-2 overflow-x-auto last:mb-0">
      <table className="border-collapse text-left text-xs">{children}</table>
    </div>
  ),
  th: ({ children }) => (
    <th className="border border-line px-2 py-1 font-semibold">{children}</th>
  ),
  td: ({ children }) => (
    <td className="border border-line px-2 py-1">{children}</td>
  ),
};

export function Ask({ address }: { address: string | null }) {
  const [question, setQuestion] = useState("");
  const [log, setLog] = useState<{ me: boolean; text: string }[]>([]);
  const [waiting, setWaiting] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    box.current?.scrollTo({ top: box.current.scrollHeight });
  }, [log, waiting]);

  async function send(q: string) {
    if (!q.trim() || waiting) return;
    setLog((l) => [...l, { me: true, text: q }]);
    setQuestion("");
    setWaiting(true);
    let text: string;
    try {
      text = (await api<{ answer: string }>("ask", { question: q, address }))
        .answer;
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
      <div
        ref={box}
        className="mb-3 max-h-72 space-y-2 overflow-y-auto"
        aria-live="polite"
      >
        {log.map((m, i) =>
          m.me ? (
            <p
              key={i}
              className="ml-auto w-fit max-w-[90%] rounded-xl bg-ink px-3 py-2 text-sm whitespace-pre-wrap text-white"
            >
              {m.text}
            </p>
          ) : (
            <div
              key={i}
              className="w-fit max-w-[90%] break-words rounded-xl bg-paper px-3 py-2 text-sm"
            >
              <ReactMarkdown
                remarkPlugins={[remarkGfm]}
                components={markdownParts}
              >
                {m.text}
              </ReactMarkdown>
            </div>
          ),
        )}
        {waiting && (
          <p className="w-fit rounded-xl bg-paper px-3 py-2 text-sm text-soft">
            Thinking
          </p>
        )}
      </div>
      {log.length === 0 && (
        <div className="mb-3 flex flex-wrap gap-2">
          {SUGGESTIONS.map((s) => (
            <button
              key={s}
              className="rounded-full border border-line px-3 py-1.5 text-sm hover:border-ink"
              onClick={() => void send(s)}
            >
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
