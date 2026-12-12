import React, { createContext, useContext, useEffect, useState } from 'react'
import type { Role } from '../components/RoleContext'
import { API_ORIGIN as API_URL, getAuthHeaders } from '../services/apiClient'

interface User {
  id: string
  email?: string
  name?: string
  role?: string
  isGuest?: boolean
  isVerified?: boolean
}

interface AuthContextType {
  user: User | null
  loading: boolean
  isGuest: boolean
  login: (email: string, password: string, role?: Role) => Promise<void>
  signup: (
    email: string,
    password: string,
    name: string,
    role?: Role,
    extraFields?: Record<string, string>
  ) => Promise<void>
  requestPasswordResetOtp: (email: string) => Promise<{ success: boolean; message: string }>
  resetPassword: (email: string, newPassword: string, otp?: string, currentPassword?: string) => Promise<{ success: boolean; message: string }>
  logout: () => Promise<void>
  continueAsGuest: () => void
  getAuthHeaders: () => Record<string, string>
}

const AuthContext = createContext<AuthContextType | undefined>(undefined)

/** Clear previous account's cached farm/session data so accounts never leak into each other */
function clearCachedSessionData() {
  const staticKeys = [
    'agrisense_active_farm',
    'agrisense_saved_farms',
    'agrisense_farm_activities',
    'agrisense_harvest_records',
    'agrisense_alerts',
    'agrisense_dismissed_alerts',
    'agrisense_smart_alerts_cache',
    'agrisense_dismissed_alerts_cache',
    'agrisense_alerts_sound_muted',
    'agrisense_inventory_v1',
    'agrisense_app_logs_v1',
    'agrisense_crop_price_alerts',
  ];
  try {
    staticKeys.forEach((k) => localStorage.removeItem(k));
    Object.keys(localStorage).forEach((k) => {
      if (
        k.startsWith('agrisense_soil_') ||
        k.startsWith('agrisense_history_') ||
        k.startsWith('agrisense_harvest_checklist_')
      ) {
        localStorage.removeItem(k);
      }
    });
  } catch (e) {}
}

export function AuthProvider({ children }: { children: any }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  // On mount: verify stored token with /me endpoint
  useEffect(() => {
    const verifyToken = async () => {
      const token = localStorage.getItem('agrisense_token');

      // Check for guest user
      const savedUser = localStorage.getItem('agrisense_user');
      if (savedUser) {
        try {
          const parsed = JSON.parse(savedUser);
          if (parsed.isGuest) {
            setUser(parsed);
            setLoading(false);
            return;
          }
        } catch (e) {}
      }

      if (!token) {
        setLoading(false);
        return;
      }

      try {
        const res = await fetch(`${API_URL}/api/auth/me`, {
          headers: { Authorization: `Bearer ${token}` }
        });

        if (res.ok) {
          const data = await res.json();
          setUser({
            id: data.user.id,
            email: data.user.email,
            name: data.user.name,
            role: data.user.role,
            isVerified: data.user.isVerified
          });
        } else {
          // Token expired or invalid — clear it
          localStorage.removeItem('agrisense_token');
          localStorage.removeItem('agrisense_user');
        }
      } catch (err) {
        // Server unreachable — fall back to cached user
        if (savedUser) {
          try { setUser(JSON.parse(savedUser)); } catch (e) {}
        }
      } finally {
        setLoading(false);
      }
    };

    verifyToken();
  }, []);

  // Persist user to localStorage whenever it changes
  useEffect(() => {
    if (user) {
      try { localStorage.setItem('agrisense_user', JSON.stringify(user)); } catch (e) {}
    } else {
      try { localStorage.removeItem('agrisense_user'); } catch (e) {}
    }
  }, [user]);

  const login = async (email: string, password: string, role?: Role) => {
    let res: Response;
    const cleanEmail = (email || '').trim().toLowerCase();
    try {
      res = await fetch(`${API_URL}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail, password, ...(role ? { role } : {}) })
      });
    } catch (networkErr) {
      throw new Error('Cannot reach server. Please check if the backend is running.');
    }

    const data = await res.json();

    if (!res.ok) {
      // Handle officer pending verification (403)
      if (res.status === 403 && data.code === 'OFFICER_PENDING') {
        throw new Error('Your officer account is pending admin approval. Please wait for verification.');
      }
      throw new Error(data.error || 'Login failed');
    }

    clearCachedSessionData();
    localStorage.setItem('agrisense_token', data.token);

    setUser({
      id: data.user.id,
      email: data.user.email,
      name: data.user.name,
      role: data.user.role,
      isVerified: data.user.isVerified
    });
  };

  const signup = async (
    email: string,
    password: string,
    name: string,
    role: Role = 'farmer',
    extraFields: Record<string, string> = {}
  ) => {
    let res: Response;
    const cleanEmail = (email || '').trim().toLowerCase();
    const cleanName = (name || '').trim();
    try {
      res = await fetch(`${API_URL}/api/auth/signup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: cleanName, email: cleanEmail, password, role, ...extraFields })
      });
    } catch (networkErr) {
      throw new Error('Cannot reach server. Please check if the backend is running.');
    }

    const data = await res.json();

    if (!res.ok) {
      throw new Error(data.error || 'Signup failed');
    }

    // Officer signups are pending — do NOT set user/token (they can't log in yet)
    if (role === 'officer') {
      return; // Signup component shows the pending message
    }

    clearCachedSessionData();
    localStorage.setItem('agrisense_token', data.token);

    setUser({
      id: data.user.id,
      email: data.user.email,
      name: data.user.name,
      role: data.user.role,
      isVerified: data.user.isVerified
    });
  };

  const requestPasswordResetOtp = async (email: string) => {
    const cleanEmail = (email || '').trim().toLowerCase();
    let res: Response;
    try {
      res = await fetch(`${API_URL}/api/auth/forgot-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail })
      });
    } catch (networkErr) {
      throw new Error('Cannot reach server. Please check if the backend is running.');
    }

    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Failed to send verification OTP');
    }
    return data;
  };

  const resetPassword = async (email: string, newPassword: string, otp?: string, currentPassword?: string) => {
    const cleanEmail = (email || '').trim().toLowerCase();
    let res: Response;
    try {
      res = await fetch(`${API_URL}/api/auth/reset-password`, {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({
          email: cleanEmail,
          newPassword,
          ...(otp ? { otp: otp.trim() } : {}),
          ...(currentPassword !== undefined ? { currentPassword } : {})
        })
      });
    } catch (networkErr) {
      throw new Error('Cannot reach server. Please check if the backend is running.');
    }

    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Failed to reset password');
    }
    return data;
  };

  const logout = async () => {
    try {
      localStorage.removeItem('agrisense_user');
      localStorage.removeItem('agrisense_token');
      localStorage.removeItem('agrisense_guest_user');
      clearCachedSessionData();
    } catch (e) {}
    setUser(null);
  };

  const continueAsGuest = () => {
    try {
      localStorage.removeItem('agrisense_token');
      localStorage.removeItem('agrisense_guest_user');
    } catch (e) {}
    clearCachedSessionData();
    const guestUser: User = {
      id: 'guest-' + Math.random().toString(36).slice(2),
      name: 'Guest User',
      isGuest: true
    };
    setUser(guestUser);
  };

  const isGuest = user?.isGuest || false;

  const value: AuthContextType = {
    user,
    loading,
    isGuest,
    login,
    signup,
    requestPasswordResetOtp,
    resetPassword,
    logout,
    continueAsGuest,
    getAuthHeaders
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext)
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider')
  }
  return context
}
