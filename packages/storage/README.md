# @rcic/storage

The only place the S3 SDK is touched. A thin, resilience-wrapped client
(`ObjectStore`) for presigning uploads, checking object existence, deleting objects,
and a bucket-level health check — used identically by `apps/api` (presign/confirm) and
`apps/worker` (garbage collection), so there is exactly one implementation of "how we
talk to the bucket" rather than two that could drift apart.

## Run in isolation

Not runnable standalone — it's a library consumed by `apps/api` and `apps/worker`. To
exercise it, point either app at a real S3-compatible endpoint (MinIO locally, via
`docker compose up -d`) and use its presign/upload flow.

## Scripts

| Command | Does |
|---|---|
| `pnpm --filter @rcic/storage run build` | `tsc` → `dist/` |
| `pnpm --filter @rcic/storage run typecheck` | `tsc --noEmit` |

No dedicated test suite — its correctness is exercised through `apps/api`'s e2e tests
(presign/complete against a real MinIO container) and `apps/worker`'s asset-GC job.

## Depends on

- `@aws-sdk/client-s3`, `@aws-sdk/s3-request-presigner` — the actual S3 client.
- `cockatiel` — wraps every outbound call in timeout(3s) + retry(3 attempts,
  exponential backoff) + circuit-breaker(opens after 5 consecutive failures).
- A reachable S3-compatible endpoint at runtime, configured by the **caller** (`api`/
  `worker` each construct their own `ObjectStore` from their own env vars — this
  package holds no config of its own).

## Depended on by

- `apps/api`'s `StorageService` (`src/uploads/storage.service.ts`) — presign, head,
  public URL, health.
- `apps/worker`'s asset-GC job (`src/jobs.ts`) — head, delete.

## Structure

Single file, `src/index.ts`:

- `ObjectStore` class — `presignPut` (signs a PUT with `Content-Length` bound into
  the signature, so a client can't upload a different size than it declared), `head`
  (existence check, returns `null` rather than throwing on 404), `delete` (treats
  deleting a missing object as success, matching S3's own semantics), `publicUrl`,
  `healthy` (bucket-level `HeadBucket`).
- Configured with `forcePathStyle: true` — required by MinIO, harmless for R2/AWS.
