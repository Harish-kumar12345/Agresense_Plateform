const express = require('express');
const router = express.Router();
const { createQuery, getResponseById } = require('../controllers/queryController');
const { requireAuth, optionalAuth } = require('../middleware/auth');

// POST /api/query - Create a new query (AI advisor)
router.post('/', optionalAuth, createQuery);

// GET /api/query/response/:id - Get response by ID (authenticated owner or officer only)
router.get('/response/:id', requireAuth, getResponseById);

module.exports = router;
