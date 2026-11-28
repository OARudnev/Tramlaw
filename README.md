# Tramlaw
A small online store that offers shopping cart and order tracking functionalities for its customers.
https://tramlaw.herokuapp.com

Copy `.env.default` to `.env` and fill in the MySQL settings. Use InnoDB for the order, line-item and user tables so checkout and order edits can use transactions. Set `SESSION_SECRET` to a private random value (generate one with `openssl rand -hex 32`). Changing it signs existing sessions out.

To enable admin access, set `ADMIN_USER_ID` to the ID of an existing trusted account. Leave it empty to disable admin access. To send order emails, configure `SMTP_HOST` and `SMTP_FROM`, plus the port and credentials required by your provider.
