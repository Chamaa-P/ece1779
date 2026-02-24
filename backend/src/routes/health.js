'use strict';

const express = require('express');
const pool = require('../db');
const { version } = require('../../package.json');

const router = express.Router();

// GET /api/health
router.get('/', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString(), version });
});

// GET /api/health/db
router.get('/db', async (req, res) => {
  try {
    const start = Date.now();
    await pool.query('SELECT 1');
    const latencyMs = Date.now() - start;
    res.json({ status: 'ok', database: 'connected', latencyMs, timestamp: new Date().toISOString() });
  } catch (err) {
    res.status(503).json({ status: 'error', database: 'disconnected', error: err.message, timestamp: new Date().toISOString() });
  }
});

module.exports = router;
