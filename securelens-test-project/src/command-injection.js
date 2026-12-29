/**
 * INTENTIONALLY VULNERABLE — FOR SECURITY TESTING ONLY
 * ----------------------------------------------------
 * Vulnerability: OS command injection via unsafe child_process.exec().
 * Purpose: Trigger Semgrep's JavaScript/Node.js command injection rules.
 *
 * DO NOT execute this code or expose it through a running server.
 */

'use strict';

const express = require('express');
const { exec } = require('child_process');

const router = express.Router();

router.get('/ping', (req, res) => {
  const host = req.query.host;

  // INTENTIONALLY VULNERABLE: Untrusted user input concatenated into shell command.
  const command = 'ping -c 1 ' + host;

  exec(command, (error, stdout, stderr) => {
    if (error) {
      return res.status(500).json({ error: 'Command execution failed' });
    }
    return res.type('text/plain').send(stdout || stderr);
  });
});

module.exports = router;
