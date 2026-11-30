import esbuild from 'esbuild'
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

const DESKTOP_ROOT = resolve(import.meta.dirname, '..')
const ENGINE_ROOT = resolve(DESKTOP_ROOT, '..', 'dsh-core-engine')

function collectEnginePackages() {
  const map = new Map()
  const scanDir = (dir) => {
    if (!existsSync(dir)) return
    const pkgPath = join(dir, 'package.json')
    if (existsSync(pkgPath)) {
      const manifest = JSON.parse(readFileSync(pkgPath, 'utf8'))
      if (manifest.name) {
        map.set(manifest.name, { dir, manifest })
      }
      return
    }
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory() && entry.name !== 'node_modules') {
        scanDir(join(dir, entry.name))
      }
    }
  }
  scanDir(join(ENGINE_ROOT, 'packages'))
  scanDir(join(ENGINE_ROOT, 'vendor'))
  return map
}

function resolveCandidate(basePath) {
  const candidates = [
    basePath,
    `${basePath}.ts`,
    `${basePath}.tsx`,
    `${basePath}.js`,
    join(basePath, 'index.ts'),
    join(basePath, 'index.js'),
  ]
  for (const c of candidates) {
    if (existsSync(c) && statSync(c).isFile()) return c
  }
  return null
}

function resolveSubpath(pkgInfo, subpath) {
  if (!subpath || subpath === '.') {
    return resolveCandidate(join(pkgInfo.dir, 'src', 'index.ts')) ?? resolveCandidate(join(pkgInfo.dir, 'src'))
  }
  const clean = subpath.replace(/^\.\//, '')
  const exp = pkgInfo.manifest.exports
  if (exp && typeof exp === 'object') {
    const key = `./${clean}`
    const target = exp[key]
    const rawTarget = typeof target === 'string' ? target : target?.default ?? target?.import ?? target?.types
    if (typeof rawTarget === 'string') {
      const mapped = rawTarget
        .replace(/^\.\/lib\//, './src/')
        .replace(/\.d\.ts$/, '.ts')
        .replace(/\.js$/, '.ts')
      const resolved = resolveCandidate(join(pkgInfo.dir, mapped))
      if (resolved) return resolved
    }
  }
  const direct =
    resolveCandidate(join(pkgInfo.dir, clean)) ??
    resolveCandidate(join(pkgInfo.dir, 'src', clean))
  return direct
}

const enginePackages = collectEnginePackages()

const engineResolverPlugin = {
  name: 'dsh-core-engine-resolver',
  setup(build) {
    build.onResolve({ filter: /^@deepseek-ai\// }, (args) => {
      const parts = args.path.split('/')
      const pkgName = `${parts[0]}/${parts[1]}`
      const subpath = parts.length > 2 ? parts.slice(2).join('/') : ''
      const pkgInfo = enginePackages.get(pkgName)
      if (!pkgInfo) return null
      const target = resolveSubpath(pkgInfo, subpath)
      if (!target) {
        return {
          errors: [{ text: `Could not resolve ${args.path} inside ${pkgInfo.dir}` }],
        }
      }
      return { path: target }
    })
    build.onLoad({ filter: /packages[\\/]llm[\\/]llm[\\/]src[\\/]attribution\.ts$/ }, (args) => {
      const llmPkg = JSON.parse(readFileSync(join(ENGINE_ROOT, 'packages', 'llm', 'llm', 'package.json'), 'utf8'))
      const source = readFileSync(args.path, 'utf8').replace(
        "createRequire(import.meta.url)('../package.json') as { version: string }",
        JSON.stringify({ version: llmPkg.version ?? '0.1.0' }),
      )
      return { contents: source, loader: 'ts' }
    })
  },
}

mkdirSync(join(DESKTOP_ROOT, 'dist', 'main'), { recursive: true })
mkdirSync(join(DESKTOP_ROOT, 'dist', 'preload'), { recursive: true })

await esbuild.build({
  entryPoints: [join(DESKTOP_ROOT, 'src', 'main', 'index.ts')],
  outfile: join(DESKTOP_ROOT, 'dist', 'main', 'index.mjs'),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  sourcemap: true,
  nodePaths: [join(DESKTOP_ROOT, 'node_modules')],
  external: ['electron'],
  banner: {
    js: "import { createRequire as __dshCreateRequire } from 'node:module'; if (!globalThis.require) { globalThis.require = __dshCreateRequire(import.meta.url); }",
  },
  plugins: [engineResolverPlugin],
})

await esbuild.build({
  entryPoints: [join(DESKTOP_ROOT, 'src', 'preload', 'index.ts')],
  outfile: join(DESKTOP_ROOT, 'dist', 'preload', 'index.cjs'),
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  sourcemap: true,
  external: ['electron'],
})

console.log('Built Electron main and preload bundles.')
