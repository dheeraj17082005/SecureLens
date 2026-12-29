# securelens-test-project

> **WARNING — STATIC SCANNING FIXTURE ONLY**
>
> This project contains **intentionally vulnerable** JavaScript/Node.js code created strictly for testing static analysis in **SecureLens** (Semgrep JavaScript/Node.js security rules).
>
> - **Do not execute or run** this application.
> - **Do not deploy** this project or expose it on any network.
> - All credentials, secrets, and configuration values are **fake placeholder values** created solely for testing.

## Project Structure

```text
securelens-test-project/
├── package.json
├── README.md
└── src/
    ├── app.js                 # Express application wiring (does not start a server)
    ├── hardcoded-secrets.js   # Hardcoded credentials and JWT/session secrets
    ├── sql-injection.js       # SQL injection via unsafe string concatenation
    ├── command-injection.js   # OS command injection via child_process.exec()
    ├── xss.js                 # Reflected XSS via unsafe HTML output in res.send()
    └── eval-injection.js      # Code injection via insecure eval()
```

## Intentional Vulnerabilities

| File | Vulnerability | Expected Semgrep Finding Type |
| --- | --- | --- |
| `src/hardcoded-secrets.js` | Hardcoded JWT secret, Express session secret, and placeholder database/API credentials | Hardcoded secret / credential detection (e.g., `hardcoded-jwt-secret`, `express-session-hardcoded-secret`) |
| `src/sql-injection.js` | SQL query built by concatenating `req.query.username` directly into the SQL string | SQL injection / tainted SQL string passed to `.query()` |
| `src/command-injection.js` | User input `req.query.host` concatenated into a shell command passed to `child_process.exec()` | OS command injection / unsafe `child_process` execution |
| `src/xss.js` | Unescaped `req.query.name` concatenated directly into an HTML response via `res.send()` | Reflected XSS / direct response write with untrusted input |
| `src/eval-injection.js` | Unsanitized `req.query.expr` passed directly to `eval()` | Code injection / `eval()` with non-literal expression |

## Verification (Static Only)

You can verify that every file is syntactically valid JavaScript without executing any vulnerable code:

```bash
npm run syntax-check
```
