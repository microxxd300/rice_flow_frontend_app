import { create } from 'zustand';
import { storage } from '@/services/storage';
import { STORAGE_KEYS } from '@/constants/api';
import { authLogin, authRegister, authProfile, apiFarms, type UserProfile } from '@/services/apiService';
import { apiClient, onAccountGate } from '@/services/api';
import { tokenStorage } from '@/services/tokenStorage';
import { useAppStore } from '@/store/appStore';
import { useLanguageStore } from '@/store/languageStore';
import { cancelGuideReminders } from '@/services/guideReminderScheduler';
import { clearCycleLogsCache } from '@/utils/progressLogs';

/**
 * Restore the user's last-selected farm after the farms list loads.
 * Reads the persisted id; if it's missing or no longer exists, defaults to the
 * first farm. Keeps the "current farm" stable across app restarts.
 */
async function restoreSelectedFarm(farms: any[]): Promise<void> {
  let savedId: number | null = null;
  try { savedId = await storage.getItem<number>(STORAGE_KEYS.SELECTED_FARM); } catch {}
  const valid = savedId != null && farms.some(f => f.id === savedId);
  useAppStore.getState().hydrateSelectedFarm(valid ? savedId : (farms[0]?.id ?? null));
}

interface User {
  id: string;
  email: string;
  name: string;
}

/**
 * Something the account must do before the rest of RiceFlow opens (the server refuses
 * everything else with 403 until then): a new sign-up confirms its email, and an account the
 * admin made replaces the temporary password from its email.
 */
export type AccountGate = 'verify_email' | 'change_password' | null;

export const gateOf = (profile: Partial<UserProfile> | null | undefined): AccountGate => {
  if (profile?.must_change_password) return 'change_password';
  if (profile?.email_verified === false) return 'verify_email';
  return null;
};

interface AuthState {
  isAuthenticated: boolean;
  user: User | null;
  isLoading: boolean;
  accountGate: AccountGate;

  setUser: (user: User | null) => void;
  setIsAuthenticated: (value: boolean) => void;
  setIsLoading: (value: boolean) => void;

  login: (email: string, password: string) => Promise<void>;
  register: (data: {
    email: string;
    password: string;
    password2: string;
    first_name: string;
    last_name: string;
  }) => Promise<void>;
  logout: () => Promise<void>;
  initializeAuth: () => Promise<void>;
  /** The gate's screen finished: keep the new tokens (a password change sends them) and load the app. */
  passGate: (profile: UserProfile, tokens?: { access_token: string; refresh_token: string }) => Promise<void>;
}

/** After sign-in (and after the gate): this account's language, farms and setup state. */
async function loadSignedInData(): Promise<void> {
  // Load THIS account's language (falls back to English for a new user).
  // Must run after the USER key is written — that's how the store scopes it.
  await useLanguageStore.getState().loadLanguage().catch(() => {});

  // Pre-load farms into global store
  let farmCount = 0;
  try {
    const farmsRes = await apiFarms.list();
    useAppStore.getState().setFarms(farmsRes.data);
    await restoreSelectedFarm(farmsRes.data);
    farmCount = farmsRes.data.length;
  } catch {}
  await establishSetupFlag(farmCount);
  useAppStore.getState().setFarmsLoaded(true);
}

/**
 * Decide whether the user still needs to finish the setup flow, and load it into
 * the app store. The flag is persisted, so an unfinished setup resumes after the
 * app is quit and reopened. First time (no stored value): a user who already has
 * farms is treated as set up; a brand-new user with no farms still needs setup.
 */
async function establishSetupFlag(farmCount: number): Promise<void> {
  // This runs on a background chain (farms load → flag). If the user finished
  // setup while that chain was in flight, the value we're about to read from
  // storage is already stale — applying it would tear the user back out of the
  // app and into the step they just completed. Memory wins: never downgrade.
  if (useAppStore.getState().setupComplete) {
    await storage.setItem(STORAGE_KEYS.SETUP_COMPLETE, true).catch(() => {});
  } else {
    let complete = await storage.getItem<boolean>(STORAGE_KEYS.SETUP_COMPLETE);
    if (complete === null) {
      complete = farmCount > 0;
      await storage.setItem(STORAGE_KEYS.SETUP_COMPLETE, complete);
    }
    // Re-check: the user may have completed setup during the awaits above.
    if (!useAppStore.getState().setupComplete) {
      useAppStore.getState().setSetupComplete(complete);

      // Setup unfinished → restore the exact step + data so the user resumes there
      if (!complete) {
        const progress = await storage.getItem<{ step: string; data: any }>(STORAGE_KEYS.SETUP_PROGRESS);
        // Final guard: only resume if setup is still unfinished right now.
        if (progress?.step && !useAppStore.getState().setupComplete) {
          useAppStore.setState({ setupStep: progress.step, setupData: progress.data ?? {} });
        }
      }
    }
  }

  // Restore the in-app notifications so they survive an app restart
  const stored = await storage.getItem<any[]>(STORAGE_KEYS.NOTIFICATIONS);
  if (Array.isArray(stored)) {
    useAppStore.getState().hydrateNotifications(stored);
  }

  // Restore the farmer's saved progress logs
  const storedLogs = await storage.getItem<any[]>(STORAGE_KEYS.PROGRESS_LOGS);
  if (Array.isArray(storedLogs)) {
    useAppStore.getState().hydrateProgressLogs(storedLogs);
  }

  // Restore the last recommendation + Gemini-generated guide so the Planting tab
  // shows real content (not mock) after restart, and auto-refresh has a recId.
  // Only for the selected farm: a cache left by another farm or account would point
  // the guide at a recommendation this farmer can't open (404).
  const farmId      = useAppStore.getState().selectedFarmId;
  const storedRec   = await storage.getItem<any>(STORAGE_KEYS.LATEST_REC);
  const storedGuide = await storage.getItem<any>(STORAGE_KEYS.LATEST_GUIDE);
  if (storedRec?.farm === farmId) useAppStore.setState({ latestRecommendation: storedRec });
  else if (storedRec) await storage.removeItem(STORAGE_KEYS.LATEST_REC);
  if (storedGuide?.farm === farmId) useAppStore.setState({ latestGuide: storedGuide });
  else if (storedGuide) await storage.removeItem(STORAGE_KEYS.LATEST_GUIDE);

  // Restore the farmer's "I did this step" checks so the Gabay card reflects reality
  const storedSteps = await storage.getItem<string[]>(STORAGE_KEYS.COMPLETED_GUIDE_STEPS);
  if (Array.isArray(storedSteps)) {
    useAppStore.getState().hydrateGuideSteps(storedSteps);
  }

  // Restore notification preferences (gate the bell + haptic)
  const notifOn   = await storage.getItem<boolean>(STORAGE_KEYS.NOTIF_ENABLED);
  const weatherOn = await storage.getItem<boolean>(STORAGE_KEYS.WEATHER_ALERTS);
  useAppStore.getState().hydrateNotifSettings(
    notifOn   == null ? true : !!notifOn,
    weatherOn == null ? true : !!weatherOn,
  );
}

/**
 * Remove everything cached for the signed-in farmer (farms, guide, recommendation, logs,
 * notifications, setup progress). Used on logout, and on login when a different account
 * signs in on this phone: an expired session only drops the tokens, so without this the
 * next farmer would see the previous farmer's cached data.
 */
async function clearUserData(): Promise<void> {
  clearCycleLogsCache();
  await storage.removeItem(STORAGE_KEYS.USER);
  await storage.removeItem(STORAGE_KEYS.SETUP_COMPLETE);
  await storage.removeItem(STORAGE_KEYS.SETUP_PROGRESS);
  await storage.removeItem(STORAGE_KEYS.NOTIFICATIONS);
  await storage.removeItem(STORAGE_KEYS.LAST_NOTICE_ID);
  await storage.removeItem(STORAGE_KEYS.PROGRESS_LOGS);
  await storage.removeItem(STORAGE_KEYS.LATEST_REC);
  await storage.removeItem(STORAGE_KEYS.LATEST_GUIDE);
  await storage.removeItem(STORAGE_KEYS.COMPLETED_GUIDE_STEPS);
  await storage.removeItem(STORAGE_KEYS.NOTIF_ENABLED);
  await storage.removeItem(STORAGE_KEYS.WEATHER_ALERTS);
  await storage.removeItem(STORAGE_KEYS.PROFILE_OVERRIDES);
  await storage.removeItem(STORAGE_KEYS.SELECTED_FARM);
  await storage.removeItem(STORAGE_KEYS.AI_CHATS);
  useAppStore.getState().reset();
}

export const useAuthStore = create<AuthState>((set) => ({
  isAuthenticated: false,
  user: null,
  isLoading: false,
  accountGate: null,

  setUser: user => set({ user }),
  setIsAuthenticated: value => set({ isAuthenticated: value }),
  setIsLoading: value => set({ isLoading: value }),

  login: async (email: string, password: string) => {
    set({ isLoading: true });
    try {
      const res = await authLogin({ email, password });
      const { user: profile, access_token, refresh_token } = res.data;

      // Another account's data may still be cached (e.g. after an expired session)
      const previous = await storage.getItem<any>(STORAGE_KEYS.USER);
      if (!previous || String(previous.id) !== String(profile.id)) await clearUserData();

      await tokenStorage.setTokens(access_token, refresh_token);

      // Guard against legacy accounts where last_name == first_name (old register
      // bug). Don't display "Juan Juan" — only join when the parts actually differ.
      const fn = (profile.first_name ?? '').trim();
      const ln = (profile.last_name  ?? '').trim();
      const fullName = ln && ln !== fn ? `${fn} ${ln}` : fn;
      const storeUser: User = {
        id: String(profile.id),
        email: profile.email,
        name: fullName,
      };

      await storage.setItem(STORAGE_KEYS.USER, storeUser);
      useAppStore.getState().setUser(profile);

      // Email not confirmed yet, or a temporary password: that screen first, the farms after
      const gate = gateOf(profile);
      if (gate) {
        await useLanguageStore.getState().loadLanguage().catch(() => {});
        set({ user: storeUser, isAuthenticated: true, isLoading: false, accountGate: gate });
        return;
      }

      await loadSignedInData();

      set({ user: storeUser, isAuthenticated: true, isLoading: false, accountGate: null });
    } catch (error) {
      set({ isLoading: false });
      throw error;
    }
  },

  register: async (data) => {
    set({ isLoading: true });
    try {
      await authRegister(data);
    } catch (error) {
      set({ isLoading: false });
      throw error;
    }
    // Signed in straight away, so a new farmer goes on to farm setup instead of
    // typing the same email and password again on the login screen
    try {
      await useAuthStore.getState().login(data.email, data.password);
    } catch (error: any) {
      error.loginAfterRegister = true;   // the account itself was created
      throw error;
    }
  },

  logout: async () => {
    set({ isLoading: true });
    try {
      await apiClient.revokeRefreshToken();
      await tokenStorage.clear();
      await clearUserData();
      // The tabs unmount on logout, so the reminders are cleared here: the next
      // farmer on this phone must not get this farmer's 7 AM reminders
      await cancelGuideReminders();
      // Back to English in memory so the next account on this device doesn't
      // inherit this user's language. Their own key stays saved for next login.
      useLanguageStore.getState().resetLanguage();
      set({ user: null, isAuthenticated: false, isLoading: false, accountGate: null });
    } catch (error) {
      set({ isLoading: false });
      throw error;
    }
  },

  initializeAuth: async () => {
    try {
      const token = await tokenStorage.getAccessToken();
      if (!token) {
        set({ isAuthenticated: false, user: null, isLoading: false });
        return;
      }
      const savedUser = await storage.getItem<User>(STORAGE_KEYS.USER);
      if (savedUser) {
        // Dedupe legacy "Juan Juan" names baked into older AsyncStorage records
        // so existing accounts stop displaying the doubled form without re-login.
        const cleanName = (() => {
          const parts = (savedUser.name ?? '').trim().split(/\s+/).filter(Boolean);
          const uniq: string[] = [];
          for (const w of parts) if (uniq[uniq.length - 1]?.toLowerCase() !== w.toLowerCase()) uniq.push(w);
          return uniq.join(' ');
        })();
        const cleanUser = cleanName === savedUser.name ? savedUser : { ...savedUser, name: cleanName };
        if (cleanName !== savedUser.name) {
          await storage.setItem(STORAGE_KEYS.USER, cleanUser);
        }
        // Set authenticated immediately so app doesn't block on farms fetch
        set({ user: cleanUser, isAuthenticated: true, isLoading: false });
        // Only the name and email are stored on the phone; the rest of the profile
        // (barangay, municipality, province) comes from the server
        authProfile().then(res => {
          useAppStore.getState().setUser(res.data);
          const gate = gateOf(res.data);
          if (gate) useAuthStore.setState({ accountGate: gate });
        }).catch(() => {});
        // Load farms in background, decide setup state, then mark loaded —
        // RootNavigator waits for farmsLoaded, so the setup flag is ready by then
        apiFarms.list()
          .then(async res => {
            useAppStore.getState().setFarms(res.data);
            await restoreSelectedFarm(res.data);
            return res.data.length;
          })
          .catch(() => 0)
          // A gated account's farms answered 403, not "no farms": decide setup after the gate
          .then(count => (useAuthStore.getState().accountGate ? undefined : establishSetupFlag(count)))
          .finally(() => useAppStore.getState().setFarmsLoaded(true));
      } else {
        set({ isAuthenticated: false, user: null, isLoading: false });
      }
    } catch {
      set({ isAuthenticated: false, user: null, isLoading: false });
    }
  },

  passGate: async (profile, tokens) => {
    if (tokens) await tokenStorage.setTokens(tokens.access_token, tokens.refresh_token);
    useAppStore.getState().setUser(profile);
    set({ isLoading: true });
    useAppStore.getState().setFarmsLoaded(false);
    await loadSignedInData();
    set({ accountGate: gateOf(profile), isLoading: false });
  },
}));

// Any request the server refuses because the account isn't ready opens the right screen
onAccountGate(code => {
  const gate: AccountGate = code === 'password_change_required' ? 'change_password' : 'verify_email';
  if (useAuthStore.getState().isAuthenticated && useAuthStore.getState().accountGate !== gate) {
    useAuthStore.setState({ accountGate: gate });
  }
});
