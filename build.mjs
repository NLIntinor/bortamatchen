// Bygger spelet till docs/: en fristående sida och en liten service worker
// som gör att den går att öppna utan täckning. GitHub Pages serverar docs/.
import { build } from 'esbuild'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'

const js = await build({ entryPoints: ['js/app.js'], bundle: true, minify: true, format: 'iife', target: 'es2021', write: false, legalComments: 'inline' })
const css = await build({ entryPoints: ['src/style.css'], minify: true, write: false })
const { version } = JSON.parse(readFileSync('package.json', 'utf8'))

const html = readFileSync('src/index.html', 'utf8')
  .replace('/*__CSS__*/', () => css.outputFiles[0].text.trim())
  .replace('/*__JS__*/', () => js.outputFiles[0].text.replace(/<\/script/gi, '<\\/script').trim())
  .replace('__VERSION__', version)
if (/__CSS__|__JS__|__VERSION__/.test(html)) throw new Error('En platshållare blev inte ersatt')
mkdirSync('docs', { recursive: true })
writeFileSync('docs/index.html', html)
writeFileSync('docs/sw.js', readFileSync('src/sw.js', 'utf8').replace('__VERSION__', version))
console.log(`docs/index.html ${(html.length / 1024).toFixed(0)} kB (v${version})`)
