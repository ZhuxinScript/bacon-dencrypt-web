import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import fs from 'node:fs/promises'
import { spawn } from 'node:child_process'
import { constants as fsConstants } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const PORT = Number(process.env.PORT || 8080)
// Kandidat lokasi binary native. Urutan = prioritas. BGDEOBF_BIN (env) selalu dicoba duluan.
const BIN_CANDIDATES = [...new Set([
  process.env.BGDEOBF_BIN,
  '/app/bin/bgdeobf',
  path.join(HERE, 'bin', 'bgdeobf'),
  path.join(HERE, '..', 'bin', 'bgdeobf'),
  path.join(HERE, '..', 'bacon-deobfuscation-main', 'target', 'release', 'bgdeobf'),
].filter(Boolean))]
let resolvedBin = null
async function isExecutable(file) {
  try {
    const st = await fs.stat(file)
    if (!st.isFile()) return false
    await fs.access(file, fsConstants.X_OK)
    return true
  } catch { return false }
}
async function resolveBin() {
  if (resolvedBin && await isExecutable(resolvedBin)) return resolvedBin
  resolvedBin = null
  for (const candidate of BIN_CANDIDATES) {
    if (await isExecutable(candidate)) { resolvedBin = candidate; return candidate }
  }
  return null
}
async function engineStatus() {
  const bin = await resolveBin()
  const luauDir = process.env.BGDEOBF_LUAU_DIR || (bin ? path.join(path.dirname(bin), 'lua_bin') : null)
  const luau = {}
  for (const name of ['luau', 'luau-ast', 'luau-compile']) {
    luau[name] = luauDir ? await isExecutable(path.join(luauDir, name)) : false
  }
  return { found: Boolean(bin), path: bin, searched: BIN_CANDIDATES, luauDir, luau }
}
function engineMissingMessage(status) {
  if (!status.found) {
    return 'Engine native bgdeobf tidak ditemukan di server. Backend harus di-deploy lewat Dockerfile (bukan build Node biasa) supaya binary Rust ikut ter-build. Lokasi yang dicek: ' + status.searched.join(', ')
  }
  const missing = Object.entries(status.luau).filter(([, ok]) => !ok).map(([n]) => n)
  return 'Tool Luau belum lengkap di ' + status.luauDir + ': ' + missing.join(', ') + ' tidak ditemukan.'
}
const MAX_BYTES = 3 * 1024 * 1024
const MAX_REQUEST = MAX_BYTES + 32 * 1024
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || '*').split(',').map(s => s.trim())
const jobsByIp = new Map()
let activeJobs = 0
const MAX_ACTIVE_JOBS = 2

function send(res, status, body, origin='') {
  res.writeHead(status, {
    'content-type':'application/json; charset=utf-8',
    'cache-control':'no-store',
    'x-content-type-options':'nosniff',
    'access-control-allow-origin': ALLOWED_ORIGINS.includes('*') || ALLOWED_ORIGINS.includes(origin) ? (origin || '*') : 'null',
    'access-control-allow-methods':'GET, POST, OPTIONS',
    'access-control-allow-headers':'content-type',
    'vary':'Origin'
  })
  res.end(JSON.stringify(body))
}
function readBody(req) {
  return new Promise((resolve,reject) => {
    let size=0, chunks=[]
    req.on('data', chunk => {
      size += chunk.length
      if (size > MAX_REQUEST) { reject(new Error('Request terlalu besar (maksimal 3 MB).')); req.destroy(); return }
      chunks.push(chunk)
    })
    req.on('end', () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))) }
      catch { reject(new Error('Body harus berupa JSON yang valid.')) }
    })
    req.on('error',reject)
  })
}
function runCli(bin, args, timeoutMs=300000) {
  return new Promise((resolve,reject) => {
    const luauDir=process.env.BGDEOBF_LUAU_DIR || path.join(path.dirname(bin),'lua_bin')
    const child=spawn(bin,args,{cwd:os.tmpdir(),env:{PATH:process.env.PATH || '/usr/bin:/bin',HOME:process.env.HOME || '/tmp',BGDEOBF_LUAU_DIR:luauDir},stdio:['ignore','pipe','pipe']})
    let stdout='',stderr='',finished=false
    const timer=setTimeout(()=>{child.kill('SIGKILL'); if(!finished){finished=true;reject(new Error('Proses melewati batas waktu 300 detik.'))}},timeoutMs)
    child.stdout.on('data',b=>{stdout+=b.toString(); if(stdout.length>5*1024*1024) child.kill('SIGKILL')})
    child.stderr.on('data',b=>{stderr+=b.toString(); if(stderr.length>128*1024) stderr=stderr.slice(-128*1024)})
    child.on('error',e=>{clearTimeout(timer);if(!finished){finished=true;reject(e && e.code==='ENOENT' ? new Error('Engine bgdeobf gagal dijalankan (ENOENT): '+bin+' hilang atau loader/library-nya tidak ada di image.') : e)}})
    child.on('close',(code,signal)=>{clearTimeout(timer);if(!finished){finished=true;resolve({code,signal,stdout,stderr})}})
  })
}
async function processRequest(req,res,mode,origin) {
  const engine=await engineStatus()
  if(!engine.found || Object.values(engine.luau).some(ok=>!ok)) {
    console.error('[engine]',JSON.stringify(engine))
    return send(res,503,{ok:false,code:'engine_missing',error:engineMissingMessage(engine)},origin)
  }
  const ip=req.socket.remoteAddress || 'unknown'
  const now=Date.now()
  const recent=(jobsByIp.get(ip)||[]).filter(t=>now-t<60000)
  if(recent.length>=8) return send(res,429,{ok:false,error:'Batas 8 proses per menit per alamat.'},origin)
  recent.push(now); jobsByIp.set(ip,recent)
  let body
  try { body=await readBody(req) } catch(e) { return send(res,400,{ok:false,error:e.message},origin) }
  if(typeof body.source!=='string' || !body.source.trim()) return send(res,400,{ok:false,error:'Source script wajib diisi.'},origin)
  if(Buffer.byteLength(body.source,'utf8')>MAX_BYTES) return send(res,413,{ok:false,error:'Ukuran script maksimal 3 MB.'},origin)
  const ext=String(body.filename||'script.lua').split('.').pop().toLowerCase()
  if(!['lua','luau','txt'].includes(ext)) return send(res,400,{ok:false,error:'Ekstensi yang didukung: .lua, .luau, .txt.'},origin)
  if (activeJobs >= MAX_ACTIVE_JOBS) return send(res,503,{ok:false,error:'Server sedang penuh. Coba lagi sebentar.'},origin)
  activeJobs++
  let dir
  try {
    dir=await fs.mkdtemp(path.join(os.tmpdir(),'bacon-web-'))
    const input=path.join(dir,`input.${ext}`)
    await fs.writeFile(input,body.source,{encoding:'utf8',flag:'wx'})
    const args=['--json','--quiet']
    if(mode==='detect') args.push('--detect')
    else {
      const options=body.options || {}
      if(options.annotate===true) args.push('--annotate')
      if(options.verify===false) args.push('--no-verify')
    }
    args.push(input)
    const run=await runCli(engine.path,args)
    let rows
    try { rows=JSON.parse(run.stdout) } catch { throw new Error((run.stderr||'Engine mengembalikan output yang tidak valid.').trim().slice(-700)) }
    if(!Array.isArray(rows) || !rows[0]) throw new Error('Engine tidak mengembalikan hasil.')
    const row=rows[0]
    if(!row.ok && mode!=='detect') return send(res,422,{ok:false,error:row.error || 'Deobfuscation gagal.',code:row.code || 'unknown'},origin)
    if(mode==='detect') return send(res,200,{ok:true,detection:row},origin)
    if(run.code!==0 && !row.ok) return send(res,422,{ok:false,error:row.error || 'Deobfuscation gagal.'},origin)
    if(!row.output) throw new Error('Engine tidak menghasilkan file output.')
    const output=await fs.readFile(row.output,'utf8')
    return send(res,200,{ok:true,output,info:row.info || null},origin)
  } catch(e) {
    console.error(`[${randomUUID()}]`,e)
    return send(res,500,{ok:false,error:e.message || 'Kesalahan internal backend.'},origin)
  } finally {
    if (dir) await fs.rm(dir,{recursive:true,force:true}).catch(()=>{})
    activeJobs=Math.max(0,activeJobs-1)
  }
}
const server=http.createServer(async(req,res)=>{
  const origin=req.headers.origin || ''
  if(req.method==='OPTIONS') { res.writeHead(204,{'access-control-allow-origin':ALLOWED_ORIGINS.includes('*')||ALLOWED_ORIGINS.includes(origin)?(origin||'*'):'null','access-control-allow-methods':'GET, POST, OPTIONS','access-control-allow-headers':'content-type','vary':'Origin'}); return res.end() }
  const url=new URL(req.url,'http://localhost')
  if(req.method==='GET' && url.pathname==='/health') { const engine=await engineStatus(); return send(res,200,{ok:true,service:'bacon-deobfuscator-api',engineReady:engine.found && Object.values(engine.luau).every(Boolean),engine},origin) }
  if(req.method==='POST' && url.pathname==='/api/deobfuscate') return processRequest(req,res,'deobfuscate',origin)
  if(req.method==='POST' && url.pathname==='/api/detect') return processRequest(req,res,'detect',origin)
  return send(res,404,{ok:false,error:'Not found'},origin)
})
server.listen(PORT,'0.0.0.0',async()=>{
  console.log(`Bacon API listening on ${PORT}`)
  const engine=await engineStatus()
  if(engine.found && Object.values(engine.luau).every(Boolean)) console.log(`[engine] bgdeobf OK: ${engine.path} (luau dir: ${engine.luauDir})`)
  else console.error('[engine] TIDAK SIAP:',engineMissingMessage(engine))
})
