import { create } from 'zustand';
import { Vibration } from 'react-native';
import { apiActivity, type UserProfile, type Farm, type Recommendation, type WeatherResponse } from '@/services/apiService';
import { storage } from '@/services/storage';
import { STORAGE_KEYS } from '@/constants/api';
import { isAppLog } from '@/utils/progressLogs';
import { newChatId, type ChatMessage, type SavedChat } from '@/utils/chatHistory';

/** How many notifications the bell keeps (newest first). */
export const NOTIFICATION_LIMIT = 30;

export interface AppNotification {
  id:        string;
  title:     string;
  body:      string;
  category?: string;          // optional Planting Guide category to deep-link to
  icon?:     string;          // Ionicons name (default chosen by category)
  notice?:   { kind: string; params: Record<string, string | number> };  // server notice, worded by the bell
  serverId?: number;          // the server notice's id: its read state is saved there too
  createdAt: number;          // ms epoch
  read:      boolean;
}

interface AppState {
  user: UserProfile | null;
  farms: Farm[];
  farmsLoaded: boolean;
  selectedFarmId: number | null;   // the farm the app is currently showing
  setupComplete: boolean;
  setupStep: string | null;   // current setup screen, persisted for resume-on-reopen
  setupData: any;             // accumulated farmData for the current setup step
  latestRecommendation: Recommendation | null;
  latestGuide: any | null;    // the PalayCheck planting guide (app-shaped steps)
  notifications: AppNotification[];
  pendingLogStep: string | null;   // guide step the Progress log form opens for ("Log this step")
  pendingLogFrom: string | null;   // the tab that asked, so cancelling the form goes back to it
  entryTab: string | null;   // tab to open when setup finishes (kept here: the navigator remounts)
  pickedVariety: { recId: number; varietyId: number } | null;   // set the moment the farmer taps a variety
  progressLogs: any[];
  activeCycle: any | null;
  completedGuideSteps: string[];   // guide step IDs the farmer finished with a log
  notificationsEnabled: boolean;
  weatherAlertsEnabled: boolean;
  // The selected farm's weather (key = "lat,lng", at = when the phone got it), shared by
  // Home, the Planting card, Progress and the reminders; kept fresh by useFarmForecast
  forecast: { key: string; data: WeatherResponse; at: number } | null;
  // GeoRice AI: the chat on screen stays while the app is open (a new chat only when the
  // farmer starts one); the saved chats (null until read from the phone); the chat waiting
  // for an answer
  aiChat:    { id: string; messages: ChatMessage[] };
  aiChats:   SavedChat[] | null;
  aiWaiting: string | null;
  hideTabBar: boolean;   // a panel that covers the screen (GeoRice's History) hides the bottom menu

  setUser:                  (user: UserProfile | null) => void;
  setFarms:                 (farms: Farm[]) => void;
  setFarmsLoaded:           (loaded: boolean) => void;
  setSetupComplete:         (done: boolean) => void;
  setSetupProgress:         (step: string, data: any) => void;
  addFarm:                  (farm: Farm) => void;
  removeFarm:               (id: number) => void;
  selectFarm:               (id: number) => void;   // switch farm: clears per-farm data so it reloads
  hydrateSelectedFarm:      (id: number | null) => void;
  setLatestRecommendation:  (rec: Recommendation | null) => void;
  setLatestGuide:           (guide: any | null) => void;
  addNotification:          (n: Omit<AppNotification, 'id' | 'createdAt' | 'read'> & { read?: boolean }) => void;
  markNotificationRead:     (id: string) => void;
  markNotificationUnread:   (id: string) => void;
  markAllNotificationsRead: () => void;
  removeNotification:       (id: string) => void;
  hydrateNotifications:     (list: AppNotification[]) => void;
  setPendingLogStep:        (stepId: string | null, fromTab?: string | null) => void;
  setForecast:              (forecast: { key: string; data: WeatherResponse; at: number } | null) => void;
  setAiChat:                (chat: { id: string; messages: ChatMessage[] }) => void;
  setAiChats:               (chats: SavedChat[]) => void;
  setAiWaiting:             (chatId: string | null) => void;
  setHideTabBar:            (hide: boolean) => void;
  setEntryTab:              (tab: string | null) => void;
  setPickedVariety:         (pick: { recId: number; varietyId: number } | null) => void;
  setProgressLogs:          (logs: any[]) => void;
  addProgressLog:           (log: any) => void;
  hydrateProgressLogs:      (logs: any[]) => void;
  markProgressLogFixed:     (id: string, at: string) => void;
  startNewCrop:             () => void;
  setActiveCycle:           (cycle: any | null) => void;
  markGuideStepDone:        (stepId: string) => void;
  hydrateGuideSteps:        (stepIds: string[]) => void;
  setNotificationsEnabled:  (on: boolean) => void;
  setWeatherAlertsEnabled:  (on: boolean) => void;
  hydrateNotifSettings:     (notif: boolean, weather: boolean) => void;
  reset:                    () => void;
}

/** Mark one bell notification read or unread, on the phone and (for server notices) on the
    server. Offline the phone keeps the change; the server catches up at the next tap. */
function setReadState(id: string, read: boolean): void {
  const before = useAppStore.getState().notifications;
  const target = before.find(n => n.id === id);
  if (!target || target.read === read) return;
  const list = before.map(n => n.id === id ? { ...n, read } : n);
  useAppStore.setState({ notifications: list });
  storage.setItem(STORAGE_KEYS.NOTIFICATIONS, list).catch(() => {});
  if (target.serverId != null) apiActivity.markRead(target.serverId, read).catch(() => {});
}

export const useAppStore = create<AppState>((set) => ({
  user:                 null,
  farms:                [],
  farmsLoaded:          false,
  selectedFarmId:       null,
  setupComplete:        false,
  setupStep:            null,
  setupData:            {},
  latestRecommendation: null,
  latestGuide:          null,
  notifications:        [],
  pendingLogStep:       null,
  pendingLogFrom:       null,
  entryTab:             null,
  pickedVariety:        null,
  progressLogs:         [],
  activeCycle:          null,
  completedGuideSteps:  [],
  notificationsEnabled: true,
  weatherAlertsEnabled: true,
  forecast:             null,
  aiChat:               { id: newChatId(), messages: [] },
  aiChats:              null,
  aiWaiting:            null,
  hideTabBar:           false,

  setUser:                 user    => set({ user }),
  setFarms:                farms   => {
    // Dedupe by id defensively — a duplicate farm would collide React list keys.
    const seen = new Set<number>();
    const unique = (farms ?? []).filter(f => {
      if (seen.has(f.id)) return false;
      seen.add(f.id);
      return true;
    });
    set({ farms: unique });
  },
  setFarmsLoaded:          loaded  => set({ farmsLoaded: loaded }),
  setSetupComplete:        done    => {
    // Flip memory and clear the resume point in ONE update, before any async
    // work. A half-applied state (complete, but a saved step still present) is
    // what let a late background read bounce the user back into setup.
    if (done) {
      set({ setupComplete: true, setupStep: null, setupData: {} });
      storage.removeItem(STORAGE_KEYS.SETUP_PROGRESS).catch(() => {});
    } else {
      set({ setupComplete: false });
    }
    // Persist so an unfinished setup resumes after the app is quit and reopened
    storage.setItem(STORAGE_KEYS.SETUP_COMPLETE, done).catch(() => {});
  },
  setSetupProgress:        (step, data) => {
    // Once setup is finished, stop recording resume points. Setup screens write
    // their step on mount, and they briefly remount while the navigator tree
    // swaps over to the app — without this guard that write re-arms the setup
    // flow and the user gets thrown back to the step they just left.
    if (useAppStore.getState().setupComplete) return;
    set({ setupStep: step, setupData: data });
    storage.setItem(STORAGE_KEYS.SETUP_PROGRESS, { step, data }).catch(() => {});
  },
  addFarm:                 farm    => {
    // Auto-select a newly added farm so the app immediately shows it.
    // Replace an existing entry with the same id instead of appending a
    // duplicate (the backend dedup guard can return an already-known farm).
    set(s => {
      const others = s.farms.filter(f => f.id !== farm.id);
      return { farms: [...others, farm], selectedFarmId: farm.id };
    });
    storage.setItem(STORAGE_KEYS.SELECTED_FARM, farm.id).catch(() => {});
  },
  removeFarm:              id      => {
    set(s => {
      const farms = s.farms.filter(f => f.id !== id);
      // If the removed farm was selected, fall back to the first remaining farm.
      const selectedFarmId = s.selectedFarmId === id
        ? (farms[0]?.id ?? null)
        : s.selectedFarmId;
      return { farms, selectedFarmId };
    });
    storage.setItem(STORAGE_KEYS.SELECTED_FARM, useAppStore.getState().selectedFarmId).catch(() => {});
  },
  selectFarm: (id) => {
    const state = useAppStore.getState();
    if (state.selectedFarmId === id) return;   // no-op if already selected
    // Switch farm: clear the previous farm's per-farm data so screens reload
    // fresh for the newly selected farm (and don't briefly show stale data).
    set({
      selectedFarmId:       id,
      latestRecommendation: null,
      latestGuide:          null,
      activeCycle:          null,
      progressLogs:         [],
      completedGuideSteps:  [],
    });
    storage.setItem(STORAGE_KEYS.SELECTED_FARM, id).catch(() => {});
    storage.removeItem(STORAGE_KEYS.LATEST_REC).catch(() => {});
    storage.removeItem(STORAGE_KEYS.LATEST_GUIDE).catch(() => {});
    storage.removeItem(STORAGE_KEYS.PROGRESS_LOGS).catch(() => {});
    storage.removeItem(STORAGE_KEYS.COMPLETED_GUIDE_STEPS).catch(() => {});
  },
  hydrateSelectedFarm: (id) => set({ selectedFarmId: id }),
  setLatestRecommendation: (rec) => {
    set({ latestRecommendation: rec });
    storage.setItem(STORAGE_KEYS.LATEST_REC, rec).catch(() => {});
  },
  setLatestGuide: (guide) => {
    set({ latestGuide: guide });
    storage.setItem(STORAGE_KEYS.LATEST_GUIDE, guide).catch(() => {});
  },

  addNotification: (n) => {
    const state = useAppStore.getState();
    // Respect the farmer's notification preferences (set from Profile)
    if (!state.notificationsEnabled) return;
    // Weather-alert notifications (irrigation/flood category) can be muted separately
    if (!state.weatherAlertsEnabled && n.category === 'irrigation') return;

    const next: AppNotification = {
      id:        `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      createdAt: Date.now(),
      read:      false,
      ...n,
    };
    // The bell keeps the newest ones (tabs and dismiss keep the list easy to read)
    const list = [next, ...state.notifications].slice(0, NOTIFICATION_LIMIT);
    set({ notifications: list });
    storage.setItem(STORAGE_KEYS.NOTIFICATIONS, list).catch(() => {});
    if (!next.read) {
      try { Vibration.vibrate(50); } catch {}   // short haptic buzz
    }
  },

  markNotificationRead: (id) => setReadState(id, true),
  markNotificationUnread: (id) => setReadState(id, false),

  markAllNotificationsRead: () => {
    const before = useAppStore.getState().notifications;
    const list = before.map(n => ({ ...n, read: true }));
    set({ notifications: list });
    storage.setItem(STORAGE_KEYS.NOTIFICATIONS, list).catch(() => {});
    if (before.some(n => n.serverId != null && !n.read)) apiActivity.markAllRead().catch(() => {});
  },

  removeNotification: (id) => {
    const list = useAppStore.getState().notifications.filter(n => n.id !== id);
    set({ notifications: list });
    storage.setItem(STORAGE_KEYS.NOTIFICATIONS, list).catch(() => {});
  },

  hydrateNotifications: (list) => set({ notifications: list.slice(0, NOTIFICATION_LIMIT) }),

  // Clearing the step keeps where it came from: the form reads it as it opens
  setPendingLogStep: (stepId, fromTab) => set(stepId ? { pendingLogStep: stepId, pendingLogFrom: fromTab ?? null } : { pendingLogStep: null }),
  setForecast: (forecast) => set({ forecast }),
  setAiChat:    (aiChat) => set({ aiChat }),
  setAiChats:   (aiChats) => set({ aiChats }),
  setAiWaiting: (aiWaiting) => set({ aiWaiting }),
  setHideTabBar: (hideTabBar) => set({ hideTabBar }),
  setEntryTab: (tab) => set({ entryTab: tab }),
  setPickedVariety: (pick) => set({ pickedVariety: pick }),

  setProgressLogs: (logs) => {
    // Only logs in the app's shape; raw server rows rendered as blank rows with duplicate keys
    const clean = logs.filter(isAppLog);
    set({ progressLogs: clean });
    storage.setItem(STORAGE_KEYS.PROGRESS_LOGS, clean).catch(() => {});
  },
  addProgressLog: (log) => {
    const list = [log, ...useAppStore.getState().progressLogs].slice(0, 200);
    set({ progressLogs: list });
    storage.setItem(STORAGE_KEYS.PROGRESS_LOGS, list).catch(() => {});
  },
  hydrateProgressLogs: (logs) => set({ progressLogs: logs.filter(isAppLog) }),
  // The last season's guide, logs and check-offs must not carry over to the new crop
  startNewCrop: () => {
    set({ latestGuide: null, activeCycle: null, progressLogs: [], completedGuideSteps: [] });
    storage.removeItem(STORAGE_KEYS.LATEST_GUIDE).catch(() => {});
    storage.removeItem(STORAGE_KEYS.PROGRESS_LOGS).catch(() => {});
    storage.removeItem(STORAGE_KEYS.COMPLETED_GUIDE_STEPS).catch(() => {});
  },
  markProgressLogFixed: (id, at) => {
    const list = useAppStore.getState().progressLogs.map(l => (l.id === id ? { ...l, resolvedAt: at } : l));
    set({ progressLogs: list });
    storage.setItem(STORAGE_KEYS.PROGRESS_LOGS, list).catch(() => {});
  },
  setActiveCycle:          cycle => set({ activeCycle: cycle }),

  markGuideStepDone: (stepId) => {
    const current = useAppStore.getState().completedGuideSteps;
    if (current.includes(stepId)) return;
    const next = [...current, stepId];
    set({ completedGuideSteps: next });
    storage.setItem(STORAGE_KEYS.COMPLETED_GUIDE_STEPS, next).catch(() => {});
  },
  hydrateGuideSteps: (stepIds) => {
    set({ completedGuideSteps: stepIds });
    storage.setItem(STORAGE_KEYS.COMPLETED_GUIDE_STEPS, stepIds).catch(() => {});
  },

  setNotificationsEnabled: (on) => {
    set({ notificationsEnabled: on });
    storage.setItem(STORAGE_KEYS.NOTIF_ENABLED, on).catch(() => {});
  },
  setWeatherAlertsEnabled: (on) => {
    set({ weatherAlertsEnabled: on });
    storage.setItem(STORAGE_KEYS.WEATHER_ALERTS, on).catch(() => {});
  },
  hydrateNotifSettings: (notif, weather) => set({
    notificationsEnabled: notif,
    weatherAlertsEnabled: weather,
  }),

  reset: () => set({
    user: null, farms: [], farmsLoaded: false, selectedFarmId: null, setupComplete: false,
    setupStep: null, setupData: {},
    latestRecommendation: null, latestGuide: null,
    notifications: [], pendingLogStep: null, pendingLogFrom: null, entryTab: null, pickedVariety: null,
    progressLogs: [], activeCycle: null, completedGuideSteps: [],
    notificationsEnabled: true, weatherAlertsEnabled: true, forecast: null,
    aiChat: { id: newChatId(), messages: [] }, aiChats: null, aiWaiting: null, hideTabBar: false,
  }),
}));

/**
 * The variety the guide is for, sent with guide requests so a refresh keeps the variety
 * the farmer picked ("Use this instead") instead of switching back to the top-ranked one:
 * the pick just made for this recommendation, else the variety of this farm's guide.
 * Undefined when neither applies; the server then uses the farm's earlier pick.
 */
export function guideVarietyId(): number | undefined {
  const { latestGuide, latestRecommendation: rec, pickedVariety } = useAppStore.getState();
  if (!rec) return undefined;
  if (pickedVariety?.recId === rec.id) return pickedVariety.varietyId;
  // The previous farm's guide can still be on screen right after a new scan
  if (latestGuide?.farm !== rec.farm) return undefined;
  const id = latestGuide?.variety;
  return rec.results?.some(r => r.variety.id === id) ? id : undefined;
}
