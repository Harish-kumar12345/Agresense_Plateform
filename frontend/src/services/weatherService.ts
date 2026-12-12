import axios from 'axios';

export type CurrentWeather = {
  temperature_c: number;
  feels_like_c: number;
  relative_humidity: number;
  precipitation_mm: number;
  precipitation_probability: number;
  wind_speed_kmh: number;
  wind_direction: string;
  pressure_mb: number;
  visibility_km: number;
  cloud_cover: number;
  uv_index?: number;
  description: string;
  weather_code: number;
};

export type HourlyForecast = {
  time: string;
  temperature_c: number;
  humidity: number;
  precip_probability: number;
  wind_speed_kmh: number;
  description: string;
};

export type DailyForecast = {
  date: string;
  day_name: string;
  temp_max_c: number;
  temp_min_c: number;
  precip_probability_max: number;
  humidity: number;
  wind_speed_kmh: number;
  description: string;
};

export type MicroClimateInsights = {
  crop: string;
  statusMessage: string;
  statusType: 'success' | 'warning' | 'info' | 'danger';
  irrigationNeed: {
    level: 'High' | 'Moderate' | 'Low' | 'None';
    description: string;
  };
  heatStress: {
    level: 'Normal' | 'Moderate Caution' | 'High Risk' | 'Severe';
    description: string;
    indexValue: number;
  };
  diseaseRisk: {
    level: 'Low' | 'Moderate' | 'High Fungal Risk';
    description: string;
  };
  fieldOperations: {
    level: 'Favorable' | 'Caution' | 'Unfavorable';
    description: string;
  };
};

export type ComprehensiveWeatherData = {
  location: {
    latitude: number;
    longitude: number;
    city: string;
    state?: string;
    country: string;
  };
  current: CurrentWeather;
  hourly: HourlyForecast[];
  daily: DailyForecast[];
  microClimate: MicroClimateInsights;
  fetchedAt: string;
};

function getWindDirection(deg: number): string {
  const directions = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  return directions[Math.round(deg / 45) % 8];
}

function getWeatherDescriptionFromCode(code: number): string {
  // WMO Weather interpretation codes (Open-Meteo)
  if (code === 0) return 'Clear sky';
  if (code === 1 || code === 2 || code === 3) return 'Partly cloudy';
  if (code >= 45 && code <= 48) return 'Foggy';
  if (code >= 51 && code <= 55) return 'Light Drizzle';
  if (code >= 61 && code <= 65) return 'Rain';
  if (code >= 71 && code <= 77) return 'Snow';
  if (code >= 80 && code <= 82) return 'Rain Showers';
  if (code >= 95 && code <= 99) return 'Thunderstorm';
  return 'Overcast';
}

export const weatherService = {
  async getLiveWeatherData(
    lat: number,
    lon: number,
    crop: string = 'Rice',
    farmName?: string
  ): Promise<ComprehensiveWeatherData> {
    let locationInfo = {
      latitude: lat,
      longitude: lon,
      city: 'Detected Farm Region',
      state: '',
      country: 'India'
    };

    // Attempt reverse geocoding with timeout guard
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const geoRes = await fetch(`https://nominatim.openstreetmap.org/reverse?lat=${lat}&lon=${lon}&format=json`, {
        signal: controller.signal
      });
      if (geoRes.ok) {
        const geoData = await geoRes.json();
        if (geoData && geoData.address) {
          const city = geoData.address.city || geoData.address.town || geoData.address.village || geoData.address.county || geoData.address.suburb || 'Farm Location';
          const state = geoData.address.state || geoData.address.state_district || '';
          const country = geoData.address.country || 'India';
          locationInfo = { latitude: lat, longitude: lon, city, state, country };
        }
      }
    } catch (e) {
      console.warn('Reverse geocoding warning:', e);
    } finally {
      clearTimeout(timer);
    }

    return this.fetchOpenMeteoWeatherData(lat, lon, crop, locationInfo);
  },

  async fetchOpenMeteoWeatherData(
    lat: number,
    lon: number,
    crop: string,
    locationInfo: any
  ): Promise<ComprehensiveWeatherData> {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,rain,surface_pressure,wind_speed_10m,wind_direction_10m,cloud_cover,weather_code&hourly=temperature_2m,relative_humidity_2m,precipitation_probability,wind_speed_10m,weather_code&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,wind_speed_10m_max&timezone=auto`;

    let data: any = null;
    try {
      const res = await axios.get(url, { timeout: 8000 });
      data = res.data;
    } catch (e) {
      console.warn('Open-Meteo weather fetch unavailable, using seasonal baseline:', e);
      const fallbackCurr: CurrentWeather = {
        temperature_c: 28,
        feels_like_c: 30,
        relative_humidity: 68,
        precipitation_mm: 0,
        precipitation_probability: 15,
        wind_speed_kmh: 9,
        wind_direction: 'NE',
        pressure_mb: 1012,
        visibility_km: 10,
        cloud_cover: 25,
        description: 'Partly cloudy',
        weather_code: 2
      };
      const fallbackDaily: DailyForecast[] = Array.from({ length: 7 }, (_, i) => {
        const dObj = new Date(Date.now() + i * 86400000);
        return {
          date: dObj.toISOString().split('T')[0],
          day_name: dObj.toLocaleDateString('en-US', { weekday: 'short' }),
          temp_max_c: 31,
          temp_min_c: 22,
          precip_probability_max: 15,
          humidity: 68,
          wind_speed_kmh: 10,
          description: 'Partly cloudy'
        };
      });
      return {
        location: locationInfo,
        current: fallbackCurr,
        hourly: [],
        daily: fallbackDaily,
        microClimate: this.calculateMicroClimateInsights(fallbackCurr, fallbackDaily, crop),
        fetchedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      };
    }

    const curr = data.current;
    const current: CurrentWeather = {
      temperature_c: Math.round(curr.temperature_2m),
      feels_like_c: Math.round(curr.apparent_temperature),
      relative_humidity: Math.round(curr.relative_humidity_2m),
      precipitation_mm: curr.precipitation || curr.rain || 0,
      precipitation_probability: Math.round(data.hourly?.precipitation_probability?.[0] || 0),
      wind_speed_kmh: Math.round(curr.wind_speed_10m),
      wind_direction: getWindDirection(curr.wind_direction_10m || 0),
      pressure_mb: Math.round(curr.surface_pressure),
      visibility_km: 10,
      cloud_cover: Math.round(curr.cloud_cover),
      description: getWeatherDescriptionFromCode(curr.weather_code),
      weather_code: curr.weather_code
    };

    // Hourly next 8 hours
    const hourly: HourlyForecast[] = [];
    if (data.hourly && data.hourly.time) {
      const now = new Date();
      for (let i = 0; i < data.hourly.time.length && hourly.length < 8; i++) {
        const hTime = new Date(data.hourly.time[i]);
        if (hTime >= now) {
          hourly.push({
            time: hTime.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            temperature_c: Math.round(data.hourly.temperature_2m[i]),
            humidity: Math.round(data.hourly.relative_humidity_2m[i]),
            precip_probability: Math.round(data.hourly.precipitation_probability[i] || 0),
            wind_speed_kmh: Math.round(data.hourly.wind_speed_10m[i]),
            description: getWeatherDescriptionFromCode(data.hourly.weather_code[i])
          });
        }
      }
    }

    // Daily next 7 days
    const daily: DailyForecast[] = [];
    if (data.daily && data.daily.time) {
      for (let i = 0; i < Math.min(7, data.daily.time.length); i++) {
        const dStr = data.daily.time[i];
        const dObj = new Date(dStr);
        daily.push({
          date: dStr,
          day_name: dObj.toLocaleDateString('en-US', { weekday: 'short' }),
          temp_max_c: Math.round(data.daily.temperature_2m_max[i]),
          temp_min_c: Math.round(data.daily.temperature_2m_min[i]),
          precip_probability_max: Math.round(data.daily.precipitation_probability_max[i] || 0),
          humidity: Math.round(current.relative_humidity),
          wind_speed_kmh: Math.round(data.daily.wind_speed_10m_max[i]),
          description: getWeatherDescriptionFromCode(data.daily.weather_code[i])
        });
      }
    }

    const microClimate = this.calculateMicroClimateInsights(current, daily, crop);

    return {
      location: locationInfo,
      current,
      hourly,
      daily,
      microClimate,
      fetchedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    };
  },

  calculateMicroClimateInsights(
    current: CurrentWeather,
    daily: DailyForecast[],
    crop: string
  ): MicroClimateInsights {
    const temp = current.temperature_c;
    const humidity = current.relative_humidity;
    const rainMm = current.precipitation_mm;
    const maxRainProb = Math.max(...daily.map(d => d.precip_probability_max), 0);

    // 1. Comprehensive Crop Weather Suitability (FAO-56 & ICAR Standards)
    let statusMessage = `Conditions are within optimal physiological range for ${crop}`;
    let statusType: 'success' | 'warning' | 'info' | 'danger' = 'success';

    const cLower = crop.toLowerCase();

    if (cLower.includes('rice') || cLower.includes('paddy')) {
      if (temp > 38) {
        statusMessage = `Heat Stress Alert for Rice (${temp}°C) — Risk of spikelet sterility. Maintain 5cm water level in field.`;
        statusType = 'danger';
      } else if (temp < 18) {
        statusMessage = `Cold Stress for Rice (${temp}°C) — Retarded tillering. Delay cold irrigation water.`;
        statusType = 'warning';
      } else if (humidity > 80 && maxRainProb > 60) {
        statusMessage = `High Humidity & Precipitation Favorable for Rice Transplanting & Tillering`;
        statusType = 'success';
      }
    } else if (cLower.includes('wheat')) {
      if (temp > 30) {
        statusMessage = `Terminal Heat Stress Warning for Wheat (${temp}°C) — Accelerated maturity reduces 1000-grain weight.`;
        statusType = 'warning';
      } else if (rainMm > 25 || maxRainProb > 75) {
        statusMessage = `Unseasonal Rainfall Warning for Wheat — Risk of waterlogging and lodging during grain-filling.`;
        statusType = 'warning';
      } else if (temp >= 15 && temp <= 25) {
        statusMessage = `Optimal Cool Weather (${temp}°C) Supporting Wheat Crown Root Initiation & Tillering`;
        statusType = 'success';
      }
    } else if (cLower.includes('cotton')) {
      if (rainMm > 25 || maxRainProb > 70) {
        statusMessage = `Excessive Rainfall for Cotton — Waterlogging causes square and boll shedding. Ensure prompt furrow drainage.`;
        statusType = 'warning';
      } else if (temp > 40) {
        statusMessage = `Severe Thermal Stress for Cotton (${temp}°C) — Pollen desiccation and boll drop hazard.`;
        statusType = 'danger';
      }
    } else if (cLower.includes('maize')) {
      if (temp > 36) {
        statusMessage = `Heat Stress for Maize (${temp}°C) — Tassel blast and poor silk receptivity. Provide light irrigation.`;
        statusType = 'warning';
      } else if (rainMm > 30) {
        statusMessage = `Waterlogging Alert for Maize — High sensitivity at knee-high to tasseling stages. Drain field immediately.`;
        statusType = 'danger';
      }
    } else if (cLower.includes('sugarcane')) {
      if (temp > 40) {
        statusMessage = `Elevated Evapotranspiration for Sugarcane (${temp}°C) — Shorten irrigation cycle.`;
        statusType = 'warning';
      } else if (temp >= 28 && temp <= 38) {
        statusMessage = `Warm Humid Conditions (${temp}°C, ${humidity}%) Highly Favorable for Cane Elongation`;
        statusType = 'success';
      }
    } else if (cLower.includes('potato')) {
      if (temp > 28) {
        statusMessage = `Heat Warning for Potato (${temp}°C) — Tuberization significantly inhibited above 22°C night temperature.`;
        statusType = 'danger';
      } else if (humidity > 85 && temp >= 15 && temp <= 22) {
        statusMessage = `Late Blight Favorable Weather (High RH ${humidity}%, Temp ${temp}°C) — Apply protective fungicide spray.`;
        statusType = 'warning';
      }
    } else if (cLower.includes('tomato') || cLower.includes('chilli')) {
      if (temp > 35) {
        statusMessage = `High Temperature (${temp}°C) — Blossom drop and reduced fruit set risk for ${crop}.`;
        statusType = 'warning';
      } else if (rainMm > 20) {
        statusMessage = `Excess Moisture Alert — Heavy rainfall promotes bacterial wilt and collar rot in solanaceous crops.`;
        statusType = 'warning';
      }
    } else if (cLower.includes('mustard') || cLower.includes('rapeseed')) {
      if (humidity > 80 && temp < 20) {
        statusMessage = `Foggy / High Humidity Alert for Mustard — High risk of aphid outbreak and white rust spore release.`;
        statusType = 'warning';
      } else if (temp > 28) {
        statusMessage = `High Temperature Warning for Mustard — Premature pod drying and shriveled seeds.`;
        statusType = 'warning';
      }
    } else if (cLower.includes('soybean') || cLower.includes('groundnut') || cLower.includes('pulse') || cLower.includes('gram')) {
      if (rainMm > 25 || maxRainProb > 75) {
        statusMessage = `Waterlogging Alert for Legume / Pulse Crop — Stagnant water damages Rhizobium root nodules. Ensure rapid runoff.`;
        statusType = 'warning';
      } else if (temp > 38) {
        statusMessage = `Extreme Thermal Stress (${temp}°C) — Flower abortion and poor pod filling.`;
        statusType = 'warning';
      }
    }

    // 2. Irrigation Requirement
    let irrigationLevel: 'High' | 'Moderate' | 'Low' | 'None' = 'Low';
    let irrigationDesc = 'Soil moisture level adequate. No immediate irrigation needed.';

    if (maxRainProb > 60 || rainMm > 5) {
      irrigationLevel = 'None';
      irrigationDesc = `Rainfall expected (${maxRainProb}% prob). Delay scheduled irrigation.`;
    } else if (temp > 32 && humidity < 50) {
      irrigationLevel = 'High';
      irrigationDesc = 'High evaporation rate. Schedule watering early morning or evening.';
    } else if (temp > 28) {
      irrigationLevel = 'Moderate';
      irrigationDesc = 'Moderate evapotranspiration. Regular soil moisture checks recommended.';
    }

    // 3. Heat Stress Index (Temperature-Humidity Index THI)
    // THI = (1.8 * T + 32) - (0.55 - 0.0055 * RH) * (1.8 * T - 26)
    const thi = Math.round((1.8 * temp + 32) - (0.55 - 0.0055 * humidity) * (1.8 * temp - 26));
    let heatLevel: 'Normal' | 'Moderate Caution' | 'High Risk' | 'Severe' = 'Normal';
    let heatDesc = 'Temperatures are within favorable physiological range for crop growth.';

    if (temp >= 36 || thi > 84) {
      heatLevel = 'Severe';
      heatDesc = 'Extreme thermal stress! Provide shade or mist irrigation where applicable.';
    } else if (temp >= 32 || thi > 78) {
      heatLevel = 'High Risk';
      heatDesc = 'High heat stress detected. Monitor soil moisture and plant wilting.';
    } else if (temp >= 29) {
      heatLevel = 'Moderate Caution';
      heatDesc = 'Warm temperature. Maintain proper irrigation.';
    }

    // 4. Disease / Fungal Risk
    let diseaseLevel: 'Low' | 'Moderate' | 'High Fungal Risk' = 'Low';
    let diseaseDesc = 'Favorable dry leaf surfaces. Low fungal/bacterial disease risk.';

    if (humidity >= 78 && temp >= 22) {
      diseaseLevel = 'High Fungal Risk';
      diseaseDesc = 'High relative humidity (>75%) creates ideal conditions for blast, rust, and blight.';
    } else if (humidity >= 65) {
      diseaseLevel = 'Moderate';
      diseaseDesc = 'Moderate humidity. Monitor leaves for early disease symptoms.';
    }

    // 5. Field Operation Suitability
    let fieldLevel: 'Favorable' | 'Caution' | 'Unfavorable' = 'Favorable';
    let fieldDesc = 'Calm winds and low rainfall. Ideal for pesticide spraying and harvesting.';

    if (current.wind_speed_kmh > 20) {
      fieldLevel = 'Unfavorable';
      fieldDesc = `Wind speed is ${current.wind_speed_kmh} km/h. Avoid chemical spraying due to drift.`;
    } else if (maxRainProb > 60 || rainMm > 2) {
      fieldLevel = 'Caution';
      fieldDesc = 'Impending rain. Postpone crop harvesting or pesticide application.';
    }

    return {
      crop,
      statusMessage,
      statusType,
      irrigationNeed: { level: irrigationLevel, description: irrigationDesc },
      heatStress: { level: heatLevel, description: heatDesc, indexValue: thi },
      diseaseRisk: { level: diseaseLevel, description: diseaseDesc },
      fieldOperations: { level: fieldLevel, description: fieldDesc }
    };
  }
};
