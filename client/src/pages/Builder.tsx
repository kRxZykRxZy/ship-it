import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Send, Code2, ArrowLeft, Rocket, Loader2 } from 'lucide-react';
import { useAuth } from '../lib/auth';
import { api } from '../api';

/** Builder placeholder — chat + preview chrome is wired in Phase 2. */
export default function Builder() {
  const { id } = useParams();
  const { user } = useAuth();
  const [prompt, setPrompt] = useState('');
  const [messages, setMessages] = useState<{ role: string; content: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<'chat' | 'code' | 'changes'>('chat');

  const send = async () => {
    const text = prompt.trim();
    if (!text || busy) return;
    setMessages((m) => [...m, { role: 'user', content: text }]);
    setPrompt('');
    setBusy(true);
    try {
      const d = await api<{ reply: string }>('/api/projects/chat', { method: 'POST', body: { projectId: id, prompt: text } });
      setMessages((m) => [...m, { role: 'assistant', content: d.reply }]);
    } catch {
      setMessages((m) => [...m, { role: 'assistant', content: '(Generation is wired in Phase 2 — this is a placeholder.)' }]);
    } finally {
      setBusy(false);
    }
  };

  const left =
    tab === 'chat' ? (
      <div className="flex h-full flex-col">
        <div className="flex-1 space-y-3 overflow-y-auto p-4">
          {messages.length === 0 && (
            <p className="text-sm text-slate-400">Describe the app you want. It’ll be built on your GitHub, then you can publish to your Cloudflare.</p>
          )}
          {messages.map((m, i) => (
            <div key={i} className={`max-w-[85%] rounded-lg px-3 py-2 text-sm ${m.role === 'user' ? 'ml-auto bg-brand-600 text-white' : 'bg-slate-100 dark:bg-slate-800'}`}>
              <pre className="whitespace-pre-wrap font-sans">{m.content}</pre>
            </div>
          ))}
          {busy && <div className="flex items-center gap-2 text-sm text-slate-400"><Loader2 className="h-4 w-4 animate-spin" /> Building…</div>}
        </div>
        <form
          className="flex gap-2 border-t border-slate-200 p-3 dark:border-slate-800"
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
        >
          <textarea
            className="input flex-1"
            rows={2}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="e.g. A to-do list with auth and a shared team board"
          />
          <button className="btn-primary self-end" disabled={busy || !prompt.trim()}>
            <Send className="h-4 w-4" />
          </button>
        </form>
      </div>
    ) : (
      <div className="p-4 text-sm text-slate-500 dark:text-slate-400">
        {tab === 'code' ? 'Generated source will stream here (Phase 2).' : 'Accepted changes with commit messages will appear here (Phase 2).'}
      </div>
    );

  return (
    <div className="flex h-[calc(100vh-4rem)] flex-col">
      <div className="flex items-center justify-between border-b border-slate-200 px-4 py-2 dark:border-slate-800">
        <div className="flex items-center gap-3">
          <Link to="/projects" className="btn-secondary !p-2"><ArrowLeft className="h-4 w-4" /></Link>
          <div>
            <div className="font-semibold leading-tight">Project builder</div>
            <div className="text-xs text-slate-400">Signed in as {user?.email || user?.name}</div>
          </div>
        </div>
        <button className="btn-primary" title="Publish (Phase 4)">
          <Rocket className="h-4 w-4" /> Publish
        </button>
      </div>
      <div className="grid flex-1 grid-cols-1 overflow-hidden md:grid-cols-2">
        <div className="flex flex-col border-r border-slate-200 dark:border-slate-800">
          <div className="mx-3 mt-3 flex gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
            {(['chat', 'code', 'changes'] as const).map((t) => (
              <button
                key={t}
                onClick={() => setTab(t)}
                className={`flex-1 rounded-md px-3 py-1.5 text-sm font-medium ${tab === t ? 'bg-white shadow dark:bg-slate-700' : ''}`}
              >
                {t[0].toUpperCase() + t.slice(1)}
              </button>
            ))}
          </div>
          <div className="flex-1 overflow-hidden">{left}</div>
        </div>
        <div className="hidden flex-col items-center justify-center p-6 text-center md:flex">
          <Code2 className="h-10 w-10 text-slate-300 dark:text-slate-700" />
          <p className="mt-3 text-sm text-slate-400">Live preview on a separate origin builds in the browser here (Phase 2).</p>
        </div>
      </div>
    </div>
  );
}