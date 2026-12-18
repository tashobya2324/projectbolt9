# server

The Cloudflare Worker: the API, the D1 schema, and R2 storage for raw trip
files. See docs/SRS.md Section 9 for the full endpoint table; this slice
covers POST /api/trips only, per Section 14 step 3.

## Setup

```
cd server
npm install
```

This project is not yet wired to a real Cloudflare account. Before
`npm run dev` or a deploy will work, create the real resources and put
their ids into wrangler.toml:

```
npx wrangler d1 create bolt
npx wrangler r2 bucket create bolt-trips
npx wrangler d1 migrations apply bolt --local
```

Both commands need a free Cloudflare account with no card on file, per
AGENTS.md's budget rule.

## Tests

```
npm test
```

test/tripFormat.test.ts runs against the shared vectors in
sim/vectors/trip_rows.json, which the analysis module's own validator
must also agree with. The POST /api/trips handler in src/index.ts is
written against the same D1 and R2 bindings wrangler.toml declares, but
is not yet exercised by an automated test; that needs a Workers test
runtime (Miniflare or vitest's Workers pool) that this slice did not set
up. Noted in docs/STATUS.md as a known gap.
