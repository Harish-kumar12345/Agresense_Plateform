const express = require('express');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const nodemailer = require('nodemailer');
const { User } = require('../models/User');
const { requireAuth, optionalAuth, getJwtSecret } = require('../middleware/auth');

const router = express.Router();

// GET /api/auth/me — return current user from token
router.get('/me', requireAuth, async (req, res) => {
  try {
    const user = await User.findById(req.user.sub).select('-passwordHash');
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }
    res.json({
      user: {
        id:         user._id,
        name:       user.name,
        email:      user.email,
        role:       user.role,
        isVerified: user.isVerified
      }
    });
  } catch (err) {
    console.error('❌ /me error:', err);
    res.status(500).json({ error: 'Failed to fetch user profile' });
  }
});


// POST /api/auth/signup
router.post('/signup', async (req, res) => {
  try {
    const {
      name, email, password,
      // role — 'farmer' (default) or 'officer'
      role = 'farmer',
      // Farmer-specific
      phone, district,
      // Officer-specific
      officerId, department,
    } = req.body || {};

    if (
      typeof name !== 'string' || !name.trim() ||
      typeof email !== 'string' || !email.trim() ||
      typeof password !== 'string' || !password
    ) {
      return res.status(400).json({ error: 'Name, email, and password must be valid non-empty strings' });
    }

    if (typeof role !== 'string' || !['farmer', 'officer'].includes(role)) {
      return res.status(400).json({ error: 'Invalid role. Must be farmer or officer.' });
    }

    if (password.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters' });
    }

    const cleanEmail = email.trim().toLowerCase();
    const cleanName = name.trim();
    const safePhone = typeof phone === 'string' ? phone.trim() : '';
    const safeDistrict = typeof district === 'string' ? district.trim() : '';
    const safeOfficerId = typeof officerId === 'string' ? officerId.trim() : '';
    const safeDepartment = typeof department === 'string' ? department.trim() : '';

    // Check if user already exists (case-insensitive)
    const escapedEmail = cleanEmail.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const existing = await User.findOne({ 
      email: { $regex: new RegExp(`^${escapedEmail}$`, 'i') } 
    });
    if (existing) {
      return res.status(409).json({ error: 'An account with this email already exists' });
    }

    // Hash password
    const passwordHash = await bcrypt.hash(password, 10);

    // Officers start unverified; farmers are verified immediately
    const isVerified = role !== 'officer';

    const user = await User.create({
      name: cleanName,
      email: cleanEmail,
      passwordHash,
      role,
      isVerified,
      // Farmer fields
      phone:    safePhone,
      district: safeDistrict,
      // Officer fields
      officerId:  safeOfficerId,
      department: safeDepartment,
    });

    // For officers: return success but NO JWT (they can't log in until verified)
    if (!isVerified) {
      console.log('✅ Officer registration submitted (pending approval):', cleanEmail);
      return res.status(201).json({
        message: 'Officer account created. Pending admin verification.',
        pending: true
      });
    }

    // Farmer: generate JWT and return immediately
    const token = jwt.sign(
      { sub: user._id, role: user.role, isVerified: user.isVerified },
      getJwtSecret(),
      { expiresIn: '7d' }
    );

    console.log('✅ New farmer registered:', cleanEmail);
    res.status(201).json({
      token,
      user: {
        id:         user._id,
        name:       user.name,
        email:      user.email,
        role:       user.role,
        isVerified: user.isVerified
      }
    });
  } catch (err) {
    console.error('❌ Signup error:', err);
    res.status(500).json({ error: 'Signup failed. Please try again.' });
  }
});

// POST /api/auth/login
router.post('/login', async (req, res) => {
  try {
    const { email, password, role } = req.body || {};

    if (typeof email !== 'string' || !email.trim() || typeof password !== 'string' || !password) {
      return res.status(400).json({ error: 'Valid email and password are required' });
    }
    if (role !== undefined && (typeof role !== 'string' || !['farmer', 'officer'].includes(role))) {
      return res.status(400).json({ error: 'Invalid role filter' });
    }

    const cleanEmail = email.trim().toLowerCase();
    const cleanPassword = password;

    console.log(`🔑 Login attempt for: "${cleanEmail}" (role requested: ${role || 'any'})`);

    // Case-insensitive user lookup
    const escapedEmail = cleanEmail.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const user = await User.findOne({ 
      email: { $regex: new RegExp(`^${escapedEmail}$`, 'i') } 
    });

    if (!user) {
      console.warn(`⚠️ Login failed: User "${cleanEmail}" not found in database.`);
      return res.status(401).json({ 
        error: `No account found with email "${cleanEmail}". Please check your email address or click Sign Up to create an account.` 
      });
    }

    // Optional role mismatch guard
    if (role && user.role !== role) {
      return res.status(403).json({
        error: `This account is registered as a ${user.role}, not ${role}. Please select the ${user.role} portal to log in.`,
        code: 'ROLE_MISMATCH'
      });
    }

    // Check password (also test trimmed in case accidental trailing space was submitted)
    let valid = await bcrypt.compare(cleanPassword, user.passwordHash);
    if (!valid && cleanPassword.trim() !== cleanPassword) {
      valid = await bcrypt.compare(cleanPassword.trim(), user.passwordHash);
    }

    if (!valid) {
      console.warn(`⚠️ Login failed: Incorrect password for user "${cleanEmail}".`);
      return res.status(401).json({ 
        error: 'Incorrect password. Please verify your password or use "Reset Password".' 
      });
    }

    // Block officer login if not yet verified by admin
    if (user.role === 'officer' && !user.isVerified) {
      return res.status(403).json({
        error: 'Your officer account is pending admin approval.',
        code: 'OFFICER_PENDING'
      });
    }

    const token = jwt.sign(
      { sub: user._id, role: user.role, isVerified: user.isVerified },
      getJwtSecret(),
      { expiresIn: '7d' }
    );

    console.log('✅ User logged in successfully:', user.email, '| role:', user.role);
    res.json({
      token,
      user: {
        id:         user._id,
        name:       user.name,
        email:      user.email,
        role:       user.role,
        isVerified: user.isVerified
      }
    });
  } catch (err) {
    console.error('❌ Login error:', err);
    res.status(500).json({ error: 'Login failed. Please try again.' });
  }
});

// Helper: build SMTP transporter from environment variables
function createMailTransporter() {
  const host = process.env.SMTP_HOST;
  const port = Number(process.env.SMTP_PORT || 587);
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;
  if (!host || !user || !pass) {
    return null;
  }
  return nodemailer.createTransport({
    host,
    port,
    secure: port === 465 || process.env.SMTP_SECURE === 'true',
    auth: { user, pass }
  });
}

// POST /api/auth/forgot-password — send 6-digit OTP to registered email
router.post('/forgot-password', async (req, res) => {
  try {
    const { email } = req.body || {};
    if (typeof email !== 'string' || !email.trim()) {
      return res.status(400).json({ error: 'Valid email is required' });
    }

    const transporter = createMailTransporter();
    if (!transporter) {
      return res.status(503).json({
        error: 'Email OTP service is not configured. Set SMTP_HOST, SMTP_USER, and SMTP_PASS in backend/.env.'
      });
    }

    const cleanEmail = email.trim().toLowerCase();
    const escapedEmail = cleanEmail.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const user = await User.findOne({
      email: { $regex: new RegExp(`^${escapedEmail}$`, 'i') }
    });

    // Always return generic success message to prevent email enumeration
    if (!user) {
      return res.json({
        success: true,
        message: 'If an account exists for this email, a 6-digit verification OTP has been sent.'
      });
    }

    const otp = String(crypto.randomInt(100000, 1000000));
    user.resetOtpHash = await bcrypt.hash(otp, 10);
    user.resetOtpExpires = new Date(Date.now() + 15 * 60 * 1000);
    await user.save();

    const fromAddr = process.env.SMTP_FROM || process.env.SMTP_USER;
    await transporter.sendMail({
      from: fromAddr,
      to: user.email,
      subject: 'AgriSense Password Reset Verification Code',
      text: `Your AgriSense password reset code is: ${otp}\n\nThis code expires in 15 minutes. If you did not request this, ignore this email.`,
      html: `<p>Your AgriSense password reset verification code is:</p><h2 style="letter-spacing:4px;">${otp}</h2><p>This code expires in <strong>15 minutes</strong>. If you did not request a reset, you can safely ignore this email.</p>`
    });

    console.log('📧 Password reset OTP sent to:', user.email);
    res.json({
      success: true,
      message: 'If an account exists for this email, a 6-digit verification OTP has been sent.'
    });
  } catch (err) {
    console.error('❌ Forgot password error:', err);
    res.status(500).json({ error: 'Failed to send password reset OTP. Please try again.' });
  }
});

// POST /api/auth/reset-password — allows authenticated user OR valid email OTP verification
router.post('/reset-password', optionalAuth, async (req, res) => {
  try {
    const { email, otp, currentPassword, newPassword } = req.body || {};

    if (typeof newPassword !== 'string' || newPassword.trim().length < 6) {
      return res.status(400).json({ error: 'New password must be a string of at least 6 non-space characters' });
    }
    if (email !== undefined && typeof email !== 'string') {
      return res.status(400).json({ error: 'Invalid email format' });
    }
    if (otp !== undefined && typeof otp !== 'string') {
      return res.status(400).json({ error: 'Invalid OTP format' });
    }
    if (currentPassword !== undefined && typeof currentPassword !== 'string') {
      return res.status(400).json({ error: 'Invalid current password format' });
    }

    let user = null;

    if (req.user?.sub) {
      // Authenticated password change
      user = await User.findById(req.user.sub);
      if (!user) {
        return res.status(404).json({ error: 'Authenticated user account not found.' });
      }
      if (email && email.trim().toLowerCase() !== user.email.toLowerCase()) {
        return res.status(403).json({ error: 'Forbidden: you can only reset your own password.' });
      }
      if (currentPassword !== undefined) {
        const validCurrent = await bcrypt.compare(currentPassword, user.passwordHash);
        if (!validCurrent) {
          return res.status(401).json({ error: 'Current password is incorrect.' });
        }
      }
    } else {
      // Unauthenticated forgot-password reset: requires email + valid, unexpired OTP
      if (!email || !email.trim() || !otp || !otp.trim()) {
        return res.status(401).json({ error: 'Email and verification OTP are required to reset password.' });
      }
      const cleanEmail = email.trim().toLowerCase();
      const escapedEmail = cleanEmail.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      user = await User.findOne({
        email: { $regex: new RegExp(`^${escapedEmail}$`, 'i') }
      });

      if (!user || !user.resetOtpHash || !user.resetOtpExpires) {
        return res.status(400).json({ error: 'Invalid or expired verification OTP.' });
      }
      if (new Date(user.resetOtpExpires).getTime() < Date.now()) {
        user.resetOtpHash = '';
        user.resetOtpExpires = null;
        await user.save();
        return res.status(400).json({ error: 'Verification OTP has expired. Please request a new code.' });
      }

      const validOtp = await bcrypt.compare(otp.trim(), user.resetOtpHash);
      if (!validOtp) {
        return res.status(400).json({ error: 'Invalid verification OTP.' });
      }
    }

    user.passwordHash = await bcrypt.hash(newPassword.trim(), 10);
    user.resetOtpHash = '';
    user.resetOtpExpires = null;
    await user.save();

    console.log('✅ Password successfully updated for:', user.email);
    res.json({
      success: true,
      message: `Password has been updated successfully for ${user.email}.`
    });
  } catch (err) {
    console.error('❌ Reset password error:', err);
    res.status(500).json({ error: 'Failed to reset password. Please try again.' });
  }
});

module.exports = router;
