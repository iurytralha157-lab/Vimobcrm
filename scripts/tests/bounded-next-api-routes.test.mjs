import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'
import ts from 'typescript'

const root = new URL('../../', import.meta.url)
const read = path => readFileSync(new URL(path, root), 'utf8')

function load(path, dependencies = {}, extra = {}) {
  const commonJsModule = { exports: {} }
  const compiled = ts.transpileModule(read(path), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText
  vm.runInNewContext(compiled, {
    module: commonJsModule, exports: commonJsModule.exports, require: key => {
      assert.ok(Object.hasOwn(dependencies, key), 'Unexpected dependency ' + key)
      return dependencies[key]
    },
    Request, Response, TextDecoder, Buffer, ...extra,
  }, { filename: path })
  return commonJsModule.exports
}

const limit = load('lib/security/limited-request-body.ts')
const schema = { safeParse: data => ({ success: true, data }) }
const secret = 'synthetic-mail-test-secret'

function help(authorized) {
  return load('app/api/internal/help-fallback/search/route.ts', {
    '@/lib/help/help-fallback-route.server': {
      helpFallbackJSON: (body, status = 200) => Response.json(body, { status }),
      requireAuthenticatedHelpFallback: async () => authorized,
      unauthorizedHelpFallbackResponse: () => Response.json({}, { status: 401 }),
    },
    '@/lib/help/help-content.server': {
      searchBundledAuthenticatedHelpArticles: query => [query],
    },
    '@/lib/security/limited-request-body': limit,
    '@/lib/validation': { helpSearchInputSchema: schema },
  }).POST
}

function email() {
  const dispatch = []
  const { POST } = load('app/api/email/send/route.ts', {
    '@/lib/api/email': {
      createEmailAPIResponse: result => result,
      getEmailAPIStatus: () => 200,
      sendEmail: async request => { dispatch.push(request); return { ok: true } },
    },
    '@/lib/security/limited-request-body': limit,
    '@/lib/validation/email': { emailSendRequestSchema: schema },
    crypto: { timingSafeEqual: (a, b) => a.equals(b) },
  }, { process: { env: { EMAIL_INTERNAL_SECRET: secret } } })
  return { POST, dispatch }
}

function chunked(headers) {
  let cancelled = false
  let sent = 0
  const input = new ReadableStream({
    pull(controller) {
      if (++sent <= 33) controller.enqueue(new Uint8Array(4096))
      else controller.close()
    },
    cancel() { cancelled = true },
  })
  return {
    request: new Request('http://fixture.invalid', { method: 'POST', headers, body: input, duplex: 'half' }),
    wasStopped: () => cancelled && sent < 33,
  }
}

test('help and email authenticate before reading a body', async () => {
  const request = { headers: new Headers(), get body() { throw new Error('unauthorized body was read') } }
  assert.equal((await help(false)(request)).status, 401)
  assert.equal((await email().POST(request)).status, 401)
})

test('bounded help and email accept valid requests and stop oversized streaming bodies', async () => {
  const emailHeaders = { 'x-email-internal-secret': secret }
  const mail = email()
  for (const [post, headers] of [[help(true), {}], [mail.POST, emailHeaders]]) {
    const oversized = chunked(headers)
    assert.equal((await post(oversized.request)).status, 413)
    assert.ok(oversized.wasStopped())
    const invalid = new Request('http://fixture.invalid', { method: 'POST', headers, body: 'not JSON' })
    assert.equal((await post(invalid)).status, 400)
  }
  const payload = { query: 'saudação sintética', limit: 3 }
  const helpResponse = await help(true)(new Request('http://fixture.invalid', { method: 'POST', body: JSON.stringify(payload) }))
  assert.deepEqual(await helpResponse.json(), { data: [payload.query] })
  assert.equal(mail.dispatch.length, 0)
  const mailResponse = await mail.POST(new Request('http://fixture.invalid', { method: 'POST', headers: emailHeaders, body: JSON.stringify(payload) }))
  assert.equal(mailResponse.status, 200)
  assert.equal(mail.dispatch.length, 1)
})

for (const [functionName, method, code] of [
  ['firecrawl-scrape', 'POST', 'firecrawl_connector_retired'],
  ['telephony-recording-proxy', 'GET', 'telephony_recording_proxy_retired'],
]) {
  test(`${functionName} does not read credentials, body or call a provider after retirement`, async () => {
    let handle
    load(`supabase/functions/${functionName}/index.ts`, {}, {
      Deno: { get env() { throw new Error('retired handler read environment') }, serve: callback => { handle = callback } },
      fetch: () => { throw new Error('retired handler contacted a provider') },
    })
    assert.equal((await handle({ method: 'OPTIONS' })).status, 204)
    const response = await handle({ method, get body() { throw new Error('retired handler read body') } })
    assert.equal(response.status, 410)
    assert.equal((await response.json()).code, code)
  })
}
