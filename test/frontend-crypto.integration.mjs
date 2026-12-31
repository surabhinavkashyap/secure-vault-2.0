import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { createRequire } from 'node:module'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

globalThis.window = globalThis

const require = createRequire(import.meta.url)
const apiRequire = createRequire(new URL('../task-manager-api/package.json', import.meta.url))
const { createApp } = require('../task-manager-api/app.js')
const mongoose = apiRequire('mongoose')
const { decryptVaultEntry, deriveVaultKey, encryptVaultEntry } = await import('../task-manager-frontend/src/crypto.js')

const mongoUri = process.env.MONGODB_URI
if (!mongoUri) {
  console.log('Skipping frontend crypto integration test: MONGODB_URI not set.')
  process.exit(0)
}

const testDbName = 'securevault-crypto-test-' + randomBytes(4).toString('hex')
const testUri = mongoUri.replace(/\/[^/?]+(\?|$)/, `/${testDbName}$1`)
const jwtSecret = 'test-secret-for-crypto-' + randomBytes(8).toString('hex')
const dataDirectory = mkdtempSync(join(tmpdir(), 'securevault-browser-crypto-'))
let server

try {
  const { app } = await createApp({ mongoUri: testUri, jwtSecret, frontendDirectory: join(dataDirectory, 'no-frontend') })
  server = app.listen(0, '127.0.0.1')
  await new Promise((resolve, reject) => { server.once('listening', resolve); server.once('error', reject) })
  const baseUrl = `http://127.0.0.1:${server.address().port}`
  const email = 'crypto-check@securevault.test'
  const masterPassword = 'Local-Only!Crypto-Check-2026'
  const registration = await fetch(`${baseUrl}/api/auth/register`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'Crypto Check', email, masterPassword }),
  })
  assert.equal(registration.status, 201)
  const { token } = await registration.json()
  const key = await deriveVaultKey(masterPassword, email)
  const original = {
    title: 'Example account', username: 'private@example.test', password: 'Unique!Vault-Secret-42',
    url: 'example.test', category: 'login', tags: ['qa', 'private'], favorite: true,
    notes: 'This entire value must remain encrypted.', passwordUpdatedAt: new Date().toISOString(),
  }
  const encrypted = await encryptVaultEntry(original, key)
  assert.equal(JSON.stringify(encrypted).includes(original.password), false)
  assert.equal(JSON.stringify(encrypted).includes(original.title), false)

  const createdResponse = await fetch(`${baseUrl}/api/vault`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(encrypted),
  })
  assert.equal(createdResponse.status, 201)
  const created = (await createdResponse.json()).entry
  const decrypted = await decryptVaultEntry(created, key)
  for (const field of ['title', 'username', 'password', 'url', 'category', 'notes']) assert.equal(decrypted[field], original[field])
  assert.deepEqual(decrypted.tags, original.tags)
  assert.equal(decrypted.favorite, true)
  console.log('Frontend encryption → API storage → browser decryption test passed.')
} finally {
  if (server) await new Promise((resolve) => server.close(resolve))
  try { await mongoose.connection.dropDatabase() } catch {}
  try { await mongoose.disconnect() } catch {}
  rmSync(dataDirectory, { recursive: true, force: true })
}
