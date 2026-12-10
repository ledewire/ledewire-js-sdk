import {
  AuthError,
  ForbiddenError,
  InvalidCursorError,
  LedewireError,
  NotFoundError,
  RateLimitError,
} from './errors.js'
import type { ErrorTypeValue } from './errors.js'
import { parseRetryAfter } from './retry-after.js'
import { spendCapErrorFromBody } from './spend-cap.js'

/**
 * Configuration options for `HttpClient`.
 */
export interface HttpClientConfig {
  /** API base URL. Defaults to the production API. */
  baseUrl?: string
  /**
   * Returns the current access token (or null) before each request.
   * If null, requests are sent without an Authorization header.
   */
  getAccessToken?: () => string | null | Promise<string | null>
  /**
   * Called when a 401 is received on the first attempt.
   * Should refresh and return the new access token, or null to propagate
   * an `AuthError` to the caller.
   */
  onUnauthorized?: () => string | null | Promise<string | null>
}

/**
 * Per-request overrides accepted by {@link HttpClient} methods.
 */
export interface RequestOptions {
  /**
   * Whether to attach authentication to this request. Defaults to `true`.
   * Pass `false` for public endpoints: skips `getAccessToken`, sends no
   * `Authorization` header, and maps a `401` straight to an {@link AuthError}
   * carrying the server's message, without invoking `onUnauthorized` or retrying.
   *
   * Pass `'optional'` for public endpoints that answer a signed-in caller
   * differently: sends the token when there is one, and falls back to no token
   * when it cannot be had or the API refuses it (`401` or `403`). The fallback
   * never invokes `onUnauthorized`, so a dead session does not block the request.
   */
  auth?: boolean | 'optional'
}

/** The default LedeWire API base URL used by all SDK packages. */
export const DEFAULT_BASE_URL = 'https://api.ledewire.com'

/**
 * A query-string value. Booleans are sent as `true`/`false`. An array repeats its
 * key once per item, which is how `topics[]=a&topics[]=b` is written.
 */
export type QueryValue = string | number | boolean | (string | number | boolean)[]

/** Query-string parameters for {@link HttpClient.get} and {@link HttpClient.post}. */
export type QueryParams = Record<string, QueryValue | undefined>

/**
 * Extracts `{ message, code, type, details }` from a parsed API error body,
 * tolerating shapes that don't match the documented `ErrorResponse` envelope:
 * an empty object, a body with no `error` field at all, `error` as a bare
 * string (e.g. the spec's `{ "error": "Content ... not found" }` 404 purchase
 * example), `null`, or non-object JSON. Never throws; falls back to
 * `fallbackMessage` (the response's `statusText`) whenever the body doesn't
 * carry a usable message.
 */
function extractErrorInfo(
  body: unknown,
  fallbackMessage: string,
): {
  message: string
  code: number | undefined
  type: ErrorTypeValue | undefined
  details: Record<string, unknown> | undefined
} {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { message: fallbackMessage, code: undefined, type: undefined, details: undefined }
  }

  const record = body as Record<string, unknown>
  const { error, ...rest } = record
  const details = Object.keys(rest).length > 0 ? rest : undefined

  if (typeof error === 'string') {
    return { message: error, code: undefined, type: undefined, details }
  }

  if (!error || typeof error !== 'object' || Array.isArray(error)) {
    return { message: fallbackMessage, code: undefined, type: undefined, details }
  }

  const errorRecord = error as Record<string, unknown>
  const message =
    typeof errorRecord['message'] === 'string' ? errorRecord['message'] : fallbackMessage
  const code = typeof errorRecord['code'] === 'number' ? errorRecord['code'] : undefined
  const type = typeof errorRecord['type'] === 'string' ? errorRecord['type'] : undefined

  return { message, code, type, details }
}

/**
 * Core HTTP client used by all SDK packages.
 *
 * Features:
 * - Injects `Authorization: Bearer <token>` headers automatically
 * - Maps HTTP error responses to typed `LedewireError` subclasses
 * - On receiving a 401, calls `onUnauthorized` once and retries the request
 * - Per-request `{ auth: false }` (see {@link RequestOptions}) skips all of
 *   the above for public endpoints, and `{ auth: 'optional' }` sends a token
 *   only if one is available and accepted
 *
 * This is an internal class - consumers should use the
 * package-level client factories (`init` / `createClient`) instead.
 */
export class HttpClient {
  private readonly baseUrl: string
  private readonly getAccessToken: NonNullable<HttpClientConfig['getAccessToken']>
  private readonly onUnauthorized: NonNullable<HttpClientConfig['onUnauthorized']>

  constructor(config: HttpClientConfig = {}) {
    this.baseUrl = (config.baseUrl ?? DEFAULT_BASE_URL).replace(/\/$/, '')
    this.getAccessToken = config.getAccessToken ?? (() => null)
    this.onUnauthorized = config.onUnauthorized ?? (() => null)
  }

  /**
   * GET request with optional query parameters.
   * @param path - API path (e.g. `/v1/wallet/balance`)
   * @param params - Query string parameters. `undefined` values are omitted; numbers and booleans are coerced to strings; an array repeats its key once per item.
   * @param options - Per-request overrides. Pass `{ auth: false }` for public endpoints.
   */
  async get<T>(path: string, params?: QueryParams, options?: RequestOptions): Promise<T> {
    return this.request<T>('GET', this.buildUrl(path, params), undefined, options)
  }

  /**
   * POST request.
   * @param path - API path
   * @param body - Request body (JSON-serialized)
   * @param params - Optional query string parameters. `undefined` values are omitted; numbers are coerced to strings.
   * @param options - Per-request overrides. Pass `{ auth: false }` for public endpoints and
   *   credential exchanges (login, signup, password reset), where a `401` means the
   *   credentials were rejected rather than that the session expired.
   */
  async post<T>(
    path: string,
    body?: unknown,
    params?: QueryParams,
    options?: RequestOptions,
  ): Promise<T> {
    return this.request<T>('POST', this.buildUrl(path, params), body, options)
  }

  /**
   * PUT request.
   * @param path - API path
   * @param body - Request body (JSON-serialized)
   */
  async put<T>(path: string, body?: unknown): Promise<T> {
    return this.request<T>('PUT', this.buildUrl(path), body)
  }

  /**
   * PATCH request.
   * @param path - API path
   * @param body - Partial update body (JSON-serialized)
   */
  async patch<T>(path: string, body?: unknown): Promise<T> {
    return this.request<T>('PATCH', this.buildUrl(path), body)
  }

  /**
   * DELETE request.
   * @param path - API path
   */
  async delete<T = void>(path: string): Promise<T> {
    return this.request<T>('DELETE', this.buildUrl(path))
  }

  /**
   * GET request that returns the raw, unparsed `Response` instead of decoded JSON.
   * Used for binary downloads (e.g. `GET /v1/acquisitions/{id}/corpus/download`,
   * which streams a gzip archive when the corpus is ready, or a JSON
   * `CorpusResponse` body otherwise).
   *
   * Applies the same `Authorization` header injection and single-retry-on-401
   * behaviour as {@link HttpClient.get}, and maps a non-2xx response to the same
   * typed errors — it just skips the `response.json()` decode step so the caller
   * can read the body as a stream, blob, or array buffer.
   *
   * @param path - API path (e.g. `/v1/acquisitions/{id}/corpus/download`)
   * @param accept - The `Accept` header to send. Defaults to
   *   `application/gzip, application/json`, what the corpus download serves.
   * @returns The raw `Response`. Callers are responsible for reading its body.
   */
  async getRaw(path: string, accept = 'application/gzip, application/json'): Promise<Response> {
    return this.performRequest('GET', this.buildUrl(path), { Accept: accept })
  }

  // ---------------------------------------------------------------------------
  // Private helpers
  // ---------------------------------------------------------------------------

  private buildUrl(path: string, params?: QueryParams): string {
    const url = `${this.baseUrl}${path}`
    if (!params) return url
    const qs = new URLSearchParams()
    for (const [key, value] of Object.entries(params)) {
      if (value === undefined) continue
      if (Array.isArray(value)) {
        for (const item of value) qs.append(key, String(item))
      } else {
        qs.append(key, String(value))
      }
    }
    const query = qs.toString()
    return query === '' ? url : `${url}?${query}`
  }

  private async request<T>(
    method: string,
    url: string,
    body?: unknown,
    options?: RequestOptions,
  ): Promise<T> {
    const response = await this.performRequest(
      method,
      url,
      { 'Content-Type': 'application/json', Accept: 'application/json' },
      body,
      false,
      options,
    )

    if (response.status === 204) {
      return undefined as T
    }

    return response.json() as Promise<T>
  }

  /**
   * Shared auth-injection, single-401-retry, and error-mapping logic behind both
   * `request()` (JSON in, JSON out) and `getRaw()` (JSON in, raw `Response` out).
   */
  private async performRequest(
    method: string,
    url: string,
    headers: Record<string, string>,
    body?: unknown,
    isRetry = false,
    options?: RequestOptions,
  ): Promise<Response> {
    const auth = options?.auth ?? true
    const token = await this.tokenFor(auth)
    const finalHeaders: Record<string, string> = { ...headers }
    if (token) finalHeaders['Authorization'] = `Bearer ${token}`

    const response = await fetch(url, {
      method,
      headers: finalHeaders,
      ...(body !== undefined && { body: JSON.stringify(body) }),
    })

    // The endpoint is public, so a token it refuses is dropped, not repaired.
    if (auth === 'optional' && token && (response.status === 401 || response.status === 403)) {
      return this.performRequest(method, url, headers, body, true, { ...options, auth: false })
    }

    // Only an authenticated request's 401 means the session expired. With auth
    // off or optional (public endpoints, credential exchanges) it falls through
    // to apiErrorFrom, which keeps the server's message.
    if (response.status === 401 && auth === true && !isRetry) {
      const newToken = await this.onUnauthorized()
      if (newToken) {
        return this.performRequest(method, url, headers, body, true, options)
      }
      throw new AuthError('Session expired. Please re-authenticate.')
    }

    if (!response.ok) {
      throw await apiErrorFrom(response)
    }

    return response
  }

  /** The token to send: none with auth off, and none with it optional when getting one fails. */
  private async tokenFor(auth: boolean | 'optional'): Promise<string | null> {
    if (auth === false) return null
    try {
      return await this.getAccessToken()
    } catch (err) {
      if (auth === 'optional') return null
      throw err
    }
  }
}

/**
 * Builds the SDK error for a non-2xx API response, reading its body.
 *
 * @internal
 */
export async function apiErrorFrom(response: Response): Promise<LedewireError> {
  let body: unknown
  try {
    body = await response.json()
  } catch {
    // Non-JSON body - fall through to use statusText
  }

  const spendCapError = spendCapErrorFromBody(body)
  if (spendCapError) {
    return spendCapError
  }

  const { message, code, type, details } = extractErrorInfo(body, response.statusText)
  const retryAfter = parseRetryAfter(response.headers.get('Retry-After'))

  // Matched on the API's error.type alone, never the status or the message.
  if (type === 'invalid_cursor') {
    return new InvalidCursorError(message, code, details)
  }

  switch (response.status) {
    case 401:
      return new AuthError(message, code, type, details, retryAfter)
    case 403:
      return new ForbiddenError(message, code, type, details, retryAfter)
    case 404:
      return new NotFoundError(message, code, type, details, retryAfter)
    case 429:
      return new RateLimitError(message, code, type, details, retryAfter)
    default:
      return new LedewireError(message, response.status, code, type, details, retryAfter)
  }
}
