const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const { getJwtSecret } = require('../middleware/auth');
const { Query } = require('../models/Query');
const { Farm } = require('../models/Farm');
const plantDiseaseService = require('../services/plantDiseaseService');
const {
  generateChatResponse,
  getFallbackResponse,
  generateDiseaseRecommendation
} = require('../services/aiService');

const ROOM_ID_PATTERN = /^[A-Za-z0-9_:-]{1,128}$/;
const IMAGE_DATA_URL_PATTERN = /^data:image\/(png|jpe?g|webp|gif);base64,/i;
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_TEXT_LENGTH = 4000;

function sanitizeFarmContext(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const allowed = [
    'farm_id', 'farm_name', 'location', 'crop', 'season',
    'area_hectares', 'soil_type', 'irrigation_type', 'latitude', 'longitude'
  ];
  const clean = {};
  for (const key of allowed) {
    const val = raw[key];
    if (typeof val === 'string') clean[key] = val.trim().slice(0, 200);
    else if (typeof val === 'number' && Number.isFinite(val)) clean[key] = val;
  }
  return clean;
}

function initChatSockets(io) {
  // Optional JWT handshake verification: authenticated clients get verified socket.user;
  // unauthenticated guests remain allowed in isolated guest rooms.
  io.use((socket, next) => {
    const rawAuth = socket.handshake?.auth?.token || socket.handshake?.headers?.authorization;
    if (!rawAuth || typeof rawAuth !== 'string') {
      socket.user = null;
      return next();
    }
    const token = rawAuth.startsWith('Bearer ') ? rawAuth.slice(7).trim() : rawAuth.trim();
    if (!token) {
      socket.user = null;
      return next();
    }
    try {
      const decoded = jwt.verify(token, getJwtSecret());
      socket.user = decoded;
      return next();
    } catch (err) {
      return next(new Error('Invalid or expired Socket.IO authentication token'));
    }
  });

  io.on('connection', (socket) => {
    console.log('👋 User connected:', socket.id, socket.user ? `(user:${socket.user.sub})` : '(guest)');

    // Join room per user/session
    socket.on('join', (payload) => {
      const { roomId } = payload && typeof payload === 'object' ? payload : {};
      if (typeof roomId !== 'string' || !ROOM_ID_PATTERN.test(roomId.trim())) {
        socket.emit('error', { message: 'Invalid roomId format' });
        return;
      }
      const cleanRoom = roomId.trim();

      // Prevent joining user-prefixed rooms belonging to other users unless officer
      const userPrefixMatch = cleanRoom.match(/^user[_:-](.+)$/i);
      if (userPrefixMatch && socket.user?.role !== 'officer') {
        const targetUserId = userPrefixMatch[1];
        if (!socket.user || String(socket.user.sub) !== targetUserId) {
          socket.emit('error', { message: 'Access denied to this room' });
          return;
        }
      }

      if (socket.rooms.size >= 10 && !socket.rooms.has(cleanRoom)) {
        socket.emit('error', { message: 'Maximum joined room limit reached' });
        return;
      }

      socket.join(cleanRoom);
      console.log(`🏠 User ${socket.id} joined room ${cleanRoom}`);
      socket.emit('joined_room', { roomId: cleanRoom });
    });

    // Handle user messages (matches frontend expectation)
    socket.on('user_message', async (payload) => {
      const { roomId, text, farmContext } = payload && typeof payload === 'object' ? payload : {};
      if (typeof roomId !== 'string' || !ROOM_ID_PATTERN.test(roomId.trim())) {
        socket.emit('error', { message: 'Invalid roomId' });
        return;
      }
      const cleanRoom = roomId.trim();
      if (!socket.rooms.has(cleanRoom)) {
        socket.emit('error', { message: 'Socket must join room before sending messages' });
        return;
      }
      if (typeof text !== 'string' || !text.trim() || text.trim().length > MAX_TEXT_LENGTH) {
        socket.emit('error', { message: 'Invalid message text (must be 1-4000 characters)' });
        return;
      }
      const cleanText = text.trim();
      const authUserId = socket.user?.sub ? String(socket.user.sub) : null;

      try {
        console.log(`💬 Received message in room ${cleanRoom}: ${cleanText.substring(0, 50)}...`);

        // Show typing indicator to all users in room
        io.to(cleanRoom).emit('assistant_typing', { roomId: cleanRoom });

        let enrichedContext = sanitizeFarmContext(farmContext);

        // Enrich ONLY from the verified authenticated user's own farms (never leak another user's farm to guests)
        try {
          if (authUserId && mongoose.connection.readyState === 1 && (!enrichedContext.crop || enrichedContext.crop === 'Not specified')) {
            const userFarm = await Farm.findOne({ farmer_id: authUserId }).sort({ created_at: -1 }).lean();
            if (userFarm) {
              enrichedContext = {
                farm_name: userFarm.farm_name,
                location: userFarm.location_name,
                crop: userFarm.crop,
                season: userFarm.season,
                area_hectares: userFarm.area_hectares,
                soil_type: userFarm.soil_type,
                irrigation_type: userFarm.irrigation_type,
                latitude: userFarm.latitude,
                longitude: userFarm.longitude,
                ...enrichedContext,
                crop: enrichedContext.crop && enrichedContext.crop !== 'Not specified' ? enrichedContext.crop : userFarm.crop,
                farm_name: enrichedContext.farm_name && enrichedContext.farm_name !== 'My Farm' ? enrichedContext.farm_name : userFarm.farm_name
              };
            }
          }
        } catch (dbErr) {
          console.warn('DB farm context enrichment fallback:', dbErr.message);
        }

        // Generate AI response using dedicated chat function with 35s timeout safeguard
        const aiPromise = generateChatResponse(cleanText, enrichedContext);
        const timeoutPromise = new Promise((_, reject) =>
          setTimeout(() => reject(new Error('AI response timed out')), 35000)
        );

        let aiResponse = '';
        try {
          aiResponse = await Promise.race([aiPromise, timeoutPromise]);
        } catch (aiError) {
          console.warn('⚠️ AI live response failed or timed out, generating agronomic fallback:', aiError.message);
          aiResponse = await getFallbackResponse(cleanText);
        }

        // Send AI response to all users in room
        io.to(cleanRoom).emit('assistant_message', {
          text: aiResponse || '🌾 Krishi Mitra Advisory: For precision agronomic care, please monitor soil moisture and inspect crop canopy regularly. Consult your local KVK for immediate agrochemical dosing.'
        });

        console.log(`✅ Sent AI response to room ${cleanRoom}`);

        // Asynchronously persist query to DB if connected
        try {
          if (mongoose.connection.readyState === 1) {
            Query.create({
              userId: authUserId && mongoose.Types.ObjectId.isValid(authUserId) ? authUserId : null,
              text: cleanText,
              response: aiResponse,
              status: 'answered',
              metadata: {
                farmer_id: authUserId || 'guest',
                crop: enrichedContext?.crop,
                farm_name: enrichedContext?.farm_name,
                location: enrichedContext?.location,
                soil_type: enrichedContext?.soil_type
              }
            }).catch(e => console.warn('Async query save warning:', e.message));
          }
        } catch (saveErr) {}
      } catch (error) {
        console.error('❌ Chat error:', error);
        io.to(cleanRoom).emit('assistant_message', {
          text: '🌾 Krishi Mitra Advisory: For precision agronomic care, please monitor soil moisture and inspect crop canopy regularly. Consult your local KVK for immediate agrochemical dosing.'
        });
        socket.emit('error', { message: 'Failed to process message' });
      }
    });

    // Handle plant disease identification from image uploads
    socket.on('plant_image_upload', async (payload) => {
      const { roomId, imageData, fileName } = payload && typeof payload === 'object' ? payload : {};
      if (typeof roomId !== 'string' || !ROOM_ID_PATTERN.test(roomId.trim())) {
        socket.emit('error', { message: 'Invalid roomId' });
        return;
      }
      const cleanRoom = roomId.trim();
      if (!socket.rooms.has(cleanRoom)) {
        socket.emit('error', { message: 'Socket must join room before uploading images' });
        return;
      }
      if (typeof imageData !== 'string' || !imageData.trim() || imageData.length > 14 * 1024 * 1024) {
        socket.emit('error', { message: 'Missing or oversized image data' });
        return;
      }
      if (imageData.startsWith('data:') && !IMAGE_DATA_URL_PATTERN.test(imageData)) {
        socket.emit('error', { message: 'Unsupported image MIME type. Please upload PNG, JPEG, WEBP, or GIF.' });
        return;
      }

      try {
        const safeFileName = typeof fileName === 'string' ? fileName.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 100) : 'unnamed';
        console.log(`📸 Received plant image upload in room ${cleanRoom}: ${safeFileName}`);

        // Convert base64 image data to buffer and validate size
        const base64Data = imageData.replace(IMAGE_DATA_URL_PATTERN, '');
        const imageBuffer = Buffer.from(base64Data, 'base64');
        if (!imageBuffer || imageBuffer.length === 0 || imageBuffer.length > MAX_IMAGE_BYTES) {
          socket.emit('error', { message: 'Image must be non-empty and under 10MB.' });
          return;
        }

        // Show processing indicator
        io.to(cleanRoom).emit('assistant_typing', { roomId: cleanRoom });

        const processingMessage = '📸 **Image Received!**\n\n🔍 Running advanced plant disease analysis...\n🤖 This may take a few moments for accurate results.';

        io.to(cleanRoom).emit('assistant_message', {
          text: processingMessage
        });

        // Identify plant disease with timeout safeguard
        const diseaseResult = await Promise.race([
          plantDiseaseService.identifyDisease(imageBuffer),
          new Promise((_, reject) => setTimeout(() => reject(new Error('Disease identification timed out')), 30000))
        ]);

        // Format and send disease identification results
        const diseaseReport = await plantDiseaseService.formatDiseaseReport(diseaseResult);
        io.to(cleanRoom).emit('assistant_message', {
          text: diseaseReport
        });

        // If disease was successfully identified, generate AI treatment recommendations
        if (diseaseResult && diseaseResult.success) {
          io.to(cleanRoom).emit('assistant_typing', { roomId: cleanRoom });

          try {
            const treatmentRecommendation = await Promise.race([
              generateDiseaseRecommendation(diseaseResult),
              new Promise((_, reject) => setTimeout(() => reject(new Error('Treatment recommendation timed out')), 20000))
            ]);
            const treatmentTitle = '🩺 **AI Treatment Recommendations**';

            io.to(cleanRoom).emit('assistant_message', {
              text: `${treatmentTitle}\n\n${treatmentRecommendation}`
            });

            console.log(`✅ Sent complete disease analysis and treatment for room ${cleanRoom}`);
          } catch (treatmentError) {
            console.error('❌ Error generating treatment recommendation:', treatmentError.message);
            const treatmentErrorMessage = '⚠️ Disease identified but unable to generate treatment recommendations right now. Please consult with a local agricultural expert for treatment advice.';
            io.to(cleanRoom).emit('assistant_message', {
              text: treatmentErrorMessage
            });
          }
        }
      } catch (error) {
        console.error('❌ Plant disease identification error:', error);
        const errorMessage = '❌ Sorry, I encountered an error analyzing your plant image. Please try again with a clearer photo or consult with a local agricultural expert.';
        io.to(cleanRoom).emit('assistant_message', {
          text: errorMessage
        });
        socket.emit('error', { message: 'Failed to process plant image' });
      }
    });

    socket.on('disconnect', () => {
      console.log('👋 User disconnected:', socket.id);
    });
  });
}

module.exports = { initChatSockets };


