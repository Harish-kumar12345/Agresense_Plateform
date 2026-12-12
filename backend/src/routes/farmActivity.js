const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const { FarmActivity } = require('../models/FarmActivity');
const { Farm } = require('../models/Farm');
const { requireAuth } = require('../middleware/auth');

const VALID_ACTIVITY_TYPES = [
  'Sowing', 'Irrigation', 'Fertilization', 'Pesticide Application',
  'Weeding', 'Disease Inspection', 'Harvesting'
];

async function verifyFarmOwnership(farmId, user) {
  if (!farmId || typeof farmId !== 'string' || user?.role === 'officer') return true;
  if (mongoose.connection.readyState !== 1) return true;
  const farm = await Farm.findOne({ farm_id: farmId.trim() }).select('farmer_id').lean();
  if (farm && farm.farmer_id && String(farm.farmer_id) !== String(user.sub)) {
    return false;
  }
  return true;
}

const path = require('path');
const fs = require('fs');

// ICAR Package of Practices (PoP) Master Agronomic Guidelines
let icarGuidelines = {};
try {
  const popPath = path.join(__dirname, '../data/icar_package_of_practices.json');
  if (fs.existsSync(popPath)) {
    const raw = JSON.parse(fs.readFileSync(popPath, 'utf8'));
    icarGuidelines = raw.crops || {};
  }
} catch (e) {
  console.warn('Could not load ICAR Package of Practices:', e.message);
}

// In-memory fallback storage for farm activities (Clearly marked as DEMO_SEED)
const inMemoryActivities = [
  {
    activity_id: 'act_demo_1',
    farm_id: 'farm_demo_1',
    field_name: 'Green Valley Rice Farm',
    crop: 'Rice',
    activity_type: 'Sowing',
    date: new Date(Date.now() - 65 * 86400000).toISOString(),
    quantity_details: 'Seed rate: 35 kg/ha (ICAR PoP Transplanted Paddy guideline)',
    notes: 'Sown in nursery bed with moist soil preparation and carbendazim seed treatment',
    createdAt: new Date(Date.now() - 65 * 86400000).toISOString(),
    is_demo: true,
    data_origin: 'DEMO_SEED'
  },
  {
    activity_id: 'act_demo_2',
    farm_id: 'farm_demo_1',
    field_name: 'Green Valley Rice Farm',
    crop: 'Rice',
    activity_type: 'Irrigation',
    date: new Date(Date.now() - 45 * 86400000).toISOString(),
    quantity_details: 'Canal water flow: 4-5cm field submergence (ICAR water regime)',
    notes: 'Maintained standing water level during active tillering stage',
    createdAt: new Date(Date.now() - 45 * 86400000).toISOString(),
    is_demo: true,
    data_origin: 'DEMO_SEED'
  },
  {
    activity_id: 'act_demo_3',
    farm_id: 'farm_demo_1',
    field_name: 'Green Valley Rice Farm',
    crop: 'Rice',
    activity_type: 'Fertilization',
    date: new Date(Date.now() - 30 * 86400000).toISOString(),
    quantity_details: 'Urea: 32.5 kg/ha (25% top dressing split at tillering), DAP: 100 kg/ha basal',
    notes: 'Applied top dressing fertilizer before panicle initiation per ICAR 3-split schedule',
    createdAt: new Date(Date.now() - 30 * 86400000).toISOString(),
    is_demo: true,
    data_origin: 'DEMO_SEED'
  },
  {
    activity_id: 'act_demo_4',
    farm_id: 'farm_demo_1',
    field_name: 'Green Valley Rice Farm',
    crop: 'Rice',
    activity_type: 'Disease Inspection',
    date: new Date(Date.now() - 15 * 86400000).toISOString(),
    quantity_details: 'Inspected 10 sample spots across field (ICAR-NCIPM economic threshold scouting)',
    notes: 'Bacterial leaf blight scouting below economic threshold; prophylactic bio-control recommended',
    createdAt: new Date(Date.now() - 15 * 86400000).toISOString(),
    is_demo: true,
    data_origin: 'DEMO_SEED'
  },
  {
    activity_id: 'act_demo_5',
    farm_id: 'farm_demo_1',
    field_name: 'Green Valley Rice Farm',
    crop: 'Rice',
    activity_type: 'Pesticide Application',
    date: new Date(Date.now() - 10 * 86400000).toISOString(),
    quantity_details: 'Azadirachtin 10,000 ppm (Neem Oil): 1.5 L/ha (CIBRC / ICAR calibrated dose)',
    notes: 'Preventative bio-pesticide spray during evening hours; PHI = 0 days',
    createdAt: new Date(Date.now() - 10 * 86400000).toISOString(),
    is_demo: true,
    data_origin: 'DEMO_SEED'
  }
];

// Helper to sanitize activity object
const formatActivity = (act) => ({
  activity_id: act.activity_id,
  farm_id: act.farm_id || 'default_farm',
  field_name: act.field_name || 'Green Valley Rice Farm',
  crop: act.crop,
  activity_type: act.activity_type,
  date: act.date ? new Date(act.date).toISOString() : new Date().toISOString(),
  quantity_details: act.quantity_details || '',
  notes: act.notes || '',
  createdAt: act.createdAt ? new Date(act.createdAt).toISOString() : new Date().toISOString()
});

/**
 * GET /api/farm-activities/guidelines
 * Fetch official ICAR Package of Practices agronomic guidelines (seed rates, fertilizer schedules, irrigation)
 * Placed before parameterized /:id routes.
 */
router.get('/guidelines', (req, res) => {
  try {
    const { crop } = req.query;
    if (crop !== undefined && typeof crop !== 'string') {
      return res.status(400).json({ success: false, message: 'crop query parameter must be a string' });
    }
    if (crop && crop.trim()) {
      const cleanCrop = crop.trim().toLowerCase();
      const matchedKey = Object.keys(icarGuidelines).find(k => k.toLowerCase() === cleanCrop);
      if (matchedKey) {
        return res.json({
          success: true,
          crop: matchedKey,
          authority: 'Indian Council of Agricultural Research (ICAR)',
          guidelines: icarGuidelines[matchedKey]
        });
      }
      return res.status(404).json({
        success: false,
        message: `No specific ICAR guidelines found for crop: ${crop.trim()}`,
        availableCrops: Object.keys(icarGuidelines)
      });
    }

    return res.json({
      success: true,
      authority: 'Indian Council of Agricultural Research (ICAR)',
      availableCrops: Object.keys(icarGuidelines),
      guidelines: icarGuidelines
    });
  } catch (error) {
    console.error('Error fetching ICAR guidelines:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
});

// GET /api/farm-activities - Get activity history scoped to authenticated user
router.get('/', requireAuth, async (req, res) => {
  try {
    const { farm_id, crop, activity_type } = req.query;
    if (
      (farm_id !== undefined && typeof farm_id !== 'string') ||
      (crop !== undefined && typeof crop !== 'string') ||
      (activity_type !== undefined && typeof activity_type !== 'string')
    ) {
      return res.status(400).json({ success: false, error: 'Query parameters must be strings' });
    }

    const cleanFarmId = typeof farm_id === 'string' && farm_id.trim() ? farm_id.trim() : undefined;
    const cleanCrop = typeof crop === 'string' && crop.trim() ? crop.trim() : undefined;
    const cleanType = typeof activity_type === 'string' && activity_type.trim() ? activity_type.trim() : undefined;
    const isOfficer = req.user.role === 'officer';

    if (!(await verifyFarmOwnership(cleanFarmId, req.user))) {
      return res.status(403).json({ success: false, error: 'Access denied to this farm activity log' });
    }

    if (mongoose.connection.readyState === 1) {
      const filter = {};
      if (!isOfficer) {
        filter.userId = String(req.user.sub);
      }
      if (cleanFarmId) filter.farm_id = cleanFarmId;
      if (cleanCrop) {
        const escCrop = cleanCrop.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        filter.crop = new RegExp('^' + escCrop + '$', 'i');
      }
      if (cleanType) filter.activity_type = cleanType;

      const activities = await FarmActivity.find(filter).sort({ date: -1 }).lean();
      return res.json({ success: true, count: activities.length, data: activities });
    }

    // In-memory fallback
    let list = [...inMemoryActivities];
    if (!isOfficer) {
      list = list.filter(a => a.userId === String(req.user.sub));
    }
    if (cleanFarmId) {
      list = list.filter(a => a.farm_id === cleanFarmId);
    }
    if (cleanCrop) list = list.filter(a => typeof a.crop === 'string' && a.crop.toLowerCase() === cleanCrop.toLowerCase());
    if (cleanType) list = list.filter(a => a.activity_type === cleanType);

    list.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
    return res.json({ success: true, count: list.length, data: list, fallback: true });

  } catch (error) {
    console.error('Error fetching farm activities:', error);
    return res.status(500).json({ success: false, error: 'Failed to fetch farm activities: ' + error.message });
  }
});

// POST /api/farm-activities - Add a new activity
router.post('/', requireAuth, async (req, res) => {
  try {
    const {
      farm_id = 'default_farm',
      field_name = 'Green Valley Rice Farm',
      crop,
      activity_type,
      date,
      quantity_details = '',
      notes = ''
    } = req.body || {};

    if (
      typeof crop !== 'string' || !crop.trim() ||
      typeof activity_type !== 'string' || !activity_type.trim()
    ) {
      return res.status(400).json({
        success: false,
        error: 'Valid string fields crop and activity_type are required'
      });
    }

    if (!VALID_ACTIVITY_TYPES.includes(activity_type)) {
      return res.status(400).json({
        success: false,
        error: `Invalid activity_type. Must be one of: ${VALID_ACTIVITY_TYPES.join(', ')}`
      });
    }

    const safeFarmId = typeof farm_id === 'string' && farm_id.trim() ? farm_id.trim() : 'default_farm';
    if (!(await verifyFarmOwnership(safeFarmId, req.user))) {
      return res.status(403).json({ success: false, error: 'Access denied to log activity for this farm' });
    }

    let validDate = new Date();
    if (date !== undefined && date !== null && date !== '') {
      const parsedDate = new Date(date);
      if (isNaN(parsedDate.getTime())) {
        return res.status(400).json({ success: false, error: 'Invalid date value' });
      }
      validDate = parsedDate;
    }

    const activityId = 'act_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5);

    const newRecord = {
      activity_id: activityId,
      farm_id: safeFarmId,
      userId: String(req.user.sub),
      field_name: typeof field_name === 'string' && field_name.trim() ? field_name.trim() : 'My Farm',
      crop: crop.trim(),
      activity_type,
      date: validDate,
      quantity_details: typeof quantity_details === 'string' ? quantity_details.trim() : '',
      notes: typeof notes === 'string' ? notes.trim() : '',
      createdAt: new Date()
    };

    if (mongoose.connection.readyState === 1) {
      const saved = new FarmActivity(newRecord);
      await saved.save();
      return res.status(201).json({ success: true, message: 'Activity added successfully', data: saved });
    }

    // Fallback in-memory
    const formatted = formatActivity(newRecord);
    formatted.userId = newRecord.userId;
    inMemoryActivities.unshift(formatted);
    return res.status(201).json({ success: true, message: 'Activity added successfully', data: formatted, fallback: true });

  } catch (error) {
    console.error('Error creating farm activity:', error);
    return res.status(500).json({
      success: false,
      error: 'Failed to save farm activity' + (process.env.NODE_ENV === 'production' ? '' : ': ' + error.message)
    });
  }
});

// PUT /api/farm-activities/:id - Update an activity
router.put('/:id', requireAuth, async (req, res) => {
  try {
    const { id } = req.params;
    const { field_name, crop, activity_type, date, quantity_details, notes } = req.body || {};
    const isOfficer = req.user.role === 'officer';
    const updates = {};

    if (field_name !== undefined) {
      if (typeof field_name !== 'string' || !field_name.trim()) {
        return res.status(400).json({ success: false, error: 'field_name must be a non-empty string' });
      }
      updates.field_name = field_name.trim();
    }
    if (crop !== undefined) {
      if (typeof crop !== 'string' || !crop.trim()) {
        return res.status(400).json({ success: false, error: 'crop must be a non-empty string' });
      }
      updates.crop = crop.trim();
    }
    if (activity_type !== undefined) {
      if (typeof activity_type !== 'string' || !VALID_ACTIVITY_TYPES.includes(activity_type)) {
        return res.status(400).json({ success: false, error: `Invalid activity_type. Must be one of: ${VALID_ACTIVITY_TYPES.join(', ')}` });
      }
      updates.activity_type = activity_type;
    }
    if (date !== undefined) {
      const d = new Date(date);
      if (isNaN(d.getTime())) {
        return res.status(400).json({ success: false, error: 'Invalid date value' });
      }
      updates.date = d;
    }
    if (quantity_details !== undefined) {
      if (typeof quantity_details !== 'string') {
        return res.status(400).json({ success: false, error: 'quantity_details must be a string' });
      }
      updates.quantity_details = quantity_details.trim();
    }
    if (notes !== undefined) {
      if (typeof notes !== 'string') {
        return res.status(400).json({ success: false, error: 'notes must be a string' });
      }
      updates.notes = notes.trim();
    }

    if (Object.keys(updates).length === 0) {
      return res.status(400).json({ success: false, error: 'No valid updatable fields provided' });
    }

    if (mongoose.connection.readyState === 1) {
      const idMatch = [{ activity_id: id }, ...(mongoose.Types.ObjectId.isValid(id) ? [{ _id: id }] : [])];
      const existing = await FarmActivity.findOne({ $or: idMatch }).select('userId').lean();
      if (!existing) {
        return res.status(404).json({ success: false, error: 'Activity record not found' });
      }
      if (!isOfficer && String(existing.userId) !== String(req.user.sub)) {
        return res.status(403).json({ success: false, error: 'Access denied to update this activity' });
      }
      const updated = await FarmActivity.findOneAndUpdate(
        { $or: idMatch, ...(!isOfficer ? { userId: String(req.user.sub) } : {}) },
        { $set: updates },
        { new: true, runValidators: true }
      );
      if (!updated) {
        return res.status(404).json({ success: false, error: 'Activity record not found or access denied' });
      }
      return res.json({ success: true, message: 'Activity updated successfully', data: updated });
    }

    // In-memory fallback
    const index = inMemoryActivities.findIndex(a => a.activity_id === id);
    if (index === -1) {
      return res.status(404).json({ success: false, error: 'Activity record not found' });
    }
    const existingAct = inMemoryActivities[index];
    if (!isOfficer && String(existingAct.userId) !== String(req.user.sub)) {
      return res.status(403).json({ success: false, error: 'Access denied to update this activity' });
    }
    inMemoryActivities[index] = {
      ...inMemoryActivities[index],
      ...updates,
      ...(updates.date && { date: updates.date.toISOString() })
    };
    return res.json({ success: true, message: 'Activity updated successfully', data: inMemoryActivities[index], fallback: true });

  } catch (error) {
    console.error('Error updating farm activity:', error);
    return res.status(500).json({
      success: false,
      error: 'Failed to update activity' + (process.env.NODE_ENV === 'production' ? '' : ': ' + error.message)
    });
  }
});

// DELETE /api/farm-activities/:id - Delete an activity
router.delete('/:id', requireAuth, async (req, res) => {
  try {
    const { id } = req.params;
    const isOfficer = req.user.role === 'officer';

    if (mongoose.connection.readyState === 1) {
      const idMatch = [{ activity_id: id }, ...(mongoose.Types.ObjectId.isValid(id) ? [{ _id: id }] : [])];
      const existing = await FarmActivity.findOne({ $or: idMatch }).select('userId').lean();
      if (!existing) {
        return res.status(404).json({ success: false, error: 'Activity record not found' });
      }
      if (!isOfficer && String(existing.userId) !== String(req.user.sub)) {
        return res.status(403).json({ success: false, error: 'Access denied to delete this activity' });
      }
      const deleted = await FarmActivity.findOneAndDelete({
        $or: idMatch,
        ...(!isOfficer ? { userId: String(req.user.sub) } : {})
      });
      if (!deleted) {
        return res.status(404).json({ success: false, error: 'Activity record not found or access denied' });
      }
      return res.json({ success: true, message: 'Activity deleted successfully' });
    }

    // In-memory fallback
    const index = inMemoryActivities.findIndex(a => a.activity_id === id);
    if (index === -1) {
      return res.status(404).json({ success: false, error: 'Activity record not found' });
    }
    const existingAct = inMemoryActivities[index];
    if (!isOfficer && String(existingAct.userId) !== String(req.user.sub)) {
      return res.status(403).json({ success: false, error: 'Access denied to delete this activity' });
    }
    inMemoryActivities.splice(index, 1);
    return res.json({ success: true, message: 'Activity deleted successfully', fallback: true });

  } catch (error) {
    console.error('Error deleting activity:', error);
    return res.status(500).json({
      success: false,
      error: 'Failed to delete activity' + (process.env.NODE_ENV === 'production' ? '' : ': ' + error.message)
    });
  }
});

router.inMemoryActivities = inMemoryActivities;

module.exports = router;
