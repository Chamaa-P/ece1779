'use strict';

const express = require('express');
const pool = require('../db');
const auth = require('../middleware/auth');

const router = express.Router();
router.use(auth);

/** Ensure caller is a member of the group; returns membership row or null. */
async function getMembership(groupId, userId) {
  const { rows } = await pool.query(
    'SELECT role FROM group_members WHERE group_id = $1 AND user_id = $2',
    [groupId, userId]
  );
  return rows[0] || null;
}

// GET /api/transactions/group/:groupId - list transactions for a group
router.get('/group/:groupId', async (req, res, next) => {
  try {
    const { groupId } = req.params;
    const membership = await getMembership(groupId, req.user.sub);
    if (!membership) {
      return res.status(403).json({ error: 'Access denied' });
    }

    const { rows } = await pool.query(
      `SELECT t.id, t.group_id, t.user_id, u.username, t.amount, t.type, t.description, t.created_at
       FROM transactions t
       JOIN users u ON u.id = t.user_id
       WHERE t.group_id = $1
       ORDER BY t.created_at DESC`,
      [groupId]
    );
    return res.json({ transactions: rows });
  } catch (err) {
    return next(err);
  }
});

// POST /api/transactions/group/:groupId - record a transaction
router.post('/group/:groupId', async (req, res, next) => {
  try {
    const { groupId } = req.params;
    const { amount, type, description } = req.body;

    const membership = await getMembership(groupId, req.user.sub);
    if (!membership) {
      return res.status(403).json({ error: 'Access denied' });
    }

    if (!amount || isNaN(parseFloat(amount)) || parseFloat(amount) <= 0) {
      return res.status(400).json({ error: 'amount must be a positive number' });
    }
    if (!['contribution', 'withdrawal'].includes(type)) {
      return res.status(400).json({ error: "type must be 'contribution' or 'withdrawal'" });
    }

    const parsedAmount = parseFloat(amount).toFixed(2);

    const { rows } = await pool.query(
      `INSERT INTO transactions (group_id, user_id, amount, type, description)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, group_id, user_id, amount, type, description, created_at`,
      [groupId, req.user.sub, parsedAmount, type, description || null]
    );
    return res.status(201).json({ transaction: rows[0] });
  } catch (err) {
    return next(err);
  }
});

// GET /api/transactions/group/:groupId/summary - totals per type
router.get('/group/:groupId/summary', async (req, res, next) => {
  try {
    const { groupId } = req.params;
    const membership = await getMembership(groupId, req.user.sub);
    if (!membership) {
      return res.status(403).json({ error: 'Access denied' });
    }

    const { rows } = await pool.query(
      `SELECT
         COALESCE(SUM(amount) FILTER (WHERE type = 'contribution'), 0) AS total_contributions,
         COALESCE(SUM(amount) FILTER (WHERE type = 'withdrawal'),   0) AS total_withdrawals,
         COUNT(*) FILTER (WHERE type = 'contribution') AS contribution_count,
         COUNT(*) FILTER (WHERE type = 'withdrawal')   AS withdrawal_count
       FROM transactions
       WHERE group_id = $1`,
      [groupId]
    );

    const summary = rows[0];
    summary.balance = (
      parseFloat(summary.total_contributions) - parseFloat(summary.total_withdrawals)
    ).toFixed(2);

    return res.json({ summary });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
