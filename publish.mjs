// Publicerar de incheckade filerna (git HEAD) som en ny commit på GitHub via
// API:t. GitHub Pages serverar sedan docs/ från main-grenen.
//
//   BM_GITHUB_HEADER=/sökväg/till/headerfil node publish.mjs ägare/repo
//
// Headerfilen ska innehålla en enda rad: "Authorization: Bearer <token>".
// Den skrivs aldrig ut.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

export function parseHeader (text) {
  const lines = text.split(/\r?\n/).filter((l) => l.trim())
  const m = lines.length === 1 ? /^(Authorization):\s*(\S.*)$/i.exec(lines[0].trim()) : null
  if (!m) throw new Error('Headerfilen ska innehålla exakt en rad på formen "Authorization: ..."')
  return [m[1], m[2]]
}

export function treeEntry (path, sha) {
  return { path, mode: '100644', type: 'blob', sha }
}

async function main () {
  const repo = process.argv[2]
  if (!repo) throw new Error('Ange ägare/repo')
  const headerFile = process.env.BM_GITHUB_HEADER
  if (!headerFile) throw new Error('Sätt BM_GITHUB_HEADER till filen med Authorization-headern')
  const [name, value] = parseHeader(readFileSync(headerFile, 'utf8'))
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim()

  if (git('status', '--porcelain')) throw new Error('Arbetskatalogen har ändringar som inte är incheckade')
  const built = git('show', 'HEAD:docs/index.html')
  if (built !== readFileSync('docs/index.html', 'utf8').trim()) throw new Error('docs/index.html skiljer sig från HEAD')

  const api = async (method, path, body) => {
    const res = await fetch(`https://api.github.com/repos/${repo}${path}`, {
      method,
      headers: { [name]: value, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'bortamatchen-publish' },
      body: body ? JSON.stringify(body) : undefined
    })
    if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${(await res.text()).slice(0, 300)}`)
    return res.json()
  }

  const parent = (await api('GET', '/git/ref/heads/main')).object.sha
  const files = git('ls-files').split('\n')
  const tree = []
  for (const path of files) {
    const blob = await api('POST', '/git/blobs', { content: readFileSync(path).toString('base64'), encoding: 'base64' })
    tree.push(treeEntry(path, blob.sha))
  }
  // Utan base_tree ersätter trädet allt som fanns förut.
  const newTree = await api('POST', '/git/trees', { tree })
  const parentTree = (await api('GET', `/git/commits/${parent}`)).tree.sha
  if (newTree.sha === parentTree) {
    console.log('Inget att publicera – GitHub har redan samma innehåll.')
    return
  }
  const message = git('log', '-1', '--format=%B')
  const commit = await api('POST', '/git/commits', { message, tree: newTree.sha, parents: [parent] })
  await api('PATCH', '/git/refs/heads/main', { sha: commit.sha })
  console.log(`Publicerade ${files.length} filer till ${repo} som ${commit.sha.slice(0, 7)} (lokalt ${git('rev-parse', '--short', 'HEAD')})`)
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch((e) => {
    console.error('Fel: ' + e.message)
    process.exit(1)
  })
}
