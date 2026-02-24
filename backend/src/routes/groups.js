'use strict';

const express = require('express');
const pool = require('../db');
const auth = require('../middleware/auth');

const router = express.Router();
router.use(auth);

// GET /api/groups - list groups the authenticated user belongs to
router.get('/', async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT g.id, g.name, g.description, g.created_by, g.created_at, gm.role
       FROM groups g
       JOIN group_members gm ON gm.group_id = g.id
       WHERE gm.user_id = $1
       ORDER BY g.created_at DESC`,
      [req.user.sub]
    );
    return res.json({ groups: rows });
  } catch (err) {
    return next(err);
  }
});

// POST /api/groups - create a new group
router.post('/', async (req, res, next) => {
  const client = await pool.connect();
  try {
    const { name, description } = req.body;
    if (!name || typeof name !== 'string' || name.trim().length === 0) {
      return res.status(400).json({ error: 'Group name is required' });
    }

    await client.query('BEGIN');

    const { rows: groupRows } = await client.query(
      `INSERT INTO groups (name, description, created_by)
       VALUES ($1, $2, $3)
       RETURNING id, name, description, created_by, created_at`,
      [name.trim(), description || null, req.user.sub]
    );
    const group = groupRows[0];

    // Auto-add creator as admin
    await client.query(
      `INSERT INTO group_members (group_id, user_id, role) VALUES ($1, $2, 'admin')`,
      [group.id, req.user.sub]
    );

    await client.query('COMMIT');
    return res.status(201).json({ group });
  } catch (err) {
    await client.query('ROLLBACK');
    return next(err);
  } finally {
    client.release();
  }
});

// GET /api/groups/:id - get group details and members
router.get('/:id', async (req, res, next) => {
  try {
    const { id } = req.params;

    // Check membership
    const memberCheck = await pool.query(
      'SELECT role FROM group_members WHERE group_id = $1 AND user_id = $2',
      [id, req.user.sub]
    );
    if (memberCheck.rows.length === 0) {
      return res.status(403).json({ error: 'Access denied' });
    }

    const { rows: groupRows } = await pool.query(
      'SELECT id, name, description, created_by, created_at FROM groups WHERE id = $1',
      [id]
    );
    if (groupRows.length === 0) {
      return res.status(404).json({ error: 'Group not found' });
    }

    const { rows: members } = await pool.query(
      `SELECT u.id, u.username, u.email, gm.role, gm.joined_at
       FROM group_members gm
       JOIN users u ON u.id = gm.user_id
       WHERE gm.group_id = $1
       ORDER BY gm.joined_at ASC`,
      [id]
    );

    return res.json({ group: groupRows[0], members });
  } catch (err) {
    return next(err);
  }
});

// POST /api/groups/:id/members - add a member (admin only)
router.post('/:id/members', async (req, res, next) => {
  try {
    const { id } = req.params;
    const { userId, role = 'member' } = req.body;

    if (!userId) {
      return res.status(400).json({ error: 'userId is required' });
    }
    if (!['admin', 'member'].includes(role)) {
      return res.status(400).json({ error: "role must be 'admin' or 'member'" });
    }

    // Only admins may add members
    const adminCheck = await pool.query(
      "SELECT role FROM group_members WHERE group_id = $1 AND user_id = $2 AND role = 'admin'",
      [id, req.user.sub]
    );
    if (adminCheck.rows.length === 0) {
      return res.status(403).json({ error: 'Only group admins can add members' });
    }

    // Ensure target user exists
    const userCheck = await pool.query('SELECT id FROM users WHERE id = $1', [userId]);
    if (userCheck.rows.length === 0) {
      return res.status(404).json({ error: 'User not found' });
    }

    const { rows } = await pool.query(
      `INSERT INTO group_members (group_id, user_id, role)
       VALUES ($1, $2, $3)
       ON CONFLICT (group_id, user_id) DO UPDATE SET role = $3
       RETURNING group_id, user_id, role, joined_at`,
      [id, userId, role]
    );
    return res.status(201).json({ member: rows[0] });
  } catch (err) {
    return next(err);
  }
});

// DELETE /api/groups/:id - delete a group (admin/creator only)
router.delete('/:id', async (req, res, next) => {
  try {
    const { id } = req.params;

    // Verify caller is an admin of the group or the creator
    const check = await pool.query(
      `SELECT gm.role, g.created_by FROM groups g
       JOIN group_members gm ON gm.group_id = g.id
       WHERE g.id = $1 AND gm.user_id = $2`,
      [id, req.user.sub]
    );

    if (check.rows.length === 0) {
      return res.status(403).json({ error: 'Access denied' });
    }

    const { role, created_by } = check.rows[0];
    if (role !== 'admin' && created_by !== req.user.sub) {
      return res.status(403).json({ error: 'Only group admins or the creator can delete the group' });
    }

    await pool.query('DELETE FROM groups WHERE id = $1', [id]);
    return res.status(204).send();
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
