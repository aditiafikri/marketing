import React, { createContext, useContext, useEffect, useState } from 'react';
import { api, getToken, setToken } from '../lib/api';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const token = getToken();
    if (!token) {
      setLoading(false);
      return;
    }
    api
      .get('/api/auth/me')
      .then((res) => setUser(res.user))
      .catch(() => {
        setToken(null);
        setUser(null);
      })
      .finally(() => setLoading(false));
  }, []);

  async function login(username, password) {
    const res = await api.post('/api/auth/login', { username, password }, { skipAuth: true });
    setToken(res.token);
    setUser(res.user);
    return res.user;
  }

  function logout() {
    setToken(null);
    setUser(null);
  }

  function hasPerm(permKey) {
    if (!user) return false;
    if (user.role_name === 'admin') return true;
    return Boolean(user.permissions?.[permKey]);
  }

  const isReadOnly = Boolean(user && (user.role_name === 'petugas' || user.permissions?.read_only === true));
  const canEdit = Boolean(user && !isReadOnly);

  return (
    <AuthContext.Provider value={{ user, loading, login, logout, hasPerm, canEdit, isReadOnly }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
