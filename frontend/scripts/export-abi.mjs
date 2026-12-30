import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { loadArtifacts } from './deploy-local.mjs'

const output = new URL('../src/generated/abi.ts', import.meta.url)

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical)
  if (value && typeof value === 'object')
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]))
  return value
}

export function fingerprint(abis) {
  return 'sha256:' + createHash('sha256').update(JSON.stringify(canonical(abis))).digest('hex')
}

export function render(artifacts = loadArtifacts()) {
  const abis = { AMMPool: artifacts.pool.abi, DemoToken: artifacts.token.abi }
  const version = fingerprint(abis)
  const source = [
    '// Generated from Forge production artifacts by scripts/export-abi.mjs. Do not edit.',
    ...Object.entries(abis).map(([name, abi]) =>
      'export const ' + name + 'Abi = ' + JSON.stringify(abi, null, 2) + ' as const;'),
    'export const abiVersion = "' + version + '" as const;',
    '',
  ].join('\n')
  return { source, version }
}

export function checkExport(artifacts) {
  const { source, version } = render(artifacts)
  if (readFileSync(output, 'utf8') !== source) throw new Error('Stale ABI export. Regenerate from Forge.')
  return version
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  if (process.argv.length === 2) writeFileSync(output, render().source)
  else if (process.argv.length !== 3 || process.argv[2] !== '--check') throw new Error('Expected --check or no arguments')
  console.log(checkExport())
}
