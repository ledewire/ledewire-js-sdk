import { describe, it, expect, beforeAll, afterEach, afterAll, vi } from 'vitest'
import { HttpClient } from './http-client.js'
import {
  AuthError,
  ForbiddenError,
  InvalidCursorError,
  LedewireError,
  NotFoundError,
  RateLimitError,
  SpendCapReachedError,
} from './errors.js'
import { createTestServer, http, HttpResponse } from './test-utils/server.js'
import {
  errorResponseFixture,
  invalidCursorErrorFixture,
  spendCapReachedErrorFixture,
} from './test-utils/fixtures.js'

const BASE = 'https://api.ledewire.com'

const server = createTestServer()
beforeAll(() => {
  server.listen({ onUnhandledRequest: 'error' })
})
afterEach(() => {
  server.resetHandlers()
})
afterAll(() => {
  server.close()
})

function makeClient(overrides?: ConstructorParameters<typeof HttpClient>[0]) {
  return new HttpClient({ baseUrl: BASE, ...overrides })
}

describe('HttpClient.get', () => {
  it('returns parsed JSON on 200', async () => {
    server.use(http.get(`${BASE}/v1/test`, () => HttpResponse.json({ ok: true })))
    const result = await makeClient().get<{ ok: boolean }>('/v1/test')
    expect(result).toEqual({ ok: true })
  })

  it('appends string query params', async () => {
    let receivedUrl = ''
    server.use(
      http.get(`${BASE}/v1/test`, ({ request }) => {
        receivedUrl = request.url
        return HttpResponse.json({})
      }),
    )
    await makeClient().get('/v1/test', { foo: 'bar', page: '2' })
    expect(receivedUrl).toContain('foo=bar')
    expect(receivedUrl).toContain('page=2')
  })

  it('sends booleans as true/false and repeats array params once per item', async () => {
    let receivedUrl = ''
    server.use(
      http.get(`${BASE}/v1/test`, ({ request }) => {
        receivedUrl = request.url
        return HttpResponse.json({})
      }),
    )
    await makeClient().get('/v1/test', {
      bulk_licensable: true,
      'topics[]': ['sports', 'travel'],
      none: [],
    })
    const url = new URL(receivedUrl)
    expect(url.searchParams.get('bulk_licensable')).toBe('true')
    expect(url.searchParams.getAll('topics[]')).toEqual(['sports', 'travel'])
    expect(url.searchParams.has('none')).toBe(false)
  })

  it('coerces numeric params to strings and omits undefined values', async () => {
    let receivedUrl = ''
    server.use(
      http.get(`${BASE}/v1/test`, ({ request }) => {
        receivedUrl = request.url
        return HttpResponse.json({})
      }),
    )
    await makeClient().get('/v1/test', { page: 3, per_page: 25, omitted: undefined })
    expect(receivedUrl).toContain('page=3')
    expect(receivedUrl).toContain('per_page=25')
    expect(receivedUrl).not.toContain('omitted')
  })

  it('injects Bearer token when getAccessToken returns one', async () => {
    let receivedAuth = ''
    server.use(
      http.get(`${BASE}/v1/test`, ({ request }) => {
        receivedAuth = request.headers.get('Authorization') ?? ''
        return HttpResponse.json({})
      }),
    )
    const client = makeClient({ getAccessToken: () => 'my-token' })
    await client.get('/v1/test')
    expect(receivedAuth).toBe('Bearer my-token')
  })

  it('sends no Authorization header when getAccessToken returns null', async () => {
    let receivedAuth: string | null = 'initial'
    server.use(
      http.get(`${BASE}/v1/test`, ({ request }) => {
        receivedAuth = request.headers.get('Authorization')
        return HttpResponse.json({})
      }),
    )
    await makeClient().get('/v1/test')
    expect(receivedAuth).toBeNull()
  })
})

describe('HttpClient.get with { auth: false }', () => {
  it('does not send a stored token as an Authorization header', async () => {
    let receivedAuth: string | null = 'initial'
    server.use(
      http.get(`${BASE}/v1/test`, ({ request }) => {
        receivedAuth = request.headers.get('Authorization')
        return HttpResponse.json({ ok: true })
      }),
    )
    const client = makeClient({ getAccessToken: () => 'my-token' })
    await client.get('/v1/test', undefined, { auth: false })
    expect(receivedAuth).toBeNull()
  })

  it('does not call getAccessToken', async () => {
    server.use(http.get(`${BASE}/v1/test`, () => HttpResponse.json({ ok: true })))
    const getAccessToken = vi.fn(() => 'my-token')
    const client = makeClient({ getAccessToken })
    await client.get('/v1/test', undefined, { auth: false })
    expect(getAccessToken).not.toHaveBeenCalled()
  })

  it('does not call onUnauthorized on a 401, and maps it straight to AuthError', async () => {
    server.use(http.get(`${BASE}/v1/test`, () => HttpResponse.json({}, { status: 401 })))
    const onUnauthorized = vi.fn(() => 'new-token')
    const client = makeClient({ onUnauthorized })
    await expect(client.get('/v1/test', undefined, { auth: false })).rejects.toThrow(AuthError)
    expect(onUnauthorized).not.toHaveBeenCalled()
  })

  it('still behaves normally (sends token) with no options or { auth: true }', async () => {
    let receivedAuth: string | null = null
    server.use(
      http.get(`${BASE}/v1/test`, ({ request }) => {
        receivedAuth = request.headers.get('Authorization')
        return HttpResponse.json({ ok: true })
      }),
    )
    const client = makeClient({ getAccessToken: () => 'my-token' })
    await client.get('/v1/test', undefined, { auth: true })
    expect(receivedAuth).toBe('Bearer my-token')
  })

  it("surfaces the server's message, code and Retry-After on a 401", async () => {
    server.use(
      http.get(`${BASE}/v1/test`, () =>
        HttpResponse.json(errorResponseFixture(401, 'Invalid email or password'), {
          status: 401,
          headers: { 'Retry-After': '5' },
        }),
      ),
    )
    const err = await makeClient()
      .get('/v1/test', undefined, { auth: false })
      .catch((e: unknown) => e)
    expect(err).toBeInstanceOf(AuthError)
    expect(err).toMatchObject({
      message: 'Invalid email or password',
      code: 401,
      statusCode: 401,
      retryAfter: 5,
    })
  })
})

describe("HttpClient.get with { auth: 'optional' }", () => {
  /** Answers `status` to a request with a token and 200 to one without, recording each header. */
  function serveRefusingTokens(status: number) {
    const seen: (string | null)[] = []
    server.use(
      http.get(`${BASE}/v1/test`, ({ request }) => {
        const auth = request.headers.get('Authorization')
        seen.push(auth)
        return auth
          ? HttpResponse.json(errorResponseFixture(status, 'no'), { status })
          : HttpResponse.json({ ok: true })
      }),
    )
    return seen
  }

  it('sends the stored token', async () => {
    let receivedAuth: string | null = null
    server.use(
      http.get(`${BASE}/v1/test`, ({ request }) => {
        receivedAuth = request.headers.get('Authorization')
        return HttpResponse.json({ ok: true })
      }),
    )
    const client = makeClient({ getAccessToken: () => 'my-token' })
    await client.get('/v1/test', undefined, { auth: 'optional' })
    expect(receivedAuth).toBe('Bearer my-token')
  })

  it('sends no Authorization header when there is no token', async () => {
    const seen = serveRefusingTokens(401)
    await makeClient().get('/v1/test', undefined, { auth: 'optional' })
    expect(seen).toEqual([null])
  })

  it('sends the request anonymously when the token cannot be had', async () => {
    const seen = serveRefusingTokens(401)
    const client = makeClient({
      getAccessToken: () => Promise.reject(new AuthError('Token refresh failed')),
    })
    await expect(client.get('/v1/test', undefined, { auth: 'optional' })).resolves.toEqual({
      ok: true,
    })
    expect(seen).toEqual([null])
  })

  it.each([401, 403])(
    'retries once without the token on a %i, leaving the session alone',
    async (status) => {
      const seen = serveRefusingTokens(status)
      const onUnauthorized = vi.fn(() => 'new-token')
      const client = makeClient({ getAccessToken: () => 'my-token', onUnauthorized })
      await expect(client.get('/v1/test', undefined, { auth: 'optional' })).resolves.toEqual({
        ok: true,
      })
      expect(seen).toEqual(['Bearer my-token', null])
      expect(onUnauthorized).not.toHaveBeenCalled()
    },
  )

  it.each([429, 502])('does not retry a %i', async (status) => {
    const seen = serveRefusingTokens(status)
    const client = makeClient({ getAccessToken: () => 'my-token' })
    await expect(client.get('/v1/test', undefined, { auth: 'optional' })).rejects.toMatchObject({
      statusCode: status,
    })
    expect(seen).toEqual(['Bearer my-token'])
  })

  it('maps the error of the anonymous retry', async () => {
    server.use(http.get(`${BASE}/v1/test`, () => HttpResponse.json({}, { status: 403 })))
    const client = makeClient({ getAccessToken: () => 'my-token' })
    await expect(client.get('/v1/test', undefined, { auth: 'optional' })).rejects.toThrow(
      ForbiddenError,
    )
  })
})

describe('HttpClient.post with { auth: false }', () => {
  it('sends no Authorization header and passes body and params through', async () => {
    let receivedAuth: string | null = 'initial'
    let receivedBody: unknown
    let receivedUrl = ''
    server.use(
      http.post(`${BASE}/v1/test`, async ({ request }) => {
        receivedAuth = request.headers.get('Authorization')
        receivedBody = await request.json()
        receivedUrl = request.url
        return HttpResponse.json({ ok: true })
      }),
    )
    const getAccessToken = vi.fn(() => 'my-token')
    const client = makeClient({ getAccessToken })
    const result = await client.post('/v1/test', { a: 1 }, { page: 2 }, { auth: false })
    expect(result).toEqual({ ok: true })
    expect(receivedAuth).toBeNull()
    expect(receivedBody).toEqual({ a: 1 })
    expect(new URL(receivedUrl).searchParams.get('page')).toBe('2')
    expect(getAccessToken).not.toHaveBeenCalled()
  })

  it("makes one request on a 401 and rejects with the server's message", async () => {
    let calls = 0
    server.use(
      http.post(`${BASE}/v1/test`, () => {
        calls++
        return HttpResponse.json(errorResponseFixture(401, 'Invalid key or secret'), {
          status: 401,
        })
      }),
    )
    const onUnauthorized = vi.fn(() => 'new-token')
    const client = makeClient({ getAccessToken: () => 'my-token', onUnauthorized })
    const err = await client
      .post('/v1/test', { key: 'k' }, undefined, { auth: false })
      .catch((e: unknown) => e)
    expect(err).toBeInstanceOf(AuthError)
    expect((err as AuthError).message).toBe('Invalid key or secret')
    expect(calls).toBe(1)
    expect(onUnauthorized).not.toHaveBeenCalled()
  })
})

describe('HttpClient error mapping', () => {
  it('throws AuthError on 401', async () => {
    server.use(
      http.get(`${BASE}/v1/test`, () =>
        HttpResponse.json(errorResponseFixture(1001, 'Unauthorized'), { status: 401 }),
      ),
    )
    const client = makeClient({ onUnauthorized: () => null })
    await expect(client.get('/v1/test')).rejects.toThrow(AuthError)
  })

  it('throws ForbiddenError on 403', async () => {
    server.use(
      http.get(`${BASE}/v1/test`, () =>
        HttpResponse.json(errorResponseFixture(1002, 'Forbidden'), { status: 403 }),
      ),
    )
    await expect(makeClient().get('/v1/test')).rejects.toThrow(ForbiddenError)
  })

  it('throws NotFoundError on 404', async () => {
    server.use(
      http.get(`${BASE}/v1/test`, () =>
        HttpResponse.json(errorResponseFixture(1003, 'Not found'), { status: 404 }),
      ),
    )
    await expect(makeClient().get('/v1/test')).rejects.toThrow(NotFoundError)
  })

  it('throws LedewireError with statusCode for other HTTP errors', async () => {
    server.use(
      http.post(`${BASE}/v1/test`, () =>
        HttpResponse.json(errorResponseFixture(1004, 'Unprocessable'), { status: 422 }),
      ),
    )
    const err = await makeClient()
      .post('/v1/test', {})
      .catch((e: unknown) => e)
    expect(err).toBeInstanceOf(LedewireError)
    expect((err as LedewireError).statusCode).toBe(422)
    expect((err as LedewireError).message).toBe('Unprocessable')
  })

  it('passes error.type through to the thrown error', async () => {
    server.use(
      http.post(`${BASE}/v1/test`, () =>
        HttpResponse.json(errorResponseFixture(2001, 'Insufficient funds', 'insufficient_funds'), {
          status: 402,
        }),
      ),
    )
    const err = await makeClient()
      .post('/v1/test', {})
      .catch((e: unknown) => e)
    expect(err).toBeInstanceOf(LedewireError)
    expect((err as LedewireError).type).toBe('insufficient_funds')
  })

  it('leaves type undefined when the error body has none', async () => {
    server.use(
      http.get(`${BASE}/v1/test`, () =>
        HttpResponse.json(errorResponseFixture(1003, 'Not found'), { status: 404 }),
      ),
    )
    const err = await makeClient()
      .get('/v1/test')
      .catch((e: unknown) => e)
    expect((err as LedewireError).type).toBeUndefined()
  })

  it('throws SpendCapReachedError on 402 with error.type daily_spend_cap_reached', async () => {
    const fixture = spendCapReachedErrorFixture({
      cap_cents: 5000,
      spent_cents: 5000,
      remaining_cents: 0,
      resets_at: '2099-01-02T00:00:00Z',
      bulk_exempt: true,
    })
    server.use(http.post(`${BASE}/v1/test`, () => HttpResponse.json(fixture, { status: 402 })))
    const err = await makeClient()
      .post('/v1/test', {})
      .catch((e: unknown) => e)
    expect(err).toBeInstanceOf(SpendCapReachedError)
    expect(err).toBeInstanceOf(LedewireError)
    const spendCapErr = err as SpendCapReachedError
    expect(spendCapErr.statusCode).toBe(402)
    expect(spendCapErr.type).toBe('daily_spend_cap_reached')
    expect(spendCapErr.capCents).toBe(5000)
    expect(spendCapErr.spentCents).toBe(5000)
    expect(spendCapErr.remainingCents).toBe(0)
    expect(spendCapErr.resetsAt).toBe('2099-01-02T00:00:00Z')
    expect(spendCapErr.bulkExempt).toBe(true)
  })

  it('keeps generic LedewireError behaviour for other 402s', async () => {
    server.use(
      http.post(`${BASE}/v1/test`, () =>
        HttpResponse.json(errorResponseFixture(2002, 'Insufficient funds', 'insufficient_funds'), {
          status: 402,
        }),
      ),
    )
    const err = await makeClient()
      .post('/v1/test', {})
      .catch((e: unknown) => e)
    expect(err).not.toBeInstanceOf(SpendCapReachedError)
    expect(err).toBeInstanceOf(LedewireError)
    expect((err as LedewireError).statusCode).toBe(402)
    expect((err as LedewireError).type).toBe('insufficient_funds')
  })
})

describe('HttpClient 401 retry', () => {
  it('retries with new token after calling onUnauthorized', async () => {
    let callCount = 0
    server.use(
      http.get(`${BASE}/v1/test`, () => {
        callCount++
        if (callCount === 1) return HttpResponse.json({}, { status: 401 })
        return HttpResponse.json({ retried: true })
      }),
    )
    const client = makeClient({ onUnauthorized: () => 'new-token' })
    const result = await client.get<{ retried: boolean }>('/v1/test')
    expect(result).toEqual({ retried: true })
    expect(callCount).toBe(2)
  })

  it('throws AuthError when onUnauthorized returns null (no refresh token)', async () => {
    server.use(http.get(`${BASE}/v1/test`, () => HttpResponse.json({}, { status: 401 })))
    const client = makeClient({ onUnauthorized: () => null })
    await expect(client.get('/v1/test')).rejects.toThrow(AuthError)
  })

  it('throws AuthError when retried request also returns 401', async () => {
    // Always 401 - the retry gets another 401 which goes through throwApiError
    server.use(
      http.get(`${BASE}/v1/test`, () =>
        HttpResponse.json(errorResponseFixture(1001, 'Still unauthorized'), { status: 401 }),
      ),
    )
    const client = makeClient({ onUnauthorized: () => 'retry-token' })
    await expect(client.get('/v1/test')).rejects.toThrow(AuthError)
  })
})

describe('HttpClient.delete', () => {
  it('returns undefined on 204 No Content', async () => {
    server.use(http.delete(`${BASE}/v1/test/1`, () => new HttpResponse(null, { status: 204 })))
    await expect(makeClient().delete('/v1/test/1')).resolves.toBeUndefined()
  })
})

describe('HttpClient.put and .patch', () => {
  it('PUT sends the right method and body', async () => {
    let method = ''
    server.use(
      http.put(`${BASE}/v1/test/1`, ({ request }) => {
        method = request.method
        return HttpResponse.json({ updated: true })
      }),
    )
    const result = await makeClient().put<{ updated: boolean }>('/v1/test/1', { name: 'x' })
    expect(method).toBe('PUT')
    expect(result).toEqual({ updated: true })
  })

  it('PATCH sends the right method', async () => {
    let method = ''
    server.use(
      http.patch(`${BASE}/v1/test/1`, ({ request }) => {
        method = request.method
        return HttpResponse.json({ patched: true })
      }),
    )
    const result = await makeClient().patch<{ patched: boolean }>('/v1/test/1', { name: 'y' })
    expect(method).toBe('PATCH')
    expect(result).toEqual({ patched: true })
  })
})

describe('HttpClient non-JSON error body fallback', () => {
  it('uses response.statusText when the error body is not JSON', async () => {
    server.use(
      http.get(
        `${BASE}/v1/test`,
        () =>
          new HttpResponse('Internal Server Error', {
            status: 500,
            headers: { 'Content-Type': 'text/plain' },
          }),
      ),
    )
    const err = await makeClient()
      .get('/v1/test')
      .catch((e: unknown) => e)
    expect(err).toBeInstanceOf(LedewireError)
    expect((err as LedewireError).statusCode).toBe(500)
  })
})

describe('HttpClient defaults', () => {
  it('uses DEFAULT_BASE_URL when no baseUrl is configured', async () => {
    server.use(http.get('https://api.ledewire.com/v1/test', () => HttpResponse.json({ ok: true })))
    const client = new HttpClient()
    const result = await client.get<{ ok: boolean }>('/v1/test')
    expect(result).toEqual({ ok: true })
  })

  it('throws AuthError on 401 when no onUnauthorized handler is configured', async () => {
    server.use(http.get(`${BASE}/v1/test`, () => HttpResponse.json({}, { status: 401 })))
    // No onUnauthorized provided — default () => null returns null, throws AuthError
    await expect(makeClient().get('/v1/test')).rejects.toThrow(AuthError)
  })

  it('omits the query string entirely when all param values are undefined', async () => {
    let receivedUrl = ''
    server.use(
      http.get(`${BASE}/v1/test`, ({ request }) => {
        receivedUrl = request.url
        return HttpResponse.json({})
      }),
    )
    await makeClient().get('/v1/test', { only: undefined })
    expect(receivedUrl).toBe(`${BASE}/v1/test`)
  })
})

describe('HttpClient.getRaw', () => {
  it('returns the raw Response on 200', async () => {
    server.use(
      http.get(
        `${BASE}/v1/acquisitions/acq-id-1/corpus/download`,
        () =>
          new HttpResponse('binary-gzip-bytes', {
            headers: { 'Content-Type': 'application/gzip' },
          }),
      ),
    )
    const res = await makeClient().getRaw('/v1/acquisitions/acq-id-1/corpus/download')
    expect(res).toBeInstanceOf(Response)
    expect(res.status).toBe(200)
    expect(await res.text()).toBe('binary-gzip-bytes')
  })

  it('sends Accept: application/gzip, application/json', async () => {
    let receivedAccept = ''
    server.use(
      http.get(`${BASE}/v1/test`, ({ request }) => {
        receivedAccept = request.headers.get('Accept') ?? ''
        return new HttpResponse(null)
      }),
    )
    await makeClient().getRaw('/v1/test')
    expect(receivedAccept).toBe('application/gzip, application/json')
  })

  it('sends the Accept header the caller passes', async () => {
    let receivedAccept = ''
    server.use(
      http.get(`${BASE}/v1/test`, ({ request }) => {
        receivedAccept = request.headers.get('Accept') ?? ''
        return new HttpResponse(null)
      }),
    )
    await makeClient().getRaw('/v1/test', '*/*')
    expect(receivedAccept).toBe('*/*')
  })

  it('injects the Bearer token like get()', async () => {
    let receivedAuth = ''
    server.use(
      http.get(`${BASE}/v1/test`, ({ request }) => {
        receivedAuth = request.headers.get('Authorization') ?? ''
        return new HttpResponse(null)
      }),
    )
    const client = makeClient({ getAccessToken: () => 'my-token' })
    await client.getRaw('/v1/test')
    expect(receivedAuth).toBe('Bearer my-token')
  })

  it('retries once after a 401 via onUnauthorized', async () => {
    let callCount = 0
    server.use(
      http.get(`${BASE}/v1/test`, () => {
        callCount++
        if (callCount === 1) return new HttpResponse(null, { status: 401 })
        return new HttpResponse('retried-bytes')
      }),
    )
    const client = makeClient({ onUnauthorized: () => 'new-token' })
    const res = await client.getRaw('/v1/test')
    expect(await res.text()).toBe('retried-bytes')
    expect(callCount).toBe(2)
  })

  it('throws AuthError when onUnauthorized returns null', async () => {
    server.use(http.get(`${BASE}/v1/test`, () => new HttpResponse(null, { status: 401 })))
    const client = makeClient({ onUnauthorized: () => null })
    await expect(client.getRaw('/v1/test')).rejects.toThrow(AuthError)
  })

  it('maps a non-2xx response to a typed error, same as request()', async () => {
    server.use(
      http.get(`${BASE}/v1/test`, () =>
        HttpResponse.json(errorResponseFixture(1003, 'Not found'), { status: 404 }),
      ),
    )
    await expect(makeClient().getRaw('/v1/test')).rejects.toThrow(NotFoundError)
  })
})

describe('HttpClient robust error-body parsing', () => {
  it('falls back to statusText for an empty object body', async () => {
    server.use(
      http.get(`${BASE}/v1/test`, () => HttpResponse.json({}, { status: 500, statusText: 'oops' })),
    )
    const err = await makeClient()
      .get('/v1/test')
      .catch((e: unknown) => e)
    expect(err).toBeInstanceOf(LedewireError)
    expect((err as LedewireError).statusCode).toBe(500)
    expect((err as LedewireError).message).toBeTruthy()
  })

  it('falls back to statusText for a body with no error field, and exposes the rest as details', async () => {
    server.use(
      http.get(`${BASE}/v1/test`, () => HttpResponse.json({ message: 'x' }, { status: 400 })),
    )
    const err = await makeClient()
      .get('/v1/test')
      .catch((e: unknown) => e)
    expect(err).toBeInstanceOf(LedewireError)
    expect((err as LedewireError).statusCode).toBe(400)
    expect((err as LedewireError).details).toEqual({ message: 'x' })
  })

  it('uses error as the message when error is a string (spec 404 purchase example)', async () => {
    server.use(
      http.get(`${BASE}/v1/test`, () =>
        HttpResponse.json({ error: 'Content abc123 not found' }, { status: 404 }),
      ),
    )
    const err = await makeClient()
      .get('/v1/test')
      .catch((e: unknown) => e)
    expect(err).toBeInstanceOf(NotFoundError)
    expect((err as LedewireError).message).toBe('Content abc123 not found')
  })

  it('does not crash on a null JSON body', async () => {
    server.use(http.get(`${BASE}/v1/test`, () => HttpResponse.json(null, { status: 500 })))
    const err = await makeClient()
      .get('/v1/test')
      .catch((e: unknown) => e)
    expect(err).toBeInstanceOf(LedewireError)
    expect(err).not.toBeInstanceOf(TypeError)
  })

  it('does not crash on non-object JSON (e.g. a bare string)', async () => {
    server.use(
      http.get(`${BASE}/v1/test`, () => HttpResponse.json('just a string', { status: 500 })),
    )
    const err = await makeClient()
      .get('/v1/test')
      .catch((e: unknown) => e)
    expect(err).toBeInstanceOf(LedewireError)
    expect(err).not.toBeInstanceOf(TypeError)
  })
})

describe('HttpClient open-ended error.type and details', () => {
  it('surfaces an error.type beyond the documented ErrorType enum, and extra top-level fields as details', async () => {
    server.use(
      http.post(`${BASE}/v1/test`, () =>
        HttpResponse.json(
          {
            error: { code: 4220, message: 'Selection too large.', type: 'selection_too_large' },
            maximum: 100,
            submitted: 142,
          },
          { status: 422 },
        ),
      ),
    )
    const err = await makeClient()
      .post('/v1/test', {})
      .catch((e: unknown) => e)
    expect(err).toBeInstanceOf(LedewireError)
    expect((err as LedewireError).type).toBe('selection_too_large')
    expect((err as LedewireError).details).toEqual({ maximum: 100, submitted: 142 })
  })
})

describe('HttpClient spend-cap body validation', () => {
  it('falls back to the generic error path when error.type matches but a field is missing', async () => {
    server.use(
      http.post(`${BASE}/v1/test`, () =>
        HttpResponse.json(
          {
            error: {
              code: 402,
              message: 'Daily spend cap reached.',
              type: 'daily_spend_cap_reached',
            },
            cap_cents: 5000,
            spent_cents: 5000,
            // remaining_cents is missing
            resets_at: '2099-01-02T00:00:00Z',
            bulk_exempt: false,
          },
          { status: 402 },
        ),
      ),
    )
    const err = await makeClient()
      .post('/v1/test', {})
      .catch((e: unknown) => e)
    expect(err).not.toBeInstanceOf(SpendCapReachedError)
    expect(err).toBeInstanceOf(LedewireError)
    expect((err as LedewireError).statusCode).toBe(402)
    expect((err as LedewireError).type).toBe('daily_spend_cap_reached')
    // Never NaN/'undefined' fields smuggled onto the generic error.
    expect((err as SpendCapReachedError).capCents).toBeUndefined()
  })
})

describe('refused search cursor (invalid_cursor)', () => {
  function refuse(body: Parameters<typeof HttpResponse.json>[0], status = 422) {
    return http.post(`${BASE}/v1/test`, () => HttpResponse.json(body, { status }))
  }

  it('throws a 422 with error.type invalid_cursor as InvalidCursorError', async () => {
    server.use(refuse(invalidCursorErrorFixture('The cursor has expired.')))
    const err = await makeClient()
      .post('/v1/test', {})
      .catch((e: unknown) => e)
    expect(err).toBeInstanceOf(InvalidCursorError)
    expect(err).toBeInstanceOf(LedewireError)
    expect(err).toMatchObject({
      name: 'InvalidCursorError',
      statusCode: 422,
      code: 422,
      type: 'invalid_cursor',
      message: 'The cursor has expired.',
    })
  })

  it('keeps any other 422 a plain LedewireError', async () => {
    server.use(refuse(errorResponseFixture(422, 'The cursor has expired.', 'client_error')))
    const err = await makeClient()
      .post('/v1/test', {})
      .catch((e: unknown) => e)
    expect(err).not.toBeInstanceOf(InvalidCursorError)
    expect(err).toBeInstanceOf(LedewireError)
    expect(err).toMatchObject({ statusCode: 422, type: 'client_error' })
  })

  it('keeps a 422 with no error.type a plain LedewireError', async () => {
    server.use(refuse({ error: { code: 422, message: 'Invalid cursor' } }))
    const err = await makeClient()
      .post('/v1/test', {})
      .catch((e: unknown) => e)
    expect(err).not.toBeInstanceOf(InvalidCursorError)
    expect(err).toMatchObject({ name: 'LedewireError', statusCode: 422 })
  })
})

describe('Retry-After on error responses', () => {
  function refuse(status: number, retryAfter?: string) {
    return http.get(`${BASE}/v1/test`, () =>
      HttpResponse.json(
        { error: { code: status, message: 'refused' } },
        { status, headers: retryAfter === undefined ? {} : { 'Retry-After': retryAfter } },
      ),
    )
  }

  it('exposes delta-seconds on a 429 as retryAfter', async () => {
    server.use(refuse(429, '120'))
    const error = await makeClient()
      .get('/v1/test')
      .catch((err: unknown) => err)
    expect(error).toBeInstanceOf(LedewireError)
    expect(error).toMatchObject({ statusCode: 429, retryAfter: 120 })
  })

  it('converts an HTTP-date into seconds from now', async () => {
    const inThirtySeconds = new Date(Date.now() + 30_000).toUTCString()
    server.use(refuse(503, inThirtySeconds))
    const error = await makeClient()
      .get('/v1/test')
      .catch((err: unknown) => err)
    expect(error).toMatchObject({ statusCode: 503 })
    const seconds = (error as LedewireError).retryAfter
    expect(seconds).toBeGreaterThanOrEqual(29)
    expect(seconds).toBeLessThanOrEqual(31)
  })

  it('treats an HTTP-date in the past as no wait', async () => {
    server.use(refuse(429, new Date(Date.now() - 60_000).toUTCString()))
    const error = await makeClient()
      .get('/v1/test')
      .catch((err: unknown) => err)
    expect(error).toMatchObject({ retryAfter: 0 })
  })

  it('leaves retryAfter undefined for an unparseable header', async () => {
    server.use(refuse(429, 'soon, probably'))
    const error = await makeClient()
      .get('/v1/test')
      .catch((err: unknown) => err)
    expect(error).toBeInstanceOf(LedewireError)
    expect(error).toMatchObject({ retryAfter: undefined })
  })

  it('leaves retryAfter undefined when the header is absent', async () => {
    server.use(refuse(429))
    const error = await makeClient()
      .get('/v1/test')
      .catch((err: unknown) => err)
    expect(error).toMatchObject({ retryAfter: undefined })
  })

  it('throws a 429 as RateLimitError carrying Retry-After', async () => {
    server.use(refuse(429, '60'))
    const error = await makeClient()
      .get('/v1/test')
      .catch((err: unknown) => err)
    expect(error).toBeInstanceOf(RateLimitError)
    expect(error).toBeInstanceOf(LedewireError)
    expect(error).toMatchObject({
      name: 'RateLimitError',
      statusCode: 429,
      retryAfter: 60,
      message: 'refused',
    })
  })

  it('throws a 429 without Retry-After as RateLimitError with retryAfter undefined', async () => {
    server.use(refuse(429))
    const error = await makeClient()
      .get('/v1/test')
      .catch((err: unknown) => err)
    expect(error).toBeInstanceOf(RateLimitError)
    expect(error).toMatchObject({ statusCode: 429, retryAfter: undefined })
  })

  it('keeps the error body type, code and details on a RateLimitError', async () => {
    server.use(
      http.get(`${BASE}/v1/test`, () =>
        HttpResponse.json(
          { error: { code: 429, message: 'slow down', type: 'rate_limited' }, limit: 15 },
          { status: 429, headers: { 'Retry-After': '30' } },
        ),
      ),
    )
    const error = await makeClient()
      .get('/v1/test')
      .catch((err: unknown) => err)
    expect(error).toBeInstanceOf(RateLimitError)
    expect(error).toMatchObject({
      code: 429,
      type: 'rate_limited',
      details: { limit: 15 },
      retryAfter: 30,
    })
  })

  it('does not throw RateLimitError for a 503 that carries Retry-After', async () => {
    server.use(refuse(503, '10'))
    const error = await makeClient()
      .get('/v1/test')
      .catch((err: unknown) => err)
    expect(error).not.toBeInstanceOf(RateLimitError)
    expect(error).toMatchObject({ statusCode: 503, retryAfter: 10 })
  })

  it('carries retryAfter through the typed subclasses too', async () => {
    server.use(refuse(404, '5'))
    const error = await makeClient()
      .get('/v1/test')
      .catch((err: unknown) => err)
    expect(error).toBeInstanceOf(NotFoundError)
    expect(error).toMatchObject({ retryAfter: 5 })
  })
})
