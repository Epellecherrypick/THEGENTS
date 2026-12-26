# THEGENTS

React/Vite storefront and admin workspace with an Express API and MongoDB.

## Local setup

Use Node.js 22.12 or newer and npm.

```sh
npm ci
```

Copy `.env.example` to `.env` if you do not already have one. Set `MONGODB_URI` to a reachable MongoDB instance and `ADMIN_PASSWORD` to a unique password of 12–128 characters. The configured `ADMIN_EMAIL` is bootstrapped as an administrator on first startup. Do not commit `.env`.

```sh
npm run dev:all
```

Open the Vite URL for the storefront and `/admin` for the admin workspace. Sign in with the configured admin credentials. Existing admin passwords are not overwritten when the environment changes. If the configured email already belongs to a customer, startup stops so the conflict can be resolved deliberately.

Create products from the admin workspace. To populate an **empty** database with sample products and stock of 10, explicitly run `npm run seed:catalog`. Replace sample products and photography before launch.

## Working features

- Customer registration, sign-in, sign-out, profile editing and order history.
- Admin-only product creation, editing and removal, account listings, order status updates and aggregate demo-order summaries.
- Product images can be uploaded from the admin product form as JPEG, PNG or WebP files up to 5 MB. Uploads are stored in MongoDB and served by the storefront.
- Products support a brand, SKU, description, custom sizes and color options with individual images and stock per size. Customers select their color and size before adding a piece to the bag.
- Storefront search, category filters, saved items, bag and newsletter subscriptions.
- Signed-in demo checkout records an order in MongoDB using current server-side prices and checks stock. Retrying the same checkout does not create another order.

Demo orders do not charge money, reserve or decrement inventory, or represent fulfilled purchases. Paystack is not connected. The dashboard labels their value as demo order value. A real payment integration and inventory reservation are needed before accepting payments.

The dashboard lists up to the 1,000 most recent products, customers and orders per view. Summary counts and order-value aggregates use the database. Customer order history shows the 100 most recent orders.

## Production

Set these environment variables in the hosting service.

| Variable | Purpose |
| --- | --- |
| `MONGODB_URI` | MongoDB connection string |
| `MONGODB_DB_NAME` | Optional database name override |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Initial administrator bootstrap credentials |
| `SITE_URL` | Public HTTPS origin, for example `https://store.example` |
| `PORT` | Hosting service port, defaults to 5000 |
| `TRUST_PROXY_HOPS` | Optional number of trusted proxy hops. Set only to match the hosting topology |
| `VITE_SUPPORT_EMAIL` | Public support address |
| `VITE_DELIVERY_INFO`, `VITE_RETURNS_INFO` | Public store policies |

Vite public variables and `SITE_URL` must be set **before building**. The production session cookie requires HTTPS. Configure TLS at the hosting edge and route traffic to the Node process.

On Render, THEGENTS automatically uses `RENDER_EXTERNAL_URL` when `SITE_URL` is unset. Set `SITE_URL` explicitly only if you want to use a custom domain or another hosting provider.

```sh
npm ci
npm run build
npm run check:deploy
npm start
```

Production startup requires a MongoDB connection, HTTPS site origin and admin bootstrap configuration. The server serves the built site and API together. Use `/api/health` as the readiness endpoint. `DEMO_MODE=true` starts a catalog-only preview without database features and is unsuitable for launch.

## Docker

Build from the project root. Supply the public site settings as build arguments so Vite includes them in the frontend.

```sh
docker build -t thegents --build-arg SITE_URL=https://your-domain.com --build-arg VITE_SUPPORT_EMAIL=support@your-domain.com --build-arg "VITE_DELIVERY_INFO=Your delivery policy" --build-arg "VITE_RETURNS_INFO=Your returns policy" .
```

Run with the server settings supplied at runtime.

```sh
docker run --env-file .env -p 5000:5000 thegents
```

Set `SITE_URL` in the runtime environment to the same HTTPS origin used for the build. Supply MongoDB and admin credentials only at runtime. Terminate HTTPS at your hosting edge or reverse proxy. The image excludes local `.env` files.

## Verification

```sh
npm run lint
npm test
```

The default tests include a production build and catalog-only smoke test. To run the database integration test, set `TEST_MONGODB_URI` to a **disposable test MongoDB** and run `npm test`. The test creates and drops a randomly named `thegents_test_*` database. Do not point it at a production cluster. The integration test is skipped without this variable.

If startup reports duplicate key code 11000, back up the database and run `npm run db:check-indexes` against the same database. This read-only check reports duplicate group counts without printing values. Review the affected records in Atlas before merging or correcting them, then redeploy. Missing indexed fields can also produce duplicates.

Before launch, verify database backups and restore, configure monitoring and shared edge rate limiting, and review privacy, consent, retention and customer support policies. Password recovery and email verification are not implemented. The built-in rate limits are per process and are not a substitute for shared infrastructure controls. Legacy order requests from the earlier preview are not migrated into the new orders collection.
# THEGENTS
