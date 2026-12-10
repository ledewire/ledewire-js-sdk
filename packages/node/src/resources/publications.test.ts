import { describe, it, expect, vi, beforeAll, afterEach, afterAll } from 'vitest'
import { AuthError, HttpClient, LedewireError, NotFoundError } from '@ledewire/core'
import { createTestServer, http, HttpResponse } from '@ledewire/core/test-utils'
import { publicationFixture, publicationWorkListFixture } from '@ledewire/core/test-utils'
import { PublicationsNamespace } from './publications.js'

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

function makeNamespace() {
  return new PublicationsNamespace(new HttpClient({ baseUrl: BASE, getAccessToken: () => 'tok' }))
}

// ---------------------------------------------------------------------------
// publications.list
// ---------------------------------------------------------------------------

describe('publications.list', () => {
  it('returns a paginated list of publications', async () => {
    const fixture = {
      data: [publicationFixture()],
      pagination: {
        total: 1,
        per_page: 25,
        current_page: 1,
        total_pages: 1,
        next_page: null,
        prev_page: null,
      },
    }
    server.use(http.get(`${BASE}/v1/publications`, () => HttpResponse.json(fixture)))

    const result = await makeNamespace().list()

    expect(result).toEqual(fixture)
  })

  it('sends page and per_page as query parameters', async () => {
    server.use(
      http.get(`${BASE}/v1/publications`, ({ request }) => {
        const url = new URL(request.url)
        expect(url.searchParams.get('page')).toBe('2')
        expect(url.searchParams.get('per_page')).toBe('10')
        return HttpResponse.json({
          data: [],
          pagination: {
            total: 0,
            per_page: 10,
            current_page: 2,
            total_pages: 0,
            next_page: null,
            prev_page: null,
          },
        })
      }),
    )

    await makeNamespace().list({ page: 2, per_page: 10 })
  })
})

describe('publications.list filters', () => {
  it('sends q, bulk_licensable and every topic as query parameters', async () => {
    server.use(
      http.get(`${BASE}/v1/publications`, ({ request }) => {
        const url = new URL(request.url)
        expect(url.searchParams.get('q')).toBe('times')
        expect(url.searchParams.get('bulk_licensable')).toBe('true')
        expect(url.searchParams.getAll('topics[]')).toEqual(['sports', 'travel'])
        return HttpResponse.json({
          data: [],
          pagination: {
            total: 0,
            per_page: 25,
            current_page: 1,
            total_pages: 0,
            next_page: null,
            prev_page: null,
          },
          unclassified_count: 0,
        })
      }),
    )

    await makeNamespace().list({
      q: 'times',
      bulk_licensable: true,
      topics: ['sports', 'travel'],
    })
  })

  it('sends no filter parameters when none are given', async () => {
    let receivedUrl = ''
    server.use(
      http.get(`${BASE}/v1/publications`, ({ request }) => {
        receivedUrl = request.url
        return HttpResponse.json({
          data: [],
          pagination: {
            total: 0,
            per_page: 25,
            current_page: 1,
            total_pages: 0,
            next_page: null,
            prev_page: null,
          },
          unclassified_count: 0,
        })
      }),
    )

    await makeNamespace().list()

    expect(new URL(receivedUrl).search).toBe('')
  })
})

// ---------------------------------------------------------------------------
// publications.get
// ---------------------------------------------------------------------------

describe('publications.get', () => {
  it('returns one publication, including its topics and coverage horizon', async () => {
    const fixture = publicationFixture({
      id: 'pub-id-9',
      topics: ['sports'],
      coverage_horizon: null,
    })
    server.use(http.get(`${BASE}/v1/publications/pub-id-9`, () => HttpResponse.json(fixture)))

    const result = await makeNamespace().get('pub-id-9')

    expect(result).toEqual(fixture)
  })

  it('URL-encodes the publication id', async () => {
    let receivedPath = ''
    server.use(
      http.get(`${BASE}/v1/publications/:id`, ({ request }) => {
        receivedPath = new URL(request.url).pathname
        return HttpResponse.json(publicationFixture())
      }),
    )

    await makeNamespace().get('a/b')

    expect(receivedPath).toBe('/v1/publications/a%2Fb')
  })

  it('throws NotFoundError when no listed publication has the id', async () => {
    server.use(
      http.get(`${BASE}/v1/publications/missing`, () =>
        HttpResponse.json({ error: { code: 404, message: 'Not found' } }, { status: 404 }),
      ),
    )

    await expect(makeNamespace().get('missing')).rejects.toThrow(NotFoundError)
  })
})

// ---------------------------------------------------------------------------
// publications.listWorks
// ---------------------------------------------------------------------------

describe('publications.listWorks', () => {
  it("returns a page of a publication's works", async () => {
    const fixture = publicationWorkListFixture()
    server.use(http.get(`${BASE}/v1/publications/pub-id-1/works`, () => HttpResponse.json(fixture)))

    const result = await makeNamespace().listWorks('pub-id-1')

    expect(result).toEqual(fixture)
  })

  it('sends from, to, cursor and limit as query parameters', async () => {
    server.use(
      http.get(`${BASE}/v1/publications/pub-id-1/works`, ({ request }) => {
        const url = new URL(request.url)
        expect(url.searchParams.get('from')).toBe('2026-01-01')
        expect(url.searchParams.get('to')).toBe('2026-01-31')
        expect(url.searchParams.get('cursor')).toBe('cursor-abc')
        expect(url.searchParams.get('limit')).toBe('500')
        return HttpResponse.json(publicationWorkListFixture())
      }),
    )

    await makeNamespace().listWorks('pub-id-1', {
      from: '2026-01-01',
      to: '2026-01-31',
      cursor: 'cursor-abc',
      limit: 500,
    })
  })

  it('sends page_kind as a query parameter and returns each work with its labels', async () => {
    let pageKind: string | null = null
    server.use(
      http.get(`${BASE}/v1/publications/pub-id-1/works`, ({ request }) => {
        pageKind = new URL(request.url).searchParams.get('page_kind')
        return HttpResponse.json(publicationWorkListFixture())
      }),
    )

    const result = await makeNamespace().listWorks('pub-id-1', { page_kind: 'article' })

    expect(pageKind).toBe('article')
    expect(result.works[0]).toMatchObject({
      page_kind: 'article',
      page_kind_basis: 'observed',
      topics: [],
      topics_basis: 'inherited',
    })
  })

  it('URL-encodes the publication id path segment', async () => {
    server.use(
      http.get(`${BASE}/v1/publications/pub%2Fwith%2Fslashes/works`, () =>
        HttpResponse.json(publicationWorkListFixture()),
      ),
    )

    await makeNamespace().listWorks('pub/with/slashes')
  })

  it('reports date_filter: unsupported on an empty page rather than treating it as out of range', async () => {
    const fixture = publicationWorkListFixture({
      date_filter: 'unsupported',
      works: [],
      next_cursor: null,
    })
    server.use(http.get(`${BASE}/v1/publications/pub-id-1/works`, () => HttpResponse.json(fixture)))

    const result = await makeNamespace().listWorks('pub-id-1', { from: '2026-01-01' })

    expect(result.date_filter).toBe('unsupported')
    expect(result.works).toEqual([])
  })
})

/** An HttpClient whose session is dead: any attempt to read or refresh the token throws. */
function deadSessionHttp() {
  return new HttpClient({
    baseUrl: BASE,
    getAccessToken: () => {
      throw new AuthError('Token refresh failed')
    },
    onUnauthorized: () => {
      throw new AuthError('Token refresh failed')
    },
  })
}

describe.each<[string, string, () => object, (ns: PublicationsNamespace) => Promise<unknown>]>([
  [
    'list',
    '/v1/publications',
    () => ({ data: [], pagination: { total: 0, per_page: 25, current_page: 1, total_pages: 0 } }),
    (ns) => ns.list(),
  ],
  ['get', '/v1/publications/pub-1', publicationFixture, (ns) => ns.get('pub-1')],
  [
    'listWorks',
    '/v1/publications/pub-1/works',
    publicationWorkListFixture,
    (ns) => ns.listWorks('pub-1'),
  ],
])('publications.%s — signed in when it can be', (_name, path, body, send) => {
  /** Answers with `statuses` in turn, then 200, recording each Authorization header. */
  function recordAuth(...statuses: number[]) {
    const seen: (string | null)[] = []
    server.use(
      http.get(`${BASE}${path}`, ({ request }) => {
        seen.push(request.headers.get('Authorization'))
        const status = statuses.shift() ?? 200
        if (status === 200) return HttpResponse.json(body())
        return HttpResponse.json({ error: { code: status, message: 'refused' } }, { status })
      }),
    )
    return seen
  }

  function signedIn(onUnauthorized = vi.fn(() => null)) {
    const http = new HttpClient({ baseUrl: BASE, getAccessToken: () => 'tok', onUnauthorized })
    return { ns: new PublicationsNamespace(http), onUnauthorized }
  }

  it("sends the Buyer's token", async () => {
    const seen = recordAuth()
    await send(signedIn().ns)
    expect(seen).toEqual(['Bearer tok'])
  })

  it('sends no Authorization header with no session', async () => {
    const seen = recordAuth()
    await send(new PublicationsNamespace(new HttpClient({ baseUrl: BASE })))
    expect(seen).toEqual([null])
  })

  it('is not blocked by a dead session', async () => {
    const seen = recordAuth()
    await expect(send(new PublicationsNamespace(deadSessionHttp()))).resolves.toBeDefined()
    expect(seen).toEqual([null])
  })

  it.each([401, 403])('drops a token the API refuses with %i and asks again', async (status) => {
    const seen = recordAuth(status)
    const { ns, onUnauthorized } = signedIn()
    await expect(send(ns)).resolves.toBeDefined()
    expect(seen).toEqual(['Bearer tok', null])
    expect(onUnauthorized).not.toHaveBeenCalled()
  })

  it.each([404, 422, 429, 502])('does not ask again after a %i', async (status) => {
    const seen = recordAuth(status)
    await expect(send(signedIn().ns)).rejects.toMatchObject({ statusCode: status })
    expect(seen).toEqual(['Bearer tok'])
  })
})

// ---------------------------------------------------------------------------
// publications error branches (spec-documented codes)
// ---------------------------------------------------------------------------

describe('publications error branches', () => {
  it('list throws LedewireError with statusCode 400 for an unknown topic', async () => {
    let topicsSent: string[] = []
    server.use(
      http.get(`${BASE}/v1/publications`, ({ request }) => {
        topicsSent = new URL(request.url).searchParams.getAll('topics[]')
        return HttpResponse.json(
          { error: { code: 400, message: 'Unknown topic' } },
          { status: 400 },
        )
      }),
    )

    const error = await makeNamespace()
      .list({ topics: ['sports'] })
      .catch((err: unknown) => err)
    expect(topicsSent).toEqual(['sports'])
    expect(error).toBeInstanceOf(LedewireError)
    expect(error).toMatchObject({ statusCode: 400 })
  })

  it('listWorks throws LedewireError with statusCode 400 on bad pagination', async () => {
    server.use(
      http.get(`${BASE}/v1/publications/pub-id-1/works`, () =>
        HttpResponse.json({ error: { code: 400, message: 'Bad limit' } }, { status: 400 }),
      ),
    )

    const error = await makeNamespace()
      .listWorks('pub-id-1', { limit: 0 })
      .catch((err: unknown) => err)
    expect(error).toBeInstanceOf(LedewireError)
    expect(error).toMatchObject({ statusCode: 400 })
  })

  it('listWorks throws LedewireError with statusCode 429 when rate-limited, without retrying', async () => {
    let calls = 0
    server.use(
      http.get(`${BASE}/v1/publications/pub-id-1/works`, () => {
        calls += 1
        return HttpResponse.json(
          { error: { code: 429, message: 'Too many requests' } },
          { status: 429 },
        )
      }),
    )

    const error = await makeNamespace()
      .listWorks('pub-id-1')
      .catch((err: unknown) => err)
    expect(error).toBeInstanceOf(LedewireError)
    expect(error).toMatchObject({ statusCode: 429 })
    expect(calls).toBe(1)
  })

  it('listWorks throws LedewireError with statusCode 502 when the broker catalog cannot be read', async () => {
    server.use(
      http.get(`${BASE}/v1/publications/pub-id-1/works`, () =>
        HttpResponse.json({ error: { code: 502, message: 'Broker unavailable' } }, { status: 502 }),
      ),
    )

    const error = await makeNamespace()
      .listWorks('pub-id-1')
      .catch((err: unknown) => err)
    expect(error).toBeInstanceOf(LedewireError)
    expect(error).toMatchObject({ statusCode: 502 })
  })
})
