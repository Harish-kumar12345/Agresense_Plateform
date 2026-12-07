const mongoose = require('mongoose');

const userSchema = new mongoose.Schema(
  {
    name:         { type: String, required: true, trim: true },
    email:        { type: String, required: true, unique: true, trim: true, lowercase: true },
    passwordHash: { type: String, required: true },
    role:         { type: String, enum: ['farmer', 'officer'], default: 'farmer' },

    /**
     * isVerified:
     *   - true  (default) for farmers — they can log in immediately after signup
     *   - false for officers — an admin must approve them before first login
     */
    isVerified: { type: Boolean, default: true },

    // Farmer-specific optional fields
    phone:    { type: String, default: '' },
    district: { type: String, default: '' },

    // Officer-specific optional fields
    officerId:  { type: String, default: '' },
    department: { type: String, default: '' },

    // Password reset OTP fields
    resetOtpHash:    { type: String, default: '' },
    resetOtpExpires: { type: Date, default: null },
  },
  { timestamps: true }
);

const User = mongoose.model('User', userSchema);
module.exports = { User };
