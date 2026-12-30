/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  clearCachedToken,
  googleSignIn,
  initAuth,
  logout,
} from './lib/firebaseAuth';
import { SignedOutLanding } from './components/SignedOutLanding';
import { AgentWorkspace } from './components/AgentWorkspace';

export default function App() {
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [needsAuth, setNeedsAuth] = useState(true);
  const [simulationMode, setSimulationMode] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  useEffect(() => {
    const unsubscribe = initAuth(
      (signedInUser, accessToken) => {
        setUser(signedInUser);
        setToken(accessToken);
        setNeedsAuth(false);
        setSimulationMode(false);
        setIsCheckingAuth(false);
      },
      () => {
        setUser(null);
        setToken(null);
        setNeedsAuth(true);
        setIsCheckingAuth(false);
      }
    );
    return unsubscribe;
  }, []);

  const handleLogin = async () => {
    setIsLoggingIn(true);
    setAuthNotice(null);
    try {
      const result = await googleSignIn();
      if (result) {
        setToken(result.accessToken);
        setUser(result.user);
        setSimulationMode(false);
        setNeedsAuth(false);
      }
    } catch (err) {
      console.error('Login failed:', err);
      setAuthNotice(
        'Sign-in was cancelled or blocked. Please allow pop-ups and try again.'
      );
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleEnterSimulation = () => {
    setSimulationMode(true);
    setNeedsAuth(false);
    setAuthNotice(null);
  };

  const handleAuthExpired = useCallback((notice: string) => {
    clearCachedToken();
    setToken(null);
    setSimulationMode(false);
    setNeedsAuth(true);
    setAuthNotice(notice);
  }, []);

  const handleSignOut = async () => {
    if (simulationMode) {
      setSimulationMode(false);
      setNeedsAuth(true);
      return;
    }
    await logout();
    setUser(null);
    setToken(null);
    setNeedsAuth(true);
    setAuthNotice(null);
  };

  if (isCheckingAuth) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="flex flex-col items-center gap-3">
          <div className="w-7 h-7 rounded-full border-2 border-slate-300 border-t-blue-600 animate-spin" />
          <p className="text-sm font-medium text-slate-600">
            Checking Gmail session…
          </p>
        </div>
      </div>
    );
  }

  if (simulationMode) {
    return (
      <AgentWorkspace
        user={null}
        accessToken={null}
        simulationMode={true}
        onAuthExpired={handleAuthExpired}
        onSignOut={handleSignOut}
      />
    );
  }

  if (needsAuth || !token || !user) {
    return (
      <SignedOutLanding
        onSignIn={handleLogin}
        onEnterSimulation={handleEnterSimulation}
        isSigningIn={isLoggingIn}
        notice={authNotice}
      />
    );
  }

  return (
    <AgentWorkspace
      user={user}
      accessToken={token}
      simulationMode={false}
      onAuthExpired={handleAuthExpired}
      onSignOut={handleSignOut}
    />
  );
}
