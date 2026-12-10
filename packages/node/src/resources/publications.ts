import type { HttpClient } from '@ledewire/core'
import type {
  Publication,
  PublicationListParams,
  PublicationListResponse,
  PublicationWorkListResponse,
  PublicationWorksParams,
} from '@ledewire/core'

/**
 * Bulk-licensing publications namespace — the read-only catalog a Selection is
 * built from. Every endpoint is public: no buyer JWT is required to browse what
 * is licensable before authenticating, and a stale or expired session never
 * blocks a request.
 *
 * Every method sends the client's token when there is one. A signed-in Buyer may
 * also see Publications listed only to Buyers, such as SEC EDGAR, and has a
 * rate-limit allowance of their own on `listWorks`. A merchant's or store's token
 * is refused here, so those clients see the anonymous results. If the API refuses the token
 * or a new one can't be had, the request is sent anonymously, so a result may be
 * the anonymous one even when a session is stored. A client holding login
 * credentials (`apiKey`, or a Buyer key through `createAgentClient`) logs in to
 * get a token.
 *
 * Not every Publication's works can be listed: for one that can't, such as SEC
 * EDGAR, `listWorks` throws a `LedewireError` with `statusCode === 422`. Search
 * those with `content.search()`, and SEC filings with its `form_type`, `ticker`
 * or `cik` filters. A caller the Publication isn't shown to gets a
 * `NotFoundError` instead.
 *
 * @example
 * ```ts
 * const { data } = await client.publications.list()
 * const licensable = data.filter((p) => p.bulk_licensable)
 *
 * const page = await client.publications.listWorks(licensable[0].id, {
 *   from: '2026-01-01',
 *   to: '2026-01-31',
 * })
 * // A page can legitimately be empty inside the requested range — check
 * // `date_filter` before concluding "nothing changed in that window".
 * if (page.date_filter === 'unsupported') {
 *   console.warn('This publication has no modification dates; the range could not be applied.')
 * }
 * ```
 */
export class PublicationsNamespace {
  constructor(protected readonly http: HttpClient) {}

  /**
   * Lists every publication the broker reports as ready to license, ordered by
   * name. Served from LedeWire's own registry (reconciled daily against the
   * broker's directory), so it answers even while the broker is unreachable.
   *
   * A publication that publishes no `FULL_USE` rate is still listed, flagged
   * `bulk_licensable: false`, rather than omitted. `bulk_licensable`, `q` and
   * `topics` narrow the list on the server and combine with AND. `pagination`
   * counts the filtered set, and `unclassified_count` counts listed publications
   * with no Topics yet whatever the filter, so a Topic-filtered page can be
   * incomplete.
   *
   * `coverage_horizon` states how far back LedeWire has swept a publication:
   * `horizon_at` is the oldest date reached, `as_of` when that sweep began (the
   * broker can add older works afterwards), and `sources` where it looked.
   * `null` means no horizon has been established yet — not a horizon of zero.
   *
   * @param params - Optional pagination and filter parameters.
   * @returns A paginated list of publications.
   */
  async list(params?: PublicationListParams): Promise<PublicationListResponse> {
    return this.http.get<PublicationListResponse>(
      '/v1/publications',
      params && {
        page: params.page,
        per_page: params.per_page,
        q: params.q,
        bulk_licensable: params.bulk_licensable,
        'topics[]': params.topics,
      },
      { auth: 'optional' },
    )
  }

  /**
   * Returns one publication, exactly as its row in {@link PublicationsNamespace.list}
   * shows it. Served from the same registry, so it answers while the broker is
   * unreachable. An id the list would not show the same caller is a 404 here too.
   *
   * @param id - The publication ID.
   * @returns The publication.
   * @throws `NotFoundError` when no listed publication has this ID.
   */
  async get(id: string): Promise<Publication> {
    return this.http.get<Publication>(`/v1/publications/${encodeURIComponent(id)}`, undefined, {
      auth: 'optional',
    })
  }

  /**
   * Returns one page of a publication's article URLs, read live from the
   * broker's catalog and optionally bounded by modification date. A page of
   * `url`s is exactly what {@link AcquisitionsNamespace.create}'s Selection
   * takes. Works are not priced here — pricing happens when the Selection is
   * quoted.
   *
   * **Check `date_filter` before treating an empty page as "nothing in
   * range".** Some publications' catalogs carry no modification dates at all;
   * on those, the broker's date filter returns nothing and this comes back as
   * `date_filter: 'unsupported'` rather than `'applied'` — a different answer
   * from "no works were modified in that window", which the unfiltered catalog
   * cannot confirm either way.
   *
   * Paginate with `next_cursor`: pass it back as `cursor` alongside the same
   * `from`/`to` to fetch the next page. A `null` `next_cursor` means the walk
   * is over — an empty page carrying a cursor is not the end.
   *
   * Sign in first when you can: a signed-in Buyer has a rate-limit allowance of
   * their own, where callers who are not signed in share one. The token is sent
   * when the client has one; without one, or if the API refuses it, the request
   * is sent anonymously.
   *
   * Every work carries labels: a `page_kind` (`article`, `discussion`, `data`,
   * `section_index`, `homepage`, `media`, `utility` or `unclassified`) and up to three `topics`,
   * each with the basis it rests on. Labels describe a work and never gate it.
   * Pass `page_kind` to keep only works of that kind. Each page is read from the
   * catalog first and then filtered, so a filtered page may be short or empty
   * while `next_cursor` is still non-null: keep paging until it is `null`.
   *
   * @param id - The publication ID.
   * @param params - Optional `from`/`to` date bounds (inclusive, `YYYY-MM-DD`),
   *   `cursor` for the next page, `limit` (defaults to the maximum, 1000), and
   *   `page_kind` to keep only works of one Page kind.
   * @returns A page of the publication's works.
   * @throws {LedewireError} (`statusCode === 422`) when the publication is one
   *   the caller can see but its works can't be listed, such as SEC EDGAR for a
   *   signed-in Buyer. Use `content.search()` for those.
   * @throws {NotFoundError} when {@link PublicationsNamespace.get} would too.
   * @throws {RateLimitError} (`statusCode === 429`) when the endpoint's rate
   *   limit is exhausted. The SDK does not retry automatically. Wait
   *   `err.retryAfter` seconds before calling again, when it is set.
   */
  async listWorks(
    id: string,
    params?: PublicationWorksParams,
  ): Promise<PublicationWorkListResponse> {
    return this.http.get<PublicationWorkListResponse>(
      `/v1/publications/${encodeURIComponent(id)}/works`,
      params,
      { auth: 'optional' },
    )
  }
}
