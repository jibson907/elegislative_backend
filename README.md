# E-Legislative System - Backend

Express REST API with MongoDB (Mongoose) for the Adamawa State House of Assembly
E-Legislative Public Hearing & Bills Passing Management System.
The React frontend lives in a separate repo (elegislative_frontend).

## Setup

```bash
npm install
cp .env.example .env    # set MONGODB_URI and SESSION_SECRET
npm run dev             # http://localhost:5050
```

If connecting fails with `querySrv ECONNREFUSED`, add `DNS_SERVERS=8.8.8.8,1.1.1.1` to `.env`.

## API

| Method | Path | Access |
|--------|------|--------|
| POST | /api/auth/login, /api/auth/logout | public |
| GET | /api/auth/me, /api/stats | public |
| GET | /api/bills, /api/bills/:id | public |
| POST | /api/bills/:id/comments | public |
| POST | /api/bills | member |
| POST | /api/bills/:id/vote | member |
| POST | /api/bills/:id/advance | admin or Speaker |
| DELETE | /api/bills/:id | admin |
| GET, DELETE | /api/comments, /api/comments/:id | admin |
| GET, POST, PUT, DELETE | /api/users, /api/users/:id | admin |

## Migrating from the old MySQL database

`npm run migrate` imports `database/adamawa_elegislative.sql` (not included in
this repo) into MongoDB, **replacing** existing data. Add `-- --dry-run` to preview.
