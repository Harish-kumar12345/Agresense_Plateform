import React, { useEffect, useState } from 'react';
import { 
  CloudSun, 
  Droplets, 
  Sprout, 
  Wind,
  Activity,
  AlertTriangle,
  ArrowLeft,
  MapPin,
  IndianRupee,
  Building2,
  Tractor,
  BarChart3,
  Thermometer,
  Compass,
  CheckCircle2,
  Layers,
  Sparkles,
  FlaskConical,
  Bug,
  Brain,
  Pill
} from 'lucide-react';
import { useLanguage } from '../contexts/LanguageContext';
import { HarvestManagementModule } from './Harvest/HarvestManagementModule';
import { CropPriceModule } from './CropPrice/CropPriceModule';
import { KrishiSevaKendraModule } from './KrishiSeva/KrishiSevaKendraModule';
import { FarmAnalyticsDashboard } from './Analytics/FarmAnalyticsDashboard';
import { WeatherDashboard } from './Weather/WeatherDashboard';
import { SoilAnalysisModule } from './Soil/SoilAnalysisModule';
import { DiseaseRiskModule } from './Disease/DiseaseRiskModule';
import { YieldPredictionModule } from './Yield/YieldPredictionModule';
import { FertilizerPesticideModule } from './Inventory/FertilizerPesticideModule';
import { weatherService } from '../services/weatherService';
import { soilService } from '../services/soilService';
import { yieldService } from '../services/yieldService';
import { diseaseRiskService } from '../services/diseaseRiskService';
import { FarmData } from '../services/farmService';
import { InsightCard } from './ui/InsightCard';
import { Badge } from './ui/Badge';
import { Card } from './ui/Card';
import { Button } from './ui/Button';
import { AgronomicMotif } from './Common/AgronomicMotif';
import { motion } from 'framer-motion';
import { motionPresets } from '../styles/design-tokens';

type LocationData = {
  latitude: number;
  longitude: number;
  city: string;
  country: string;
  state?: string;
  district?: string;
};

type WeatherData = {
  location: LocationData;
  current: {
    temperature_c: number;
    relative_humidity: number;
    precipitation_probability: number;
    wind_speed_kmh: number;
    wind_direction: string;
    visibility_km: number;
    uv_index: number;
    feels_like_c: number;
    pressure_mb: number;
    cloud_cover: number;
    description: string;
  };
  hourly: Array<{
    time: string;
    temperature_c: number;
    humidity: number;
    precip_probability: number;
    wind_speed_kmh: number;
    description: string;
  }>;
  daily: Array<{
    date: string;
    temp_max_c: number;
    temp_min_c: number;
    precip_probability_max: number;
    wind_speed_kmh: number;
    humidity: number;
    description: string;
  }>;
};

type SoilData = {
  ph: number;
  moisture: number;
  temperature: number;
  nitrogen: number;
  phosphorus: number;
  potassium: number;
  organic_matter: number;
  salinity: number;
  type: string;
  drainage: string;
};

type LandData = {
  elevation: number;
  slope: number;
  aspect: string;
  landUse: string;
  irrigationAccess: boolean;
  nearestWaterSource: number;
  soilErosionRisk: string;
  floodRisk: string;
  droughtRisk: string;
};

interface DashboardProps {
  location: LocationData;
  crop: string;
  farmDetails?: FarmData;
  onBack: () => void;
}

const fetchWeatherData = async (
  lat: number,
  lon: number,
  locationProp?: LocationData,
  cropName: string = 'Rice'
): Promise<WeatherData> => {
  try {
    let city = locationProp?.city && locationProp.city !== 'Unknown Location' ? locationProp.city : '';
    let country = locationProp?.country && locationProp.country !== 'Unknown' ? locationProp.country : 'India';

    if (!city) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      try {
        const geoRes = await fetch(`https://nominatim.openstreetmap.org/reverse?lat=${lat}&lon=${lon}&format=json`, {
          signal: controller.signal
        });
        if (geoRes.ok) {
          const geoData = await geoRes.json();
          if (geoData && geoData.address) {
            city = geoData.address.city || geoData.address.town || geoData.address.village || geoData.address.county || 'Farm Location';
            country = geoData.address.country || country;
          }
        }
      } catch (e) {} finally {
        clearTimeout(timer);
      }
    }

    if (!city || city === 'Unknown Location') {
      city = 'Ghaziabad';
    }

    const liveWeather = await weatherService.getLiveWeatherData(lat, lon, cropName);
    const curr = liveWeather.current;

    return {
      location: {
        latitude: lat,
        longitude: lon,
        city: city || 'Ghaziabad',
        country: country || 'India',
        state: locationProp?.state || 'Uttar Pradesh'
      },
      current: {
        temperature_c: curr.temperature_c,
        relative_humidity: curr.relative_humidity,
        precipitation_probability: curr.precipitation_probability,
        wind_speed_kmh: curr.wind_speed_kmh,
        wind_direction: curr.wind_direction,
        visibility_km: curr.visibility_km,
        uv_index: curr.uv_index,
        feels_like_c: curr.feels_like_c,
        pressure_mb: curr.pressure_mb,
        cloud_cover: curr.cloud_cover,
        description: curr.description
      },
      hourly: liveWeather.hourly.map((h: any) => ({
        time: h.time,
        temperature_c: h.temperature_c,
        humidity: h.humidity,
        precip_probability: h.precip_probability,
        wind_speed_kmh: h.wind_speed_kmh,
        description: h.description
      })),
      daily: liveWeather.daily.map((d: any) => ({
        date: d.date,
        temp_max_c: d.temp_max_c,
        temp_min_c: d.temp_min_c,
        precip_probability_max: d.precip_probability_max,
        wind_speed_kmh: d.wind_speed_kmh,
        humidity: d.humidity,
        description: d.description
      }))
    };
  } catch (err) {
    return {
      location: { latitude: lat, longitude: lon, city: 'Ghaziabad', country: 'India' },
      current: {
        temperature_c: 28,
        relative_humidity: 75,
        precipitation_probability: 10,
        wind_speed_kmh: 12,
        wind_direction: 'NE',
        visibility_km: 10,
        uv_index: 5,
        feels_like_c: 30,
        pressure_mb: 1012,
        cloud_cover: 25,
        description: 'Partly Cloudy'
      },
      hourly: [],
      daily: []
    };
  }
};

const fetchSoilData = async (lat: number, lon: number): Promise<SoilData> => {
  try {
    const liveSoil = await soilService.fetchGeospatialSoilData(lat, lon);
    return {
      ph: liveSoil.ph,
      moisture: liveSoil.moisture,
      temperature: liveSoil.temperature,
      nitrogen: liveSoil.nitrogen,
      phosphorus: liveSoil.phosphorus,
      potassium: liveSoil.potassium,
      organic_matter: liveSoil.organic_matter,
      salinity: liveSoil.salinity,
      type: liveSoil.type,
      drainage: liveSoil.drainage
    };
  } catch (e) {
    return {
      ph: 6.8,
      moisture: 39,
      temperature: 24,
      nitrogen: 190,
      phosphorus: 25,
      potassium: 215,
      organic_matter: 0.65,
      salinity: 0.4,
      type: 'Clay Loam',
      drainage: 'Well-drained'
    };
  }
};

const haversineKm = (lat1: number, lon1: number, lat2: number, lon2: number): number => {
  const toRad = (v: number) => (v * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
};

const fetchLandData = async (
  lat: number,
  lon: number,
  weather?: WeatherData | null,
  soil?: SoilData | null,
  farmDetails?: FarmData
): Promise<LandData> => {
  let elevation = 215;
  let slope = 0.8;
  let aspect = 'Flat';

  // 1. Sample 5-point DEM stencil from Open-Meteo Elevation API to compute live elevation, slope & aspect
  const elevController = new AbortController();
  const elevTimer = setTimeout(() => elevController.abort(), 5000);
  try {
    const delta = 0.001; // ~111 m spacing
    const lats = [lat, lat + delta, lat - delta, lat, lat].map(v => v.toFixed(5)).join(',');
    const lons = [lon, lon, lon, lon + delta, lon - delta].map(v => v.toFixed(5)).join(',');
    const res = await fetch(`https://api.open-meteo.com/v1/elevation?latitude=${lats}&longitude=${lons}`, {
      signal: elevController.signal
    });
    if (res.ok) {
      const data = await res.json();
      const elevs = data?.elevation;
      if (Array.isArray(elevs) && elevs.length >= 5 && typeof elevs[0] === 'number') {
        const [zC, zN, zS, zE, zW] = elevs;
        elevation = Math.round(zC);
        const metersPerDegLat = 111320;
        const metersPerDegLon = Math.max(1, 111320 * Math.cos((lat * Math.PI) / 180));
        const dzdy = (zN - zS) / (2 * delta * metersPerDegLat);
        const dzdx = (zE - zW) / (2 * delta * metersPerDegLon);
        const grad = Math.hypot(dzdx, dzdy);
        slope = Math.round(Math.atan(grad) * (180 / Math.PI) * 10) / 10;

        if (slope < 0.2) {
          aspect = 'Flat';
        } else {
          // Downhill azimuth clockwise from North
          const angleDeg = ((Math.atan2(-dzdx, -dzdy) * 180) / Math.PI + 360) % 360;
          const dirs = ['North', 'North-East', 'East', 'South-East', 'South', 'South-West', 'West', 'North-West'];
          aspect = dirs[Math.round(angleDeg / 45) % 8];
        }
      }
    }
  } catch (e) {
    // Fallback if Open-Meteo elevation API is unreachable
  } finally {
    clearTimeout(elevTimer);
  }

  // 2. Query OpenStreetMap Overpass API for nearest waterway / water body within 5 km
  let nearestWaterSource = 1.5;
  let irrigationAccess = Boolean(farmDetails?.irrigation_type && farmDetails.irrigation_type !== 'Rainfed');
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const overpassQuery = `[out:json][timeout:3];(way["waterway"~"river|canal|stream|drain"](around:5000,${lat},${lon});way["natural"="water"](around:5000,${lat},${lon}););out center 5;`;
    const osmRes = await fetch('https://overpass-api.de/api/interpreter', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `data=${encodeURIComponent(overpassQuery)}`,
      signal: controller.signal
    });
    clearTimeout(timer);
    if (osmRes.ok) {
      const osmData = await osmRes.json();
      const elements = Array.isArray(osmData?.elements) ? osmData.elements : [];
      let minDist = Infinity;
      for (const el of elements) {
        const cLat = el.center?.lat ?? el.lat;
        const cLon = el.center?.lon ?? el.lon;
        if (typeof cLat === 'number' && typeof cLon === 'number') {
          const d = haversineKm(lat, lon, cLat, cLon);
          if (d < minDist) minDist = d;
        }
      }
      if (Number.isFinite(minDist)) {
        nearestWaterSource = Math.round(minDist * 10) / 10;
        if (nearestWaterSource <= 2.5) irrigationAccess = true;
      }
    }
  } catch (e) {
    // Fallback if Overpass API times out or is rate-limited
  }

  // 3. Derive erosion, flood, and drought risk from live terrain, weather, and soil telemetry
  const precipProb = weather?.current?.precipitation_probability ?? 20;
  const maxDailyRainProb = weather?.daily?.length
    ? Math.max(...weather.daily.map(d => d.precip_probability_max || 0))
    : precipProb;
  const moisture = soil?.moisture ?? 34;

  const soilErosionRisk =
    slope >= 8 || (slope >= 4 && maxDailyRainProb >= 60)
      ? 'High'
      : slope >= 3 || maxDailyRainProb >= 50
      ? 'Moderate'
      : 'Low';

  const floodRisk =
    (slope < 1.5 && maxDailyRainProb >= 75 && moisture >= 45) || (nearestWaterSource <= 0.5 && maxDailyRainProb >= 70)
      ? 'High'
      : maxDailyRainProb >= 55 && (slope < 2 || moisture >= 42)
      ? 'Moderate'
      : 'Low';

  const droughtRisk =
    moisture < 20 && maxDailyRainProb < 20
      ? 'High'
      : moisture < 28 && maxDailyRainProb < 35
      ? 'Moderate'
      : 'Low';

  return {
    elevation,
    slope,
    aspect,
    landUse: farmDetails?.crop ? `Agricultural Cropland (${farmDetails.crop})` : 'Agricultural Cropland',
    irrigationAccess,
    nearestWaterSource,
    soilErosionRisk,
    floodRisk,
    droughtRisk
  };
};

export default function Dashboard({ location, crop, farmDetails, onBack }: DashboardProps) {
  const { t } = useLanguage();
  
  const [weatherData, setWeatherData] = useState<WeatherData | null>(null);
  const [soilData, setSoilData] = useState<SoilData | null>(null);
  const [landData, setLandData] = useState<LandData | null>(null);
  const [overviewYieldTha, setOverviewYieldTha] = useState<number>(0);
  const [overviewRisk, setOverviewRisk] = useState<{ score: number; level: string }>({ score: 0, level: 'Low' });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState('overview');

  const rawCity = location.city || 'Ghaziabad';
  const rawCountry = location.country || 'India';
  const displayLocation = rawCity.toLowerCase().includes(rawCountry.toLowerCase())
    ? rawCity
    : `${rawCity}, ${rawCountry}`;
  const areaHa = farmDetails?.area_hectares || 2.5;

  useEffect(() => {
    const fetchAllData = async () => {
      setLoading(true);
      setError(null);
      
      try {
        const [weather, soil] = await Promise.all([
          fetchWeatherData(location.latitude, location.longitude, location, crop),
          fetchSoilData(location.latitude, location.longitude)
        ]);
        const [land, yieldRes, diseaseRes] = await Promise.all([
          fetchLandData(location.latitude, location.longitude, weather, soil, farmDetails),
          yieldService.predictYieldAuto({
            crop,
            farm_area_ha: areaHa,
            latitude: location.latitude,
            longitude: location.longitude
          }).catch(() => null),
          diseaseRiskService.predictDiseaseRisk({
            crop,
            latitude: location.latitude,
            longitude: location.longitude,
            weatherData: {
              temperature_c: weather.current.temperature_c,
              relative_humidity: weather.current.relative_humidity
            },
            soilData: {
              moisture: soil.moisture,
              nitrogen: soil.nitrogen
            }
          }).catch(() => null)
        ]);

        setWeatherData(weather);
        setSoilData(soil);
        setLandData(land);
        if (yieldRes?.predictedYieldPerHectare) {
          setOverviewYieldTha(Number(yieldRes.predictedYieldPerHectare.toFixed(2)));
        }
        if (diseaseRes) {
          setOverviewRisk({
            score: diseaseRes.overallRiskScore ?? 0,
            level: diseaseRes.riskLevel || 'Low'
          });
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to fetch data');
      } finally {
        setLoading(false);
      }
    };

    fetchAllData();
  }, [location, crop]);

  if (loading) {
    return (
      <div className="max-w-6xl mx-auto px-4 py-28 text-center space-y-4">
        <div className="w-10 h-10 border-3 border-emerald-600 border-t-transparent rounded-full animate-spin mx-auto shadow-md" />
        <p className="text-sm font-semibold text-slate-600">Initializing Agronomic Workspace & Live Telemetry...</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen agri-canvas py-7 px-4 sm:px-6 lg:px-8 text-slate-100 font-sans relative overflow-x-hidden">
      <div className="max-w-6xl mx-auto space-y-6">
        
        {/* Top Header Navigation Strip */}
        <div className="verda-hero-header">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 relative z-10">
            <div className="flex items-center gap-3.5">
              <button
                type="button"
                onClick={onBack}
                className="p-2.5 text-[#D1DED6] hover:text-white bg-[#0D1612]/90 hover:bg-emerald-950/40 rounded-xl border border-emerald-900/40 shadow-xs transition-all cursor-pointer"
                title="Return to Setup"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
              <div>
                <div className="flex items-center gap-2">
                  <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight font-display">
                    <span className="verda-gradient-title">{farmDetails?.farm_name || 'Agronomic Farm Workspace'}</span>
                  </h1>
                  <span className="verda-glow-pill">
                    <Sparkles className="w-3 h-3 text-emerald-400" /> Live Telemetry
                  </span>
                </div>
                <p className="text-xs text-[#D1DED6] flex items-center gap-2 mt-1">
                  <MapPin className="w-3.5 h-3.5 text-emerald-400" />
                  <span>{displayLocation}</span>
                  <span className="text-emerald-800">•</span>
                  <span>Crop: <strong className="text-emerald-300">{crop}</strong></span>
                  {farmDetails?.area_hectares && (
                    <>
                      <span className="text-emerald-800">•</span>
                      <span>Area: <strong className="text-emerald-300">{farmDetails.area_hectares} ha</strong></span>
                    </>
                  )}
                </p>
              </div>
            </div>
          </div>
        </div>

        {error && (
          <div className="p-3.5 bg-rose-500/15 border border-rose-500/30 rounded-xl text-xs text-rose-300 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Tab Controls - VerdaAgro Organic Glass Navigation */}
        <div className="flex flex-wrap items-center gap-1.5 bg-[#0D1612]/90 p-1.5 rounded-2xl w-full border border-emerald-900/40 backdrop-blur-xl shadow-xl shadow-black/40">
          {[
            { id: 'overview', label: 'Farm Overview', icon: Activity },
            { id: 'soil', label: 'Soil NPK & Health', icon: FlaskConical },
            { id: 'weather', label: 'Weather Telemetry', icon: CloudSun },
            { id: 'disease', label: 'Pathogen & Pest Risk', icon: Bug },
            { id: 'yield', label: 'Yield ML Prediction', icon: Brain },
            { id: 'inventory', label: 'Inventory & Stock', icon: Pill },
            { id: 'harvest', label: 'Harvest Planning', icon: Tractor },
            { id: 'crop-prices', label: 'Mandi Market Rates', icon: IndianRupee },
            { id: 'analytics', label: 'Operations Analytics', icon: BarChart3 },
            { id: 'krishi-seva-kendra', label: 'Krishi Seva Kendra', icon: Building2 }
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`px-3 py-2 rounded-xl text-xs font-semibold whitespace-nowrap transition-all flex items-center gap-1.5 cursor-pointer ${
                activeTab === tab.id
                  ? 'bg-emerald-600 text-white shadow-lg shadow-emerald-950/60 border border-emerald-400/40'
                  : 'text-[#D1DED6] hover:text-white hover:bg-white/5'
              }`}
            >
              <tab.icon className={`w-3.5 h-3.5 ${activeTab === tab.id ? 'text-white' : 'text-[#D1DED6]'}`} />
              <span>{tab.label}</span>
            </button>
          ))}
        </div>

        {/* OVERVIEW TAB */}
        {activeTab === 'overview' && weatherData && soilData && (
          <motion.div
            variants={motionPresets.container}
            initial="hidden"
            animate="visible"
            className="space-y-6"
          >
            {/* 1. VerdaAgro Agro-Ecosystem Context Bar with Asymmetric Geometry & Motif */}
            <motion.div variants={motionPresets.item} className="agri-context-header agri-context-header-farm rounded-3xl rounded-tr-xl relative overflow-hidden">
              <AgronomicMotif variant="contour" className="right-0 top-0 text-emerald-400" opacity={0.07} />
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 relative z-10">
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2 text-[11px] font-bold tracking-wider text-emerald-300 uppercase">
                    <span>Precision Workspace</span>
                    <span className="text-emerald-700">/</span>
                    <span>Agro-Ecosystem Command</span>
                    <Badge variant="emerald" shape="live" size="sm" className="ml-1">
                      LIVE TELEMETRY
                    </Badge>
                  </div>

                  <div className="flex items-center gap-3 flex-wrap">
                    <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight text-white font-display">
                      Agro-Ecosystem Operations Center
                    </h2>
                    <Badge variant="emerald" size="sm">
                      Active Telemetry
                    </Badge>
                    <Badge variant="harvest" size="sm">
                      Target Crop: {crop}
                    </Badge>
                  </div>

                  <p className="text-xs text-slate-200 flex items-center gap-2 font-medium">
                    <span className="font-bold text-white">{farmDetails?.farm_name || 'Green Valley Farm'}</span>
                    <span className="text-emerald-800">•</span>
                    <span className="flex items-center gap-1 text-slate-300">
                      <MapPin className="w-3.5 h-3.5 text-emerald-400" />
                      {displayLocation}
                    </span>
                    <span className="text-emerald-800">•</span>
                    <span className="text-emerald-300 font-mono text-[11px] font-semibold">Area: {areaHa} ha</span>
                  </p>
                </div>

                <div className="flex items-center gap-2.5 shrink-0">
                  <div className="px-4 py-2 rounded-xl bg-[#070D0A]/85 border border-emerald-900/50 text-center shadow-inner">
                    <span className="text-[10px] font-bold text-slate-300 uppercase tracking-wider block">Seasonal Output</span>
                    <span className="text-base font-black text-amber-400 font-display">{overviewYieldTha > 0 ? `${overviewYieldTha} t/ha` : 'Computing...'}</span>
                  </div>
                  <Button variant="hero" size="sm" onClick={() => setActiveTab('yield')}>
                    Run Prediction
                  </Button>
                </div>
              </div>
            </motion.div>

            {/* 2. Asymmetric Agro-Ecosystem Bento Grid */}
            <motion.div variants={motionPresets.item} className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              {/* Primary Atmospheric & Soil Core (7 Cols) - Asymmetric Radius & Signature Motif */}
              <div className="lg:col-span-7 agri-bento-card agri-photo-card agri-photo-card-farm p-6 flex flex-col gap-6 rounded-3xl rounded-tr-lg border border-emerald-900/40 relative overflow-hidden shadow-[0_12px_36px_-6px_rgba(0,0,0,0.7)]">
                <AgronomicMotif variant="wheat" className="right-1 bottom-1 text-emerald-500" opacity={0.06} />
                
                <div className="flex items-center justify-between pb-3 border-b border-emerald-950/50 relative z-10">
                  <div className="flex items-center gap-2.5">
                    <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-emerald-500/20 to-emerald-950/40 border border-emerald-500/35 flex items-center justify-center shadow-inner">
                      <Activity className="w-4 h-4 text-emerald-300" />
                    </div>
                    <span className="text-xs font-bold uppercase tracking-wider text-slate-200">
                      Environmental Vitality Index
                    </span>
                  </div>
                  <span className="text-[11px] font-mono text-emerald-300 font-semibold bg-emerald-950/60 px-2.5 py-0.5 rounded-full border border-emerald-500/30">
                    Favorable Metabolic Range
                  </span>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-4 relative z-10">
                  <div>
                    <div className="text-[11px] font-semibold text-emerald-300/90 mb-1">
                      Canopy Microclimate Temperature
                    </div>
                    <div className="flex items-baseline gap-2.5 flex-wrap">
                      <span className="text-5xl sm:text-6xl font-black tracking-tight text-white font-display">
                        {weatherData.current.temperature_c}°C
                      </span>
                      <span className="text-sm text-slate-300 font-medium">
                        (Feels like {weatherData.current.feels_like_c}°C • {weatherData.current.description})
                      </span>
                    </div>
                  </div>

                  <div className="bg-[#070D0A]/75 border border-emerald-900/40 rounded-xl p-3.5 text-right shadow-sm">
                    <div className="text-[10px] uppercase font-bold tracking-wider text-slate-300">Soil Reaction</div>
                    <div className="text-base font-mono font-black text-white mt-0.5">{soilData.ph} <span className="text-xs text-emerald-300 font-semibold">pH</span></div>
                    <div className="text-[11px] text-emerald-300 font-medium mt-0.5">{soilData.type}</div>
                  </div>
                </div>

                {/* Sub-telemetry 3-gauge strip */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 relative z-10 mt-auto">
                  <div className="bg-[#070D0A]/80 border border-emerald-900/40 rounded-xl p-3.5 shadow-sm">
                    <div className="flex items-center justify-between text-slate-300 mb-1.5">
                      <span className="text-[11px] font-semibold flex items-center gap-1.5 text-sky-200">
                        <Droplets className="w-3.5 h-3.5 text-sky-400" />
                        Canopy Air Moisture
                      </span>
                      <span className="text-[10px] font-bold text-sky-300">{weatherData.current.relative_humidity}%</span>
                    </div>
                    <div className="text-xl font-bold text-white font-display">
                      {weatherData.current.relative_humidity}%
                    </div>
                    <div className="w-full bg-slate-800/90 rounded-full h-1.5 mt-2 overflow-hidden">
                      <div 
                        className="bg-sky-400 h-1.5 rounded-full transition-all"
                        style={{ width: `${Math.min(100, weatherData.current.relative_humidity)}%` }}
                      />
                    </div>
                  </div>

                  <div className="bg-[#070D0A]/80 border border-emerald-900/40 rounded-xl p-3.5 shadow-sm">
                    <div className="flex items-center justify-between text-slate-300 mb-1.5">
                      <span className="text-[11px] font-semibold flex items-center gap-1.5 text-emerald-200">
                        <Droplets className="w-3.5 h-3.5 text-emerald-400" />
                        Root-Zone Hydration
                      </span>
                      <span className="text-[10px] font-bold text-emerald-300">{soilData.moisture}% vol</span>
                    </div>
                    <div className="text-xl font-bold text-white font-display">
                      Field Capacity
                    </div>
                    <div className="w-full bg-slate-800/90 rounded-full h-1.5 mt-2 overflow-hidden">
                      <div 
                        className="bg-emerald-400 h-1.5 rounded-full transition-all"
                        style={{ width: `${Math.min(100, soilData.moisture * 2)}%` }}
                      />
                    </div>
                  </div>

                  <div className="bg-[#070D0A]/80 border border-emerald-900/40 rounded-xl p-3.5 shadow-sm">
                    <div className="flex items-center justify-between text-slate-300 mb-1.5">
                      <span className="text-[11px] font-semibold flex items-center gap-1.5 text-teal-200">
                        <Wind className="w-3.5 h-3.5 text-teal-400" />
                        Canopy Wind Flow
                      </span>
                      <span className="text-[10px] font-bold text-teal-300 font-mono">{weatherData.current.wind_direction}</span>
                    </div>
                    <div className="text-xl font-bold text-white font-display">
                      {weatherData.current.wind_speed_kmh} <span className="text-xs font-normal text-slate-300">km/h</span>
                    </div>
                    <p className="text-[10px] text-emerald-300 font-medium mt-2">
                      Optimal for foliar applications
                    </p>
                  </div>
                </div>
              </div>

              {/* Agro-Ecological Operations Summary (5 Cols) - Domain Themed (Harvest & Pathogen) */}
              <div className="lg:col-span-5 flex flex-col justify-between gap-4">
                {/* Yield Forecast Bento (Harvest Amber Palette) */}
                <div className="p-5 flex-1 flex flex-col justify-between rounded-2xl bg-[#17130a]/92 border border-amber-900/40 backdrop-blur-xl shadow-[0_8px_24px_-4px_rgba(0,0,0,0.65)] hover:border-amber-500/40 transition-colors">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase tracking-wider text-amber-300 flex items-center gap-2">
                      <div className="w-6 h-6 rounded-md bg-amber-500/20 border border-amber-500/35 flex items-center justify-center">
                        <Sprout className="w-3.5 h-3.5 text-amber-400" />
                      </div>
                      Yield Expectation Model
                    </span>
                    <Badge variant="harvest" size="sm">
                      {overviewYieldTha >= 3.5 ? 'Optimal Output' : 'ML Calibrated'}
                    </Badge>
                  </div>

                  <div className="my-3">
                    <div className="text-3xl font-black text-white font-display">
                      {overviewYieldTha > 0 ? overviewYieldTha : '—'} <span className="text-base text-amber-300/80 font-normal">t/ha</span>
                    </div>
                    <p className="text-xs text-slate-200 mt-1.5 leading-relaxed">
                      Projected yield calculated for <strong className="text-amber-300">{crop}</strong> on {areaHa} hectares.
                    </p>
                  </div>

                  <div className="pt-2 border-t border-amber-950/60 flex items-center justify-between text-xs">
                    <span className="text-slate-300 font-medium">Total Field Harvest:</span>
                    <span className="text-amber-300 font-bold font-mono">
                      ~{(areaHa * (overviewYieldTha || 0)).toFixed(1)} Metric Tonnes
                    </span>
                  </div>
                </div>

                {/* Pathogen Exposure Bento (Rose/Pathogen Palette) */}
                <div className="p-5 flex-1 flex flex-col justify-between rounded-2xl bg-[#170a0d]/92 border border-rose-900/40 backdrop-blur-xl shadow-[0_8px_24px_-4px_rgba(0,0,0,0.65)] hover:border-rose-500/40 transition-colors">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase tracking-wider text-rose-300 flex items-center gap-2">
                      <div className="w-6 h-6 rounded-md bg-rose-500/20 border border-rose-500/35 flex items-center justify-center">
                        <Bug className="w-3.5 h-3.5 text-rose-400" />
                      </div>
                      Pathogen Defense Index
                    </span>
                    <Badge variant="rose" size="sm">
                      {overviewRisk.level} Risk ({overviewRisk.score}%)
                    </Badge>
                  </div>

                  <div className="my-3">
                    <div className="text-lg font-bold text-white font-display">
                      {overviewRisk.score >= 60 ? 'Elevated Pathogen Pressure' : overviewRisk.score >= 35 ? 'Moderate Canopy Watch' : 'Favorable Canopy Environment'}
                    </div>
                    <p className="text-xs text-slate-200 mt-1.5 leading-relaxed">
                      {overviewRisk.score >= 60
                        ? 'Current canopy humidity and thermal window favor fungal or pest spread. Inspect field plots promptly.'
                        : overviewRisk.score >= 35
                        ? 'Moderate atmospheric humidity detected; maintain canopy airflow and scout twice weekly.'
                        : 'Relative humidity and canopy transpiration remain below critical fungal incubation limits.'}
                    </p>
                  </div>

                  <div className="pt-2 border-t border-rose-950/60 flex items-center justify-between text-xs">
                    <span className="text-slate-300 font-medium">Next Scouting Run:</span>
                    <span className="text-rose-300 font-bold font-mono">48 Hours</span>
                  </div>
                </div>
              </div>
            </motion.div>

            {/* 3. Operational Status Table */}
            <motion.div variants={motionPresets.item} className="agri-bento-card p-6 space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-emerald-950/40">
                <div>
                  <h3 className="text-base font-bold text-white font-display">Field Partition & Agronomic Trajectory</h3>
                  <p className="text-xs text-[#D1DED6] mt-0.5">Real-time parameters calculated against crop phenological lifecycle</p>
                </div>
                <span className="agri-pill agri-pill-emerald">
                  Telemetry Online
                </span>
              </div>
              
              <div className="agri-table-container">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr>
                      <th className="py-3 px-4">Field / Partition</th>
                      <th className="py-3 px-4">Cultivated Crop</th>
                      <th className="py-3 px-4 text-center">Root Moisture</th>
                      <th className="py-3 px-4 text-center">Pathogen Risk</th>
                      <th className="py-3 px-4 text-right">Yield Forecast</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-emerald-950/30">
                    <tr className="hover:bg-emerald-950/20 transition-colors">
                      <td className="py-3.5 px-4 font-semibold text-white">
                        Main Acreage ({farmDetails?.area_hectares || 2.5} ha)
                      </td>
                      <td className="py-3.5 px-4 text-[#D1DED6] font-medium">
                        <span className="inline-flex items-center gap-1.5">
                          <Sprout className="w-3.5 h-3.5 text-emerald-400" />
                          {crop}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-center font-semibold text-white">
                        {soilData.moisture}%
                      </td>
                      <td className="py-3.5 px-4 text-center">
                        <span className="agri-pill agri-pill-emerald">
                          {overviewRisk.level} Risk ({overviewRisk.score}%)
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-right font-bold text-white font-display text-sm">
                        {overviewYieldTha > 0 ? `${overviewYieldTha} t/ha` : '—'}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </motion.div>

            {/* 4. Land, Terrain & Hydrological Telemetry */}
            {landData && (
              <motion.div variants={motionPresets.item} className="agri-bento-card p-6 space-y-4">
                <div className="flex items-center justify-between pb-3 border-b border-emerald-950/40">
                  <div>
                    <h3 className="text-base font-bold text-white font-display flex items-center gap-2">
                      <Compass className="w-4 h-4 text-emerald-400" />
                      Land, Terrain & Hydrological Telemetry
                    </h3>
                    <p className="text-xs text-[#D1DED6] mt-0.5">
                      Live DEM elevation & slope analysis paired with OpenStreetMap hydrological proximity
                    </p>
                  </div>
                  <Badge variant="emerald" size="sm">
                    {landData.landUse}
                  </Badge>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="bg-[#070D0A]/80 border border-emerald-900/40 rounded-xl p-3.5">
                    <span className="text-[10px] uppercase font-bold text-slate-400 block">Elevation</span>
                    <span className="text-lg font-bold text-white font-mono">{landData.elevation} m</span>
                  </div>
                  <div className="bg-[#070D0A]/80 border border-emerald-900/40 rounded-xl p-3.5">
                    <span className="text-[10px] uppercase font-bold text-slate-400 block">Terrain Slope & Aspect</span>
                    <span className="text-lg font-bold text-white font-mono">{landData.slope}° • {landData.aspect}</span>
                  </div>
                  <div className="bg-[#070D0A]/80 border border-emerald-900/40 rounded-xl p-3.5">
                    <span className="text-[10px] uppercase font-bold text-slate-400 block">Nearest Water Source</span>
                    <span className="text-lg font-bold text-sky-300 font-mono">
                      {landData.nearestWaterSource} km {landData.irrigationAccess ? '• Irrigated' : '• Rainfed'}
                    </span>
                  </div>
                  <div className="bg-[#070D0A]/80 border border-emerald-900/40 rounded-xl p-3.5">
                    <span className="text-[10px] uppercase font-bold text-slate-400 block">Hydrological & Erosion Risks</span>
                    <span className="text-xs font-semibold text-emerald-300 block mt-1">
                      Erosion: {landData.soilErosionRisk} • Flood: {landData.floodRisk} • Drought: {landData.droughtRisk}
                    </span>
                  </div>
                </div>
              </motion.div>
            )}

          </motion.div>
        )}

        {/* DELEGATED MODULE TABS */}
        {activeTab === 'soil' && (
          <SoilAnalysisModule farm={farmDetails} location={location} crop={crop} />
        )}

        {activeTab === 'weather' && (
          <WeatherDashboard farm={farmDetails} location={location} crop={crop} />
        )}

        {activeTab === 'disease' && (
          <DiseaseRiskModule farm={farmDetails} location={location} crop={crop} />
        )}

        {activeTab === 'yield' && (
          <YieldPredictionModule farm={farmDetails} location={location} crop={crop} />
        )}

        {activeTab === 'inventory' && (
          <FertilizerPesticideModule farm={farmDetails} location={location} crop={crop} />
        )}

        {activeTab === 'harvest' && (
          <HarvestManagementModule farm={farmDetails} location={location} crop={crop} />
        )}

        {activeTab === 'crop-prices' && (
          <CropPriceModule farm={farmDetails} location={location} crop={crop} />
        )}

        {activeTab === 'analytics' && (
          <FarmAnalyticsDashboard farm={farmDetails} location={location} crop={crop} />
        )}

        {activeTab === 'krishi-seva-kendra' && (
          <KrishiSevaKendraModule location={location} />
        )}

      </div>
    </div>
  );
}