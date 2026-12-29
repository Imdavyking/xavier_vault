import { useEffect, useRef, useState, type FormEvent } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { perform } from "../actions.ts";
import type { Config, Vault } from "../api.ts";
import { streamChat, type Action, type Outcome } from "../chat.ts";
import { chatOwner, loadChats, removeChats, saveChat, title } from "../history.ts";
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
  const owner = chatOwner(config?.vault, address);
  const [chats, setChats] = useState(() => loadChats(owner));
  const [id, setId] = useState<string>(() => chats[0]?.id ?? crypto.randomUUID());
  const [log, setLog] = useState(() => chats[0]?.log ?? []);
  const [quote, setQuote] = useState("");
  const [waiting, setWaiting] = useState(false);
  const [pending, setPending] = useState<Action>();
  const [working, setWorking] = useState(false);
  const thread = useRef<string | undefined>(chats[0]?.thread);
  const input = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    box.current?.scrollTo({ top: box.current.scrollHeight });
  }, [log, waiting, pending]);

  // Saved once a reply has finished, not on every streamed word.
  useEffect(() => {
    if (waiting || !log.length || chats.find((c) => c.id === id)?.log === log) return;
    setChats(saveChat(owner, { id, thread: thread.current, log }));
  }, [log, waiting]);

  function open(next: string) {
    const chat = chats.find((c) => c.id === next);
    setId(next);
    setLog(chat?.log ?? []);
    thread.current = chat?.thread;
    setQuote("");
    setQuestion("");
  }

  /** Deletes the open chat, or every chat for this wallet. */
  function remove(all: boolean) {
    if (!window.confirm(all ? "Delete all chats?" : "Delete this chat?")) return;
    const rest = removeChats(owner, all ? undefined : id);
    const next = rest[0];
    setChats(rest);
    setId(next?.id ?? crypto.randomUUID());
    setLog(next?.log ?? []);
    thread.current = next?.thread;
    setQuote("");
    setQuestion("");
  }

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
        // The server uses the earlier turns if it no longer holds this chat.
        { threadId: thread.current, address: address ?? undefined, history: log.slice(-20), ...input },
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
    // Quoting tells the agent which of its replies is being answered.
    const message = quote ? `> ${quote}\n\n${q}` : q;
    setLog((l) => [...l, { me: true, text: message }]);
    setQuestion("");
    setQuote("");
    void reply({ message });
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
      {chats.length > 0 && (
        <div className="mb-3 flex gap-2">
          <select
            aria-label="Saved chats"
            className="min-h-11 w-full min-w-0 rounded-lg border border-line bg-white px-3 text-sm"
            value={id}
            disabled={waiting || !!pending}
            onChange={(e) => open(e.target.value)}
          >
            {!chats.some((c) => c.id === id) && <option value={id}>New chat</option>}
            {chats.map((c) => <option key={c.id} value={c.id}>{title(c)}</option>)}
          </select>
          <Button type="button" variant="outline" className="shrink-0" disabled={waiting || !!pending || !log.length} onClick={() => open(crypto.randomUUID())}>
            New chat
          </Button>
        </div>
      )}
      {chats.length > 0 && (
        <div className="mb-3 flex justify-end gap-4 text-sm text-soft">
          <button type="button" className="min-h-11 underline disabled:opacity-50" disabled={waiting || !!pending || !chats.some((c) => c.id === id)} onClick={() => remove(false)}>
            Delete chat
          </button>
          <button type="button" className="min-h-11 underline disabled:opacity-50" disabled={waiting || !!pending} onClick={() => remove(true)}>
            Clear all
          </button>
        </div>
      )}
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
              <button
                type="button"
                className="mt-1 text-xs text-soft underline underline-offset-2"
                onClick={() => {
                  setQuote(m.text.replace(/\s+/g, " ").slice(0, 160));
                  input.current?.focus();
                }}
              >
                Reply
              </button>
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
      {quote && (
        <div className="mb-2 flex items-center gap-2 border-l-2 border-line pl-3 text-xs text-soft">
          <span className="min-w-0 flex-1 truncate">{quote}</span>
          <button type="button" className="min-h-11 px-2 underline" onClick={() => setQuote("")}>Cancel reply</button>
        </div>
      )}
      <form onSubmit={submit} className="flex gap-2">
        <input
          ref={input}
          aria-label="Your question"
          placeholder={pending ? "Confirm or cancel first" : "Ask, deposit, send…"}
          maxLength={800}
          className="min-h-11 w-full min-w-0 rounded-lg border border-line px-3 text-sm"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
        />
        <Button disabled={waiting || !!pending || !question.trim()}>Ask</Button>
      </form>
    </Card>
  );
}
