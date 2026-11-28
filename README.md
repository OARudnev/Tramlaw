# Tramlaw

Tramlaw is a small service-ordering app built with Express, Handlebars, and MySQL. Customers can browse services, add them to a cart, and track their orders. They can edit a new order or cancel one while it is new or accepted. An administrator can manage order statuses, and customers can receive email updates.

## Install and test

From the repository root, use Node.js 24 and npm to install the locked dependencies and run the regression suite. The tests use database and email test doubles, so you can run them before configuring MySQL or SMTP.

```sh
npm ci --ignore-scripts --legacy-peer-deps
npm rebuild bcrypt
npm test
```

The install skips the legacy Sass build. The storefront uses assets already checked into `public/`, and the server needs bcrypt’s native binding. CI runs the suite on Node.js 24 and the project's original runtime, Node.js 10.19.0. [CI workflow](.github/workflows/ci.yml)

## Run the storefront locally

1. **Prepare MySQL.** Use an existing Tramlaw database or restore a development copy. The application expects the `users`, `services`, `itemsInServices`, `orders`, and `servicesInOrders` tables. Schema migrations and seed data are absent from this repository. Use InnoDB for `users`, `orders`, and `servicesInOrders` so checkout can roll back a failed write.
2. **Configure the app.** On first setup, copy the environment template and generate a session secret.

   ```sh
   cp .env.default .env
   openssl rand -hex 32
   ```

   In `.env`, set `DB_HOST`, `DB_USER`, `DB_PASSWORD`, and `DB_NAME` for your development database. Paste the generated value into `SESSION_SECRET`. Keep it stable between restarts. Changing it signs users out.

3. **Start the server.**

   ```sh
   npm start
   ```

   Open [localhost:3000](http://localhost:3000), register an account, and add a service from the catalogue to your cart. After checkout, open `/orders` to see the new order.

## Optional configuration

| Setting | Purpose |
| --- | --- |
| `PORT` | HTTP port. Defaults to `3000`. |
| `ADMIN_USER_ID` | ID of an existing trusted account. Sign in as that user and open `/adm_1` to manage orders. Leaving it empty disables admin access. |
| `SMTP_HOST`, `SMTP_FROM` | SMTP server and sender address for order notifications. Leaving the host empty disables email. |
| `SMTP_PORT` | Defaults to `587`. Set it to `465` for implicit TLS. |
| `SMTP_USER`, `SMTP_PASSWORD` | Credentials for SMTP providers that require authentication. |
