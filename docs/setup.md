# Local setup

1. Install Node.js 24+, Docker with Compose, and npm.
2. Run `npm ci`.
3. Copy `.env.example` to ignored `.env` and retain loopback/local settings.
4. Run `docker compose up -d`.
5. Run `npm run db:init`.
6. Run `npm run dev`.

The API listens on `127.0.0.1:7030`; the UI listens on `127.0.0.1:7028`. Local credentials for DynamoDB Local are
dummy values selected only when `DYNAMODB_ENDPOINT` is configured. They are never included in browser assets.

Local workspace data is in the Compose volume. Resetting it is an explicit operator action, not a development command.
No normal test or CI job imports an existing deployment.
