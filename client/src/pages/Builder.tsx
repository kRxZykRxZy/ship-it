import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Send, ArrowLeft, Rocket, Loader2, FileCode2, History, GitCommit, Download } from 'lucide-react';
import { useAuth } from '../lib/auth';
import { api, getConfig } from '../api';

interface Msg {
  id?: string;
  role: string;
  content: string;
}
interface Rev {
  id: string;
  commitId: string | null;
  messageId: string | null;
  operations: { files?: { op: string; path: string }[]; dependencies?: unknown[] } | null;
  createdAt: string;
}

export default function Builder() {
  const { id } = useParams();
  const { user } = useAuth();
  const [messages, setMessages] = useState<Msg[]>([]);
  const [prompt, setPrompt] = useState('');
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<'chat' | 'code' | 'changes'>('chat');
  const [source, setSource] = useState<Record<string, string>>({});
  const [revisions, setRevisions] = useState<Rev[]>([]);
  const [selectedFile, setSelectedFile] = useState<string | null>(null);
  const [previewOrigin, setPreviewOrigin] = useState<string | null>(null);
  const [previewStatus, setPreviewStatus] = useState('idle');
  const iframeRef = useRef<HTMLIFrameElement>(null);

  const loadMeta = useCallback(async () => {
    if (!id) return;
    try {
      const [m, s, r] = await Promise.all([
        api<{ messages: Msg[] }>(`/api/projects/${id}/messages`),
        api<{ files: Record<string, string> }>(`/api/projects/${id}/source`),
        api<{ revisions: Rev[] }>(`/api/projects/${id}/revisions`),
      ]);
      setMessages(m.messages);
      setSource(s.files);
      setRevisions(r.revisions);
      if (!selectedFileRef.current && Object.keys(s.files).length) {
        const first = Object.keys(s.files).find((k) => k.endsWith('.tsx') || k === 'index.html');
        setSelectedFile(first || Object.keys(s.files)[0]);
      }
    } catch {
      /* ignore */
    }
  }, [id]);
  const selectedFileRef = useRef<string | null>(null);
  selectedFileRef.current = selectedFile;

  // Load preview origin + initial data.
  useEffect(() => {
    (async () => {
      const cfg = await getConfig();
      setPreviewOrigin(cfg.previewOrigin);
    })();
    loadMeta();
  }, [loadMeta]);

  // Receive build status from the preview frame (origin-checked).
  useEffect(() => {
    const onMsg = (ev: MessageEvent) => {
      if (previewOrigin && ev.origin !== previewOrigin) return;
      if (ev.data?.type === 'ready') setPreviewStatus('built');
      else if (ev.data?.type === 'error') setPreviewStatus('build error');
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [previewOrigin]);

  // Push the current source to the preview iframe whenever it changes.
  const pushPreview = useCallback((files: Record<string, string>) => {
    const iframe = iframeRef.current;
    if (!iframe || !iframe.contentWindow || !previewOrigin) return;
    iframe.contentWindow.postMessage(
      { type: 'shipit.build', files, entry: 'index.html' },
      previewOrigin,
    );
  }, [previewOrigin]);
  useEffect(() => {
    if (Object.keys(source).length) pushPreview(source);
  }, [source, pushPreview]);

  const send = async () => {
    const text = prompt.trim();
    if (!text || busy || !id) return;
    setMessages((m) => [...m, { role: 'user', content: text }]);
    setPrompt('');
    setBusy(true);
    try {
      const d = await api<{ summary: string }>('/api/projects/' + id + '/generate', {
        method: 'POST',
        body: { prompt: text },
      });
      setMessages((m) => [...m, { role: 'assistant', content: d.summary }]);
      await loadMeta();
    } catch (e: any) {
      setMessages((m) => [...m, { role: 'assistant', content: '⚠ ' + (e?.message || 'Generation failed') }]);
    } finally {
      setBusy(false);
    }
  };

  const commitToGithub = async () => {
    if (!id) return;
    setBusy(true);
    try {
      const d = await api<{ repo: string; commits: { sha: string }[] }>(`/api/projects/${id}/commit`, { method: 'POST', body: {} });
      setMessages((m) => [...m, { role: 'assistant', content: `Committed to ${d.repo} (${d.commits.length} change${d.commits.length === 1 ? '' : 's'}).` }]);
      await loadMeta();
    } catch (e: any) {
      setMessages((m) => [...m, { role: 'assistant', content: '⚠ ' + (e?.message || 'Commit failed') }]);
    } finally {
      setBusy(false);
    }
  };

  const downloadZip = () => {
    if (!id) return;
    const a = document.createElement('a');
    a.href = `/api/zip/${id}`;
    a.download = 'source.zip';
    a.click();
  };

  const codeFiles = Object.entries(source).sort((a, b) => a[0].localeCompare(b[0]));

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
        <div className="flex items-center gap-2">
          <button className="btn-secondary" onClick={downloadZip} title="Download this project's source as a ZIP"><Download className="h-4 w-4" /> ZIP</button>
          <button className="btn-secondary" onClick={commitToGithub} disabled={busy} title="Commit accepted changes to GitHub">
            <GitCommit className="h-4 w-4" /> Commit
          </button>
          <button className="btn-primary" title="Publish (Phase 4)"><Rocket className="h-4 w-4" /> Publish</button>
        </div>
      </div>

      <div className="relative grid flex-1 grid-cols-1 overflow-hidden md:grid-cols-2">
        {/* Left: chat / code / changes */}
        <div className="flex flex-col border-r border-slate-200 dark:border-slate-800">
          <div className="mx-3 mt-3 flex gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
            {(['chat', 'code', 'changes'] as const).map((t) => (
              <button key={t} onClick={() => setTab(t)}
                className={`flex flex-1 items-center justify-center gap-1 rounded-md px-3 py-1.5 text-sm font-medium ${tab === t ? 'bg-white shadow dark:bg-slate-700' : ''}`}>
                {t === 'code' ? <FileCode2 className="h-4 w-4" /> : t === 'changes' ? <History className="h-4 w-4" /> : null}
                {t[0].toUpperCase() + t.slice(1)}
              </button>
            ))}
          </div>
          <div className="flex-1 overflow-hidden">
            {tab === 'chat' && (
              <div className="flex h-full flex-col">
                <div className="flex-1 space-y-3 overflow-y-auto p-4">
                  {messages.length === 0 && (
                    <p className="text-sm text-slate-400">Describe the app. It’s built as files in your repo and previewed live.</p>
                  )}
                  {messages.map((m, i) => (
                    <div key={i} className={`max-w-[90%] rounded-lg px-3 py-2 text-sm ${m.role === 'user' ? 'ml-auto bg-brand-600 text-white' : 'bg-slate-100 dark:bg-slate-800'}`}>
                      <pre className="whitespace-pre-wrap font-sans">{m.content}</pre>
                    </div>
                  ))}
                  {busy && <div className="flex items-center gap-2 text-sm text-slate-400"><Loader2 className="h-4 w-4 animate-spin" /> Building…</div>}
                </div>
                <form className="flex gap-2 border-t border-slate-200 p-3 dark:border-slate-800"
                  onSubmit={(e) => { e.preventDefault(); send(); }}>
                  <textarea className="input flex-1" rows={2} value={prompt} onChange={(e) => setPrompt(e.target.value)}
                    placeholder="e.g. A to-do list with auth and a shared board" />
                  <button className="btn-primary self-end" disabled={busy || !prompt.trim()}><Send className="h-4 w-4" /></button>
                </form>
              </div>
            )}

            {tab === 'code' && (
              <div className="flex h-full">
                <div className="w-1/2 max-w-[46%] overflow-y-auto border-r border-slate-200 p-2 dark:border-slate-800">
                  {codeFiles.length === 0 && <div className="p-3 text-xs text-slate-400">No files yet.</div>}
                  {codeFiles.map(([p]) => (
                    <button key={p} onClick={() => setSelectedFile(p)}
                      className={`block w-full truncate rounded px-2 py-1 text-left text-xs ${selectedFile === p ? 'bg-brand-600 text-white' : 'hover:bg-slate-100 dark:hover:bg-slate-800'}`}>
                      {p}
                    </button>
                  ))}
                </div>
                <pre className="flex-1 overflow-auto p-3 text-xs">{selectedFile ? (source[selectedFile] ?? '') : 'Select a file'}</pre>
              </div>
            )}

            {tab === 'changes' && (
              <div className="overflow-y-auto p-4 text-sm">
                {revisions.length === 0 && <p className="text-slate-400">No accepted changes yet.</p>}
                {revisions.map((r) => (
                  <div key={r.id} className="mb-3 rounded-lg border border-slate-200 p-3 dark:border-slate-700">
                    <div className="flex items-center gap-2 text-xs text-slate-400">
                      <GitCommit className="h-4 w-4" /> {r.commitId || 'not committed yet'} · {new Date(r.createdAt).toLocaleString()}
                    </div>
                    <ul className="mt-2 space-y-1 text-xs">
                      {(r.operations?.files ?? []).map((op: any, i: number) => (
                        <li key={i}>{op.op} {op.path}</li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right: live preview on the separate origin */}
        <iframe
          ref={iframeRef}
          title="preview"
          src={previewOrigin || undefined}
          className="h-full w-full bg-white"
          sandbox="allow-scripts allow-same-origin"
        />
        <div className="absolute bottom-2 right-2 rounded bg-slate-900/70 px-2 py-1 text-xs text-white">{previewStatus}</div>
      </div>
    </div>
  );
}
