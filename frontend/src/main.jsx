import React, { useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import './style.css'

const API = (import.meta.env.VITE_API_URL || '').trim().replace(/\/$/, '')
const MAX_BYTES = 3 * 1024 * 1024
const Icon = ({name, className=''}) => <span className={`material-symbols-rounded google-icon ${className}`} aria-hidden="true">{name}</span>

function App() {
  const [source, setSource] = useState('')
  const [filename, setFilename] = useState('untitled.lua')
  const [result, setResult] = useState('')
  const [info, setInfo] = useState(null)
  const [detection, setDetection] = useState(null)
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const [annotate, setAnnotate] = useState(false)
  const [verify, setVerify] = useState(true)
  const fileRef = useRef(null)
  const outputRef = useRef(null)

  const loadFile = async file => {
    if (!file) return
    const ext = file.name.split('.').pop().toLowerCase()
    if (!['lua','luau','txt'].includes(ext)) { setError('Format file harus .lua, .luau, atau .txt.'); return }
    if (file.size > MAX_BYTES) { setError('Ukuran file maksimal 3 MB.'); return }
    try {
      const text = await file.text()
      setSource(text); setFilename(file.name); setResult(''); setInfo(null); setDetection(null); setError(''); setStatus('File berhasil dimuat')
    } catch { setError('File tidak dapat dibaca.') }
  }
  const paste = async () => {
    try {
      const text = await navigator.clipboard.readText()
      if (!text) { setStatus('Clipboard kosong'); return }
      if (new Blob([text]).size > MAX_BYTES) { setError('Teks melebihi batas 3 MB.'); return }
      setSource(text); setFilename('pasted-script.lua'); setResult(''); setInfo(null); setError(''); setStatus('Script berhasil ditempel')
    } catch { setError('Akses clipboard ditolak browser. Paste langsung dengan Ctrl+V ke editor.') }
  }
  const run = async mode => {
    if (!source.trim()) { setError('Masukkan script atau upload file terlebih dahulu.'); return }
    if (new Blob([source]).size > MAX_BYTES) { setError('Ukuran script maksimal 3 MB.'); return }
    setBusy(true); setError(''); setResult(''); setInfo(null); setDetection(null); setStatus(mode === 'detect' ? 'Menganalisis script…' : 'Memproses deobfuscation…')
    try {
      if (!API) {
        throw new Error('URL backend belum diatur. Isi VITE_API_URL di Vercel dengan URL backend Docker (contoh: https://nama-api.up.railway.app), lalu redeploy frontend.')
      }
      let response
      try {
        response = await fetch(`${API}/api/${mode}`, {
        method:'POST', headers:{'Content-Type':'application/json'},
          body:JSON.stringify({source, filename, options:{annotate, verify}})
        })
      } catch (networkError) {
        throw new Error(`Tidak bisa menghubungi backend di ${API}. Pastikan service backend aktif, URL benar, dan ALLOWED_ORIGINS mengizinkan domain Vercel. Detail: ${networkError.message}`)
      }
      const contentType = response.headers.get('content-type') || ''
      if (!contentType.includes('application/json')) {
        const hint = response.status === 404
          ? ` Route /api/${mode} tidak ditemukan di host ${API}. Backend yang benar harus menjalankan backend/server.mjs melalui Docker, bukan deployment frontend Vercel.`
          : ` Backend mengirim respons non-JSON dari ${API}.`
        throw new Error(`Backend HTTP ${response.status}.${hint}`)
      }
      const data = await response.json().catch(() => ({}))
      if (!response.ok || !data.ok) throw new Error(data.error || `Backend error (${response.status})`)
      if (mode === 'detect') { setDetection(data.detection); setStatus('Analisis selesai') }
      else { setResult(data.output || ''); setInfo(data.info || null); setStatus('Deobfuscation selesai') }
    } catch (e) { setError(e.message || 'Gagal menghubungi backend.'); setStatus('Proses gagal') }
    finally { setBusy(false) }
  }
  const copy = async () => {
    try { await navigator.clipboard.writeText(result); setStatus('Hasil disalin ke clipboard') }
    catch { setError('Clipboard tidak tersedia. Pilih teks hasil lalu salin manual.') }
  }
  const download = () => {
    const blob = new Blob([result], {type:'text/plain;charset=utf-8'})
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href=url; a.download=(filename.replace(/\.(lua|luau|txt)$/i,'') || 'script') + '.deobf.lua'
    document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url)
  }
  const clear = () => { setSource(''); setResult(''); setInfo(null); setDetection(null); setError(''); setStatus('Editor dibersihkan'); setFilename('untitled.lua') }

  return <div className="app-shell">
    <header className="topbar">
      <a className="brand" href="#"><span className="brand-mark"><Icon name="code"/></span><span>BACON<span className="brand-light"> / WEB</span></span></a>
      <div className="top-meta"><span className="status-dot"></span><span>LU​​AU TOOLKIT</span><span className="top-version">v1.0</span></div>
    </header>
    <main className="main">
      <section className="hero">
        <div className="eyebrow"><span className="eyebrow-line"></span> SCRIPT ANALYSIS WORKSPACE</div>
        <h1>Make obfuscated code<br/><span>readable again.</span></h1>
        <p>Deobfuscate Bacon Guard / FORGE Luau scripts in a clean, focused workspace.</p>
      </section>
      <section className="workspace">
        <div className="panel editor-panel">
          <div className="panel-head">
            <div className="panel-title"><span className="panel-icon"><Icon name="description"/></span><div><strong>Source script</strong><small>INPUT</small></div></div>
            <div className="head-actions">
              <button className="button subtle small" onClick={paste} disabled={busy}><Icon name="content_paste"/> Paste</button>
              <button className="button subtle small" onClick={()=>fileRef.current?.click()} disabled={busy}><Icon name="upload"/> Upload</button>
              <input ref={fileRef} type="file" accept=".lua,.luau,.txt,text/plain" hidden onChange={e=>loadFile(e.target.files?.[0])}/>
            </div>
          </div>
          <div className="file-chip"><span className="file-dot"></span>{filename}<span className="file-size">{(new Blob([source]).size/1024).toFixed(1)} KB / 3072 KB</span></div>
          <textarea className="code-area" spellCheck="false" value={source} onChange={e=>{setSource(e.target.value);setResult('');setError('')}} placeholder="-- Paste your obfuscated Luau script here…&#10;-- or use Upload to select a .lua, .luau, or .txt file." />
          <div className="editor-foot"><span><Icon name="keyboard"/> Ctrl + V to paste</span><button className="text-button" onClick={clear} disabled={busy}><Icon name="close"/> Clear editor</button></div>
        </div>

        <div className="controls-row">
          <div className="options">
            <label className="toggle"><input type="checkbox" checked={annotate} onChange={e=>setAnnotate(e.target.checked)}/><span className="toggle-ui"></span><span>Annotate output</span></label>
            <label className="toggle"><input type="checkbox" checked={verify} onChange={e=>setVerify(e.target.checked)}/><span className="toggle-ui"></span><span>Verify output</span></label>
          </div>
          <div className="run-actions">
            <button className="button secondary" onClick={()=>run('detect')} disabled={busy}><Icon name="manage_search"/> Detect</button>
            <button className="button primary" onClick={()=>run('deobfuscate')} disabled={busy}>{busy?<Icon name="progress_activity" className="spin"/>:<Icon name="auto_awesome"/>} Deobfuscate <span className="button-arrow">→</span></button>
          </div>
        </div>

        {error && <div className="notice error"><Icon name="error"/><span>{error}</span><button onClick={()=>setError('')}><Icon name="close"/></button></div>}
        {status && !error && <div className="status-message"><span className={busy?'status-dot pulse':'status-dot'}></span>{status}</div>}
        {detection && <div className="panel detection-panel">
          <div className="panel-head"><div className="panel-title"><span className="panel-icon"><Icon name="manage_search"/></span><div><strong>Detection result</strong><small>STATIC ANALYSIS</small></div></div><span className={detection.supported?'tag success':'tag warning'}>{detection.supported?'SUPPORTED':'UNSUPPORTED'}</span></div>
          <div className="detection-body"><h3>{detection.label || detection.kind}</h3><p>{detection.detail}</p><div className="detection-meta"><span>Type: <b>{detection.kind}</b></span><span>Confidence: <b>{Math.round((detection.confidence || 0)*100)}%</b></span></div></div>
        </div>}
        <div className="panel output-panel" ref={outputRef}>
          <div className="panel-head">
            <div className="panel-title"><span className="panel-icon output-icon"><Icon name="check"/></span><div><strong>Deobfuscated output</strong><small>RESULT</small></div></div>
            <div className="head-actions">
              <button className="button subtle small" onClick={copy} disabled={!result}><Icon name="content_copy"/> Copy</button>
              <button className="button subtle small" onClick={download} disabled={!result}><Icon name="download"/> Download</button>
            </div>
          </div>
          {result ? <><div className="output-meta"><span className="success-dot"></span> Output ready <span className="output-count">{result.split('\n').length} lines</span></div><textarea className="code-area output-area" readOnly spellCheck="false" value={result}/></>
            : <div className="empty-output"><div className="empty-icon"><Icon name="code"/></div><strong>Your result will appear here</strong><span>Upload or paste a script, then select Deobfuscate.</span></div>}
          {info && <div className="info-strip"><Icon name="verified_user"/><span>{info.summary || (info.protos ? `${info.protos} prototypes processed` : 'Processing completed')}</span></div>}
        </div>
      </section>
      <footer><span>BUILT FOR LU​​AU ANALYSIS</span><span>ENGINE: BACON GUARD / FORGE</span></footer>
    </main>
  </div>
}
createRoot(document.getElementById('root')).render(<App/>)
