const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const { FarmActivity } = require('../models/FarmActivity');
const { requireAuth, optionalAuth } = require('../middleware/auth');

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

// GET /api/farm-activities - Get activity history
router.get('/', optionalAuth, async (req, res) => {
  try {
    const { farm_id, crop, activity_type } = req.query;

    if (mongoose.connection.readyState === 1) {
      const filter = {};
      if (farm_id) filter.farm_id = farm_id;
      if (crop) {
        const escCrop = String(crop).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        filter.crop = new RegExp('^' + escCrop + '$', 'i');
      }
      if (activity_type) filter.activity_type = activity_type;
      if (req.user?.sub && req.user?.role !== 'officer') {
        filter.$or = [
          { userId: req.user.sub },
          { userId: 'default_farmer' },
          { userId: { $exists: false } }
        ];
      }

      const activities = await FarmActivity.find(filter).sort({ date: -1 }).lean();
      return res.json({ success: true, count: activities.length, data: activities });
    }

    // In-memory fallback
    let list = [...inMemoryActivities];
    if (farm_id) {
      const isDemoFarm = ['farm_demo_1', 'farm_demo_ghaziabad', 'default_farm'].includes(farm_id);
      list = list.filter(a => a.farm_id === farm_id || (isDemoFarm && ['farm_demo_1', 'farm_demo_ghaziabad', 'default_farm'].includes(a.farm_id)));
    }
    if (crop) list = list.filter(a => a.crop.toLowerCase() === crop.toLowerCase());
    if (activity_type) list = list.filter(a => a.activity_type === activity_type);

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

    const validTypes = ['Sowing', 'Irrigation', 'Fertilization', 'Pesticide Application', 'Weeding', 'Disease Inspection', 'Harvesting'];

    if (!crop || !activity_type) {
      return res.status(400).json({
        success: false,
        error: 'Missing required fields: crop, activity_type'
      });
    }

    if (!validTypes.includes(activity_type)) {
      return res.status(400).json({
        success: false,
        error: `Invalid activity_type. Must be one of: ${validTypes.join(', ')}`
      });
    }

    const activityId = 'act_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5);
    const parsedDate = date ? new Date(date) : new Date();
    const validDate = isNaN(parsedDate.getTime()) ? new Date() : parsedDate;

    const newRecord = {
      activity_id: activityId,
      farm_id: String(farm_id),
      userId: String(req.user.sub),
      field_name: String(field_name).trim(),
      crop: String(crop).trim(),
      activity_type,
      date: validDate,
      quantity_details: String(quantity_details).trim(),
      notes: String(notes).trim(),
      createdAt: new Date()
    };

    if (mongoose.connection.readyState === 1) {
      const saved = new FarmActivity(newRecord);
      await saved.save();
      return res.status(201).json({ success: true, message: 'Activity added successfully', data: saved });
    }

    // Fallback in-memory
    const formatted = formatActivity(newRecord);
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

    let validDate = undefined;
    if (date) {
      const d = new Date(date);
      if (!isNaN(d.getTime())) validDate = d;
    }

    if (mongoose.connection.readyState === 1) {
      const idFilter = { $or: [{ activity_id: id }, { _id: mongoose.Types.ObjectId.isValid(id) ? id : null }] };
      const query = isOfficer
        ? idFilter
        : {
            $and: [
              idFilter,
              { $or: [{ userId: req.user.sub }, { userId: 'default_farmer' }, { userId: { $exists: false } }] }
            ]
          };
      const updated = await FarmActivity.findOneAndUpdate(
        query,
        { $set: { ...(field_name && { field_name }), ...(crop && { crop }), ...(activity_type && { activity_type }), ...(validDate && { date: validDate }), ...(quantity_details !== undefined && { quantity_details }), ...(notes !== undefined && { notes }) } },
        { new: true }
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
    if (!isOfficer && existingAct.userId && existingAct.userId !== req.user.sub && existingAct.userId !== 'default_farmer') {
      return res.status(403).json({ success: false, error: 'Access denied to update this activity' });
    }
    inMemoryActivities[index] = {
      ...inMemoryActivities[index],
      ...(field_name && { field_name }),
      ...(crop && { crop }),
      ...(activity_type && { activity_type }),
      ...(validDate && { date: validDate.toISOString() }),
      ...(quantity_details !== undefined && { quantity_details }),
      ...(notes !== undefined && { notes })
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
      const idFilter = { $or: [{ activity_id: id }, { _id: mongoose.Types.ObjectId.isValid(id) ? id : null }] };
      const query = isOfficer
        ? idFilter
        : {
            $and: [
              idFilter,
              { $or: [{ userId: req.user.sub }, { userId: 'default_farmer' }, { userId: { $exists: false } }] }
            ]
          };
      const deleted = await FarmActivity.findOneAndDelete(query);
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
    if (!isOfficer && existingAct.userId && existingAct.userId !== req.user.sub && existingAct.userId !== 'default_farmer') {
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

/**
 * GET /api/farm-activities/guidelines
 * Fetch official ICAR Package of Practices agronomic guidelines (seed rates, fertilizer schedules, irrigation)
 */
router.get('/guidelines', (req, res) => {
  try {
    const { crop } = req.query;
    if (crop) {
      const matchedKey = Object.keys(icarGuidelines).find(k => k.toLowerCase() === crop.toLowerCase());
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
        message: `No specific ICAR guidelines found for crop: ${crop}`,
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

router.inMemoryActivities = inMemoryActivities;

module.exports = router;
