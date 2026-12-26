import React, { createContext, useContext, useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { apiFetch } from '../lib/api';
import { clearPageCache } from '../lib/pageCache';

export interface AuthUser {
  id: string;
  role: 'admin' | 'member';
  fullName: string;
  email: string;
  phone: string;
  avatarUrl: string | null;
  status: 'active' | 'pending' | 'suspended' | 'canceled';
}

interface AuthContextValue {
  user: AuthUser | null;
  adminUser: AuthUser | null;
  memberUser: AuthUser | null;
  loading: boolean;
  refreshUser: () => Promise<void>;
  login: (email: string, password: string, portal?: 'admin' | 'member') => Promise<AuthUser>;
  logout: (portal?: 'admin' | 'member') => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const location = useLocation();
  const [adminUser, setAdminUser] = useState<AuthUser | null>(null);
  const [memberUser, setMemberUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);

  const isAdminSurface = location.pathname.startsWith('/studio-elo-7k9m');
  const user = isAdminSurface ? adminUser : memberUser;

  async function refreshUser() {
    try {
      const data = await apiFetch<{
        user: AuthUser | null;
        adminUser?: AuthUser | null;
        memberUser?: AuthUser | null;
      }>('/api/auth/me');
      setAdminUser(data.adminUser ?? (data.user?.role === 'admin' ? data.user : null));
      setMemberUser(data.memberUser ?? (data.user?.role === 'member' ? data.user : null));
    } catch {
      setAdminUser(null);
      setMemberUser(null);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void refreshUser();
  }, []);

  async function login(email: string, password: string, portal?: 'admin' | 'member') {
    const data = await apiFetch<{ user: AuthUser }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password, portal }),
    });
    clearPageCache();
    if (data.user.role === 'admin') {
      setAdminUser(data.user);
    } else {
      setMemberUser(data.user);
    }
    try {
      sessionStorage.setItem(`elo_fresh_login_${data.user.role}`, '1');
      localStorage.removeItem(`elo_push_dismissed_${data.user.role}_${data.user.id}`);
    } catch {
      // ignore storage errors
    }
    return data.user;
  }

  async function logout(portal?: 'admin' | 'member') {
    const scope = portal ?? (isAdminSurface ? 'admin' : 'member');
    try {
      await apiFetch(`/api/auth/logout?scope=${scope}`, {
        method: 'POST',
        body: JSON.stringify({ portal: scope }),
      });
    } finally {
      clearPageCache();
      if (scope === 'admin') {
        setAdminUser(null);
      } else {
        setMemberUser(null);
      }
    }
  }

  return (
    <AuthContext.Provider value={{ user, adminUser, memberUser, loading, refreshUser, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
