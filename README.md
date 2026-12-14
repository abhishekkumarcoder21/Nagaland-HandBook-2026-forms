# Nagaland Statistical Handbook 2026
## Multi-Department Data Collection, Submission & Approval Management System

A production-ready full-stack web application built for the **Directorate of Economics & Statistics, Government of Nagaland** using **TypeScript on Node.js**, **Express**, **React + Vite**, and **PostgreSQL**.

---

## Technology Stack

- **Language:** TypeScript on Node.js (v22+)
- **Backend:** Express 4, Zod, `pg` (`node-postgres`), Argon2id (`argon2`), PyJWT-compatible `jsonwebtoken`, Multer, ExcelJS, SheetJS (`xlsx`), Helmet, CORS
- **Frontend:** React 19 + Vite 6, TypeScript, React Router DOM 7, Tailwind CSS v4, Lucide React
- **Database:** PostgreSQL 19 (17 tables with `JSONB` for department-specific template records)

---

## Running Locally on Windows 11

### 1. First-Time Setup (Already completed if PostgreSQL is initialized)
From `nagaland-handbook-2026/backend/`:
```powershell
npm install
npm run migrate
npm run ingest
npm run bootstrap-admin
```
Optional: provision login accounts for all 47 departments in one command (`reports/initial_department_credentials.csv`):
```powershell
npm run provision-departments
```

### 2. Start Backend (Terminal 1)
From `nagaland-handbook-2026/backend/`:
```powershell
npm run dev
```
Backend runs at `http://127.0.0.1:8000` (health check: `http://127.0.0.1:8000/api/health`).

### 3. Start Frontend (Terminal 2)
From `nagaland-handbook-2026/frontend/`:
```powershell
npm install
npm run dev
```
Open **`http://localhost:3000/login`** in your browser.

---

## Running Tests & Builds

From `nagaland-handbook-2026/backend/`:
```powershell
npm run typecheck
npm run build
npm test
```

From `nagaland-handbook-2026/frontend/`:
```powershell
npm run typecheck
npm run build
```
