import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, relative, resolve } from 'node:path'
import ts from 'typescript'

const files = new Map()
for (const folder of ['domain', 'ports']) {
  const root = resolve('src', folder)
  for (const path of readdirSync(root, { recursive: true }).filter(name => name.endsWith('.ts'))) {
    const file = resolve(root, path)
    files.set(file, ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.ES2022, true))
  }
}

test('FE46-02 domain imports only domain, ports import domain types, graph is acyclic', () => {
  const active = new Set()
  const done = new Set()
  function visit(file) {
    assert(!active.has(file), 'Cycle at ' + file)
    if (done.has(file)) return
    active.add(file)
    const source = files.get(file)
    assert(source, 'Unexpected dependency ' + file)
    const port = relative(resolve('src'), file).startsWith('ports/')
    function walk(node) {
      if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
        const spec = node.moduleSpecifier
        if (spec) {
          assert.match(spec.text, /^\.{1,2}\//)
          if (port) assert(node.importClause?.isTypeOnly || node.isTypeOnly)
          const target = resolve(dirname(file), spec.text.replace(/\.js$/, '.ts'))
          assert(relative(resolve('src'), target).startsWith('domain/'), target)
          visit(target)
        }
      }
      assert(!ts.isImportTypeNode(node) && !ts.isImportEqualsDeclaration(node))
      assert.notEqual(node.kind, ts.SyntaxKind.ImportKeyword)
      if (ts.isIdentifier(node)) assert(!['Date','fetch','require','process','globalThis','document',
        'window','localStorage','sessionStorage','performance','crypto','random','eval'].includes(node.text),
      'Forbidden core identifier ' + node.text)
      ts.forEachChild(node, walk)
    }
    walk(source)
    active.delete(file)
    done.add(file)
  }
  for (const file of files.keys()) visit(file)
})

test('FE46-06 six ports are interface contracts only', () => {
  const ports = []
  for (const [file, source] of files) {
    if (!relative(resolve('src'), file).startsWith('ports/')) continue
    for (const node of source.statements) {
      if (ts.isImportDeclaration(node) || ts.isTypeAliasDeclaration(node)) continue
      assert(ts.isInterfaceDeclaration(node))
      ports.push(node.name.text)
    }
  }
  assert.deepEqual(ports.sort(), ['HistoryPort','MathPort','ReadPort','TrackerPort','WalletPort','WritePort'])
})
