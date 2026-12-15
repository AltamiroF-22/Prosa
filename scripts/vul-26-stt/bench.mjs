// VUL-26: testar a transcrição (fala → texto) e a avaliação da pronúncia.
// Fora do app: não usa nada do core. Rodar da raiz do repositório:
//
//   node scripts/vul-26-stt/bench.mjs            (gera o áudio que faltar e roda os provedores com chave)
//   node scripts/vul-26-stt/bench.mjs --only=elevenlabs
//
// Chaves: lidas do apps/api/.env ou do ambiente.
//   ELEVENLABS_API_KEY   gera o áudio e testa o Scribe
//   OPENAI_API_KEY       testa gpt-4o-transcribe e gpt-4o-mini-transcribe
//   AZURE_SPEECH_KEY + AZURE_SPEECH_REGION   testa o Pronunciation Assessment
//
// O áudio vem da ElevenLabs em mp3 e é passado para webm/opus mono 48 kHz (o que o
// MediaRecorder do Chrome grava). É o webm que vai para cada provedor, sem converter;
// o Azure não aceita webm, então ele recebe WAV (PCM 16 kHz mono), pedido direto à ElevenLabs
// (`pcm_16000`): é o que o navegador mandaria no app, convertido por lá. Sem ffmpeg na máquina,
// só o Azure roda (`--only=azure`).
//
// Gravações de verdade: ponha `gravacoes/<id>.wav` (ex.: gravacoes/e1.wav, PCM 16 kHz mono) e
// ela entra no lugar da voz gerada, só no Azure.

import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ACCENT, ERRORS, VOICES } from './corpus.mjs'

const hasFfmpeg = (() => {
  try {
    execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
})()

const here = dirname(fileURLToPath(import.meta.url))
const audioDir = join(here, 'audio')
mkdirSync(audioDir, { recursive: true })

const env = { ...readEnv(join(here, '../../apps/api/.env')), ...process.env }
const only = process.argv.find((a) => a.startsWith('--only='))?.slice(7).split(',')
const ROUNDS = 1

// ---------- amostras ----------

const samples = []
for (const s of ACCENT) {
  samples.push({ id: `${s.id}-nativa`, cond: 'nativa', ref: s.ref, spoken: s.ref, tts: s.ref, voice: VOICES.nativa })
  samples.push({ id: `${s.id}-br_leve`, cond: 'br_leve', ref: s.ref, spoken: s.ref, tts: s.ref, voice: VOICES.br_leve })
  samples.push({ id: `${s.id}-br_forte`, cond: 'br_forte', ref: s.ref, spoken: s.ref, tts: s.heavy, voice: VOICES.br_forte })
}
for (const e of ERRORS) {
  samples.push({
    id: e.id, cond: 'erro', kind: e.kind, ref: e.ref,
    spoken: e.heavy ? e.ref : e.spoken, tts: e.spoken,
    voice: e.heavy ? VOICES.br_forte : VOICES.erro, shows: e.shows, hides: e.hides, target: e.target,
  })
}

// ---------- gerar o áudio ----------

async function tts(s, format) {
  const r = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${s.voice}?output_format=${format}`, {
    method: 'POST',
    headers: { 'xi-api-key': need('ELEVENLABS_API_KEY'), 'content-type': 'application/json' },
    body: JSON.stringify({ text: s.tts, model_id: 'eleven_multilingual_v2' }),
  })
  if (!r.ok) throw new Error(`TTS ${s.id}: ${r.status} ${await r.text()}`)
  return Buffer.from(await r.arrayBuffer())
}

/** PCM 16 bits mono → WAV (só o cabeçalho de 44 bytes). */
function wavOf(pcm, rate = 16000) {
  const h = Buffer.alloc(44)
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVE', 8)
  h.write('fmt ', 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22)
  h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34)
  h.write('data', 36); h.writeUInt32LE(pcm.length, 40)
  return Buffer.concat([h, pcm])
}

const recDir = join(here, 'gravacoes')
for (const s of samples) {
  const rec = join(recDir, `${s.id}.wav`)
  s.real = existsSync(rec)
  s.wav = s.real ? rec : join(audioDir, `${s.id}.wav`)
  if (!existsSync(s.wav)) {
    writeFileSync(s.wav, wavOf(await tts(s, 'pcm_16000')))
    console.log('gerado', s.id, '(wav)')
  }
  s.seconds = (readFileSync(s.wav).length - 44) / 32000
  if (!hasFfmpeg) continue
  const mp3 = join(audioDir, `${s.id}.mp3`)
  if (!existsSync(mp3)) {
    writeFileSync(mp3, await tts(s, 'mp3_44100_128'))
    console.log('gerado', s.id)
  }
  s.webm = join(audioDir, `${s.id}.webm`)
  if (!existsSync(s.webm)) {
    ffmpeg(['-i', mp3, '-ac', '1', '-ar', '48000', '-c:a', 'libopus', '-b:a', '48k', s.webm])
  }
  s.seconds = Number(
    execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', s.webm]).toString(),
  )
}

// ---------- provedores ----------

const providers = [
  {
    name: 'elevenlabs/scribe_v2',
    key: 'ELEVENLABS_API_KEY',
    webm: true,
    run: (s) => scribe(s, 'scribe_v2'),
  },
  {
    name: 'elevenlabs/scribe_v1',
    key: 'ELEVENLABS_API_KEY',
    webm: true,
    run: (s) => scribe(s, 'scribe_v1'),
  },
  {
    name: 'openai/gpt-4o-transcribe',
    key: 'OPENAI_API_KEY',
    webm: true,
    run: (s) => openai(s, 'gpt-4o-transcribe'),
  },
  {
    name: 'openai/gpt-4o-mini-transcribe',
    key: 'OPENAI_API_KEY',
    webm: true,
    run: (s) => openai(s, 'gpt-4o-mini-transcribe'),
  },
  {
    name: 'openai/whisper-1',
    key: 'OPENAI_API_KEY',
    webm: true,
    run: (s) => openai(s, 'whisper-1'),
  },
  {
    name: 'azure/pronunciation',
    key: 'AZURE_SPEECH_KEY',
    run: (s) => azure(s),
  },
]

async function scribe(s, model) {
  const form = new FormData()
  form.append('model_id', model)
  form.append('language_code', 'en')
  form.append('tag_audio_events', 'false')
  form.append('file', new Blob([readFileSync(s.webm)], { type: 'audio/webm' }), 'take.webm')
  const r = await fetch('https://api.elevenlabs.io/v1/speech-to-text', {
    method: 'POST',
    headers: { 'xi-api-key': env.ELEVENLABS_API_KEY },
    body: form,
  })
  if (!r.ok) throw new Error(`${r.status} ${(await r.text()).slice(0, 300)}`)
  const j = await r.json()
  return { text: j.text }
}

async function openai(s, model) {
  const form = new FormData()
  form.append('model', model)
  form.append('language', 'en')
  form.append('file', new Blob([readFileSync(s.webm)], { type: 'audio/webm' }), 'take.webm')
  const r = await fetch('https://api.openai.com/v1/audio/transcriptions', {
    method: 'POST',
    headers: { authorization: `Bearer ${env.OPENAI_API_KEY}` },
    body: form,
  })
  if (!r.ok) throw new Error(`${r.status} ${(await r.text()).slice(0, 300)}`)
  const j = await r.json()
  return { text: j.text }
}

async function azure(s) {
  const region = need('AZURE_SPEECH_REGION')
  const config = {
    ReferenceText: s.ref, // o que a pessoa deveria dizer
    GradingSystem: 'HundredMark',
    Granularity: 'Phoneme',
    Dimension: 'Comprehensive',
    EnableMiscue: true,
  }
  const url = `https://${region}.stt.speech.microsoft.com/speech/recognition/conversation/cognitiveservices/v1?language=en-US&format=detailed`
  const r = await fetch(url, {
    method: 'POST',
    headers: {
      'Ocp-Apim-Subscription-Key': env.AZURE_SPEECH_KEY,
      'Content-Type': 'audio/wav; codecs=audio/pcm; samplerate=16000',
      'Pronunciation-Assessment': Buffer.from(JSON.stringify(config)).toString('base64'),
      Accept: 'application/json',
    },
    body: readFileSync(s.wav),
  })
  if (!r.ok) throw new Error(`${r.status} ${(await r.text()).slice(0, 300)}`)
  const j = await r.json()
  const best = j.NBest?.[0]
  if (!best) return { text: '', raw: j }
  const pa = best.PronunciationAssessment ?? best
  return {
    text: best.Display ?? '',
    scores: {
      accuracy: pa.AccuracyScore, fluency: pa.FluencyScore,
      completeness: pa.CompletenessScore, pron: pa.PronScore,
    },
    words: (best.Words ?? []).map((w) => ({
      word: w.Word,
      accuracy: (w.PronunciationAssessment ?? w).AccuracyScore,
      error: (w.PronunciationAssessment ?? w).ErrorType,
      phonemes: (w.Phonemes ?? []).map((p) => `${p.Phoneme}:${(p.PronunciationAssessment ?? p).AccuracyScore}`).join(' '),
    })),
  }
}

// ---------- rodar ----------

const results = existsSync(join(here, 'results.json')) ? JSON.parse(readFileSync(join(here, 'results.json'), 'utf8')) : {}
for (const p of providers) {
  if (only && !only.some((o) => p.name.startsWith(o))) continue
  if (!env[p.key]) {
    console.log(`pulado ${p.name}: sem ${p.key}`)
    continue
  }
  if (p.webm && !hasFfmpeg) {
    console.log(`pulado ${p.name}: sem ffmpeg para o webm`)
    continue
  }
  const rows = []
  for (const s of samples) {
    for (let round = 0; round < ROUNDS; round++) {
      const t0 = performance.now()
      try {
        const out = await p.run(s)
        const ms = Math.round(performance.now() - t0)
        rows.push({ id: s.id, cond: s.cond, kind: s.kind, target: s.target, real: s.real, seconds: s.seconds, ms, ...out, ...score(s, out.text) })
        console.log(p.name, s.id, `${ms} ms`, JSON.stringify(out.text))
      } catch (err) {
        rows.push({ id: s.id, cond: s.cond, error: String(err.message ?? err) })
        console.log(p.name, s.id, 'ERRO', err.message)
      }
    }
  }
  results[p.name] = rows
}
writeFileSync(join(here, 'results.json'), JSON.stringify(results, null, 2))
summary(results)
if (results['azure/pronunciation']) pronunciation(results['azure/pronunciation'])

// ---------- notas ----------

function score(s, text) {
  const got = words(text ?? '')
  const out = { werRef: wer(words(s.ref), got) }
  if (s.cond === 'erro') {
    out.werSpoken = wer(words(s.spoken), got)
    const has = (w) => got.includes(w.toLowerCase().replace(/’/g, "'"))
    // Mostrou o erro: tem uma palavra do erro, ou não tem a palavra que a pessoa não disse.
    const showed = s.shows.length ? s.shows.some(has) : !s.hides.every(has)
    const hid = s.hides.every(has) && !s.shows.some(has)
    out.verdict = showed ? 'mostrou' : hid ? 'corrigiu' : 'outro'
  }
  return out
}

function summary(all) {
  console.log('\n=== resumo ===')
  for (const [name, rows] of Object.entries(all)) {
    const ok = rows.filter((r) => !r.error)
    const by = (c) => ok.filter((r) => r.cond === c)
    const avg = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN)
    const pct = (x) => `${(x * 100).toFixed(1)}%`
    const ms = ok.map((r) => r.ms).sort((a, b) => a - b)
    const errs = by('erro')
    console.log(
      `${name}: WER nativa ${pct(avg(by('nativa').map((r) => r.werRef)))} · br_leve ${pct(avg(by('br_leve').map((r) => r.werRef)))} · br_forte ${pct(avg(by('br_forte').map((r) => r.werRef)))}` +
        ` · erros mostrados ${errs.filter((r) => r.verdict === 'mostrou').length}/${errs.length}` +
        ` (corrigiu ${errs.filter((r) => r.verdict === 'corrigiu').length})` +
        ` · tempo mediana ${ms[Math.floor(ms.length / 2)]} ms, p90 ${ms[Math.floor(ms.length * 0.9)]} ms` +
        ` · falhas ${rows.length - ok.length}`,
    )
  }
}

/**
 * A nota por palavra serve? Para cada frase: a nota geral e as palavras abaixo de 80 (ou com
 * omissão/inserção). Nas frases com erro, a palavra `target` deveria ser a mais baixa.
 */
function pronunciation(rows) {
  console.log('\n=== azure: pronúncia por palavra ===')
  const avg = (xs) => (xs.length ? (xs.reduce((a, b) => a + b, 0) / xs.length).toFixed(0) : '-')
  for (const c of ['nativa', 'br_leve', 'br_forte', 'erro']) {
    const rs = rows.filter((r) => !r.error && r.cond === c)
    console.log(`${c}: nota média ${avg(rs.map((r) => r.scores?.pron ?? 0))}, precisão ${avg(rs.map((r) => r.scores?.accuracy ?? 0))}`)
  }
  let hit = 0
  let total = 0
  for (const r of rows) {
    if (r.error) continue
    const low = (r.words ?? []).filter((w) => w.accuracy < 80 || (w.error && w.error !== 'None'))
    const fmt = (w) => `${w.word} ${w.accuracy ?? '-'}${w.error && w.error !== 'None' ? ` (${w.error})` : ''}`
    let mark = ''
    if (r.target) {
      total++
      const norm = (x) => x.toLowerCase().replace(/[’]/g, "'").replace(/[^a-z']/g, '')
      const ws = r.words ?? []
      const t = ws.find((w) => norm(w.word) === norm(r.target))
      const min = Math.min(...ws.map((w) => w.accuracy ?? 100))
      const flagged = t && (t.accuracy < 80 || (t.error && t.error !== 'None') || t.accuracy === min)
      if (flagged) hit++
      mark = ` → alvo "${r.target}": ${t ? fmt(t) : 'não veio'} ${flagged ? 'APONTOU' : 'passou'}`
    }
    console.log(`  ${r.id}${r.real ? ' (gravação)' : ''} [${r.scores?.pron ?? '-'}] ${low.map(fmt).join(', ') || 'tudo ≥ 80'}${mark}`)
  }
  console.log(`erros apontados na palavra certa: ${hit}/${total}`)
}

function words(t) {
  return t
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[^a-z0-9' ]+/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
}

function wer(ref, hyp) {
  const d = Array.from({ length: ref.length + 1 }, (_, i) => [i, ...Array(hyp.length).fill(0)])
  for (let j = 1; j <= hyp.length; j++) d[0][j] = j
  for (let i = 1; i <= ref.length; i++)
    for (let j = 1; j <= hyp.length; j++)
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (ref[i - 1] === hyp[j - 1] ? 0 : 1))
  return d[ref.length][hyp.length] / ref.length
}

function ffmpeg(args) {
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...args])
}

function need(name) {
  if (!env[name]) throw new Error(`falta ${name}`)
  return env[name]
}

function readEnv(path) {
  if (!existsSync(path)) return {}
  const out = {}
  for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/)
    if (m && m[2]) out[m[1]] = m[2].replace(/^["']|["']$/g, '')
  }
  return out
}
