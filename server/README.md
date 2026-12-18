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

The login cookie is signed with SESSION_SECRET, which is not in
wrangler.toml on purpose; set it with `npx wrangler secret put
SESSION_SECRET` (and, for local dev, add the same value to a git
ignored server/.dev.vars as `SESSION_SECRET=<value>`).

There is no signup endpoint (Section 9.1 has none); create the first
users and devices by hand:

```
node scripts/hash_password.mjs "a real password"
npx wrangler d1 execute bolt --local --command "INSERT INTO users (email, pw_hash, role, gate) VALUES ('gate1@example.org', '<hash printed above>', 'gate', 'North')"
npx wrangler d1 execute bolt --local --command "INSERT INTO devices (id, kind, token_hash, status, created_at) VALUES ('007', 'device', '<sha256 of the device token>', 'active', '2027-01-01T00:00:00Z')"
```

seed.sql has a ready made demo gate user, manager user, and device for
local development only; load it with `npx wrangler d1 execute bolt
--local --file=seed.sql`. Its credentials are printed in its own
comment. Never load it into a real deployment.

## Running it locally

```
npm run dev
```

wrangler.toml's [assets] block serves web/ as static files from the
same Worker, at the same origin, so the session cookie actually gets
sent (SameSite=Lax needs same-origin, or it won't ride along on a
cross-origin fetch). Once running:

* Gate app: http://localhost:8787/gate/
* Manager app: http://localhost:8787/manager/
* Operator app: http://localhost:8787/operator/

Upload a trip to try the whole loop: issue device 007 from the gate app,
then POST a trip file to /api/trips with `Authorization: Bearer
devtoken123`, then return the device from the gate app. sim/output/ has
a synthetic one from `python -m analysis.simulate` (analysis/README.md).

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
