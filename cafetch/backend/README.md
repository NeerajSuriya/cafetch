# Cafetch backend

## Local setup

```bash
cd backend
npm ci
cp .env.example .env
```

Set `DATABASE_URL` in `.env` to the **pooled** Neon PostgreSQL connection string for the intended environment. Keep it local; never commit `.env`.

```dotenv
DATABASE_URL=postgresql://USER:PASSWORD@YOUR-NEON-POOLER-HOST/DATABASE?sslmode=require
```

Start the API:

```bash
npm run dev
```

Health endpoints:

```bash
curl http://127.0.0.1:8080/health
curl http://127.0.0.1:8080/health/database
```

`/health` checks only that the application is running. `/health/database` runs `SELECT 1` through the configured PostgreSQL pool and returns `503` with a generic response when the database is unavailable or unconfigured.

## Café API

All café responses use JSON. Branch IDs and café IDs are UUID strings. Unknown database values are returned as JSON `null` for nullable fields.

### Shared branch fields

Both café endpoints return this branch shape. PostgreSQL numeric coordinates and ratings are serialized as JSON numbers.

```ts
type CafeBranch = {
  id: string;
  cafe: {
    id: string;
    name: string;
  };
  branchName: string | null;
  address: string;
  area: string | null;
  city: string;
  latitude: number | null;
  longitude: number | null;
  ratingValue: number | null;
  reviewCount: number | null;
  priceLevel: number | null;
  costForTwoInr: number | null;
  parkingAvailable: boolean | null;
  openingHours: unknown;
  editorialSummary: string | null;
  featured: boolean;
  primaryPhoto: {
    imageUrl: string;
    thumbnailUrl: string | null;
  } | null;
  tags: EditorialTag[];
};
```

`openingHours` is an untyped JSON value returned directly from the database. Its non-null structure is not yet verified by this API contract; do not assume a shape beyond JSON or `null`.

### `GET /v1/cafes`

Lists **published** café branches only. Results are ordered by `featured` descending, café name ascending, then branch ID ascending.

#### Query parameters

| Parameter | Default | Accepted value | Behavior |
| --- | --- | --- | --- |
| `page` | `1` | Digits only; positive safe integer | One-based page number. |
| `pageSize` | `20` | Digits only; `1` through `100` | Rows per page. |
| `city` | — | Non-empty string | Exact, case-sensitive city match. |
| `area` | — | Non-empty string | Exact, case-sensitive area match. |
| `minRating` | — | Finite number from `0` through `5`, inclusive | Returns rows with `ratingValue >= minRating`; unknown ratings do not match. |
| `priceLevel` | — | Digits only; integer `1` through `4` | Exact price-level match. |
| `parking` | — | Exactly `true` or `false` in lowercase | Exact parking match; unknown parking values do not match. |

`city` and `area` reject blank or whitespace-only strings. Their submitted values are otherwise not trimmed. `minRating` accepts values that JavaScript converts to a finite number in the stated range. Leading zeroes are accepted for digit-only integer parameters.

#### Success response — `200`

```ts
type ListCafesResponse = {
  data: CafeBranch[];
  pagination: {
    page: number;
    pageSize: number;
    total: string;
    totalPages: string;
  };
};
```

`total` and `totalPages` are decimal strings, including zero values such as `"0"`. This preserves PostgreSQL `bigint` counts without JavaScript integer narrowing. `primaryPhoto` contains the first approved, usable photo for card rendering, and `tags` contains the branch's editorial tags. Both are empty or `null` when no matching data exists.

#### Validation response — `400`

```json
{
  "error": {
    "code": "invalid_request",
    "message": "pageSize must not exceed 100."
  }
}
```

Possible validation messages are:

```text
page must be a positive integer.
pageSize must be a positive integer.
pageSize must not exceed 100.
page is too large for pageSize.
city must be a non-empty string.
area must be a non-empty string.
minRating must be a number between 0 and 5.
priceLevel must be an integer between 1 and 4.
parking must be true or false.
```

### `GET /v1/cafes/:id`

Returns one published café branch. The path parameter must be a canonical hyphenated UUID-shaped string; UUID version is not restricted.

#### Success response — `200`

```ts
type Photo = {
  id: string;
  imageUrl: string;
  thumbnailUrl: string | null;
  sourceName: string;
  sourceUrl: string;
  attributionText: string | null;
  attributionUrl: string | null;
  licenseText: string | null;
  licenseUrl: string | null;
  position: number;
  isPrimary: boolean;
};

type EditorialTag = {
  id: string;
  slug: string;
  label: string;
};

type CafeDetailResponse = {
  data: CafeBranch & {
    photos: Photo[];
    tags: EditorialTag[];
  };
};
```

Only photos with both `approval_status = 'approved'` and `is_usable = TRUE` are returned. They are ordered by `isPrimary` descending, then position and ID ascending. Editorial tags contain only `id`, `slug`, and `label`, ordered by label then ID.

#### Not found response — `404`

Invalid IDs, unknown IDs, and unpublished branches all return:

```json
{
  "error": {
    "code": "not_found",
    "message": "Café not found."
  }
}
```

#### Generic server error — `500`

Unhandled API errors do not return SQL, database connection details, or credentials:

```json
{
  "error": {
    "code": "internal_error",
    "message": "Internal server error."
  }
}
```

## Migrations

Apply pending SQL migrations locally:

```bash
npm run migrate
```

For a compiled build:

```bash
npm run build
npm run migrate:compiled
```

Migrations are stored in `migrations/` and run in filename order. The runner takes a transaction-scoped PostgreSQL advisory lock, records each completed migration in `schema_migrations`, and rejects a migration whose contents change after it has been applied.

Do not run migrations against production without intentionally selecting the production Neon pooled connection string.

## Admin dashboard

The separate desktop-first dashboard is served by the Fastify backend at `http://127.0.0.1:8080/admin`. It uses the same database but never sends `DATABASE_URL` or database credentials to the browser.

Apply migration `003_admin_dashboard.sql`, then configure an admin username and a password hash in the backend environment:

```dotenv
ADMIN_USERNAME=admin
ADMIN_PASSWORD_HASH=scrypt$...
ADMIN_SESSION_TTL_HOURS=12
# Required when NODE_ENV=production; leave unset for local HTTP development.
ADMIN_COOKIE_SECURE=false
```

Generate a password hash without putting the plaintext password in source control:

```bash
ADMIN_PASSWORD='use-a-long-local-password' npm run admin:hash
```

Copy the printed hash to `ADMIN_PASSWORD_HASH`, remove `ADMIN_PASSWORD` from the environment, and start the backend. Every dashboard mutation requires the server-issued HttpOnly session cookie plus a CSRF token and same-origin request. Dashboard photo approvals still require an explicit review note and usage-permission evidence. Personal-development imports automatically approve imported photos when the backend environment resolves to development (`NODE_ENV=development`; the backend defaults to development when unset). They retain source metadata and leave usage-permission evidence unverified. Production and public-release imports retain their manual approval safeguards. Café publication continues to use the existing database safeguards.
