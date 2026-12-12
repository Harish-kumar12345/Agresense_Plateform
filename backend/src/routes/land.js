const express = require('express');
const axios = require('axios');

const router = express.Router();

const OVERPASS_URL = 'https://overpass-api.de/api/interpreter';
const UPSTREAM_TIMEOUT_MS = 3500;
const SUCCESS_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours
const FALLBACK_TTL_MS = 5 * 60 * 1000; // 5 minutes
const MAX_CACHE_ENTRIES = 500;
const DEFAULT_WATER_DISTANCE_KM = 1.5;

// In-memory TTL cache keyed by coordinates rounded to ~1 km (2 decimal places)
const waterProximityCache = new Map();

function toRadians(deg) {
  return (deg * Math.PI) / 180;
}

function haversineKm(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const dLat = toRadians(lat2 - lat1);
  const dLon = toRadians(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRadians(lat1)) *
      Math.cos(toRadians(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function setCachedEntry(key, value, ttlMs) {
  if (waterProximityCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = waterProximityCache.keys().next().value;
    if (oldestKey !== undefined) {
      waterProximityCache.delete(oldestKey);
    }
  }
  waterProximityCache.set(key, {
    value,
    expiresAt: Date.now() + ttlMs
  });
}

/**
 * GET /api/land/water-proximity?lat=...&lon=...
 * Proxies and caches OpenStreetMap Overpass queries for nearest waterway/water body
 * within 5 km, returning a graceful 200 OK fallback on upstream errors or timeouts.
 */
router.get('/water-proximity', async (req, res) => {
  const lat = Number(req.query.lat);
  const lon = Number(req.query.lon);

  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lon) ||
    lat < -90 ||
    lat > 90 ||
    lon < -180 ||
    lon > 180
  ) {
    return res.status(400).json({
      error: 'Invalid coordinates. Provide finite lat (-90..90) and lon (-180..180).'
    });
  }

  const cacheKey = `${lat.toFixed(2)},${lon.toFixed(2)}`;
  const cached = waterProximityCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return res.json({
      ...cached.value,
      cached: true
    });
  }

  const overpassQuery = `[out:json][timeout:3];(way["waterway"~"river|canal|stream|drain"](around:5000,${lat},${lon});way["natural"="water"](around:5000,${lat},${lon}););out center 5;`;

  try {
    const response = await axios.post(
      OVERPASS_URL,
      `data=${encodeURIComponent(overpassQuery)}`,
      {
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json'
        },
        timeout: UPSTREAM_TIMEOUT_MS,
        validateStatus: (status) => status >= 200 && status < 500
      }
    );

    if (response.status === 200 && Array.isArray(response.data?.elements)) {
      let minDist = Infinity;
      for (const el of response.data.elements) {
        const cLat = el?.center?.lat ?? el?.lat;
        const cLon = el?.center?.lon ?? el?.lon;
        if (typeof cLat === 'number' && typeof cLon === 'number') {
          const d = haversineKm(lat, lon, cLat, cLon);
          if (d < minDist) minDist = d;
        }
      }

      const nearestWaterKm = Number.isFinite(minDist)
        ? Math.round(minDist * 10) / 10
        : DEFAULT_WATER_DISTANCE_KM;

      const payload = {
        nearestWaterKm,
        irrigationAccessHint: nearestWaterKm <= 2.5,
        elementsFound: response.data.elements.length,
        fallback: false,
        source: 'overpass-osm'
      };

      setCachedEntry(cacheKey, payload, SUCCESS_TTL_MS);
      return res.json({ ...payload, cached: false });
    }

    const fallbackPayload = {
      nearestWaterKm: DEFAULT_WATER_DISTANCE_KM,
      irrigationAccessHint: true,
      elementsFound: 0,
      fallback: true,
      upstreamStatus: response.status,
      source: 'agrisense-regional-fallback'
    };

    setCachedEntry(cacheKey, fallbackPayload, FALLBACK_TTL_MS);
    return res.json({ ...fallbackPayload, cached: false });
  } catch (err) {
    const fallbackPayload = {
      nearestWaterKm: DEFAULT_WATER_DISTANCE_KM,
      irrigationAccessHint: true,
      elementsFound: 0,
      fallback: true,
      source: 'agrisense-regional-fallback'
    };

    setCachedEntry(cacheKey, fallbackPayload, FALLBACK_TTL_MS);
    return res.json({ ...fallbackPayload, cached: false });
  }
});

module.exports = router;
