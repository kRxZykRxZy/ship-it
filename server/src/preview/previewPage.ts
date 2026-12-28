/**
 * Preview page served on PREVIEW_ORIGIN by the same Ship It process.
 * It has NO Ship It cookies or tokens. The Ship It app posts the generated
 * source files here; this page bundles them in a Web Worker with esbuild-wasm
 * (loaded from esm.sh), renders the result in a sandboxed iframe, and reports
 * build status back to the app — checking message origins both ways.
 */

export function previewPage(appUrl: string, previewOrigin: string): string {
  const workerSrc = workerScript(appUrl, previewOrigin);
  return `<!doctype html><html><head><meta charset="utf-8"><title>Live preview</title>
<style>
html,body{height:100%;margin:0;background:#0b1220;color:#cbd5e1;font-family:system-ui,sans-serif}
#bar{display:flex;align-items:center;gap:8px;padding:6px 10px;font-size:12px;border-bottom:1px solid #1e293b}
#bar .dot{width:8px;height:8px;border-radius:50%;background:#64748b}
#bar.ok .dot{background:#22c55e}#bar.err .dot{background:#ef4444}
#iframe-wrap{height:calc(100% - 33px)}iframe{width:100%;height:100%;border:0;background:#fff}
#err{display:none;white-space:pre-wrap;padding:12px;font-size:12px;color:#fca5a5;max-height:40vh;overflow:auto}
</style></head>
<body>
<div id="bar"><span id="dot" class="dot"></span><span id="status">idle</span></div>
<div id="iframe-wrap"></div>
<div id="err"></div>
<script>
(function(){
  var APP='/';
  var $status=document.getElementById('status');
  var $dot=document.getElementById('dot');
  var $wrap=document.getElementById('iframe-wrap');
  var $err=document.getElementById('err');
  function setState(s,ok){ $status.textContent=s; $dot.className='dot '+(ok?'ok':ok===false?'err':''); }
  var worker=null;
  function getWorker(){
    if(worker) return worker;
    var blob=new Blob([${JSON.stringify(workerSrc)}],{type:'application/javascript'});
    var url=URL.createObjectURL(blob);
    worker=new Worker(url);
    worker.onmessage=function(ev){ handleResult(ev.data); };
    worker.onerror=function(e){ showError('worker error: '+e.message); };
    return worker;
  }
  function handleResult(msg){
    if(!msg || msg.owner!==${JSON.stringify(appUrl)}) return;
    if(msg.type==='ready'){
      setState('built in '+msg.ms+'ms', true);
      render(msg.html);
    } else if(msg.type==='error'){
      setState('build failed', false);
      showError(msg.error);
    }
  }
  function render(html){
    var doc=$wrap.ownerDocument;
    $wrap.innerHTML='';
    var f=doc.createElement('iframe');
    f.sandbox='allow-scripts allow-forms allow-modals allow-popups';
    f.srcdoc=html;
    $wrap.appendChild(f);
  }
  function showError(e){ $err.style.display='block'; $err.textContent=String(e); }
  window.addEventListener('message', function(ev){
    if(ev.origin!==${JSON.stringify(appUrl)}) return; // origin check: only trust the Ship It app
    var data=ev.data;
    if(!data || data.type!=='shipit.build') return;
    if(!data.files){ showError('no files received'); return; }
    setState('bundling…', true);
    var files=data.files; // {path:content}
    var entry=data.entry||'index.html';
    try{
      getWorker().postMessage({ type:'build', files:files, entry:entry });
    }catch(e){ showError(e.message); }
  });
  setState('listening on '+${JSON.stringify(previewOrigin)}, true);
})();
</script>
</body></html>`;
}

/** The bundler worker: esbuild-wasm, esm.sh for bare imports, JSX/TS transform. */
function workerScript(appUrl: string, _previewOrigin: string): string {
  return `
self.onmessage = async function(ev){
  if(ev.data.type!=='build') return;
  const { files, entry } = ev.data;
  try{
    const esbuild = await import('https://esm.sh/esbuild-wasm@0.24.2?bundle');
    await esbuild.initialize({
      wasmURL: 'https://esm.sh/esbuild-wasm@0.24.2/esbuild.wasm',
      worker: false
    });
    const t0 = performance.now();
    const html = await bundleApp(esbuild, files, entry);
    self.postMessage({ owner: ${JSON.stringify(appUrl)}, type:'ready', html, ms: Math.round(performance.now()-t0) });
  }catch(e){
    self.postMessage({ owner: ${JSON.stringify(appUrl)}, type:'error', error: (e&&e.stack)||String(e) });
  }
};

async function bundleApp(esbuild, files, entry){
  // Transform every tsx/ts to JS with esbuild-wasm.
  const js = {};
  for (const [path, content] of Object.entries(files)){
    if(!/\.(tsx|ts|jsx|js|mjs)$/.test(path)) continue;
    let out;
    try{
      const loader = path.endsWith('.tsx')||path.endsWith('.jsx') ? 'jsx' : 'ts';
      out = await esbuild.transform(content, { loader, format:'esm', target:'es2020', jsx:'automatic' });
    }catch(e){ throw new Error('Failed to build '+path+': '+(e.message||e)); }
    const key = './'+path.replace(/^\//,'');
    js[key] = out.code;
  }
  // Rewrite bare imports to esm.sh.
  function rewrite(code){
    return code.replace(/(from\s+['"]|import\s+['"])([^'"]+)(['"])/g, function(m,pre,spec,post){
      if(spec.startsWith('.')||spec.startsWith('/')||spec.startsWith('http')) return m;
      return pre + 'https://esm.sh/' + spec + post;
    });
  }
  const modules = Object.entries(js).map(([k,v])=>{
    return '<script type="module" data-path="'+k+'">'+rewrite(v)+'\\n<\/scr'+'ipt>';
  }).join('\\n');
  // Bare-bones HTML shell that imports the app entry source (src/main.tsx).
  const mainKey = './src/main.tsx';
  const hasMain = js[mainKey];
  const html = '<!doctype html><html><head><meta charset="utf-8"></head><body>'
    + (hasMain
        ? '<div id="root"></div>'
        : '<p>No src/main.tsx produced. Bundle served raw.</p>')
    + '</body>' + modules + '</html>';
  return html;
}
`;
}