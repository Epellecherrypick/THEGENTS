# THEGENTS

React/Vite storefront and admin dashboard with an Express API and MongoDB.

## Local setup

Use Node.js 22.12 or newer.

```sh
npm ci
```

Copy `.env.example` to `.env`. Set `MONGODB_URI`, `ADMIN_EMAIL` and a unique `ADMIN_PASSWORD` of 12–128 characters. The admin is created on first startup. Changing the environment password later does not replace an existing account password. Keep `.env` out of Git.

```sh
npm run dev:all
```

Open the Vite URL for the storefront and `/admin` for the dashboard. Add products through the dashboard. To populate an empty database with sample products, run `npm run seed:catalog`.

## Store features

- Customer registration, sign-in, profile editing, password changes and order history.
- Admin product management, image uploads, color and size variants, customer listings and order status views.
- Search, saved items, shopping bag and newsletter subscriptions.
- Manual OPay checkout in naira with sender name, phone, account number, optional transfer reference and delivery address.

## Manual transfers

1. The signed-in customer submits their order details. The server calculates the total from current product prices and checks availability.
2. The confirmation screen shows the OPay account and exact order total. The customer transfers the money using their banking app.
3. Open the order in the admin dashboard. Compare the sender details and full amount against the actual OPay transaction history before selecting **Confirm received transfer**. Submitted details alone do not prove payment.
4. Confirmation deducts stock once and moves the order to Processing. If stock has become unavailable, the order is marked Review. Restock and retry, or resolve the transfer directly with the customer. Pending orders can be rejected.

The store account and WhatsApp number are configured in `src/storeContact.js`. Check these details before launch. Payments and refunds are handled manually in OPay. No bank PIN, password or OTP is collected. Sender account numbers and delivery details are stored in MongoDB and exposed to administrators. Restrict database access, use HTTPS and establish a retention policy for customer data.

Email addresses are used as login identifiers and are not verified. Customers can change their password while signed in. For lost passwords, the site provides a WhatsApp support link. Verify identity carefully before helping anyone recover an account.

## Production

Set these variables in the hosting service.

| Variable | Purpose |
| --- | --- |
| `MONGODB_URI` | MongoDB connection string |
| `MONGODB_DB_NAME` | Optional database name override |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Initial administrator credentials |
| `SITE_URL` | Public HTTPS origin. Render supplies `RENDER_EXTERNAL_URL` as a fallback |
| `PORT` | Hosting service port, defaults to 5000 |
| `TRUST_PROXY_HOPS` | Set only to match the hosting proxy topology |
| `VITE_DELIVERY_INFO`, `VITE_RETURNS_INFO` | Public store policies included at build time |

MongoDB must support transactions for stock deduction, as on an Atlas replica set. Keep `DEMO_MODE=false` for the working store.

```sh
npm ci
npm run build
npm run check:deploy
npm start
```

The server serves the built site and API together. Use `/api/health` for readiness. `DEMO_MODE=true` starts a catalog-only preview without database features. Configure HTTPS at the hosting edge.

## Docker

Build from the project root and provide runtime secrets through your hosting environment or an ignored local environment file.

```sh
docker build -t thegents --build-arg SITE_URL=https://your-domain.com .
docker run --env-file .env -p 5000:5000 thegents
```

The image excludes local `.env` files.

## Verification

```sh
npm run lint
npm test
```

For database integration tests, set `TEST_MONGODB_URI` to a disposable MongoDB replica set and run `npm test`. The test creates and drops a randomly named `thegents_test_*` database. Never point it at production.

If startup reports duplicate key code 11000, back up the database and run `npm run db:check-indexes` against it. Review the affected records in Atlas before correcting them.

Before launch, verify backups, configure monitoring and shared edge rate limiting, and review privacy, consent, retention and support policies. Built-in rate limits are per process.
