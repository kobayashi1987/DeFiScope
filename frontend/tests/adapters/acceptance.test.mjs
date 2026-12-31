import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import ts from 'typescript'

const read = path => readFileSync(path, 'utf8')
const json = path => JSON.parse(read(path))

test('CGA01 installed direct dependencies and lock agree with approved exact pins', () => {
  const pkg = json('package.json')
  const lock = json('package-lock.json').packages
  for (const [name, version] of Object.entries({ ...pkg.dependencies, ...pkg.devDependencies })) {
    const path = 'node_modules/' + name
    assert.equal(json(path + '/package.json').version, version, name)
    assert.equal(lock[path].version, version, name)
  }
  assert.equal(pkg.dependencies.viem, '2.58.15')
  assert.equal(pkg.dependencies.react, '19.2.9')
  assert.equal(pkg.dependencies.wagmi, undefined)
  assert.equal(pkg.overrides['viem@2.58.15'].ws, '8.23.4')
})

test('CGA25 frontend source graph has no cycles, remote endpoints or wallet write methods', () => {
  const files = readdirSync('src', { recursive: true }).filter(path => /\.tsx?$/.test(path))
  const done = new Set()
  const visiting = new Set()
  function visit(file) {
    if (done.has(file)) return
    assert.ok(!visiting.has(file), 'Circular reference to ' + file)
    visiting.add(file)
    const source = read(file)
    assert.doesNotMatch(source, /https?:\/\/(?!127\.0\.0\.1:8545["'])|wss?:\/\//i, file)
    assert.doesNotMatch(source, /eth_send|eth_sign|personal_sign|wallet_(?:switch|add|send)|signTransaction|writeContract|privateKeyToAccount|mnemonicToAccount/i, file)
    for (const { fileName } of ts.preProcessFile(source, true, true).importedFiles) {
      if (!fileName.startsWith('.') || fileName.endsWith('.css')) continue
      const target = ts.resolveModuleName(fileName, file, {
        moduleResolution: ts.ModuleResolutionKind.Bundler, jsx: ts.JsxEmit.ReactJSX,
      }, ts.sys).resolvedModule
      assert.ok(target, fileName)
      visit(target.resolvedFileName)
    }
    visiting.delete(file)
    done.add(file)
  }
  for (const name of files) visit(resolve('src', name))
  assert.equal(done.size, files.length)
})
