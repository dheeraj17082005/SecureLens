/**
 * INTENTIONALLY VULNERABLE — FOR SECURITY TESTING ONLY
 * ----------------------------------------------------
 * Vulnerability: SQL injection via unsafe string concatenation.
 * Purpose: Trigger Semgrep's JavaScript/Node.js SQL injection rules.
 *
 * DO NOT execute this code against a real database.
 */

'use strict';

const express = require('express');
const mysql = require('mysql2');

const router = express.Router();

// Placeholder connection configuration (never connected in static testing).
const db = mysql.createConnection({
  host: 'localhost',
  user: 'test_fixture_user',
  database: 'example_test_db',
});

router.get('/users', (req, res) => {
  const username = req.query.username;

  // INTENTIONALLY VULNERABLE: Unsanitized user input concatenated into SQL query.
  const query = "SELECT id, username FROM users WHERE username = '" + username + "'";

  db.query(query, (err, results) => {
    if (err) {
      return res.status(500).json({ error: 'Database error' });
    }
    return res.json(results);
  });
});

module.exports = router;
