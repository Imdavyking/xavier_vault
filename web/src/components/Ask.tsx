import { useEffect, useRef, useState, type FormEvent } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { perform } from "../actions.ts";
import type { Config, Vault } from "../api.ts";
import { streamChat, type Action, type Outcome } from "../chat.ts";
import { ActionCard } from "./ActionCard.tsx";
import { Button, Card } from "./ui.tsx";

const SUGGESTIONS = [
  "Why did the vault last trade?",
  "How is the vault doing?",
];
// Offered to a signed-in wallet.
const ACTION_SUGGESTIONS = ["Deposit 10 USDC", "Send xvUSD privately"];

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

export function Ask({ address, config, vault, busy, run }: {
  address: string | null; config?: Config; vault?: Vault; busy: string;
  run: (done: string, action: () => Promise<string | void>) => Promise<boolean>;
}) {
  const [question, setQuestion] = useState("");
  const [log, setLog] = useState<{ me: boolean; text: string }[]>([]);
  const [waiting, setWaiting] = useState(false);
  const [pending, setPending] = useState<Action>();
  const [working, setWorking] = useState(false);
  const thread = useRef<string>(undefined);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    box.current?.scrollTo({ top: box.current.scrollHeight });
  }, [log, waiting, pending]);

  /** Sends a question or an action's result, and writes the reply as it arrives. */
  async function reply(input: { message: string } | { result: Outcome }) {
    setWaiting(true);
    let started = false;
    const write = (text: string) => {
      const first = !started;
      started = true;
      setLog((l) =>
        first
          ? [...l, { me: false, text }]
          : [...l.slice(0, -1), { me: false, text: l[l.length - 1]!.text + text }],
      );
    };
    try {
      await streamChat(
        { threadId: thread.current, address: address ?? undefined, ...input },
        (event) => {
          if (event.type === "thread") thread.current = event.id;
          else if (event.type === "token") write(event.text);
          else if (event.type === "action") setPending(event.action);
          else write(`\n\n${event.message}`);
        },
      );
    } catch (e) {
      write(`\n\n${(e as Error).message}`);
    }
    setWaiting(false);
  }

  function send(q: string) {
    if (!q.trim() || waiting || pending) return;
    setLog((l) => [...l, { me: true, text: q }]);
    setQuestion("");
    void reply({ message: q });
  }

  async function confirm(action: Action) {
    if (!config || !address) return;
    setWorking(true);
    let error = "";
    const ok = await run("Done.", async () => {
      try {
        return await perform(config, address, vault, action);
      } catch (e) {
        error = (e as Error).message;
        throw e;
      }
    });
    setWorking(false);
    setPending(undefined);
    void reply({ result: ok ? { status: "done" } : { status: "failed", error: action.action.includes("private") || action.action === "move_to_public" ? undefined : error.slice(0, 200) } });
  }

  function cancel() {
    setPending(undefined);
    void reply({ result: { status: "cancelled" } });
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    send(question.trim());
  }

  return (
    <Card title="Ask Xavier">
      <div
        ref={box}
        className="mb-3 max-h-96 space-y-2 overflow-y-auto"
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
        {pending && !waiting && (
          <ActionCard action={pending} disabled={!!busy || !config} working={working} onConfirm={(a) => void confirm(a)} onCancel={cancel} />
        )}
        {waiting && log.at(-1)?.me !== false && (
          <p className="w-fit rounded-xl bg-paper px-3 py-2 text-sm text-soft">
            Thinking
          </p>
        )}
      </div>
      {log.length === 0 && (
        <div className="mb-3 flex flex-wrap gap-2">
          {[...SUGGESTIONS, ...(address ? ACTION_SUGGESTIONS : [])].map((s) => (
            <button
              key={s}
              className="rounded-full border border-line px-3 py-1.5 text-sm hover:border-ink"
              onClick={() => send(s)}
            >
              {s}
            </button>
          ))}
        </div>
      )}
      <form onSubmit={submit} className="flex gap-2">
        <input
          aria-label="Your question"
          placeholder={pending ? "Confirm or cancel first" : "Ask, deposit, send…"}
          maxLength={1000}
          className="min-h-11 w-full min-w-0 rounded-lg border border-line px-3 text-sm"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
        />
        <Button disabled={waiting || !!pending || !question.trim()}>Ask</Button>
      </form>
    </Card>
  );
}
