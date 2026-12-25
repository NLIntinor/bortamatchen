// Kör delarna samtidigt och misslyckas om någon av dem gör det.
import { spawn } from 'node:child_process'
const codes = await Promise.all(['natet', 'resan', 'omstart'].map((part) => new Promise((resolve) => {
  let log = ''
  const p = spawn(process.execPath, ['e2e/play.mjs', part])
  p.stdout.on('data', (d) => { log += d })
  p.stderr.on('data', (d) => { log += d })
  p.on('close', (code) => {
    console.log(`== ${part} (${code})\n${log}`)
    resolve(code ?? 1)
  })
})))
process.exit(Math.max(...codes))
