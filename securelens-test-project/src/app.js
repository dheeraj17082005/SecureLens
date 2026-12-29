/**
 * INTENTIONALLY VULNERABLE TEST FIXTURE
 * -------------------------------------
 * This Express application wires together intentionally vulnerable routers
 * strictly for static security scanning with SecureLens / Semgrep.
 *
 * DO NOT run this server or expose it on any network.
 */

'use strict';

const express = require('express');
const { router: secretsRouter } = require('./hardcoded-secrets');
const sqlInjectionRouter = require('./sql-injection');
const commandInjectionRouter = require('./command-injection');
const xssRouter = require('./xss');
const evalInjectionRouter = require('./eval-injection');

const app = express();
app.use(express.json());

// Mount static-testing fixture routes (never executed at runtime).
app.use('/secrets', secretsRouter);
app.use('/sql', sqlInjectionRouter);
app.use('/cmd', commandInjectionRouter);
app.use('/xss', xssRouter);
app.use('/eval', evalInjectionRouter);

// Intentionally exported without calling app.listen() so this stays a static fixture.
module.exports = app;
