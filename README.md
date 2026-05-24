# SiteLedger Backend

## Overview

This is the Hono + Prisma backend for SiteLedger. It handles:

- authentication and session management
- company, site, customer, vendor, investor, employee, and payment APIs
- Redis-backed caching helpers
- document and logo uploads
- OpenAPI documentation

## Prerequisites

- Node.js 20+
- PostgreSQL
- Redis optional but recommended

## Environment

Copy `.env.example` to `.env` and fill in the required values.

Important variables:

- `DATABASE_URL`
- `JWT_SECRET`
- `REFRESH_TOKEN_SECRET`
- `CORS_ORIGINS`
- `RECAPTCHA_ENABLED`
- `RECAPTCHA_SECRET_KEY`
- `AWS_ACCESS_KEY_ID`
- `AWS_SECRET_ACCESS_KEY`
- `AWS_REGION`
- `S3_BUCKET`

## Scripts

- `npm run dev`: start the API in watch mode
- `npm run build`: compile TypeScript
- `npm run start`: run the compiled server
- `npm run prisma:generate`: generate Prisma client
- `npm run prisma:migrate`: run local Prisma migrations

## Authentication Model

- Login and signup verification create a secure cookie-based session.
- The frontend no longer stores auth tokens in `localStorage`.
- Protected routes accept the secure session cookie, and bearer token support remains for compatibility where needed.
- Password reset is handled through a short-lived secure reset session rather than exposing the reset token in the URL.

## reCAPTCHA

- reCAPTCHA is controlled by `RECAPTCHA_ENABLED`.
- Set `RECAPTCHA_ENABLED=true` only when both of these are configured correctly:
  - backend `RECAPTCHA_SECRET_KEY`
  - frontend `NEXT_PUBLIC_RECAPTCHA_SITE_KEY`
- This project uses invisible reCAPTCHA v3, not the visible checkbox flow.

## API Docs

- OpenAPI spec: `GET /openapi.json`
- Swagger UI: `GET /docs`

## Known Improvement Areas

- The current auth rate limiter is in-memory; move it to Redis for multi-instance production.
- The README and API surface are broader than the existing automated test coverage.
- Some package scripts reference tests that are not present in the repository yet.
