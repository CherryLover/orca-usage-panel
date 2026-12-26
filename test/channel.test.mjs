import assert from 'node:assert/strict'
import { test } from 'node:test'
import { gzipSync } from 'node:zlib'
import { collectRemote, parsePage } from '../src/worker/channel.mjs'

test('parsePage 容忍 Windows 终端行尾 \\r 和前后空白', () => {
  const b64 = gzipSync(JSON.stringify({ ok: true })).toString('base64')
  const page = parsePage(['  @@OUP abc123 BEGIN 0 1\r', `  ${b64}\r`, '@@OUP abc123 END 0\r'], 'abc123', 0)
  assert.deepEqual(page, { pages: 1, text: b64 })
})

test('win32 远程传输：移除 PSReadLine、收到 NEED 后分片上传并原生解压运行', async () => {
  const payload = { ok: true, machine: { hostname: 'win-demo', platform: 'win32' }, cells: [] }
  const b64 = gzipSync(JSON.stringify(payload)).toString('base64')
  const creates = []
  const sent = []
  let phase = 0
  const fake = {
    async create(cmd) { creates.push(cmd); return `h${creates.length}` },
    async send(h, text) { sent.push({ h, text }); phase = 2 },
    async read() {
      const nonce = creates.at(-1).match(/OUP ([0-9a-f]+) /)[1]
      if (phase === 0) { phase = 1; return ['PS C:\\Users\\demo> ...', `@@OUP ${nonce} NEED`] }
      return [`@@OUP ${nonce} BEGIN 0 1`, b64, `@@OUP ${nonce} END 0`]
    },
    async close() {}
  }

  const got = await collectRemote(fake, { tz: 'Asia/Shanghai', platform: 'win32' })
  assert.deepEqual(got, payload)
  assert.ok(creates[0].includes('Remove-Module PSReadLine'))
  assert.ok(creates[0].includes('.orca-remote'))
  assert.ok(!creates[0].includes('@@OUP'))
  assert.ok(sent.length >= 3)
  assert.ok(sent[0].text.includes('[IO.File]::WriteAllText'))
  assert.ok(sent.slice(1, -1).every((s) => s.text.includes('[IO.File]::AppendAllText')))
  assert.ok(sent.at(-1).text.includes('GzipStream'))
})
