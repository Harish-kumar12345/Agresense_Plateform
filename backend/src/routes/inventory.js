const express = require('express');
const mongoose = require('mongoose');
const router = express.Router();
const Inventory = require('../models/Inventory');
const ApplicationLog = require('../models/ApplicationLog');
const { requireAuth } = require('../middleware/auth');

const path = require('path');
const fs = require('fs');

// CIBRC Approved Agrochemicals & Pre-Harvest Interval (PHI) Master Dataset
let cibrcAgrochemicals = [];
try {
  const cibrcPath = path.join(__dirname, '../data/cibrc_approved_agrochemicals_phi.json');
  if (fs.existsSync(cibrcPath)) {
    const raw = JSON.parse(fs.readFileSync(cibrcPath, 'utf8'));
    cibrcAgrochemicals = raw.agrochemicals || [];
  }
} catch (e) {
  console.warn('Could not load CIBRC dataset:', e.message);
}

// In-Memory Fallback Storage ONLY if MongoDB Atlas is disconnected (Clearly marked as DEMO_SEED)
let inMemoryInventory = [
  {
    _id: 'inv_f1',
    userId: 'default_farmer',
    name: 'Urea 46% Nitrogen',
    category: 'Fertilizer',
    type: 'Nitrogenous',
    quantity: 45,
    unit: 'kg',
    purchase_date: '2026-01-10',
    expiry_date: '2027-01-10',
    cost: 320,
    notes: 'High nitrogen booster for vegetative stage (ICAR Package of Practices calibrated)',
    status: 'Available',
    is_demo: true,
    data_origin: 'DEMO_SEED'
  },
  {
    _id: 'inv_f2',
    userId: 'default_farmer',
    name: 'Di-Ammonium Phosphate (DAP 18-46-0)',
    category: 'Fertilizer',
    type: 'Phosphatic',
    quantity: 25,
    unit: 'kg',
    purchase_date: '2026-02-01',
    expiry_date: '2027-02-01',
    cost: 1350,
    notes: 'Root formation and early tiller establishment',
    status: 'Available',
    is_demo: true,
    data_origin: 'DEMO_SEED'
  },
  {
    _id: 'inv_f3',
    userId: 'default_farmer',
    name: 'Muriate of Potash (MOP 60% K2O)',
    category: 'Fertilizer',
    type: 'Potassic',
    quantity: 3,
    unit: 'kg',
    purchase_date: '2025-05-10',
    expiry_date: '2026-11-10',
    cost: 850,
    notes: 'Grain filling and drought resistance',
    status: 'Low Stock',
    is_demo: true,
    data_origin: 'DEMO_SEED'
  },
  {
    _id: 'inv_p1',
    userId: 'default_farmer',
    name: 'Azadirachtin 10,000 ppm (Neem Oil 1% EC)',
    category: 'Pesticide',
    type: 'Bio-Pesticide',
    quantity: 4,
    unit: 'liters',
    purchase_date: '2026-03-01',
    expiry_date: '2027-03-01',
    cost: 450,
    notes: 'CIBRC-approved bio-pesticide for sucking insects & aphids. PHI = 0 days.',
    status: 'Available',
    is_demo: true,
    data_origin: 'DEMO_SEED',
    phi_days: 0,
    cibrc_registration: 'Section 9(3B)'
  }
];

let inMemoryLogs = [
  {
    _id: 'log_1',
    userId: 'default_farmer',
    date: '2026-03-05',
    crop: 'Rice',
    field: 'Plot A (North Paddy)',
    product_name: 'Urea 46% Nitrogen',
    category: 'Fertilizer',
    quantity_used: 15,
    unit: 'kg',
    target_nutrient_or_pest: 'Vegetative tillering stage',
    notes: 'Applied during morning irrigation'
  }
];

// Helper: Calculate inventory status based on stock and expiry
const calculateStatus = (qty, expiryDate) => {
  if (expiryDate) {
    const exp = new Date(expiryDate);
    const now = new Date();
    if (exp < now) return 'Expired';
  }
  if (qty <= 0) return 'Out of Stock';
  if (qty <= 5) return 'Low Stock';
  return 'Available';
};

const escapeRegex = (val) => val.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * GET /api/inventory
 * Fetch inventory items with strict user-level scoping, optional category/status filtering & escaped search
 */
router.get('/inventory', requireAuth, async (req, res) => {
  try {
    const { category, status, search } = req.query;
    if (
      (category !== undefined && typeof category !== 'string') ||
      (status !== undefined && typeof status !== 'string') ||
      (search !== undefined && typeof search !== 'string')
    ) {
      return res.status(400).json({ success: false, message: 'Query filters must be strings' });
    }

    const userId = String(req.user.sub);
    const isOfficer = req.user.role === 'officer';
    const cleanCategory = category?.trim();
    const cleanStatus = status?.trim();
    const cleanSearch = search?.trim();

    if (mongoose.connection.readyState === 1) {
      const query = {};
      if (!isOfficer) {
        query.userId = userId;
      }
      if (cleanCategory) query.category = cleanCategory;
      if (cleanStatus) query.status = cleanStatus;
      if (cleanSearch) query.name = { $regex: escapeRegex(cleanSearch), $options: 'i' };

      const items = await Inventory.find(query).sort({ createdAt: -1 });
      return res.json({ success: true, count: items.length, items });
    }

    // Offline Fallback
    let items = inMemoryInventory;
    if (!isOfficer) {
      items = items.filter(i => String(i.userId) === userId);
    }
    if (cleanCategory) items = items.filter(i => i.category === cleanCategory);
    if (cleanStatus) items = items.filter(i => i.status === cleanStatus);
    if (cleanSearch) {
      const sLower = cleanSearch.toLowerCase();
      items = items.filter(i => typeof i.name === 'string' && i.name.toLowerCase().includes(sLower));
    }

    return res.json({ success: true, count: items.length, items, usingFallbackData: true });
  } catch (error) {
    console.error('Error fetching inventory:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * GET /api/inventory/logs
 * Fetch application logs scoped to authenticated user (placed before /inventory/:id)
 */
router.get('/inventory/logs', requireAuth, async (req, res) => {
  try {
    const userId = String(req.user.sub);
    const isOfficer = req.user.role === 'officer';

    if (mongoose.connection.readyState === 1) {
      const query = !isOfficer ? { userId } : {};
      const logs = await ApplicationLog.find(query).sort({ date: -1 });
      return res.json({ success: true, count: logs.length, logs });
    }

    // Offline fallback
    let logs = inMemoryLogs;
    if (!isOfficer) {
      logs = logs.filter(l => String(l.userId) === userId);
    }
    return res.json({ success: true, count: logs.length, logs, usingFallbackData: true });
  } catch (error) {
    console.error('Error fetching inventory logs:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * GET /api/inventory/cibrc-guide (and /api/cibrc-guide)
 * Query CIBRC-approved agrochemicals, registered label claims, doses & PHI
 */
router.get(['/inventory/cibrc-guide', '/cibrc-guide'], (req, res) => {
  try {
    const { crop, pest, category, search } = req.query;
    if (
      (crop !== undefined && typeof crop !== 'string') ||
      (pest !== undefined && typeof pest !== 'string') ||
      (category !== undefined && typeof category !== 'string') ||
      (search !== undefined && typeof search !== 'string')
    ) {
      return res.status(400).json({ success: false, message: 'Query filters must be strings' });
    }

    let results = cibrcAgrochemicals;

    if (crop && crop.trim()) {
      const cLower = crop.trim().toLowerCase();
      results = results.filter(item => Array.isArray(item.target_crops) && item.target_crops.some(c => c.toLowerCase().includes(cLower)));
    }
    if (pest && pest.trim()) {
      const pLower = pest.trim().toLowerCase();
      results = results.filter(item => Array.isArray(item.target_pests) && item.target_pests.some(p => p.toLowerCase().includes(pLower)));
    }
    if (category && category.trim()) {
      const catLower = category.trim().toLowerCase();
      results = results.filter(item => typeof item.category === 'string' && item.category.toLowerCase() === catLower);
    }
    if (search && search.trim()) {
      const sLower = search.trim().toLowerCase();
      results = results.filter(item =>
        (typeof item.chemical_name === 'string' && item.chemical_name.toLowerCase().includes(sLower)) ||
        (Array.isArray(item.common_brands) && item.common_brands.some(b => b.toLowerCase().includes(sLower))) ||
        (Array.isArray(item.target_pests) && item.target_pests.some(p => p.toLowerCase().includes(sLower))) ||
        (Array.isArray(item.target_crops) && item.target_crops.some(c => c.toLowerCase().includes(sLower)))
      );
    }

    return res.json({
      success: true,
      count: results.length,
      authority: 'Central Insecticide Board & Registration Committee (CIBRC), GoI',
      source_portal: 'https://cibrc.gov.in/major-uses-of-pesticides/',
      data: results
    });
  } catch (error) {
    console.error('Error fetching CIBRC guide:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * POST /api/inventory
 * Add a new inventory item scoped strictly to the authenticated user
 */
router.post('/inventory', requireAuth, async (req, res) => {
  try {
    const { name, category, type, quantity, unit, purchase_date, expiry_date, cost, notes, farmId, min_threshold, batch_number, supplier, cost_per_unit } = req.body || {};
    const userId = String(req.user.sub);

    if (
      typeof name !== 'string' || !name.trim() ||
      typeof category !== 'string' || !['Fertilizer', 'Pesticide'].includes(category) ||
      quantity === undefined
    ) {
      return res.status(400).json({ success: false, message: 'Valid name, category (Fertilizer or Pesticide), and quantity are required.' });
    }

    const qtyNum = Number(quantity);
    if (!Number.isFinite(qtyNum) || qtyNum < 0) {
      return res.status(400).json({ success: false, message: 'Quantity must be a non-negative number.' });
    }
    const costNum = cost !== undefined ? Number(cost) : 0;
    if (!Number.isFinite(costNum) || costNum < 0) {
      return res.status(400).json({ success: false, message: 'Cost must be a non-negative number.' });
    }

    let validPurchaseDate = new Date();
    if (purchase_date !== undefined && purchase_date !== null && purchase_date !== '') {
      const pd = new Date(purchase_date);
      if (isNaN(pd.getTime())) {
        return res.status(400).json({ success: false, message: 'Invalid purchase_date.' });
      }
      validPurchaseDate = pd;
    }

    let validExpiryDate = undefined;
    if (expiry_date !== undefined && expiry_date !== null && expiry_date !== '') {
      const ed = new Date(expiry_date);
      if (isNaN(ed.getTime())) {
        return res.status(400).json({ success: false, message: 'Invalid expiry_date.' });
      }
      validExpiryDate = ed;
    }

    const status = calculateStatus(qtyNum, validExpiryDate);

    if (mongoose.connection.readyState === 1) {
      const newItem = await Inventory.create({
        userId,
        farmId: typeof farmId === 'string' ? farmId.trim() : undefined,
        name: name.trim(),
        category,
        type: typeof type === 'string' && type.trim() ? type.trim() : 'General',
        quantity: qtyNum,
        unit: typeof unit === 'string' && unit.trim() ? unit.trim() : 'kg',
        purchase_date: validPurchaseDate,
        ...(validExpiryDate && { expiry_date: validExpiryDate }),
        cost: costNum,
        ...(min_threshold !== undefined && Number.isFinite(Number(min_threshold)) && Number(min_threshold) >= 0 && { min_threshold: Number(min_threshold) }),
        ...(typeof batch_number === 'string' && { batch_number: batch_number.trim() }),
        ...(typeof supplier === 'string' && { supplier: supplier.trim() }),
        ...(cost_per_unit !== undefined && Number.isFinite(Number(cost_per_unit)) && Number(cost_per_unit) >= 0 && { cost_per_unit: Number(cost_per_unit) }),
        notes: typeof notes === 'string' ? notes.trim() : '',
        status
      });
      return res.status(201).json({ success: true, item: newItem });
    }

    // Offline fallback
    const newItem = {
      _id: 'inv_' + Date.now(),
      userId,
      farmId: typeof farmId === 'string' ? farmId.trim() : undefined,
      name: name.trim(),
      category,
      type: typeof type === 'string' && type.trim() ? type.trim() : 'General',
      quantity: qtyNum,
      unit: typeof unit === 'string' && unit.trim() ? unit.trim() : 'kg',
      purchase_date: validPurchaseDate.toISOString().split('T')[0],
      ...(validExpiryDate && { expiry_date: validExpiryDate.toISOString().split('T')[0] }),
      cost: costNum,
      notes: typeof notes === 'string' ? notes.trim() : '',
      status
    };
    inMemoryInventory.unshift(newItem);
    return res.status(201).json({ success: true, item: newItem, usingFallbackData: true });
  } catch (error) {
    console.error('Error adding inventory item:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * POST /api/inventory/apply
 * Record application of fertilizer or pesticide with strict ownership verification and atomic stock decrement
 */
router.post('/inventory/apply', requireAuth, async (req, res) => {
  try {
    const {
      product_id, itemId, id,
      crop,
      field,
      quantity_used, usedQuantity,
      target_nutrient_or_pest,
      notes
    } = req.body || {};

    const targetId = product_id || itemId || id;
    const rawQty = quantity_used !== undefined ? quantity_used : usedQuantity;
    const userId = String(req.user.sub);
    const isOfficer = req.user.role === 'officer';

    if (
      typeof targetId !== 'string' || !targetId.trim() ||
      typeof crop !== 'string' || !crop.trim() ||
      rawQty === undefined
    ) {
      return res.status(400).json({ success: false, message: 'Valid product ID, crop, and quantity used are required.' });
    }

    const usedNum = Number(rawQty);
    if (!Number.isFinite(usedNum) || usedNum <= 0) {
      return res.status(400).json({ success: false, message: 'Quantity used must be a positive number greater than 0.' });
    }

    const cleanTargetId = targetId.trim();
    const cleanCrop = crop.trim();
    const cleanField = typeof field === 'string' && field.trim() ? field.trim() : 'Main Registered Field';
    const cleanTarget = typeof target_nutrient_or_pest === 'string' && target_nutrient_or_pest.trim() ? target_nutrient_or_pest.trim() : 'Field Application';
    const cleanNotes = typeof notes === 'string' ? notes.trim() : '';

    if (mongoose.connection.readyState === 1) {
      if (!mongoose.Types.ObjectId.isValid(cleanTargetId)) {
        return res.status(404).json({ success: false, message: 'Inventory product not found' });
      }

      const existing = await Inventory.findById(cleanTargetId);
      if (!existing) {
        return res.status(404).json({ success: false, message: 'Inventory product not found' });
      }
      if (!isOfficer && String(existing.userId) !== userId) {
        return res.status(403).json({ success: false, message: 'Access denied to this inventory product' });
      }

      if (Number(existing.quantity) < usedNum) {
        return res.status(400).json({
          success: false,
          message: `Insufficient stock: requested ${usedNum} ${existing.unit || 'units'}, but only ${existing.quantity} remaining.`
        });
      }

      const newQty = Number(existing.quantity) - usedNum;
      const newStatus = calculateStatus(newQty, existing.expiry_date);

      const atomicQuery = {
        _id: cleanTargetId,
        quantity: { $gte: usedNum },
        ...(!isOfficer ? { userId } : {})
      };
      const updatedDoc = await Inventory.findOneAndUpdate(
        atomicQuery,
        { $inc: { quantity: -usedNum }, $set: { status: newStatus } },
        { new: true }
      );

      if (!updatedDoc) {
        return res.status(400).json({
          success: false,
          message: 'Failed to apply stock: concurrent update conflict or insufficient inventory.'
        });
      }

      const logData = {
        userId,
        date: new Date(),
        crop: cleanCrop,
        field: cleanField,
        product_id: cleanTargetId,
        product_name: updatedDoc.name,
        category: updatedDoc.category,
        quantity_used: usedNum,
        unit: updatedDoc.unit,
        target_nutrient_or_pest: cleanTarget,
        notes: cleanNotes
      };

      const logEntry = await ApplicationLog.create(logData);

      return res.json({
        success: true,
        message: `Recorded application of ${usedNum} ${updatedDoc.unit} of ${updatedDoc.name}`,
        updatedItem: updatedDoc,
        log: logEntry
      });
    }

    // Offline fallback
    const targetItem = inMemoryInventory.find(i => i._id === cleanTargetId);
    if (!targetItem) {
      return res.status(404).json({ success: false, message: 'Inventory product not found' });
    }
    if (!isOfficer && String(targetItem.userId) !== userId) {
      return res.status(403).json({ success: false, message: 'Access denied to this inventory product' });
    }

    if (Number(targetItem.quantity) < usedNum) {
      return res.status(400).json({
        success: false,
        message: `Insufficient stock: requested ${usedNum} ${targetItem.unit || 'units'}, but only ${targetItem.quantity} remaining.`
      });
    }

    const newQty = Number(targetItem.quantity) - usedNum;
    const newStatus = calculateStatus(newQty, targetItem.expiry_date);
    targetItem.quantity = newQty;
    targetItem.status = newStatus;

    const logEntry = {
      _id: 'log_' + Date.now(),
      userId,
      date: new Date().toISOString().split('T')[0],
      crop: cleanCrop,
      field: cleanField,
      product_id: cleanTargetId,
      product_name: targetItem.name,
      category: targetItem.category,
      quantity_used: usedNum,
      unit: targetItem.unit,
      target_nutrient_or_pest: cleanTarget,
      notes: cleanNotes
    };
    inMemoryLogs.unshift(logEntry);

    return res.json({
      success: true,
      message: `Recorded application of ${usedNum} ${targetItem.unit} of ${targetItem.name}`,
      updatedItem: { ...targetItem },
      log: logEntry,
      usingFallbackData: true
    });
  } catch (error) {
    console.error('Error applying inventory:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * PUT /api/inventory/:id
 * Edit existing owned inventory item with validated whitelisted fields and status recalculation
 */
router.put('/inventory/:id', requireAuth, async (req, res) => {
  try {
    const { id } = req.params;
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const updateData = {};

    for (const strKey of ['name', 'type', 'unit', 'batch_number', 'supplier', 'notes', 'farmId']) {
      if (body[strKey] !== undefined) {
        if (typeof body[strKey] !== 'string') {
          return res.status(400).json({ success: false, message: `${strKey} must be a string` });
        }
        if ((strKey === 'name' || strKey === 'unit' || strKey === 'type') && !body[strKey].trim()) {
          return res.status(400).json({ success: false, message: `${strKey} cannot be empty` });
        }
        updateData[strKey] = body[strKey].trim();
      }
    }

    if (body.category !== undefined) {
      if (typeof body.category !== 'string' || !['Fertilizer', 'Pesticide'].includes(body.category)) {
        return res.status(400).json({ success: false, message: 'category must be Fertilizer or Pesticide' });
      }
      updateData.category = body.category;
    }

    for (const numKey of ['quantity', 'min_threshold', 'cost', 'cost_per_unit']) {
      if (body[numKey] !== undefined) {
        const val = Number(body[numKey]);
        if (!Number.isFinite(val) || val < 0) {
          return res.status(400).json({ success: false, message: `${numKey} must be a non-negative number` });
        }
        updateData[numKey] = val;
      }
    }

    for (const dateKey of ['purchase_date', 'expiry_date']) {
      if (body[dateKey] !== undefined) {
        if (body[dateKey] === null || body[dateKey] === '') {
          if (dateKey === 'expiry_date') updateData.expiry_date = null;
        } else {
          const d = new Date(body[dateKey]);
          if (isNaN(d.getTime())) {
            return res.status(400).json({ success: false, message: `Invalid ${dateKey}` });
          }
          updateData[dateKey] = d;
        }
      }
    }

    if (Object.keys(updateData).length === 0) {
      return res.status(400).json({ success: false, message: 'No valid updatable fields provided' });
    }

    const userId = String(req.user.sub);
    const isOfficer = req.user.role === 'officer';

    if (mongoose.connection.readyState === 1) {
      if (!mongoose.Types.ObjectId.isValid(id)) {
        return res.status(404).json({ success: false, message: 'Inventory item not found' });
      }

      const existingItem = await Inventory.findById(id);
      if (!existingItem) {
        return res.status(404).json({ success: false, message: 'Inventory item not found' });
      }
      if (!isOfficer && String(existingItem.userId) !== userId) {
        return res.status(403).json({ success: false, message: 'Unauthorized to edit this item' });
      }

      if (updateData.quantity !== undefined || updateData.expiry_date !== undefined) {
        const qty = updateData.quantity !== undefined ? updateData.quantity : existingItem.quantity;
        const exp = updateData.expiry_date !== undefined ? updateData.expiry_date : existingItem.expiry_date;
        updateData.status = calculateStatus(qty, exp);
      }

      const updatedItem = await Inventory.findOneAndUpdate(
        { _id: id, ...(!isOfficer ? { userId } : {}) },
        { $set: updateData },
        { new: true, runValidators: true }
      );
      return res.json({ success: true, item: updatedItem });
    }

    // Offline fallback
    const idx = inMemoryInventory.findIndex(i => i._id === id);
    if (idx === -1) {
      return res.status(404).json({ success: false, message: 'Inventory item not found' });
    }

    const currentItem = inMemoryInventory[idx];
    if (!isOfficer && String(currentItem.userId) !== userId) {
      return res.status(403).json({ success: false, message: 'Unauthorized to edit this item' });
    }

    const qty = updateData.quantity !== undefined ? updateData.quantity : currentItem.quantity;
    const exp = updateData.expiry_date !== undefined ? updateData.expiry_date : currentItem.expiry_date;
    updateData.status = calculateStatus(qty, exp);

    inMemoryInventory[idx] = { ...currentItem, ...updateData };
    return res.json({ success: true, item: inMemoryInventory[idx], usingFallbackData: true });
  } catch (error) {
    console.error('Error updating inventory item:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
});

/**
 * DELETE /api/inventory/:id
 * Delete owned inventory item with genuine 404/403 validation
 */
router.delete('/inventory/:id', requireAuth, async (req, res) => {
  try {
    const { id } = req.params;
    const userId = String(req.user.sub);
    const isOfficer = req.user.role === 'officer';

    if (mongoose.connection.readyState === 1) {
      if (!mongoose.Types.ObjectId.isValid(id)) {
        return res.status(404).json({ success: false, message: 'Inventory item not found' });
      }

      const existing = await Inventory.findById(id).select('userId').lean();
      if (!existing) {
        return res.status(404).json({ success: false, message: 'Inventory item not found' });
      }
      if (!isOfficer && String(existing.userId) !== userId) {
        return res.status(403).json({ success: false, message: 'Unauthorized to delete this item' });
      }

      const deleted = await Inventory.findOneAndDelete({
        _id: id,
        ...(!isOfficer ? { userId } : {})
      });
      if (!deleted) {
        return res.status(404).json({ success: false, message: 'Inventory item not found or unauthorized' });
      }

      return res.json({ success: true, message: 'Item deleted successfully' });
    }

    // Offline fallback
    const idx = inMemoryInventory.findIndex(i => i._id === id);
    if (idx === -1) {
      return res.status(404).json({ success: false, message: 'Inventory item not found' });
    }

    const item = inMemoryInventory[idx];
    if (!isOfficer && String(item.userId) !== userId) {
      return res.status(403).json({ success: false, message: 'Unauthorized to delete this item' });
    }

    inMemoryInventory.splice(idx, 1);
    return res.json({ success: true, message: 'Item deleted successfully', usingFallbackData: true });
  } catch (error) {
    console.error('Error deleting inventory item:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
});

module.exports = router;
