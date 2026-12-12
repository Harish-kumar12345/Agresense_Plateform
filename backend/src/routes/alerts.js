const express = require('express');
const mongoose = require('mongoose');
const router = express.Router();
const alertEngine = require('../services/alertEngine');
const { Farm } = require('../models/Farm');
const { requireAuth } = require('../middleware/auth');

async function verifyFarmAccessIfRegistered(farmId, user) {
  if (!farmId || typeof farmId !== 'string' || user?.role === 'officer') return true;
  if (mongoose.connection.readyState !== 1) return true;
  const farm = await Farm.findOne({ farm_id: farmId.trim() }).select('farmer_id').lean();
  if (farm && farm.farmer_id && String(farm.farmer_id) !== String(user.sub)) {
    return false;
  }
  return true;
}

/**
 * POST /api/alerts/evaluate
 * Evaluates live telemetry and generates deduplicated smart alerts for the authenticated user
 */
router.post('/evaluate', requireAuth, async (req, res) => {
  try {
    const telemetry = req.body && typeof req.body === 'object' ? req.body : {};
    const farmId = typeof telemetry.farm?.id === 'string' ? telemetry.farm.id.trim() : null;
    if (!(await verifyFarmAccessIfRegistered(farmId, req.user))) {
      return res.status(403).json({ success: false, message: 'Access denied to this farm telemetry' });
    }

    const alerts = await alertEngine.evaluateTelemetry(telemetry, { userId: String(req.user.sub) });
    res.json({
      success: true,
      count: alerts.length,
      alerts
    });
  } catch (error) {
    console.error('Error evaluating smart alerts:', error);
    res.status(500).json({ success: false, message: 'Failed to evaluate smart alerts', error: error.message });
  }
});

/**
 * GET /api/alerts
 * Retrieves active smart alerts scoped to authenticated user (or all for officer)
 */
router.get('/', requireAuth, async (req, res) => {
  try {
    const farmId = typeof req.query.farm_id === 'string' ? req.query.farm_id.trim() : undefined;
    if (!(await verifyFarmAccessIfRegistered(farmId, req.user))) {
      return res.status(403).json({ success: false, message: 'Access denied to farm alerts' });
    }

    const filter = {
      userId: req.user.role === 'officer' ? undefined : String(req.user.sub),
      farm_id: farmId,
      severity: typeof req.query.severity === 'string' ? req.query.severity : undefined,
      alert_type: typeof req.query.alert_type === 'string' ? req.query.alert_type : undefined,
      status: typeof req.query.status === 'string' ? req.query.status : undefined
    };
    const alerts = await alertEngine.getAlerts(filter);
    const unreadCount = alerts.filter(a => a.status === 'unread').length;

    res.json({
      success: true,
      unreadCount,
      count: alerts.length,
      alerts
    });
  } catch (error) {
    console.error('Error fetching smart alerts:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch smart alerts', error: error.message });
  }
});

/**
 * PATCH /api/alerts/read-all
 * Marks all alerts owned by the authenticated user as read
 */
router.patch('/read-all', requireAuth, async (req, res) => {
  try {
    const rawFarmId = req.body?.farm_id ?? req.query.farm_id;
    const farmId = typeof rawFarmId === 'string' ? rawFarmId.trim() : undefined;
    if (!(await verifyFarmAccessIfRegistered(farmId, req.user))) {
      return res.status(403).json({ success: false, message: 'Access denied to farm alerts' });
    }
    const accessFilter = req.user.role === 'officer' ? {} : { userId: String(req.user.sub) };
    await alertEngine.markAllAsRead(farmId, accessFilter);
    res.json({ success: true, message: 'All alerts marked as read' });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to mark all alerts as read' });
  }
});

/**
 * PATCH /api/alerts/:id/read
 * Marks single owned alert as read
 */
router.patch('/:id/read', requireAuth, async (req, res) => {
  try {
    const accessFilter = req.user.role === 'officer' ? {} : { userId: String(req.user.sub) };
    const updated = await alertEngine.markAsRead(req.params.id, accessFilter);
    if (!updated) {
      return res.status(404).json({ success: false, message: 'Alert not found or access denied' });
    }
    res.json({ success: true, alert: updated });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to mark alert as read' });
  }
});

/**
 * DELETE /api/alerts/:id
 * Dismisses / deletes an owned alert
 */
router.delete('/:id', requireAuth, async (req, res) => {
  try {
    const accessFilter = req.user.role === 'officer' ? {} : { userId: String(req.user.sub) };
    const deleted = await alertEngine.deleteAlert(req.params.id, accessFilter);
    if (!deleted) {
      return res.status(404).json({ success: false, message: 'Alert not found or access denied' });
    }
    res.json({ success: true, message: 'Alert dismissed successfully' });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to dismiss alert' });
  }
});

module.exports = router;
