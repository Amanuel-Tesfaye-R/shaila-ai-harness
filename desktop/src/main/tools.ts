import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, resolve } from 'node:path'
import type { ToolsService } from '@deepseek-ai/dsh-tools'

function resolveTargetPath(workspaceDir: string, inputPath: string): string {
  return isAbsolute(inputPath) ? inputPath : resolve(workspaceDir, inputPath)
}

function textOutput(schema: Record<string, unknown>) {
  return {
    schema,
    render: (_args: unknown, value: unknown) => [
      {
        type: 'text' as const,
        text: typeof value === 'string' ? value : JSON.stringify(value, null, 2),
      },
    ],
  }
}

export function registerWorkspaceTools(tools: ToolsService, getWorkspaceDir: () => string): () => void {
  const disposers: Array<() => void> = []

  disposers.push(
    tools.register({
      name: 'list_dir',
      description: 'List files and subdirectories inside a directory (defaults to the active workspace directory).',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Relative or absolute directory path.' },
        },
      },
      output: textOutput({ type: 'string' }),
      isConcurrencySafe: () => true,
      async execute(rawArgs) {
        const args = (rawArgs && typeof rawArgs === 'object' ? rawArgs : {}) as { path?: string }
        const dir = resolveTargetPath(getWorkspaceDir(), args.path || '.')
        if (!existsSync(dir)) return `Directory not found: ${dir}`
        const entries = readdirSync(dir, { withFileTypes: true }).slice(0, 200)
        return entries
          .map((e) => `${e.isDirectory() ? '[DIR]' : '[FILE]'} ${e.name}`)
          .join('\n')
      },
    }),
  )

  disposers.push(
    tools.register({
      name: 'read_file',
      description: 'Read UTF-8 text contents from a file in the workspace or on disk.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'File path to read.' },
          startLine: { type: 'integer', description: 'Optional 1-based start line.' },
          endLine: { type: 'integer', description: 'Optional 1-based end line.' },
        },
        required: ['path'],
      },
      output: textOutput({ type: 'string' }),
      isConcurrencySafe: () => true,
      async execute(rawArgs) {
        const args = (rawArgs && typeof rawArgs === 'object' ? rawArgs : {}) as {
          path?: string
          startLine?: number
          endLine?: number
        }
        if (!args.path) throw new Error('path is required')
        const target = resolveTargetPath(getWorkspaceDir(), args.path)
        if (!existsSync(target) || statSync(target).isDirectory()) {
          return `File not found: ${target}`
        }
        const lines = readFileSync(target, 'utf8').split(/\r?\n/)
        const start = Math.max(1, args.startLine ?? 1)
        const end = Math.min(lines.length, args.endLine ?? start + 300)
        return lines
          .slice(start - 1, end)
          .map((line, i) => `${start + i}: ${line}`)
          .join('\n')
      },
    }),
  )

  disposers.push(
    tools.register({
      name: 'write_file',
      description: 'Create or overwrite a UTF-8 text file in the workspace.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'File path to write.' },
          content: { type: 'string', description: 'Full text content to write.' },
        },
        required: ['path', 'content'],
      },
      output: textOutput({ type: 'string' }),
      async execute(rawArgs) {
        const args = (rawArgs && typeof rawArgs === 'object' ? rawArgs : {}) as {
          path?: string
          content?: string
        }
        if (!args.path || typeof args.content !== 'string') {
          throw new Error('path and content are required')
        }
        const target = resolveTargetPath(getWorkspaceDir(), args.path)
        mkdirSync(dirname(target), { recursive: true })
        writeFileSync(target, args.content, 'utf8')
        return `Wrote ${args.content.length} chars to ${target}`
      },
    }),
  )

  disposers.push(
    tools.register({
      name: 'run_command',
      description: 'Run a PowerShell command inside the active workspace directory.',
      parameters: {
        type: 'object',
        properties: {
          command: { type: 'string', description: 'PowerShell command to run.' },
        },
        required: ['command'],
      },
      output: textOutput({ type: 'string' }),
      async execute(rawArgs, exec) {
        const args = (rawArgs && typeof rawArgs === 'object' ? rawArgs : {}) as { command?: string }
        const cmd = args.command
        if (!cmd) throw new Error('command is required')
        const cwd = getWorkspaceDir()
        return await new Promise<string>((resolvePromise) => {
          const shellBin = process.platform === 'win32' ? 'powershell.exe' : 'sh'
          const shellArgs =
            process.platform === 'win32'
              ? ['-NoProfile', '-Command', cmd]
              : ['-c', cmd]
          const child = spawn(shellBin, shellArgs, {
            cwd,
            windowsHide: true,
            stdio: ['ignore', 'pipe', 'pipe'],
          })
          let stdout = ''
          let stderr = ''
          const abortHandler = () => {
            child.kill()
          }
          exec.signal.addEventListener('abort', abortHandler, { once: true })
          child.stdout.on('data', (d: Buffer) => {
            stdout += d.toString('utf8')
          })
          child.stderr.on('data', (d: Buffer) => {
            stderr += d.toString('utf8')
          })
          child.once('close', (code: number | null) => {
            exec.signal.removeEventListener('abort', abortHandler)
            const combined = [stdout.trim(), stderr.trim()].filter(Boolean).join('\n')
            resolvePromise(`Exit ${code ?? 0}\n${combined.slice(0, 12000)}`)
          })
          child.once('error', (err: Error) => {
            exec.signal.removeEventListener('abort', abortHandler)
            resolvePromise(`Failed to spawn: ${err.message}`)
          })
        })
      },
    }),
  )

  return () => {
    for (const dispose of disposers) dispose()
  }
}
