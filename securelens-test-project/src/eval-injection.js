/**
 * INTENTIONALLY VULNERABLE — FOR SECURITY TESTING ONLY
 * ----------------------------------------------------
 * Vulnerability: Code injection via insecure use of eval().
 * Purpose: Trigger Semgrep's JavaScript/Node.js eval detection rules.
 *
 * DO NOT execute this code or expose it through a running server.
 */

'use strict';

const express = require('express');

const router = express.Router();

router.get('/calculate', (req, res) => {
  const expression = req.query.expr;

  // INTENTIONALLY VULNERABLE: Untrusted user input passed directly to eval().
  const result = eval(expression);
  res.json({ result });
});

module.exports = router;
