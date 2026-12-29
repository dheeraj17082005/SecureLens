/**
 * INTENTIONALLY VULNERABLE — FOR SECURITY TESTING ONLY
 * ----------------------------------------------------
 * Vulnerability: Hardcoded credentials and secrets.
 * Purpose: Trigger Semgrep's JavaScript/Node.js hardcoded secret and credential rules.
 *
 * All values below are FAKE PLACEHOLDERS created strictly for static scanning.
 * They are NOT real credentials, API keys, personal data, or production secrets.
 */

'use strict';

const express = require('express');
const session = require('express-session');
const jwt = require('jsonwebtoken');

const router = express.Router();

// INTENTIONALLY VULNERABLE: Fake hardcoded JWT signing secret.
const JWT_SECRET = 'fake-test-jwt-secret-do-not-use-12345';

// INTENTIONALLY VULNERABLE: Fake hardcoded placeholder credentials.
const DB_CONFIG = {
  host: 'localhost',
  user: 'test_fixture_user',
  password: 'FakePassword_ForStaticTestingOnly!',
  database: 'example_test_db',
};

const EXAMPLE_API_KEY = 'FAKE_API_KEY_PLACEHOLDER_000000000000';

// INTENTIONALLY VULNERABLE: Hardcoded Express session secret.
router.use(
  session({
    secret: 'fake-session-secret-for-static-analysis-only',
    resave: false,
    saveUninitialized: false,
    cookie: { secure: true, httpOnly: true },
  })
);

router.post('/token', (req, res) => {
  const payload = { sub: req.body.userId || 'demo-user' };
  // INTENTIONALLY VULNERABLE: Signing JWT with hardcoded literal secret.
  const token = jwt.sign(payload, JWT_SECRET, { expiresIn: '1h' });
  res.json({ token, apiKeyConfigured: Boolean(EXAMPLE_API_KEY) });
});

module.exports = {
  router,
  DB_CONFIG,
  JWT_SECRET,
  EXAMPLE_API_KEY,
};
