const mongoose = require('mongoose');
const { Query } = require('../models/Query');
const { generateChatResponse } = require('../services/aiService');

function sanitizeFarmContext(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const allowed = ['farm_id', 'farm_name', 'location', 'crop', 'season', 'area_hectares', 'soil_type', 'irrigation_type', 'latitude', 'longitude'];
  const clean = {};
  for (const key of allowed) {
    const val = raw[key];
    if (typeof val === 'string') clean[key] = val.trim().slice(0, 200);
    else if (typeof val === 'number' && Number.isFinite(val)) clean[key] = val;
  }
  return clean;
}

async function createQuery(req, res) {
  try {
    const { text, farmContext } = req.body || {};
    if (!text || typeof text !== 'string' || !text.trim() || text.trim().length > 4000) {
      return res.status(400).json({ error: 'Valid text (1-4000 characters) is required' });
    }

    const cleanText = text.trim();
    const safeContext = sanitizeFarmContext(farmContext);
    const authUserId = req.user?.sub ? String(req.user.sub) : null;

    let queryId = null;
    try {
      if (mongoose.connection.readyState === 1) {
        const query = await Query.create({
          userId: authUserId && mongoose.Types.ObjectId.isValid(authUserId) ? authUserId : null,
          text: cleanText,
          status: 'pending',
          metadata: {
            farmer_id: authUserId || 'guest',
            crop: safeContext.crop,
            farm_name: safeContext.farm_name,
            location: safeContext.location,
            soil_type: safeContext.soil_type
          }
        });
        queryId = query._id;
      }
    } catch (dbErr) {
      console.warn('Query DB log fallback:', dbErr.message);
    }

    const answer = await generateChatResponse(cleanText, safeContext);

    if (queryId && mongoose.connection.readyState === 1) {
      Query.findByIdAndUpdate(queryId, { response: answer, status: 'answered' }).catch(() => {});
    }

    res.status(200).json({ success: true, id: queryId, response: answer });
  } catch (err) {
    console.error('Error in createQuery:', err);
    res.status(500).json({
      error: 'failed to create query',
      ...(process.env.NODE_ENV === 'production' ? {} : { message: err.message })
    });
  }
}

async function getResponseById(req, res) {
  try {
    const { id } = req.params;
    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ error: 'Invalid query ID format' });
    }
    const query = await Query.findById(id).lean();
    if (!query) return res.status(404).json({ error: 'Query not found' });

    const isOfficer = req.user?.role === 'officer';
    if (!isOfficer) {
      if (!query.userId || String(query.userId) !== String(req.user?.sub)) {
        return res.status(403).json({ error: 'Access denied to this query' });
      }
    }

    res.json({ id: query._id, status: query.status, response: query.response });
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch query response' });
  }
}

module.exports = { createQuery, getResponseById };


