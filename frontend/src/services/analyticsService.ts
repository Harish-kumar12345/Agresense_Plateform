import { FarmData, farmService } from './farmService';
import { yieldService, YieldPredictionResult } from './yieldService';
import { diseaseRiskService } from './diseaseRiskService';
import { cropPriceService } from './cropPriceService';
import { farmActivityService } from './farmActivityService';
import { weatherService } from './weatherService';
import { soilService } from './soilService';
import { inventoryService } from './inventoryService';
import { lookupCropDuration, getPhenologicalStage } from './cropStageRules';

export interface FarmAnalyticsData {
  farmInfo: {
    farmId: string;
    farmName: string;
    locationName: string;
    coordinates: { latitude: number; longitude: number };
    crop: string;
    areaHectares: number;
  };
  yieldAnalytics: {
    currentPredictedYield: number; // tons/ha
    expectedProductionTons: number; // total tons
    confidenceScore: number;
    hasHistoricalData: boolean;
    historicalSeasons: { season: string; year: number; actualYield: number; predictedYield: number }[];
  };
  weatherTrends: {
    currentTempC: number;
    humidityPct: number;
    rainfallMm: number;
    trendData: { day: string; tempMax: number; tempMin: number; humidity: number; rainProb: number }[];
  };
  soilHealth: {
    type: string;
    moisturePct: number;
    ph: number;
    nitrogenPct: number;
    phosphorusPct: number;
    potassiumPct: number;
    organicMatterPct: number;
    npkStatus: { nutrient: string; current: number; optimal: number }[];
  };
  gddProgress: {
    accumulatedGdd: number;
    targetGdd: number;
    growthStage: string;
    progressPct: number;
  };
  diseaseRiskTrajectory: {
    overallRiskScore: number; // 0-100
    riskLevel: 'LOW' | 'MODERATE' | 'HIGH';
    activeRisksCount: number;
    trend30Days: { date: string; riskScore: number }[];
  };
  inventoryAndActivities: {
    fertilizersUsedKg: number;
    pesticidesUsedLiters: number;
    recentActivitiesCount: number;
    activitiesLog: { activityType: string; date: string; notes: string }[];
  };
  marketAndRevenue: {
    currentMarketPrice: number; // ₹/quintal
    marketName: string;
    priceTrend: 'up' | 'down' | 'stable';
    estimatedRevenueRs: number;
    estimatedRevenueLakhs: number;
  };
  harvestReadiness: {
    expectedHarvestDate: string;
    harvestWindow: string;
    readinessStatus: 'Not Ready' | 'Approaching' | 'Harvest Ready' | 'Ready';
    daysToHarvest: number;
  };
  lastUpdated: string;
}

class AnalyticsService {
  /**
   * Consolidate telemetry data from existing AgriSense modules
   */
  async getFarmAnalytics(
    farm?: FarmData | null,
    locationData?: { latitude: number; longitude: number; city: string },
    cropName?: string
  ): Promise<FarmAnalyticsData> {
    // 1. Resolve Farm Identity & Location
    const farmName = farm?.farm_name || 'Primary Farm Plot';
    const locName = farm?.location_name || locationData?.city || 'Kerala Farm Region';
    const lat = farm?.latitude ?? locationData?.latitude ?? 10.0261;
    const lon = farm?.longitude ?? locationData?.longitude ?? 76.3105;
    const crop = farm?.crop || cropName || 'Rice (Paddy)';
    const areaHa = farm?.area_hectares || 1.5;

    // 2. Fetch live Weather, Soil, Yield, Activities, Harvest Records, and Inventory Logs in parallel
    const [wxRes, soilRes, yieldRes, actRes, logsRes, harvestRes] = await Promise.allSettled([
      weatherService.getLiveWeatherData(lat, lon, crop, farmName),
      soilService.getSoilAnalysis(lat, lon, farm?.farm_id || 'primary_farm', crop),
      yieldService.predictYieldAuto({ crop, farm_area_ha: areaHa, latitude: lat, longitude: lon }),
      farmActivityService.getActivities(farm?.farm_id, crop),
      inventoryService.getApplicationLogs(),
      farmActivityService.getHarvestRecords(farm?.farm_id, crop)
    ]);

    const liveWeather = wxRes.status === 'fulfilled' ? wxRes.value : null;
    const liveSoil = soilRes.status === 'fulfilled' ? soilRes.value : null;
    const yieldResult: YieldPredictionResult | null = yieldRes.status === 'fulfilled' ? yieldRes.value : null;
    const liveActivities = actRes.status === 'fulfilled' ? actRes.value : [];
    const liveAppLogs = logsRes.status === 'fulfilled' ? logsRes.value : [];
    const harvestRecords = harvestRes.status === 'fulfilled' ? harvestRes.value : [];
    const savedHarvest = harvestRecords.find(r => (!farm?.farm_id || r.farm_id === farm.farm_id) && (!crop || r.crop?.toLowerCase() === crop.toLowerCase())) || harvestRecords[0] || null;

    const predictedYield = yieldResult?.predictedYieldPerHectare || yieldResult?.predicted_yield_tha || 2.8;
    const totalProduction = yieldResult?.totalProductionTons || yieldResult?.expected_production_tons || Math.round(predictedYield * areaHa * 10) / 10;

    // 3. Fetch Disease Risk Telemetry using live weather and soil
    let diseaseRiskData: any = null;
    try {
      diseaseRiskData = await diseaseRiskService.predictDiseaseRisk({
        crop,
        latitude: lat,
        longitude: lon,
        weatherData: liveWeather ? {
          temperature_c: liveWeather.current.temperature_c,
          relative_humidity: liveWeather.current.relative_humidity
        } : undefined,
        soilData: liveSoil ? {
          moisture: liveSoil.soilData.moisture,
          nitrogen: liveSoil.soilData.nitrogen
        } : undefined
      });
    } catch (err) {
      console.warn('Disease risk fallback for analytics:', err);
    }

    const overallRiskScore = diseaseRiskData?.overallRiskScore ?? 28;
    const riskLevel = diseaseRiskData?.riskLevel || 'LOW';

    // 4. Fetch Market Rates & Calculate Revenue using farm's actual state/district
    const resolvedState = liveWeather?.location?.state || (locName.includes('Kerala') ? 'Kerala' : 'Uttar Pradesh');
    const resolvedDistrict = liveWeather?.location?.city || locName.split(',')[0].trim();
    let priceData: any = null;
    try {
      priceData = await cropPriceService.getCropPrices(resolvedState, resolvedDistrict, crop, lat, lon);
    } catch (err) {
      console.warn('Crop price fallback for analytics:', err);
    }

    const matchedCropPrice = priceData?.prices?.find((p: any) =>
      p.crop?.toLowerCase().includes(crop.toLowerCase())
    ) || priceData?.prices?.[0];

    const modalPrice = matchedCropPrice?.modalPrice || 2850; // ₹/quintal
    const marketName = matchedCropPrice?.market || 'Local APMC Yard';

    // Revenue Calculation: Total Tons * 10 quintals/ton * ₹/quintal
    const estimatedRevenueRs = Math.round(totalProduction * 10 * modalPrice);
    const estimatedRevenueLakhs = Math.round((estimatedRevenueRs / 100000) * 100) / 100;

    // 5. GDD & Harvest Stage Data synchronized with HarvestManagement live plan & activities
    let growthStageProgress: any = {};
    try {
      const sowingAct = liveActivities.find((a: any) =>
        a.activity_type === 'Sowing' &&
        (!farm?.farm_id || a.farm_id === farm.farm_id) &&
        (!crop || a.crop?.toLowerCase() === crop.toLowerCase())
      );
      const sowingDateValue = savedHarvest?.sowing_date || sowingAct?.date;
      const livePlan = await farmActivityService.getLiveHarvestPlan({
        farm_id: farm?.farm_id,
        farm_name: farmName,
        crop,
        area_hectares: areaHa,
        latitude: lat,
        longitude: lon,
        sowing_date: sowingDateValue || undefined,
        manual_harvest_date: savedHarvest?.manual_harvest_date || undefined,
        activities: liveActivities
      });

      const targetDateRaw = savedHarvest?.manual_harvest_date || savedHarvest?.expected_harvest_date || livePlan.expected_harvest_date;
      const parsedTargetDate = targetDateRaw ? new Date(targetDateRaw) : new Date(Date.now() + 105 * 86400000);
      const formattedHarvestDate = !isNaN(parsedTargetDate.getTime())
        ? parsedTargetDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
        : 'TBD';
      const daysToHarvest = !isNaN(parsedTargetDate.getTime())
        ? Math.max(0, Math.ceil((parsedTargetDate.getTime() - Date.now()) / 86400000))
        : livePlan.days_to_harvest;

      growthStageProgress = {
        currentGdd: livePlan.gdd_accumulated ?? savedHarvest?.current_gdd ?? 0,
        targetGdd: livePlan.gdd_threshold || 1500,
        stage: savedHarvest?.growth_stage || livePlan.growth_stage || 'Vegetative',
        progressPct: livePlan.gdd_percentage ?? 0,
        daysToHarvest,
        expectedHarvestDate: formattedHarvestDate,
        harvestWindow: savedHarvest?.harvest_window || livePlan.harvest_window || 'Estimated',
        status: savedHarvest?.status || livePlan.status || 'Not Ready'
      };
    } catch (gddErr) {
      console.warn('GDD calculation fallback:', gddErr);
      const durationInfo = lookupCropDuration(crop);
      const cropDurationDays = durationInfo.durationDays;
      const sowingAct = liveActivities.find((a: any) => a.activity_type === 'Sowing');
      const sowingDate = sowingAct?.date ? new Date(sowingAct.date) : new Date();
      const daysSinceSowing = Math.max(0, Math.floor((Date.now() - sowingDate.getTime()) / 86400000));
      const expectedHarvestDate = new Date(sowingDate.getTime() + cropDurationDays * 86400000);
      const progressPct = Math.min(100, Math.max(0, Math.round((daysSinceSowing / cropDurationDays) * 100)));
      growthStageProgress = {
        currentGdd: Math.round(18 * daysSinceSowing),
        targetGdd: 1500,
        stage: getPhenologicalStage(progressPct, durationInfo.stages),
        progressPct,
        daysToHarvest: Math.max(0, Math.ceil((expectedHarvestDate.getTime() - Date.now()) / 86400000)),
        expectedHarvestDate: expectedHarvestDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
        harvestWindow: 'Estimated',
        status: progressPct >= 90 ? 'Harvest Ready' : progressPct >= 70 ? 'Approaching' : 'Not Ready'
      };
    }

    // 6. Check Historical Benchmark Data (from user records or authentic DES yieldSeries)
    const savedHistorical = localStorage.getItem(`agrisense_history_${farm?.farm_id || 'default'}`);
    let hasHistoricalData = !!savedHistorical;
    let historicalSeasons: { season: string; year: number; actualYield: number; predictedYield: number }[] = [];

    if (savedHistorical) {
      try {
        const parsed = JSON.parse(savedHistorical);
        if (Array.isArray(parsed)) historicalSeasons = parsed;
      } catch (e) {}
    }

    if (historicalSeasons.length === 0 && Array.isArray((yieldResult as any)?.historicalSeries) && (yieldResult as any).historicalSeries.length > 0) {
      hasHistoricalData = true;
      historicalSeasons = (yieldResult as any).historicalSeries.map((pt: any) => {
        const yrNum = parseInt(String(pt.year), 10) || new Date().getFullYear();
        return {
          season: String(pt.year),
          year: yrNum,
          actualYield: Number(pt.yield) || predictedYield,
          predictedYield
        };
      });
    } else if (historicalSeasons.length === 0) {
      historicalSeasons = [
        { season: `${new Date().getFullYear()} Forecast`, year: new Date().getFullYear(), actualYield: predictedYield, predictedYield }
      ];
    }

    // 7. Weather Trend Data from live Open-Meteo 7-day forecast
    const weatherTrendData = liveWeather?.daily?.length
      ? liveWeather.daily.slice(0, 6).map((d) => ({
          day: d.day_name || new Date(d.date).toLocaleDateString('en-US', { weekday: 'short' }),
          tempMax: Math.round(d.temp_max_c),
          tempMin: Math.round(d.temp_min_c),
          humidity: Math.round(d.humidity ?? liveWeather.current.relative_humidity),
          rainProb: Math.round(d.precip_probability_max ?? 0)
        }))
      : [];

    // 8. Soil Nutrient Status from live Soil Health Card + Open-Meteo
    const sData = liveSoil?.soilData;
    const soilHealthData = {
      type: sData?.type || farm?.soil_type || 'Clay Loam',
      moisturePct: sData?.moisture ?? 34,
      ph: sData?.ph ?? 7.0,
      nitrogenPct: sData?.nitrogen ?? 190,
      phosphorusPct: sData?.phosphorus ?? 25,
      potassiumPct: sData?.potassium ?? 215,
      organicMatterPct: sData?.organic_matter ?? 0.65,
      npkStatus: [
        { nutrient: 'Nitrogen (N)', current: sData?.nitrogen ?? 190, optimal: 280 },
        { nutrient: 'Phosphorus (P)', current: sData?.phosphorus ?? 25, optimal: 25 },
        { nutrient: 'Potassium (K)', current: sData?.potassium ?? 215, optimal: 280 }
      ]
    };

    // 9. Disease Risk Trajectory from live diseaseRiskService historicalTrend
    const diseaseTrend30Days = Array.isArray(diseaseRiskData?.historicalTrend) && diseaseRiskData.historicalTrend.length > 0
      ? diseaseRiskData.historicalTrend.map((pt: any) => ({
          date: pt.day || pt.date,
          riskScore: Math.round(pt.riskScorePct ?? overallRiskScore)
        }))
      : [{ date: 'Today', riskScore: Math.round(overallRiskScore) }];

    const fertilizersUsedKg = liveAppLogs
      .filter((l: any) => l.category === 'Fertilizer')
      .reduce((sum: number, l: any) => sum + (Number(l.quantity_used) || 0), 0);
    const pesticidesUsedLiters = liveAppLogs
      .filter((l: any) => l.category === 'Pesticide')
      .reduce((sum: number, l: any) => sum + (Number(l.quantity_used) || 0), 0);
    const activitiesLog = liveActivities.slice(0, 6).map((a: any) => ({
      activityType: a.activity_type,
      date: a.date ? String(a.date).split('T')[0] : '',
      notes: a.notes || a.quantity_details || ''
    }));

    return {
      farmInfo: {
        farmId: farm?.farm_id || 'primary_farm',
        farmName,
        locationName: locName,
        coordinates: { latitude: lat, longitude: lon },
        crop,
        areaHectares: areaHa
      },
      yieldAnalytics: {
        currentPredictedYield: predictedYield,
        expectedProductionTons: totalProduction,
        confidenceScore: yieldResult?.confidence_score || 92,
        hasHistoricalData,
        historicalSeasons
      },
      weatherTrends: {
        currentTempC: liveWeather?.current?.temperature_c ?? 28,
        humidityPct: liveWeather?.current?.relative_humidity ?? 78,
        rainfallMm: liveWeather?.current?.precipitation_mm ?? 0,
        trendData: weatherTrendData
      },
      soilHealth: soilHealthData,
      gddProgress: {
        accumulatedGdd: (growthStageProgress.currentGdd > 0 ? growthStageProgress.currentGdd : (yieldResult as any)?.validatedFeatures?.gdd) ?? 0,
        targetGdd: growthStageProgress.targetGdd || 1800,
        growthStage: growthStageProgress.stage || 'Vegetative',
        progressPct: growthStageProgress.progressPct ?? 0
      },
      diseaseRiskTrajectory: {
        overallRiskScore,
        riskLevel,
        activeRisksCount: diseaseRiskData?.individualRisks?.length ?? diseaseRiskData?.active_risks?.length ?? 0,
        trend30Days: diseaseTrend30Days
      },
      inventoryAndActivities: {
        fertilizersUsedKg,
        pesticidesUsedLiters,
        recentActivitiesCount: liveActivities.length,
        activitiesLog
      },
      marketAndRevenue: {
        currentMarketPrice: modalPrice,
        marketName,
        priceTrend: matchedCropPrice?.trend || 'up',
        estimatedRevenueRs,
        estimatedRevenueLakhs
      },
      harvestReadiness: {
        expectedHarvestDate: growthStageProgress.expectedHarvestDate,
        harvestWindow: growthStageProgress.harvestWindow || 'Expected Window',
        readinessStatus: growthStageProgress.status || (growthStageProgress.progressPct >= 90 ? 'Harvest Ready' : growthStageProgress.progressPct >= 70 ? 'Approaching' : 'Not Ready'),
        daysToHarvest: growthStageProgress.daysToHarvest
      },
      lastUpdated: new Date().toISOString()
    };
  }
}

export const analyticsService = new AnalyticsService();
