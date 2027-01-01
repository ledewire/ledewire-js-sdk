/**
 * Core TypeScript types for the LedeWire SDK.
 *
 * API shape types are generated from `ledewire.yml`
 * (run `pnpm --filter @ledewire/core generate:types` to regenerate).
 * SDK-internal types (token storage, stored tokens) are hand-written below.
 *
 * @module
 */
import type { components, paths } from './api.gen.js'

// ---------------------------------------------------------------------------
// Generated API schema type aliases
// ---------------------------------------------------------------------------

/** JWT bearer token response returned by all buyer authentication endpoints. */
export type AuthenticationResponse = components['schemas']['AuthenticationResponse']

/**
 * What happened to one invitation token sent with `auth.loginWithGoogle()` for
 * an account that already existed. A refused invitation does not refuse the
 * sign-in; `accepted` is `false` and `reason` says why.
 */
export type InvitationOutcome = components['schemas']['InvitationOutcome']

/**
 * Why a store or Company invitation was not accepted. Carried by an
 * {@link InvitationOutcome}, and by a refused signup, Google sign-in or
 * invitation accept (`company.invitations.accept`,
 * `merchant.auth.acceptInvitation`) as `LedewireError.details.reason` (with
 * `type === 'invitation_not_accepted'`).
 */
export type InvitationRefusalReason = components['schemas']['InvitationRefusalReason']

/**
 * A pending store invitation, as `GET /v1/auth/invite-info/{token}` describes it
 * so a signup page can show it before the invitee has an account.
 * `invited_email` is `null` when the invitation names no address; `role` is
 * `'owner'` for an owner invitation and `null` otherwise.
 */
export type InviteInfoResponse = components['schemas']['InviteInfoResponse']

/** Request body for accepting a store invitation as a signed-in merchant. */
export type MerchantAcceptInvitationRequest = NonNullable<
  paths['/v1/auth/merchant/accept-invitation']['post']['requestBody']
>['content']['application/json']

/**
 * The store membership an accepted store invitation created. `role` is
 * `'owner'` (owners are authors too), `'author'`, or `null` for a membership
 * that is neither.
 */
export type MerchantInvitationAcceptedResponse =
  components['schemas']['MerchantInvitationAcceptedResponse']

/** Token response for merchant (store owner) authentication. */
export type MerchantAuthenticationResponse = components['schemas']['MerchantAuthenticationResponse']

/**
 * Token response for a store API key, from `client.auth.loginWithApiKey()` and
 * from refreshing that login's token. `store_id` is the store the key belongs
 * to: pass it to `client.merchant.*(storeId)`.
 */
export type StoreAuthenticationResponse = components['schemas']['StoreAuthenticationResponse']

/**
 * Response from `POST /v1/auth/token/refresh`: a buyer refresh token answers with
 * an {@link AuthenticationResponse}, a merchant one with a
 * {@link MerchantAuthenticationResponse}, and a store API-key one with a
 * {@link StoreAuthenticationResponse}. The SDK refreshes tokens itself, so
 * application code rarely needs this.
 */
export type AuthTokenRefreshResponse =
  paths['/v1/auth/token/refresh']['post']['responses'][200]['content']['application/json']

/** Request body for buyer email/password signup. */
export type AuthSignupRequest = components['schemas']['AuthSignupRequest']

/** Request body for buyer email/password login. */
export type AuthLoginEmailRequest = components['schemas']['AuthLoginEmailRequest']

/** Request body for buyer Google OAuth login. */
export type AuthLoginOAuthRequest = components['schemas']['AuthLoginOAuthRequest']

/** Request body for store API-key authentication. */
export type AuthLoginApiKeyRequest = components['schemas']['AuthLoginApiKeyRequest']

/** Request body for merchant email/password login. */
export type MerchantEmailLoginRequest = components['schemas']['MerchantEmailLoginRequest']

/** Request body for merchant Google OAuth login. */
export type MerchantGoogleLoginRequest = components['schemas']['MerchantGoogleLoginRequest']

/** A store visible to the authenticated merchant user. */
export type ManageableStore = components['schemas']['ManageableStore']

/** A lightweight store entry embedded in the merchant auth response. */
export type MerchantLoginStore = components['schemas']['MerchantLoginStore']

/** A user associated with a merchant store. */
export type MerchantUser = components['schemas']['MerchantUser']

/** Request body for inviting a user to a merchant store. */
// openapi-typescript generates properties with `default:` as required on both
// request and response bodies. For request bodies the correct behaviour is
// optional — the server applies the default when the field is omitted.
// Override here so consumers don't have to supply the field unnecessarily.
export type MerchantInviteRequest = Omit<
  components['schemas']['MerchantInviteRequest'],
  'is_author'
> & { is_author?: boolean }

/** Response from inviting a user to a merchant store. */
export type MerchantInviteResponse = components['schemas']['MerchantInviteResponse']

/** Checkout state for a specific piece of content and user. */
export type ContentAccessInfo = components['schemas']['ContentAccessInfo']

/** The next action a buyer must take in the checkout flow. */
export type NextRequiredAction = ContentAccessInfo['next_required_action']

/**
 * A piece of content with buyer access information: the work's public
 * description (`id`, `content_type`, `title`, `teaser`, `price_cents`,
 * `visibility`, `resource_url`) plus `access_info`. It never carries the
 * deliverable; that comes back only from `purchases.create()`.
 */
export type ContentWithAccessResponse = components['schemas']['ContentWithAccessResponse']

/** A content item in a list response. */
export type ContentListItem = components['schemas']['ContentListItem']

/**
 * Content creation request body — a discriminated union on `content_type`.
 *
 * - `'markdown'` requires `content_body` (plain text markdown — the SDK
 *   encodes it to base64 before transmission).
 * - `'external_ref'` requires `content_uri` (the external resource URL) and
 *   optionally `external_identifier` (namespaced platform ID, e.g. `vimeo:123`).
 * - `'html'` is either inline (`content_body`, plain HTML — the SDK base64-encodes
 *   it before sending) or remote (`content_uri`) — **exactly one of the two**, never
 *   both. The two shapes are modelled as separate union members, each disallowing
 *   the other's field via `?: never`, so passing both is a compile-time error.
 * - `'pdf'`, `'image'`, and `'video'` all require `content_uri` (the SDK never
 *   accepts `content_body` for these types).
 *
 * @remarks
 * The union is assembled here rather than aliased from
 * `components['schemas']['Content']`. The OpenAPI spec defines `Content` as a
 * flat object (no `oneOf`/`discriminator`), so `openapi-typescript` cannot
 * generate the discriminated union that callers need for type-narrowing.
 *
 * Every field except `content_body` and `teaser` is picked from the generated
 * schema, so it cannot drift. Those two stay hand-typed because the generated
 * ones document a base64 string the caller encodes, and the SDK takes plain text
 * and encodes it itself. A compile-time assignability guard below
 * (`_ContentDriftGuard`) errors if the union stops fitting the generated schema.
 *
 * TODO: remove the hand-written union and alias the generated type once
 * `ledewire.yml` uses `oneOf` + `discriminator` for the `Content` schema.
 */
export type Content =
  | (Pick<components['schemas']['Content'], 'title' | 'price_cents' | 'visibility' | 'metadata'> & {
      /** @discriminator */
      content_type: 'markdown'
      /** Full article body in plain text markdown. The SDK base64-encodes this before sending. */
      content_body: string
      /** Optional article teaser in plain text markdown. The SDK base64-encodes this before sending. */
      teaser?: string
    })
  | (Pick<
      components['schemas']['Content'],
      'title' | 'price_cents' | 'visibility' | 'metadata' | 'external_identifier'
    > &
      Required<Pick<components['schemas']['Content'], 'content_uri'>> & {
        /** @discriminator */
        content_type: 'external_ref'
        /** Optional article teaser in plain text markdown. The SDK base64-encodes this before sending. */
        teaser?: string
      })
  | (Pick<components['schemas']['Content'], 'title' | 'price_cents' | 'visibility' | 'metadata'> & {
      /** @discriminator */
      content_type: 'html'
      /** Full HTML body. The SDK base64-encodes this before sending. Mutually exclusive with `content_uri`. */
      content_body: string
      /** Not accepted alongside inline `content_body` — submitting both is rejected with `400`. */
      content_uri?: never
      /** Optional article teaser in plain text markdown. The SDK base64-encodes this before sending. */
      teaser?: string
    })
  | (Pick<
      components['schemas']['Content'],
      'title' | 'price_cents' | 'visibility' | 'metadata' | 'external_identifier'
    > &
      Required<Pick<components['schemas']['Content'], 'content_uri'>> & {
        /** @discriminator */
        content_type: 'html'
        /** Not accepted alongside remote `content_uri` — submitting both is rejected with `400`. */
        content_body?: never
        /** Optional article teaser in plain text markdown. The SDK base64-encodes this before sending. */
        teaser?: string
      })
  | (Pick<
      components['schemas']['Content'],
      'title' | 'price_cents' | 'visibility' | 'metadata' | 'external_identifier'
    > &
      Required<Pick<components['schemas']['Content'], 'content_uri'>> & {
        /** @discriminator */
        content_type: 'pdf' | 'image' | 'video'
        /** Not accepted for `pdf`/`image`/`video` content. */
        content_body?: never
        /** Optional article teaser in plain text markdown. The SDK base64-encodes this before sending. */
        teaser?: string
      })

/**
 * Compile-time drift guard for the hand-written `Content` type.
 *
 * Requires `Content` to be assignable to `components['schemas']['Content']`
 * (the generated flat schema). If `ledewire.yml` adds new required fields or
 * narrows enum values, TypeScript will error here before the mismatch can cause
 * a runtime bug. This is the only protection against silent drift until the spec
 * adopts `oneOf`+`discriminator` and `Content` can be generated automatically.
 *
 * @internal
 */
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- _T exists only for its `extends U` constraint
type _ContentDriftGuard<_T extends U, U> = never
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- checked by declaring it; nothing reads it
type _ContentSchemaCheck = _ContentDriftGuard<Content, components['schemas']['Content']>

/** Full content item returned by the store content endpoints. */
export type ContentResponse = components['schemas']['ContentResponse']

/** Request body for updating content. */
export type ContentUpdateRequest = components['schemas']['ContentUpdateRequest']

/**
 * Request body for creating a wallet payment session (personal or Company).
 * `currency` is optional; the server defaults it to `'usd'`.
 */
// `currency` has a `default:`, so openapi-typescript marks it required — see
// MerchantInviteRequest above.
export type WalletPaymentSessionRequest = Omit<
  components['schemas']['WalletPaymentSessionRequest'],
  'currency'
> & { currency?: string }

/** Response from creating a wallet payment session. */
export type WalletPaymentSessionResponse = components['schemas']['WalletPaymentSessionResponse']

/** Current wallet balance for the authenticated buyer. */
export type WalletBalanceResponse = components['schemas']['WalletBalanceResponse']

/**
 * Status of a wallet payment session. `status` is one of `pending`,
 * `awaiting_verification`, `processing`, `completed`, `cancelled`, `failed`
 * or `reverted`. `balance_cents` is `null` for a Company member.
 */
export type WalletPaymentStatusResponse = components['schemas']['WalletPaymentStatusResponse']

/** A single wallet transaction entry. */
export type WalletTransactionItem = components['schemas']['WalletTransactionItem']

/** Request body for creating a purchase. */
export type PurchaseCreateRequest = components['schemas']['PurchaseCreateRequest']

/**
 * A purchase record.
 *
 * - `license` is the {@link PurchaseLicense} the purchase was delivered under, or `null`
 *   when none was recorded (purchases made before licences were recorded). `null` means "not recorded", never "no rights granted".
 * - `content.publication` is the {@link PurchasePublication} a brokered work was published
 *   under; `null` for a Store's work.
 * - `content.filing` is the {@link ContentSearchFiling} for an SEC filing; `null` for every
 *   other work, and for a filing bought before its filer was recorded.
 * - `content.earnings_call` says which company's earnings call a transcript is of, and when;
 *   `null` for every other work.
 */
export type PurchaseResponse = components['schemas']['PurchaseResponse']

/**
 * The licence one purchase was delivered under, exactly as the work's source granted it.
 *
 * `type` is the source's own licence type: `ON_DEMAND_LICENSE` (partial use),
 * `ON_DEMAND_FULL_USE_LICENSE` (full use), `public-domain` (an SEC filing), `internal-use`
 * (an earnings-call transcript) or `single-use` (a Store's work), and a source may add
 * others. `permissions` lists what was granted (e.g. `PARTIAL_USE`), empty for
 * `public-domain`, `internal-use` and `single-use`. `document_url` points at `/v1/purchases/{id}/license_document`, which
 * `purchases.licenseDocument(id)` downloads; it is `null` until the document is captured.
 */
export type PurchaseLicense = components['schemas']['PurchaseLicense']

/** The Publication a purchased work was published under (`content.publication` on a purchase). */
export type PurchasePublication = components['schemas']['PurchasePublication']

/**
 * An SEC filing's primary document: filer name, ticker, CIK, form type, filing date,
 * period of report and accession number. `filing` on a search result or a purchase's
 * `content`; `null` for any work that is not an SEC filing.
 */
export type ContentSearchFiling = components['schemas']['ContentSearchFiling']

/**
 * A purchase's licence document, as `purchases.licenseDocument(id)` returns it.
 *
 * The body is raw bytes rather than decoded JSON, because the document is whatever the
 * work's source served: usually a PDF, Markdown for LedeWire's own terms (an SEC
 * filing, an earnings-call transcript or a Store's work), or anything else.
 * `ArrayBuffer` is used because it works the same in Node, browsers and edge runtimes:
 * wrap it with `Buffer.from(body)` in Node, `new Blob([body], { type: contentType })` in a
 * browser, or `new TextDecoder().decode(body)` for a `text/*` type.
 */
export interface LicenseDocument {
  /** The document's bytes. */
  body: ArrayBuffer
  /**
   * The `Content-Type` the server sent, verbatim (e.g. `application/pdf`,
   * `text/markdown; charset=utf-8`). `application/octet-stream` when none was sent. The
   * type is the source's choice, so never render the document inline on your own origin
   * on the strength of it.
   */
  contentType: string
}

/**
 * Full checkout state for a buyer/content pair, including auth and fund status.
 * `content_title` is `null` only when nothing names the work.
 */
export type CheckoutStateResponse = components['schemas']['CheckoutStateResponse']

/** Purchase verification result. */
export type PurchaseVerifyResponse = components['schemas']['PurchaseVerifyResponse']

/** Sales summary statistics for a store. */
export type SalesSummaryResponse = components['schemas']['SalesSummaryResponse']

/** A single sale record for a merchant store, including platform fee breakdown. */
export type MerchantSaleResponse = components['schemas']['MerchantSaleResponse']

/** Per-content-title sales rollup returned by the merchant sales list endpoint. */
export type SalesStatisticsItem = components['schemas']['SalesStatisticsItem']

/** Buyer statistics item for a merchant store. */
export type BuyerStatisticsItem = components['schemas']['BuyerStatisticsItem']

/** A merchant x402 URL pricing rule. */
export type MerchantPricingRule = components['schemas']['MerchantPricingRule']

/** A merchant domain verification record for x402 URL gating. */
export type MerchantDomainVerification = components['schemas']['MerchantDomainVerification']

/** Request body for authenticating as a buyer using a named API key + secret. */
export type AuthLoginBuyerApiKeyRequest = components['schemas']['AuthLoginBuyerApiKeyRequest']

/** A buyer API key record (secret is never included after creation). */
export type UserApiKey = components['schemas']['UserApiKey']

/** Request body for creating a new buyer API key. */
export type UserApiKeyCreateRequest = components['schemas']['UserApiKeyCreateRequest']

/**
 * Response returned once when a buyer API key is created.
 * The `secret` is shown exactly once and cannot be retrieved again.
 * Store it immediately in a secrets manager.
 */
export type UserApiKeyCreateResponse = components['schemas']['UserApiKeyCreateResponse']

/**
 * A Payment key: the public half of an Ed25519 key that signs x402 payments. It
 * is never a login credential, and LedeWire never holds the private half, so a
 * Payment key record carries no secret.
 */
export type PaymentKey = components['schemas']['PaymentKey']

/**
 * Request body for registering a Payment key: a name, the unpadded base64url of
 * the 32 raw Ed25519 public-key bytes, and a proof of possession (see
 * `user.paymentKeys.create()`).
 */
export type PaymentKeyCreateRequest = components['schemas']['PaymentKeyCreateRequest']

/** A Machine user's active Payment keys, oldest first, in a `{ data }` envelope. */
export type CompanyMachineUserPaymentKeyList =
  paths['/v1/company/machine-users/{machine_user_id}/payment-keys']['get']['responses'][200]['content']['application/json']

/**
 * Machine-readable reason on an API error envelope, present on refusals that carry one.
 * Branch on this rather than on `message`, which is prose and may be reworded.
 *
 * - `retrieval_failed` — transient; worth retrying.
 * - `not_licensable` — report the work as undelivered.
 * - `price_drifted` — re-quote before retrying.
 * - `client_error` — ours to fix; must never be retried unchanged.
 * - `insufficient_funds` — cleared by funding the wallet.
 * - `daily_spend_cap_reached` — deliberately **not** cleared by funding the wallet; see
 *   {@link SpendCapReachedError}.
 *
 * On the bulk acquisition steps:
 *
 * - `exclusions_unacknowledged` — call `acquisitions.acknowledgeExclusions()` first.
 * - `quote_not_ready` — keep polling a `pending` quote, or re-quote a `failed` one
 *   (`quote_state` says which).
 * - `quote_expired` — re-quote.
 * - `quote_in_progress` — wait for the re-quote already running.
 * - `invalid_acquisition_state` — re-read the acquisition; `status` and
 *   `expected_status` arrive in `LedewireError.details`.
 * - `nothing_to_hold` — every work was excluded; a different Selection is needed.
 * - `run_not_started` — the run could not be queued, so nothing was held and the same
 *   authorization is safe to retry.
 */
export type ErrorType = NonNullable<components['schemas']['ErrorResponse']['error']['type']>

/** The `ErrorResponse` schema — an API error envelope `{ error: { code, message, type? } }`. */
export type ErrorResponse = components['schemas']['ErrorResponse']

/**
 * The authenticated buyer's daily spend cap, read against the current spend window.
 * The cap governs every wallet debit the buyer makes — MCP, REST, or the web payment
 * gate — and spend is derived from completed purchases, so a refund returns allowance.
 *
 * `cap_cents`, `spent_cents`, `remaining_cents` and `resets_at` are spelled exactly as
 * they are in {@link DailySpendCapReachedErrorBody}, so a refusal and this resource
 * describe the same numbers.
 */
export type UserSpendCap = components['schemas']['UserSpendCap']

/**
 * Request body for `PATCH /v1/user/spend-cap`. `daily_spend_limit_cents` is required
 * and is a whole number of cents: a buyer can change the cap but cannot remove it, so
 * `null` and an omitted field are both refused with 422.
 */
export type UserSpendCapUpdateRequest = components['schemas']['UserSpendCapUpdateRequest']

/** An MCP API key record (secret is never included after creation). */
export type McpApiKey = components['schemas']['McpApiKey']

/** Request body for creating a new MCP API key. */
export type McpApiKeyCreateRequest = components['schemas']['McpApiKeyCreateRequest']

/**
 * Response returned once when an MCP API key is created.
 * The `secret` is shown exactly once and cannot be retrieved again.
 */
export type McpApiKeyCreateResponse = components['schemas']['McpApiKeyCreateResponse']

/**
 * A Publication a buyer can license from in bulk — the title a Bulk acquisition is
 * organised around. Listed from LedeWire's own registry, reconciled daily against the
 * broker's directory, rather than from a live call.
 */
export type Publication = components['schemas']['Publication']

/** Every {@link Publication} the broker reports as ready to license, paginated. */
export type PublicationListResponse = components['schemas']['PublicationListResponse']

/**
 * A work a {@link Publication} has available to license, as the broker's catalog lists
 * it. `url` is exactly what an acquisition Selection takes. Every work carries labels:
 * a `page_kind` and up to three `topics`, each with its basis (`page_kind_basis`,
 * `topics_basis`). Labels describe a work and never gate it.
 */
export type PublicationWork = components['schemas']['PublicationWork']

/**
 * One page of a Publication's works, read live from the broker's catalog. Unpriced —
 * pricing happens when a Selection of these URLs is quoted.
 */
export type PublicationWorkListResponse = components['schemas']['PublicationWorkListResponse']

/**
 * Query parameters accepted by `GET /v1/publications/{id}/works`.
 * `from`/`to` are inclusive dates (`YYYY-MM-DD`); `cursor` is the previous page's
 * `next_cursor`, sent back with the same `from`/`to`; `limit` defaults to the maximum
 * (1000). `page_kind` keeps only works of that Page kind, so a filtered page may be
 * empty while `next_cursor` is non-null.
 */
export type PublicationWorksParams = NonNullable<
  paths['/v1/publications/{id}/works']['get']['parameters']['query']
>

/**
 * A Topic: a subject from the IAB Content Taxonomy that a {@link Publication} covers.
 * The slug is the stable API value for one IAB tier-1 entry, and the only values
 * `topics` on {@link PublicationListParams} accepts.
 */
export type TopicSlug = components['schemas']['TopicSlug']

/** One Topic in the directory, with how many listed Publications carry it. */
export type TopicDirectoryEntry = components['schemas']['TopicDirectoryEntry']

/**
 * The Topic directory: every Topic in vocabulary order, with how many listed
 * Publications carry each, plus how many have no Topics yet.
 */
export type TopicDirectoryResponse = components['schemas']['TopicDirectoryResponse']

/**
 * Query parameters accepted by `GET /v1/publications`. The filters combine with AND,
 * and `pagination` counts the filtered set.
 */
// The spec names the Topic filter `topics[]`, its wire form; the SDK takes `topics` and
// writes the brackets itself. `limit` is the spec's alias for `per_page`, left out so
// there is one name for the page size.
export type PublicationListParams = Omit<
  NonNullable<paths['/v1/publications']['get']['parameters']['query']>,
  'topics[]' | 'limit'
> & {
  /** Only Publications carrying any of these Topics. An unknown Topic is a 400. */
  topics?: NonNullable<paths['/v1/publications']['get']['parameters']['query']>['topics[]']
}

/** The Publication a search result belongs to, as `POST /v1/content/search` names it. */
export type ContentSearchPublication = components['schemas']['ContentSearchPublication']

/**
 * One work in a buyer's LedeWire search, from a Store or a brokered Publication.
 * `filing` is a {@link ContentSearchFiling} for an SEC EDGAR filing (priced at 0, and
 * open to every signed-in Buyer), and `null` for every other work. `earnings_call` says
 * which company's call an earnings-call transcript is of, and when, and is `null` for every
 * other work.
 */
export type ContentSearchResult = components['schemas']['ContentSearchResult']

/** A {@link ContentSearchResult} that also names the Publication it was published by. */
export type ContentSearchResultWithPublication =
  components['schemas']['ContentSearchResultWithPublication']

/**
 * Body for `POST /v1/content/search`. Every field is optional. `limit` defaults to 20 on
 * the server, though the generated schema marks it required, so it is made optional here.
 *
 * `publication` keeps only works from one Publication (its `id`, or its exact `name` in any
 * case). `form_type` and `cik` keep only SEC EDGAR filings, and `ticker` one company's
 * filings and earnings-call transcripts. With any of the three, `query` may be omitted to
 * list the works they name, newest first. `form_type` includes amendments (`10-K` also
 * returns `10-K/A`). `fiscal_year` and `fiscal_quarter` keep only earnings-call
 * transcripts, and need a company, named by `ticker` or in `query`.
 *
 * This is the buyer's search, the request `content.search()` takes. A Store's search of its
 * own content is `MerchantContentSearchRequest`.
 */
export type ContentSearchRequest = Partial<components['schemas']['ContentSearchRequest']>

/**
 * The buyer search request under its 0.14.0 name; the same type as {@link ContentSearchRequest}.
 *
 * @deprecated Use {@link ContentSearchRequest}. Kept so 0.14.0 code compiles; removed in a
 *   later breaking release.
 */
export type BuyerContentSearchRequest = ContentSearchRequest

/**
 * One page of a buyer's LedeWire search. Keep paging while `next_cursor` is not null.
 *
 * `unavailable_providers` is deprecated and always empty. Read `partial_results` to
 * learn whether part of the search could not run.
 */
export type ContentSearchResponse = components['schemas']['ContentSearchResponse']

/**
 * A Bulk acquisition — the resource the whole bulk-licensing flow hangs off. The
 * buyer holds this id from the moment they submit a Selection, and every later step
 * reads or advances it: the quote arrives on it, the acknowledgement is a timestamp
 * on it, the hold is sized from its total, and the run writes its outcome back to it.
 */
export type AcquisitionResponse = components['schemas']['AcquisitionResponse']

/**
 * The average price of a sample of works, from `POST /v1/acquisitions/estimate`.
 * An estimate only: nothing is reserved and nothing is sold at it. Each work is
 * priced as a Bulk acquisition's quote would price it, and counted in
 * `unpriced_count` wherever that quote would exclude it. `average_price_micros`
 * is null, never 0, when no work in the sample is priced.
 */
export type AcquisitionEstimateResponse = components['schemas']['AcquisitionEstimateResponse']

/** The priced Selection of an {@link AcquisitionResponse}, and the promise made about it. */
export type AcquisitionQuote = components['schemas']['AcquisitionQuote']

/**
 * One work in an acquisition's Selection, and what happened to it. Every submitted
 * row appears, including the ones LedeWire refused.
 */
export type AcquisitionWork = components['schemas']['AcquisitionWork']

/** Per-work dispositions for a Bulk acquisition, paginated. */
export type PaginatedAcquisitionWorkList = components['schemas']['PaginatedAcquisitionWorkList']

/**
 * Query parameters accepted by `GET /v1/acquisitions/{acquisition_id}/works`:
 * pagination plus optional filters. Filters combine with AND, and
 * `pagination.total` counts only the matching works.
 */
// `limit` is the spec's alias for `per_page`, left out so there is one name for the page size.
export type AcquisitionWorksParams = Omit<
  NonNullable<paths['/v1/acquisitions/{acquisition_id}/works']['get']['parameters']['query']>,
  'limit'
>

/**
 * Where a Bulk acquisition's Corpus is — a state, never an error. A corpus is a
 * rendering of purchases the buyer already holds, not an entitlement of its own, so
 * it can be discarded and rebuilt at no cost to the buyer.
 */
export type CorpusResponse = components['schemas']['CorpusResponse']

/**
 * The signed Manifest of a Bulk acquisition — the audit record itself, not a summary
 * of one. Permanent: it does not expire the way the corpus blob does.
 */
export type CorpusManifestResponse = components['schemas']['CorpusManifestResponse']

/**
 * The append-only, hash-chained log of every Ed25519 key that has signed an
 * audit-export manifest. The trust anchor a verifier resolves a manifest's `kid`
 * through. Served from the public `GET /.well-known/ledewire-signing-keys.json`.
 */
export type SigningKeyHistoryResponse = components['schemas']['SigningKeyHistoryResponse']

/**
 * A single x402 v2 resource entry returned by the Bazaar discovery endpoint.
 * `metadata.title` is `null` for a work stored untitled.
 */
export type X402BazaarResource = components['schemas']['X402BazaarResource']

/** Response from the public x402 Bazaar discovery endpoint (`GET /v1/x402/discovery/resources`). */
export type X402BazaarDiscoveryResponse = components['schemas']['X402BazaarDiscoveryResponse']

/**
 * Query parameters accepted by `GET /v1/x402/discovery/resources`.
 */
export type X402DiscoveryParams = NonNullable<
  paths['/v1/x402/discovery/resources']['get']['parameters']['query']
>

/**
 * Query parameters accepted by `GET /v1/x402/verify-origin`.
 */
export interface X402VerifyOriginParams {
  /**
   * Absolute URL of the page to verify (e.g. `https://theirsite.com/articles/slug`).
   * A missing or invalid URL is not an error: the API answers `verified: false`.
   */
  url: string
  /**
   * The store whose pricing rules may cover the URL. When the URL is not yet
   * registered, the store has verified its domain, and one of its pricing rules
   * matches, the API registers the URL on this request and answers
   * `verified: true`.
   */
  store_id?: string
  [key: string]: string | undefined
}

/**
 * Response from `GET /v1/x402/verify-origin`: either `{ verified: true, content_id,
 * store_id, amount, title }` for a registered URL, or `{ verified: false }`.
 * Branch on `verified`.
 */
export type X402VerifyOriginResponse =
  components['schemas']['VerifyOriginVerified'] | components['schemas']['VerifyOriginUnverified']

/**
 * JSON Web Key Set (RFC 7517) served from `GET /.well-known/x402-jwks.json`: the
 * RS256 public key that signs the `accessToken` in an x402 `PAYMENT-RESPONSE`.
 */
export type X402JwksResponse = components['schemas']['JwksResponse']

/**
 * The x402 v2 settlement result, carried base64-encoded in the `PAYMENT-RESPONSE`
 * header of a successful paid `200`. `accessToken` is omitted (never `null`) when
 * the server has no signing key configured.
 */
export type X402SettlementResponse = components['schemas']['SettlementResponse']

/**
 * The REST and x402 web-gate form of a daily-spend-cap refusal, returned with HTTP
 * `402 Payment Required` by `POST /v1/purchases`, `GET /v1/x402/contents/{id}`, and
 * acquisition authorization. This is the raw wire shape; the SDK throws it as
 * {@link SpendCapReachedError} rather than handing back the JSON body directly.
 */
export type DailySpendCapReachedErrorBody = components['schemas']['DailySpendCapReachedError']

// ---------------------------------------------------------------------------
// Companies
// ---------------------------------------------------------------------------

/** A Company membership role. Only an `admin` can manage the Company. */
export type CompanyRole = CompanyMembership['role']

/**
 * The authenticated buyer's own open Company membership. Names the Company but
 * never its balance: a member sees only what they may still spend.
 */
export type CompanyMembership = components['schemas']['CompanyMembership']

/**
 * A pending invitation to join a Company. Joining always waits for the invitee
 * to accept, because it moves their spending onto the Company wallet. Never
 * carries the acceptance token, which reaches only the invited address.
 */
export type CompanyInvitation = components['schemas']['CompanyInvitation']

/** The Company's pending invitations. */
export type CompanyInvitationList = components['schemas']['CompanyInvitationList']

/** Request body for inviting someone to the Company. */
// `role` has a `default:` (`member`), so openapi-typescript marks it required —
// see MerchantInviteRequest above.
export type CompanyInvitationRequest = Omit<
  components['schemas']['CompanyInvitationRequest'],
  'role'
> & { role?: CompanyRole }

/** Request body for accepting a Company invitation. */
export type CompanyInvitationAcceptRequest = components['schemas']['CompanyInvitationAcceptRequest']

/**
 * An open Company membership as a Company admin sees it. `id` is the membership
 * id the `company.members` methods take — not the member's `user_id`.
 */
export type CompanyMember = components['schemas']['CompanyMember']

/** The Company's open memberships. */
export type CompanyMemberList = components['schemas']['CompanyMemberList']

// The spec says "at least one" as an `anyOf` of a `role` branch and a
// `daily_spend_limit_cents` branch. openapi-typescript adds a third branch with
// both fields optional, so the generated `CompanyMemberRoleRequest` accepts an
// empty body the API refuses. The two branches are spelled out here instead,
// with each field's type taken from the generated `CompanyMember`; a type test
// keeps this assignable to the generated type and fails once that stops
// accepting `{}`, when this can become an alias.
/**
 * Request body for changing a member's role or daily Spend cap — at least one
 * of the two. `daily_spend_limit_cents` cannot be `null`: a Company member is
 * never uncapped.
 */
export type CompanyMemberUpdateRequest =
  | (Pick<CompanyMember, 'role'> & Partial<Pick<CompanyMember, 'daily_spend_limit_cents'>>)
  | (Partial<Pick<CompanyMember, 'role'>> & Pick<CompanyMember, 'daily_spend_limit_cents'>)

/**
 * A Machine user: a Buyer with a name and no email, password or login, owned by
 * a Company and joined as a non-admin member. It authenticates only with the
 * Buyer keys and MCP API keys a Company admin issues it. Deactivation is
 * permanent.
 */
export type CompanyMachineUser = components['schemas']['CompanyMachineUser']

/** The Company's Machine users. */
export type CompanyMachineUserList = components['schemas']['CompanyMachineUserList']

/** Request body for creating a Machine user. */
export type CompanyMachineUserCreateRequest = components['schemas']['CompanyMachineUserRequest']

/**
 * Request body for renaming a Machine user or changing its description. Give
 * at least one of the two. A `null` or blank `description` clears it; `name`
 * cannot be `null`, and is at most 100 characters.
 *
 * Assembled here: the spec expresses "at least one" as an `anyOf`, and the
 * generator adds an all-optional branch that accepts an empty body. Each field's
 * type comes from the generated create request instead.
 */
export type CompanyMachineUserUpdateRequest =
  | (Pick<CompanyMachineUserCreateRequest, 'name'> &
      Pick<Partial<CompanyMachineUserCreateRequest>, 'description'>)
  | (Partial<Pick<CompanyMachineUserCreateRequest, 'name'>> &
      Required<Pick<CompanyMachineUserCreateRequest, 'description'>>)

/**
 * A Machine user's Buyer key (secret never included after creation). It logs in
 * through `auth.loginWithBuyerApiKey()`; its limit is the Machine user's
 * membership Spend cap.
 */
export type CompanyMachineUserBuyerKey = components['schemas']['CompanyMachineUserBuyerKey']

/** A Machine user's Buyer keys, oldest first. */
export type CompanyMachineUserBuyerKeyList = components['schemas']['CompanyMachineUserBuyerKeyList']

/** Request body for creating a Machine user's Buyer key. */
export type CompanyMachineUserBuyerKeyCreateRequest =
  components['schemas']['CompanyMachineUserBuyerKeyRequest']

/**
 * Returned once when a Machine user's Buyer key is created. The `secret` is
 * shown exactly once and cannot be retrieved again.
 */
export type CompanyMachineUserBuyerKeyCreateResponse =
  components['schemas']['CompanyMachineUserBuyerKeyCreateResponse']

/**
 * A Machine user's active MCP API key. Carries buyer scopes only
 * (`mcp:search`, `mcp:purchase`), never a store, and does not expire.
 */
export type CompanyMachineUserMcpKey = components['schemas']['CompanyMachineUserMcpKey']

/** A Machine user's MCP API keys, oldest first. */
export type CompanyMachineUserMcpKeyList = components['schemas']['CompanyMachineUserMcpKeyList']

/** Request body for creating a Machine user's MCP API key. */
export type CompanyMachineUserMcpKeyCreateRequest =
  components['schemas']['CompanyMachineUserMcpKeyRequest']

/**
 * Returned once when a Machine user's MCP API key is created. The `secret` is
 * shown exactly once and cannot be retrieved again.
 */
export type CompanyMachineUserMcpKeyCreateResponse =
  components['schemas']['CompanyMachineUserMcpKeyCreateResponse']

/** A Company wallet top-up that has not settled yet. */
export type CompanyPendingTopUp = components['schemas']['CompanyPendingTopUp']

/** The Company's unsettled top-ups, newest first. */
export type CompanyPendingTopUpList = components['schemas']['CompanyPendingTopUpList']

/**
 * The Company wallet as a Company admin sees it: the spendable balance, what
 * in-flight Bulk acquisitions hold, and what top-ups are on their way. The only
 * response that carries the Company balance.
 */
export type CompanyWallet = components['schemas']['CompanyWallet']

/**
 * One thing the Company paid for — a purchase or a Bulk acquisition drawn on
 * the Company wallet — attributed to the membership that bought it.
 */
export type CompanyPurchase = components['schemas']['CompanyPurchase']

/**
 * The membership a {@link CompanyPurchase} or spend row is attributed to.
 * Recorded at payment time, so it still names a member who has since left.
 */
export type CompanyPurchaseMember = components['schemas']['CompanyPurchaseMember']

/** Everything the Company paid for, newest first, paginated. */
export type CompanyPurchaseList = components['schemas']['CompanyPurchaseList']

/** What each membership, open or closed, has spent of the Company's money. */
export type CompanySpendList = components['schemas']['CompanySpendList']

/**
 * Filters shared by the Company purchase and spend reports. `from`/`to` are
 * inclusive `YYYY-MM-DD` days read in the Company's timezone.
 */
export type CompanyReportFilters = NonNullable<
  paths['/v1/company/spend']['get']['parameters']['query']
>

/**
 * Query parameters accepted by `GET /v1/company/purchases`: the
 * {@link CompanyReportFilters} plus `kind` and pagination.
 */
// `limit` is the spec's alias for `per_page`, left out so there is one name for the page size.
export type CompanyPurchasesParams = Omit<
  NonNullable<paths['/v1/company/purchases']['get']['parameters']['query']>,
  'limit'
>

/**
 * Query parameters accepted by `GET /v1/company/spend`. Lifetime spend when
 * neither `from` nor `to` is given.
 */
export type CompanySpendParams = CompanyReportFilters

/**
 * Pagination parameters accepted by paginated list endpoints.
 *
 * Pass as the final argument to any `list()` or `search()` method that
 * accepts optional pagination. Omitting either field defers to the server
 * default (page 1, 25 items per page).
 */
export interface PaginationParams {
  /** Page number (1-based). Defaults to 1. */
  page?: number
  /** Items per page. Maximum 100. Defaults to 25. */
  per_page?: number
  [key: string]: number | undefined
}

/** Pagination metadata included in all paginated list responses. */
export type PaginationMeta = components['schemas']['PaginationMeta']

/** Paginated list of content items (merchant content endpoints). */
export type PaginatedContentList = components['schemas']['PaginatedContentList']

/** Paginated list of per-title sales statistics. */
export type PaginatedSalesList = components['schemas']['PaginatedSalesList']

/** Paginated list of anonymised buyer statistics. */
export type PaginatedBuyersList = components['schemas']['PaginatedBuyersList']

/** Paginated list of store members. */
export type PaginatedUsersList = components['schemas']['PaginatedUsersList']

// ---------------------------------------------------------------------------
// SDK-level types (inline API shapes not promoted to named schemas)
// ---------------------------------------------------------------------------

/**
 * Platform-level public configuration returned by `GET /v1/config/public`.
 * No authentication required. Use this to get the Google OAuth client ID
 * before the user has signed in.
 */
export type PublicConfigResponse = components['schemas']['PublicConfigResponse']

/**
 * Store public configuration returned by `GET /v1/merchant/{store_id}/config`.
 * The `google_client_id` is used to initialise the Google OAuth button on the
 * buyer-facing storefront; it is `null` when the server has no Google client ID
 * configured.
 */
export type StoreConfig =
  paths['/v1/merchant/{store_id}/config']['get']['responses'][200]['content']['application/json']

/**
 * Request body for initiating a buyer password reset.
 * Sent to `POST /v1/auth/password/reset-request`.
 */
export type AuthPasswordResetRequestBody =
  paths['/v1/auth/password/reset-request']['post']['requestBody']['content']['application/json']

/**
 * Request body for completing a buyer password reset: the email, the 6-digit
 * `reset_code` delivered to it, and the new `password` (minimum 6 characters).
 * Sent to `POST /v1/auth/password/reset`.
 */
export type AuthPasswordResetBody =
  paths['/v1/auth/password/reset']['post']['requestBody']['content']['application/json']

/**
 * Response returned by both password reset endpoints.
 * Contains a human-readable confirmation message.
 */
export type AuthPasswordResetResponse = components['schemas']['MessageResponse']

/**
 * Request body for initiating a merchant password reset.
 * Sent to `POST /v1/auth/merchant/password/reset-request`.
 */
export type MerchantPasswordResetRequestBody =
  paths['/v1/auth/merchant/password/reset-request']['post']['requestBody']['content']['application/json']

/**
 * Request body for completing a merchant password reset: the email, the 6-digit
 * `reset_code` delivered to it, and the new `password` (minimum 6 characters).
 * Sent to `POST /v1/auth/merchant/password/reset`.
 */
export type MerchantPasswordResetBody =
  paths['/v1/auth/merchant/password/reset']['post']['requestBody']['content']['application/json']

/**
 * Response returned by both merchant password reset endpoints.
 * Contains a human-readable confirmation message.
 */
export type MerchantPasswordResetResponse = components['schemas']['MessageResponse']

/**
 * Request body for adding a domain for verification. The `www.` prefix is
 * stripped automatically by the server.
 */
export type MerchantDomainAddRequest =
  paths['/v1/merchant/{store_id}/domains']['post']['requestBody']['content']['application/json']

/**
 * Request body for triggering a DNS verification check. The `www.` prefix is
 * stripped automatically by the server.
 */
export type MerchantDomainVerifyRequest =
  paths['/v1/merchant/{store_id}/domains/verify']['post']['requestBody']['content']['application/json']

/**
 * Response from triggering domain verification: whether the job was `queued`,
 * the `domain`, and its `status` at the time of enqueueing (not the final result).
 */
export type MerchantDomainVerifyResponse =
  paths['/v1/merchant/{store_id}/domains/verify']['post']['responses'][202]['content']['application/json']

/**
 * Request body for creating a pricing rule: a glob `url_pattern` and the
 * `price_cents` charged for access to matching URLs.
 *
 * @remarks
 * **Use `https://` patterns.** An `http://` pattern means the merchant's page
 * loads without TLS — browsers flag it as "Not Secure" and the buyer's session
 * is visible in plaintext. The Ledewire payment API itself always uses HTTPS,
 * but the merchant page context matters for user trust.
 *
 * Setting `price_cents` to `0` makes all matching URLs freely accessible —
 * the x402 server short-circuits directly to `200` without a payment round-trip.
 * Verify the intended price before creating a rule.
 */
export type MerchantPricingRuleCreateRequest =
  paths['/v1/merchant/{store_id}/pricing_rules']['post']['requestBody']['content']['application/json']

/**
 * Request body for updating a store member's permissions: `is_author`, and
 * `author_fee_bps` (0–10000, or `null` to revert to the store default).
 */
export type MerchantUserUpdateRequest =
  paths['/v1/merchant/{store_id}/users/{id}']['patch']['requestBody']['content']['application/json']

/**
 * Request body for `client.acquisitions.create()`: the works to license, in the
 * order they should be recorded (a Selection), one URL per element. Every row gets
 * a disposition, refused ones included — a row that vanished silently between
 * upload and quote is exactly the failure the
 * `client.acquisitions.acknowledgeExclusions()` step exists to prevent. Typically
 * the `url`s from one or more pages of `client.publications.listWorks()`.
 */
export type AcquisitionCreateRequest =
  paths['/v1/acquisitions']['post']['requestBody']['content']['application/json']

// ---------------------------------------------------------------------------
// SDK-internal types (not in the OpenAPI spec)
// ---------------------------------------------------------------------------

/**
 * Interface for pluggable token storage adapters.
 * Implement this to persist tokens across page loads or in a server-side store.
 *
 * @example
 * ```ts
 * // Persist across tabs and browser restarts (browser only)
 * import { localStorageAdapter } from '@ledewire/browser'
 * const lw = init({ apiKey, storage: localStorageAdapter() })
 * ```
 *
 * @example
 * ```ts
 * // Persist within the current tab only — cleared on tab close (browser only)
 * import { sessionStorageAdapter } from '@ledewire/browser'
 * const lw = init({ apiKey, storage: sessionStorageAdapter() })
 * ```
 */
export interface TokenStorage {
  /** Retrieve stored token data, or null if none. */
  getTokens(): StoredTokens | null | Promise<StoredTokens | null>
  /** Persist token data. */
  setTokens(tokens: StoredTokens): void | Promise<void>
  /** Clear all stored token data (called on logout). */
  clearTokens(): void | Promise<void>
}

/** Internal representation of stored authentication tokens. */
export interface StoredTokens {
  accessToken: string
  refreshToken: string
  /** Unix timestamp (ms) when the access token expires. */
  expiresAt: number
  /**
   * The store a store API-key session belongs to, from the `store_id` of the
   * login or refresh response (never decoded from the token). Absent for every
   * other kind of session.
   */
  storeId?: string
}

// ---------------------------------------------------------------------------
// SDK-level derived types
// ---------------------------------------------------------------------------

/**
 * Next step in a content checkout flow. Consumer-facing alias for
 * `CheckoutStateResponse['checkout_state']['next_required_action']`.
 *
 * **Single-use purchase model:** there is no terminal "you have access" state.
 * A completed purchase does not imply access — `has_purchased` means only "has ever
 * bought" — so `next_required_action` can still read `'purchase'` for content the
 * buyer already bought once. Buying again is how the buyer receives the content:
 * the delivery (`content_body` / `content_uri`) is returned directly in the
 * response to `POST /v1/purchases`, and nowhere else — not on `GET`/list, and not
 * via a since-withdrawn `'view_content'` state.
 */
export type CheckoutNextAction = 'authenticate' | 'fund_wallet' | 'purchase'

/**
 * Checkout state machine result for a specific content item, as returned by
 * `lw.checkout.state()`.
 *
 * This is a consumer-facing alias for {@link CheckoutStateResponse} — the two
 * types are identical. Prefer `CheckoutState` in application code; use
 * `CheckoutStateResponse` when you need to explicitly reference the OpenAPI
 * schema name.
 *
 * Note: `checkout_state.has_sufficient_funds` is `boolean | null` because the
 * API omits or nulls the field when the buyer is unauthenticated.
 */
export type CheckoutState = CheckoutStateResponse
