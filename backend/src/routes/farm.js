const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const { Farm } = require('../models/Farm');
const { requireAuth } = require('../middleware/auth');

// In-memory fallback storage when MongoDB is disconnected
const inMemoryFarms = [
  {
    farm_id: 'farm_demo_1',
    farm_name: 'Green Valley Rice Farm',
    farmer_id: 'default_farmer',
    crop: 'Rice',
    season: 'Kharif',
    latitude: 28.6692,
    longitude: 77.4538,
    area_hectares: 2.50,
    area_acres: 6.18,
    area_sqm: 25000,
    area_bigha: 9.96,
    boundary_geojson: {
      type: 'Feature',
      geometry: {
        type: 'Polygon',
        coordinates: [[
          [77.4528, 28.6685],
          [77.4548, 28.6685],
          [77.4548, 28.6700],
          [77.4528, 28.6700],
          [77.4528, 28.6685]
        ]]
      },
      properties: { name: 'Green Valley Rice Farm' }
    },
    location_name: 'Ghaziabad, Uttar Pradesh',
    soil_type: 'Clay Loam',
    irrigation_type: 'Canal',
    created_at: new Date().toISOString()
  }
];

// GET /api/farms - Get farms scoped to authenticated user (or all/filtered for officer)
router.get('/', requireAuth, async (req, res) => {
  try {
    const isOfficer = req.user.role === 'officer';
    const requestedFarmerId = typeof req.query.farmer_id === 'string' ? req.query.farmer_id.trim() : undefined;
    const farmer_id = isOfficer ? requestedFarmerId : String(req.user.sub);

    if (mongoose.connection.readyState === 1) {
      const filter = farmer_id ? { farmer_id } : {};
      const farms = await Farm.find(filter).sort({ created_at: -1 }).lean();
      return res.json({ success: true, count: farms.length, data: farms });
    }

    // In-memory fallback
    let farms = [...inMemoryFarms];
    if (farmer_id) {
      farms = farms.filter(f => f.farmer_id === farmer_id);
    }
    return res.json({ success: true, count: farms.length, data: farms, fallback: true });
  } catch (error) {
    console.error('Error fetching farms:', error);
    return res.status(500).json({ success: false, error: 'Failed to fetch farms' });
  }
});

// GET /api/farms/:id - Get farm by ID
router.get('/:id', requireAuth, async (req, res) => {
  try {
    const { id } = req.params;
    const isOfficer = req.user.role === 'officer';

    if (mongoose.connection.readyState === 1) {
      const idMatch = [{ farm_id: id }, ...(mongoose.Types.ObjectId.isValid(id) ? [{ _id: id }] : [])];
      const farm = await Farm.findOne({ $or: idMatch }).lean();
      if (!farm) {
        return res.status(404).json({ success: false, error: 'Farm not found' });
      }
      if (!isOfficer && String(farm.farmer_id) !== String(req.user.sub)) {
        return res.status(403).json({ success: false, error: 'Access denied to this farm' });
      }
      return res.json({ success: true, data: farm });
    }

    // In-memory fallback
    const farm = inMemoryFarms.find(f => f.farm_id === id);
    if (!farm) {
      return res.status(404).json({ success: false, error: 'Farm not found' });
    }
    if (!isOfficer && String(farm.farmer_id) !== String(req.user.sub)) {
      return res.status(403).json({ success: false, error: 'Access denied to this farm' });
    }
    return res.json({ success: true, data: farm, fallback: true });
  } catch (error) {
    console.error('Error fetching farm details:', error);
    return res.status(500).json({ success: false, error: 'Failed to fetch farm details' });
  }
});

// POST /api/farms - Save a new farm
router.post('/', requireAuth, async (req, res) => {
  try {
    const {
      farm_name,
      crop,
      season = 'Kharif',
      latitude,
      longitude,
      area_hectares,
      area_acres,
      area_sqm = 0,
      area_bigha = 0,
      boundary_geojson = null,
      location_name = 'Custom Location',
      soil_type = 'Loamy',
      irrigation_type = 'Canal'
    } = req.body || {};

    // Always bind farm ownership to verified JWT identity
    const farmer_id = String(req.user.sub);

    if (
      typeof farm_name !== 'string' || !farm_name.trim() ||
      typeof crop !== 'string' || !crop.trim() ||
      latitude === undefined || longitude === undefined || area_hectares === undefined
    ) {
      return res.status(400).json({
        success: false,
        error: 'Missing required fields: farm_name, crop, latitude, longitude, area_hectares'
      });
    }

    const lat = Number(latitude);
    const lon = Number(longitude);
    const areaHa = Number(area_hectares);

    if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lon) || lon < -180 || lon > 180) {
      return res.status(400).json({ success: false, error: 'Valid latitude (-90 to 90) and longitude (-180 to 180) are required' });
    }

    if (!Number.isFinite(areaHa) || areaHa <= 0) {
      return res.status(400).json({ success: false, error: 'area_hectares must be a positive number greater than 0' });
    }

    const calcAcres = area_acres !== undefined ? Number(area_acres) : Number((areaHa * 2.47105).toFixed(2));
    const calcSqm = area_sqm ? Number(area_sqm) : Number((areaHa * 10000).toFixed(2));
    const calcBigha = area_bigha ? Number(area_bigha) : Number((areaHa * 3.9866).toFixed(2));
    if (!Number.isFinite(calcAcres) || calcAcres < 0 || !Number.isFinite(calcSqm) || calcSqm < 0 || !Number.isFinite(calcBigha) || calcBigha < 0) {
      return res.status(400).json({ success: false, error: 'Area unit values must be non-negative numbers' });
    }

    const farmId = 'farm_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5);

    const farmData = {
      farm_id: farmId,
      farm_name: farm_name.trim(),
      farmer_id,
      crop: crop.trim(),
      season: typeof season === 'string' && season.trim() ? season.trim() : 'Kharif',
      latitude: lat,
      longitude: lon,
      area_hectares: areaHa,
      area_acres: calcAcres,
      area_sqm: calcSqm,
      area_bigha: calcBigha,
      boundary_geojson: (boundary_geojson && typeof boundary_geojson === 'object') ? boundary_geojson : null,
      location_name: typeof location_name === 'string' && location_name.trim() ? location_name.trim() : 'Custom Location',
      soil_type: typeof soil_type === 'string' && soil_type.trim() ? soil_type.trim() : 'Loamy',
      irrigation_type: typeof irrigation_type === 'string' && irrigation_type.trim() ? irrigation_type.trim() : 'Canal',
      created_at: new Date()
    };

    if (mongoose.connection.readyState === 1) {
      const newFarm = new Farm(farmData);
      await newFarm.save();
      console.log('✅ Farm saved to MongoDB Atlas:', farmData.farm_name);
      return res.status(201).json({ success: true, message: 'Farm saved successfully', data: newFarm });
    }

    // In-memory fallback
    inMemoryFarms.unshift(farmData);
    console.log('✅ Farm saved in memory fallback:', farmData.farm_name);
    return res.status(201).json({ success: true, message: 'Farm saved successfully', data: farmData, fallback: true });

  } catch (error) {
    console.error('Error saving farm:', error);
    return res.status(500).json({
      success: false,
      error: 'Failed to save farm' + (process.env.NODE_ENV === 'production' ? '' : ': ' + error.message)
    });
  }
});

// PUT /api/farms/:id - Update an existing farm
router.put('/:id', requireAuth, async (req, res) => {
  try {
    const { id } = req.params;
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const stringFields = ['farm_name', 'crop', 'season', 'location_name', 'soil_type', 'irrigation_type'];
    const updateData = {};

    for (const key of stringFields) {
      if (body[key] !== undefined) {
        if (typeof body[key] !== 'string' || !body[key].trim()) {
          return res.status(400).json({ success: false, error: `${key} must be a non-empty string` });
        }
        updateData[key] = body[key].trim();
      }
    }

    if (body.latitude !== undefined) {
      const lat = Number(body.latitude);
      if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
        return res.status(400).json({ success: false, error: 'latitude must be between -90 and 90' });
      }
      updateData.latitude = lat;
    }
    if (body.longitude !== undefined) {
      const lon = Number(body.longitude);
      if (!Number.isFinite(lon) || lon < -180 || lon > 180) {
        return res.status(400).json({ success: false, error: 'longitude must be between -180 and 180' });
      }
      updateData.longitude = lon;
    }
    if (body.area_hectares !== undefined) {
      const ha = Number(body.area_hectares);
      if (!Number.isFinite(ha) || ha <= 0) {
        return res.status(400).json({ success: false, error: 'area_hectares must be greater than 0' });
      }
      updateData.area_hectares = ha;
    }
    for (const numKey of ['area_acres', 'area_sqm', 'area_bigha']) {
      if (body[numKey] !== undefined) {
        const numVal = Number(body[numKey]);
        if (!Number.isFinite(numVal) || numVal < 0) {
          return res.status(400).json({ success: false, error: `${numKey} must be a non-negative number` });
        }
        updateData[numKey] = numVal;
      }
    }
    if (body.boundary_geojson !== undefined) {
      if (body.boundary_geojson !== null && (typeof body.boundary_geojson !== 'object' || Array.isArray(body.boundary_geojson))) {
        return res.status(400).json({ success: false, error: 'boundary_geojson must be null or a GeoJSON object' });
      }
      updateData.boundary_geojson = body.boundary_geojson;
    }

    if (Object.keys(updateData).length === 0) {
      return res.status(400).json({ success: false, error: 'No valid updatable fields provided' });
    }

    const isOfficer = req.user.role === 'officer';

    if (mongoose.connection.readyState === 1) {
      const idMatch = [{ farm_id: id }, ...(mongoose.Types.ObjectId.isValid(id) ? [{ _id: id }] : [])];
      const existing = await Farm.findOne({ $or: idMatch }).select('farmer_id').lean();
      if (!existing) {
        return res.status(404).json({ success: false, error: 'Farm not found' });
      }
      if (!isOfficer && String(existing.farmer_id) !== String(req.user.sub)) {
        return res.status(403).json({ success: false, error: 'Access denied to update this farm' });
      }
      const updatedFarm = await Farm.findOneAndUpdate(
        { $or: idMatch, ...(!isOfficer ? { farmer_id: String(req.user.sub) } : {}) },
        { $set: updateData },
        { new: true, runValidators: true }
      );
      if (!updatedFarm) {
        return res.status(404).json({ success: false, error: 'Farm not found or access denied' });
      }
      return res.json({ success: true, message: 'Farm updated successfully', data: updatedFarm });
    }

    // In-memory fallback
    const index = inMemoryFarms.findIndex(f => f.farm_id === id);
    if (index === -1) {
      return res.status(404).json({ success: false, error: 'Farm not found' });
    }
    if (!isOfficer && String(inMemoryFarms[index].farmer_id) !== String(req.user.sub)) {
      return res.status(403).json({ success: false, error: 'Access denied to update this farm' });
    }
    inMemoryFarms[index] = { ...inMemoryFarms[index], ...updateData };
    return res.json({ success: true, message: 'Farm updated successfully', data: inMemoryFarms[index], fallback: true });

  } catch (error) {
    console.error('Error updating farm:', error);
    return res.status(500).json({ success: false, error: 'Failed to update farm' });
  }
});

// DELETE /api/farms/:id - Delete a farm
router.delete('/:id', requireAuth, async (req, res) => {
  try {
    const { id } = req.params;
    const isOfficer = req.user.role === 'officer';

    if (mongoose.connection.readyState === 1) {
      const idMatch = [{ farm_id: id }, ...(mongoose.Types.ObjectId.isValid(id) ? [{ _id: id }] : [])];
      const existing = await Farm.findOne({ $or: idMatch }).select('farmer_id').lean();
      if (!existing) {
        return res.status(404).json({ success: false, error: 'Farm not found' });
      }
      if (!isOfficer && String(existing.farmer_id) !== String(req.user.sub)) {
        return res.status(403).json({ success: false, error: 'Access denied to delete this farm' });
      }
      const deletedFarm = await Farm.findOneAndDelete({
        $or: idMatch,
        ...(!isOfficer ? { farmer_id: String(req.user.sub) } : {})
      });
      if (!deletedFarm) {
        return res.status(404).json({ success: false, error: 'Farm not found or access denied' });
      }
      return res.json({ success: true, message: 'Farm deleted successfully' });
    }

    // In-memory fallback
    const index = inMemoryFarms.findIndex(f => f.farm_id === id);
    if (index === -1) {
      return res.status(404).json({ success: false, error: 'Farm not found' });
    }
    if (!isOfficer && String(inMemoryFarms[index].farmer_id) !== String(req.user.sub)) {
      return res.status(403).json({ success: false, error: 'Access denied to delete this farm' });
    }
    inMemoryFarms.splice(index, 1);
    return res.json({ success: true, message: 'Farm deleted successfully', fallback: true });

  } catch (error) {
    console.error('Error deleting farm:', error);
    return res.status(500).json({ success: false, error: 'Failed to delete farm' });
  }
});

router.inMemoryFarms = inMemoryFarms;
module.exports = router;
