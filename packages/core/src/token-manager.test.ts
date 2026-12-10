import { describe, it, expect, vi, beforeAll, afterAll, afterEach } from 'vitest'
import { setupServer } from 'msw/node'
import { http, HttpResponse } from 'msw'
import {
  TokenManager,
  MemoryTokenStorage,
  parseExpiresAt,
  createRefreshFn,
} from './token-manager.js'
import { AuthError, LedewireError, RateLimitError } from './errors.js'
import type { StoredTokens } from './types.js'

type RefreshFn = (refreshToken: string) => Promise<StoredTokens>

function makeTokens(overrides?: Partial<StoredTokens>): StoredTokens {
  return {
    accessToken: 'access-token',
    refreshToken: 'refresh-token',
    expiresAt: Date.now() + 10 * 60 * 1000, // 10 minutes from now
    ...overrides,
  }
}

interface MakeManagerOptions {
  refreshFn?: RefreshFn
  onTokenRefreshed?: (tokens: StoredTokens) => void
  onAuthExpired?: () => void
  initialTokens?: StoredTokens
}

function makeManager(options?: MakeManagerOptions) {
  const storage = new MemoryTokenStorage()
  if (options?.initialTokens) storage.setTokens(options.initialTokens)

  const refreshFn: RefreshFn =
    options?.refreshFn ?? vi.fn<RefreshFn>().mockResolvedValue(makeTokens())

  const manager = new TokenManager({
    storage,
    refreshFn,
    ...(options?.onTokenRefreshed !== undefined && { onTokenRefreshed: options.onTokenRefreshed }),
    ...(options?.onAuthExpired !== undefined && { onAuthExpired: options.onAuthExpired }),
  })

  return { manager, storage, refreshFn }
}

describe('TokenManager.getAccessToken', () => {
  it('returns null when no tokens are stored', async () => {
    const { manager } = makeManager()
    expect(await manager.getAccessToken()).toBeNull()
  })

  it('returns access token when not near expiry', async () => {
    const { manager } = makeManager({ initialTokens: makeTokens() })
    expect(await manager.getAccessToken()).toBe('access-token')
  })

  it('proactively refreshes when token expires within 60 seconds', async () => {
    const expiringSoon = makeTokens({ expiresAt: Date.now() + 30_000 }) // 30s left
    const refreshFn = vi
      .fn<RefreshFn>()
      .mockResolvedValue(makeTokens({ accessToken: 'new-access-token' }))
    const { manager } = makeManager({ initialTokens: expiringSoon, refreshFn })

    const token = await manager.getAccessToken()
    expect(token).toBe('new-access-token')
    expect(refreshFn).toHaveBeenCalledWith('refresh-token')
  })

  it('deduplicates concurrent refresh calls', async () => {
    const expiringSoon = makeTokens({ expiresAt: Date.now() + 30_000 })
    const refreshFn = vi.fn<RefreshFn>().mockResolvedValue(makeTokens({ accessToken: 'refreshed' }))
    const { manager } = makeManager({ initialTokens: expiringSoon, refreshFn })

    // Fire 5 concurrent calls — only one refresh should happen
    const results = await Promise.all(Array.from({ length: 5 }, () => manager.getAccessToken()))
    expect(refreshFn).toHaveBeenCalledTimes(1)
    expect(results.every((t) => t === 'refreshed')).toBe(true)
  })
})

describe('TokenManager.handleUnauthorized', () => {
  it('refreshes and returns new token', async () => {
    const refreshFn = vi.fn<RefreshFn>().mockResolvedValue(makeTokens({ accessToken: 'after-401' }))
    const { manager } = makeManager({ initialTokens: makeTokens(), refreshFn })
    expect(await manager.handleUnauthorized()).toBe('after-401')
  })

  it('calls onAuthExpired and returns null when no tokens are stored', async () => {
    const onAuthExpired = vi.fn()
    const { manager } = makeManager({ onAuthExpired })
    const result = await manager.handleUnauthorized()
    expect(result).toBeNull()
    expect(onAuthExpired).toHaveBeenCalledOnce()
  })
})

describe('TokenManager when a refresh fails', () => {
  const refused = (status: number) => new LedewireError('refused', status)
  const networkError = new TypeError('fetch failed')
  const expired = () => makeTokens({ expiresAt: Date.now() - 1000 })

  const rejected: [string, Error][] = [
    ['401', new AuthError('Invalid Refresh Token')],
    ['400', refused(400)],
    ['422', refused(422)],
  ]

  it.each(rejected)(
    'ends the session when the API rejects the refresh token (%s)',
    async (_label, error) => {
      const refreshFn = vi.fn<RefreshFn>().mockRejectedValue(error)
      const { manager, storage } = makeManager({ initialTokens: expired(), refreshFn })

      await expect(manager.getAccessToken()).rejects.toThrow(
        new AuthError('Token refresh failed. Please re-authenticate.'),
      )
      expect(storage.getTokens()).toBeNull()
    },
  )

  const temporary: [string, Error][] = [
    ['408', refused(408)],
    ['429', new RateLimitError('Too many requests', undefined, undefined, undefined, 30)],
    ['500', refused(500)],
    ['503', refused(503)],
    ['network error', networkError],
  ]

  it.each(temporary)('keeps the session after a temporary failure (%s)', async (_label, error) => {
    const onAuthExpired = vi.fn()
    const refreshFn = vi
      .fn<RefreshFn>()
      .mockRejectedValueOnce(error)
      .mockResolvedValueOnce(makeTokens({ accessToken: 'second-try' }))
    const tokens = expired()
    const { manager, storage } = makeManager({ initialTokens: tokens, refreshFn, onAuthExpired })

    await expect(manager.getAccessToken()).rejects.toBe(error)
    expect(storage.getTokens()).toEqual(tokens)
    expect(onAuthExpired).not.toHaveBeenCalled()
    expect(await manager.getAccessToken()).toBe('second-try')
  })

  it.each(temporary)('keeps the session when a 401 triggered it (%s)', async (_label, error) => {
    const onAuthExpired = vi.fn()
    const refreshFn = vi.fn<RefreshFn>().mockRejectedValue(error)
    const tokens = makeTokens()
    const { manager, storage } = makeManager({ initialTokens: tokens, refreshFn, onAuthExpired })

    await expect(manager.handleUnauthorized()).rejects.toBe(error)
    expect(storage.getTokens()).toEqual(tokens)
    expect(onAuthExpired).not.toHaveBeenCalled()
  })

  it('ends the session when a 401 triggered it and the token is rejected', async () => {
    const refreshFn = vi.fn<RefreshFn>().mockRejectedValue(new AuthError('Invalid Refresh Token'))
    const { manager, storage } = makeManager({ initialTokens: makeTokens(), refreshFn })

    await expect(manager.handleUnauthorized()).rejects.toThrow(AuthError)
    expect(storage.getTokens()).toBeNull()
    // onAuthExpired is not called in this path: the error is propagated.
  })

  it('uses a token that has not expired yet when refreshing it early fails temporarily', async () => {
    const refreshFn = vi.fn<RefreshFn>().mockRejectedValue(refused(503))
    const expiringSoon = makeTokens({ expiresAt: Date.now() + 30_000 })
    const { manager } = makeManager({ initialTokens: expiringSoon, refreshFn })

    expect(await manager.getAccessToken()).toBe('access-token')
  })

  it('does not use a token that has not expired yet when the refresh token is rejected', async () => {
    const refreshFn = vi.fn<RefreshFn>().mockRejectedValue(new AuthError('Invalid Refresh Token'))
    const expiringSoon = makeTokens({ expiresAt: Date.now() + 30_000 })
    const { manager } = makeManager({ initialTokens: expiringSoon, refreshFn })

    await expect(manager.getAccessToken()).rejects.toThrow(AuthError)
  })

  it('gives concurrent callers the same failure from one refresh', async () => {
    const refreshFn = vi.fn<RefreshFn>().mockRejectedValue(networkError)
    const { manager } = makeManager({ initialTokens: expired(), refreshFn })

    const results = await Promise.allSettled([manager.getAccessToken(), manager.getAccessToken()])

    expect(refreshFn).toHaveBeenCalledOnce()
    const failure = { status: 'rejected', reason: networkError }
    expect(results).toEqual([failure, failure])
  })

  it('ends the session when the new tokens cannot be saved', async () => {
    const storage = new MemoryTokenStorage()
    storage.setTokens(expired())
    const manager = new TokenManager({
      storage: {
        getTokens: () => storage.getTokens(),
        setTokens: () => {
          throw new Error('read-only')
        },
        clearTokens: () => {
          storage.clearTokens()
        },
      },
      refreshFn: vi.fn<RefreshFn>().mockResolvedValue(makeTokens()),
    })

    await expect(manager.getAccessToken()).rejects.toThrow(AuthError)
    expect(storage.getTokens()).toBeNull()
  })
})

describe('TokenManager with a login', () => {
  function makeLoginManager(options: {
    login: () => Promise<string>
    initialTokens?: StoredTokens
    refreshFn?: RefreshFn
    onAuthExpired?: () => void
  }) {
    const storage = new MemoryTokenStorage()
    if (options.initialTokens) storage.setTokens(options.initialTokens)
    const manager = new TokenManager({
      storage,
      refreshFn: options.refreshFn ?? vi.fn<RefreshFn>().mockResolvedValue(makeTokens()),
      login: options.login,
      ...(options.onAuthExpired !== undefined && { onAuthExpired: options.onAuthExpired }),
    })
    return manager
  }

  it('logs in when no tokens are stored, sharing one login between concurrent callers', async () => {
    let finish: (token: string) => void = () => undefined
    const login = vi.fn(() => new Promise<string>((resolve) => (finish = resolve)))
    const manager = makeLoginManager({ login })

    const both = Promise.all([manager.getAccessToken(), manager.getAccessToken()])
    await vi.waitFor(() => {
      expect(login).toHaveBeenCalled()
    })
    finish('logged-in')

    expect(await both).toEqual(['logged-in', 'logged-in'])
    expect(login).toHaveBeenCalledOnce()
  })

  it('clears the shared login once it settles, so a later call can log in again', async () => {
    const login = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(new AuthError('Invalid API key'))
      .mockResolvedValueOnce('second')
    const manager = makeLoginManager({ login })

    await expect(manager.getAccessToken()).rejects.toThrow('Invalid API key')
    expect(await manager.getAccessToken()).toBe('second')
  })

  it('does not log in when a token is stored', async () => {
    const login = vi.fn<() => Promise<string>>()
    const manager = makeLoginManager({ login, initialTokens: makeTokens() })

    expect(await manager.getAccessToken()).toBe('access-token')
    expect(login).not.toHaveBeenCalled()
  })

  it.each([
    ['the refresh token is rejected', new AuthError('Invalid Refresh Token')],
    ['the refresh fails temporarily', new RateLimitError('Too many requests')],
    ['the API is unreachable', new TypeError('fetch failed')],
  ])('logs in when %s', async (_label, error) => {
    const login = vi.fn<() => Promise<string>>().mockResolvedValue('relogged')
    const refreshFn = vi.fn<RefreshFn>().mockRejectedValue(error)
    const manager = makeLoginManager({
      login,
      refreshFn,
      initialTokens: makeTokens({ expiresAt: 0 }),
    })

    expect(await manager.getAccessToken()).toBe('relogged')
  })

  it('keeps a successful refresh instead of logging in', async () => {
    const login = vi.fn<() => Promise<string>>()
    const refreshFn = vi.fn<RefreshFn>().mockResolvedValue(makeTokens({ accessToken: 'fresh' }))
    const manager = makeLoginManager({ login, refreshFn, initialTokens: makeTokens() })

    expect(await manager.handleUnauthorized()).toBe('fresh')
    expect(login).not.toHaveBeenCalled()
  })

  it('logs in on a 401 after a failed refresh, without onAuthExpired', async () => {
    const onAuthExpired = vi.fn()
    const login = vi.fn<() => Promise<string>>().mockResolvedValue('relogged')
    const refreshFn = vi.fn<RefreshFn>().mockRejectedValue(new Error('refresh refused'))
    const manager = makeLoginManager({
      login,
      refreshFn,
      onAuthExpired,
      initialTokens: makeTokens(),
    })

    expect(await manager.handleUnauthorized()).toBe('relogged')
    expect(onAuthExpired).not.toHaveBeenCalled()
  })

  it('logs in on a 401 with nothing stored', async () => {
    const login = vi.fn<() => Promise<string>>().mockResolvedValue('relogged')
    const manager = makeLoginManager({ login })

    expect(await manager.handleUnauthorized()).toBe('relogged')
  })

  it("rejects with the login's error and calls onAuthExpired once when the re-login fails", async () => {
    const onAuthExpired = vi.fn()
    const loginError = new AuthError('API key revoked')
    const login = vi.fn<() => Promise<string>>().mockRejectedValue(loginError)
    const refreshFn = vi.fn<RefreshFn>().mockRejectedValue(new Error('refresh refused'))
    const manager = makeLoginManager({
      login,
      refreshFn,
      onAuthExpired,
      initialTokens: makeTokens(),
    })

    await expect(manager.handleUnauthorized()).rejects.toBe(loginError)
    expect(onAuthExpired).toHaveBeenCalledOnce()
  })
})

describe('TokenManager.setTokens / clearTokens', () => {
  it('stores tokens', async () => {
    const { manager, storage } = makeManager()
    const tokens = makeTokens()
    await manager.setTokens(tokens)
    expect(storage.getTokens()).toEqual(tokens)
  })

  it('clears tokens on logout', async () => {
    const { manager, storage } = makeManager({ initialTokens: makeTokens() })
    await manager.clearTokens()
    expect(storage.getTokens()).toBeNull()
  })
})

describe('TokenManager onTokenRefreshed callback', () => {
  it('is called after a successful refresh', async () => {
    const onTokenRefreshed = vi.fn()
    const expiringSoon = makeTokens({ expiresAt: Date.now() + 30_000 })
    const newTokens = makeTokens({ accessToken: 'fresh' })
    const { manager } = makeManager({
      initialTokens: expiringSoon,
      refreshFn: vi.fn<RefreshFn>().mockResolvedValue(newTokens),
      onTokenRefreshed,
    })

    await manager.getAccessToken()
    expect(onTokenRefreshed).toHaveBeenCalledWith(newTokens)
  })
})

describe('MemoryTokenStorage', () => {
  it('returns null before any tokens are set', () => {
    const storage = new MemoryTokenStorage()
    expect(storage.getTokens()).toBeNull()
  })

  it('stores and retrieves tokens', () => {
    const storage = new MemoryTokenStorage()
    const tokens = makeTokens()
    storage.setTokens(tokens)
    expect(storage.getTokens()).toEqual(tokens)
  })

  it('clears tokens', () => {
    const storage = new MemoryTokenStorage()
    storage.setTokens(makeTokens())
    storage.clearTokens()
    expect(storage.getTokens()).toBeNull()
  })
})

describe('parseExpiresAt', () => {
  it('converts an ISO 8601 string to a Unix timestamp in ms', () => {
    const ts = parseExpiresAt('2026-01-01T12:00:00Z')
    expect(ts).toBe(new Date('2026-01-01T12:00:00Z').getTime())
    expect(typeof ts).toBe('number')
  })
})

describe('createRefreshFn', () => {
  const BASE = 'https://api.example.com'
  const server = setupServer()

  beforeAll(() => {
    server.listen({ onUnhandledRequest: 'error' })
  })
  afterEach(() => {
    server.resetHandlers()
  })
  afterAll(() => {
    server.close()
  })

  it('returns new StoredTokens on a successful refresh', async () => {
    server.use(
      http.post(`${BASE}/v1/auth/token/refresh`, () =>
        HttpResponse.json({
          access_token: 'new-access',
          refresh_token: 'new-refresh',
          expires_at: '2099-01-01T00:00:00Z',
        }),
      ),
    )

    const refresh = createRefreshFn(BASE)
    const result = await refresh('old-refresh')

    expect(result.accessToken).toBe('new-access')
    expect(result.refreshToken).toBe('new-refresh')
    expect(result.expiresAt).toBe(new Date('2099-01-01T00:00:00Z').getTime())
  })

  it('carries store_id from a store API-key refresh as storeId', async () => {
    server.use(
      http.post(`${BASE}/v1/auth/token/refresh`, () =>
        HttpResponse.json({
          token_type: 'Bearer',
          // Not a decodable JWT: storeId must come from the body, never the token.
          access_token: 'opaque-store-access',
          refresh_token: 'new-refresh',
          expires_at: '2099-01-01T00:00:00Z',
          store_id: 'store-from-body',
        }),
      ),
    )

    const result = await createRefreshFn(BASE)('old-refresh')

    expect(result.storeId).toBe('store-from-body')
  })

  it('leaves storeId unset when the refresh answers without store_id', async () => {
    server.use(
      http.post(`${BASE}/v1/auth/token/refresh`, () =>
        HttpResponse.json({
          token_type: 'Bearer',
          access_token: 'new-access',
          refresh_token: 'new-refresh',
          expires_at: '2099-01-01T00:00:00Z',
        }),
      ),
    )

    const result = await createRefreshFn(BASE)('old-refresh')

    expect(result).not.toHaveProperty('storeId')
  })

  it.each([
    [401, AuthError],
    [422, LedewireError],
    [503, LedewireError],
  ])('throws the API error when the refresh endpoint answers %i', async (status, errorClass) => {
    server.use(
      http.post(`${BASE}/v1/auth/token/refresh`, () =>
        HttpResponse.json({ error: { code: status, message: 'Refused' } }, { status }),
      ),
    )

    const error: unknown = await createRefreshFn(BASE)('old-refresh').catch((e: unknown) => e)

    expect(error).toBeInstanceOf(errorClass)
    expect(error).toMatchObject({ statusCode: status, message: 'Refused' })
  })

  it('throws a RateLimitError with the wait when the refresh endpoint answers 429', async () => {
    server.use(
      http.post(`${BASE}/v1/auth/token/refresh`, () =>
        HttpResponse.json(
          { error: { code: 429, message: 'Too many requests' } },
          { status: 429, headers: { 'Retry-After': '30' } },
        ),
      ),
    )

    const error: unknown = await createRefreshFn(BASE)('old-refresh').catch((e: unknown) => e)

    expect(error).toBeInstanceOf(RateLimitError)
    expect(error).toMatchObject({ retryAfter: 30 })
  })
})
