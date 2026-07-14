# AI Attendance System (Frontend + PostgreSQL backend)

This folder contains:
- Frontend: `index.html`, `styles.css`, `app.js`
- Backend: `server.js` (Express + PostgreSQL)

## 1) Install backend deps
From this folder:
```bash
npm install
```

## 2) Configure PostgreSQL
1. Create a database named `gcuf_attendance` (or change `PGDATABASE` in `.env`).
2. Copy env:
```bash
copy .env.example .env
```
3. Update `.env` values if needed.

## 3) Start server
```bash
npm start
```

Backend runs at:
- http://localhost:3001/health
- API under http://localhost:3001/api/

## 4) Frontend integration
Next step is to update `app.js` so it uses these endpoints instead of IndexedDB.

