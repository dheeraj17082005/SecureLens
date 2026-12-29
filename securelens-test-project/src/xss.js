/**
 * INTENTIONALLY VULNERABLE — FOR SECURITY TESTING ONLY
 * ----------------------------------------------------
 * Vulnerability: Cross-site scripting (XSS) via unsafe HTML output.
 * Purpose: Trigger Semgrep's Express/JavaScript XSS rules.
 *
 * DO NOT execute this code or expose it through a running server.
 */

'use strict';

const express = require('express');

const router = express.Router();

router.get('/greet', (req, res) => {
  const name = req.query.name;

  // INTENTIONALLY VULNERABLE: Untrusted input reflected directly into HTML without escaping.
  const html = '<html><body><h1>Hello, ' + name + '!</h1></body></html>';
  res.send(html);
});

module.exports = router;
