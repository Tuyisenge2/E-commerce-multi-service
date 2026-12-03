# Categories and product assignments

The running catalog service owns category data. Other services consume its
product API; they must not read the retired products.categoryId column.
The old, unmounted controller/model copies are not the running catalog API.
Do not deploy those legacy copies against the migrated database.

## Migration and rollout

Build catalog, stop the old catalog writer, then run:

```sh
docker compose build catalog-service
docker compose stop catalog-service
docker compose run --rm --no-deps catalog-service node dist/migrateCategories.js
docker compose up -d --no-deps catalog-service
```

The versioned migration takes a transaction and table locks, audits normalized
duplicate names and missing referenced categories, creates nullable columns and
foreign keys, copies existing assignments, verifies the copy and records its
version. It is safe to rerun; later runs do not backfill stale legacy columns.
If the audit fails the entire transaction rolls back. Resolve reported records
explicitly before retrying: do not automatically merge or delete categories.
Take a database backup before production rollout. Deploy catalog before clients
begin using categoryIds. Cart/payment/order consumers retain their existing
product fields and do not need a category migration.

Rollback: before any new writes, the old binary can still read the unchanged
legacy column. After new writes, do not simply revert the binary: stop writers,
audit the linking table and restore a database backup or perform a reviewed
data conversion. Products with zero or multiple categories cannot be faithfully
represented by the old required single-category model. No destructive down
migration is provided; keep the linking table and new metadata intact.

## Category fields

Existing name and description requirements remain unchanged. New fields are
optional and nullable: icon, isGlobal, isActive, createdBy, isDeleted. Null flags
mean global=true, active=true, deleted=false. New categories receive effective
defaults based on role; createdBy comes only from authentication, never input.
No new environment variables are required.

Names are trimmed and repeated whitespace collapsed. Database expression indexes
enforce case-insensitive uniqueness for global categories and per creator for
non-global categories. Inactive/deleted records reserve names; conflicts return 409. Invalid inputs return 400. Global categories without a creator are managed
only by admins. A global category used by other sellers cannot become private.

## Category endpoints

- GET /api/v1/categories: public active, non-deleted global categories.
- GET /api/v1/categories?sellerId=UUID: public storefront category options,
  active global categories plus that seller's active non-global categories.
- GET /api/v1/categories?scope=select: authenticated global and own active options.
- GET /api/v1/categories?scope=manage: admin sees all; sellers see only their own
  non-global records, including inactive and deleted records.
- GET /api/v1/categories/icons: controlled allowed icon identifiers.
- GET /api/v1/categories/:id: eligible visible category, respecting ownership.
- POST /api/v1/categories: admin or seller; accepts name, description, optional
  icon/isGlobal/isActive/isDeleted. Sellers cannot create global categories.
- PATCH /api/v1/categories/:id: same fields, all optional; admin or owning seller.
- DELETE /api/v1/categories/:id: soft delete, including when in use.
- POST /api/v1/categories/:id/restore: clear deletion, keep previous active state.

Deleted/inactive category links survive. Products remain accessible; public
responses hide those category details. Owning sellers and admins see retained
assignments on authenticated product reads so unrelated edits need not remove them.
Global navigation never includes seller-only categories. Public storefront
requests explicitly scoped by sellerId can include that seller's active categories.

## Product writes

JSON: categoryIds is an optional array of UUID strings. For multipart, use:

```js
formData.append("categoryIds", JSON.stringify(selectedIds));
```

Repeated categoryIds/categoryIds[] fields are also supported. Normal request-body
limits apply; there is no business maximum category count. Duplicate IDs are
deduplicated. Existing image limits are unchanged.

On creation omission means no categories. On editing omission preserves links;
an explicit array replaces links, and [] removes all links. A product may use any
number of active global categories and its seller's active private categories.
Retaining existing inactive/deleted links is allowed; adding new ones is rejected.
Another seller's private category cannot be assigned. Product writes and links
commit atomically, with ownership checked before upload and again during saving.
New image uploads are cleaned up if the database transaction fails.

Legacy categoryId input is temporarily accepted as a single-item replacement
(null/empty clears). If categoryIds is present, it always wins, including [].
All new clients should send categoryIds and must not submit the derived legacy
field as an additional source of truth.

## Product reads, filters and recommendations

Responses preserve product fields and add categories and categoryIds. categoryId
is derived as the lexicographically smallest _visible_ assigned UUID, or null.
It is not a primary category and can differ by viewer visibility. The retired
database column is never consulted by the active catalog API.

Product endpoints accept categoryIds (comma-separated, JSON array or repeated
query parameters) or legacy categoryId; matching is ANY selected category.
categoryName, sellerId, q/name, minPrice and maxPrice filters are supported.
Recommendations use shared eligible categories; products appear only once.

Existing unpaginated endpoints still return arrays. Supplying page and/or limit
returns {data, total, page, limit}; defaults are page=1, limit=20, maximum limit=100.
Totals count products, not category joins. Explicit categoryIds=[] matches no
products, while omitting the category filter applies no category restriction.

Frontend integration: add optional category flags/icon in management forms,
use a multi-select with categoryIds for products, fetch scope=select for seller
forms and scope=manage for management, render categories arrays rather than a
single categoryId, and offer restore/deactivate actions. No frontend files are
changed by this backend implementation.
