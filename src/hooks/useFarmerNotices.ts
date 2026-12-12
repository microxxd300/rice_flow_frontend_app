import { useEffect } from 'react';
import { AppState } from 'react-native';
import { syncFarmerNotices } from '@/services/farmerNoticeSync';

/** How often the open app asks the server for new notices. */
export const NOTICE_POLL_MS = 15_000;

/**
 * Keeps the bell live: checks for new notices when the app opens, every 15 seconds while it
 * is on screen, and as soon as the farmer comes back to it. A new notice shows up (with its
 * unread badge) without reopening or refreshing anything. Each check asks only for notices
 * newer than the last one seen, so it is a tiny request.
 */
export function useFarmerNotices(): void {
  useEffect(() => {
    void syncFarmerNotices();
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') void syncFarmerNotices();
    }, NOTICE_POLL_MS);
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active') void syncFarmerNotices();
    });
    return () => { clearInterval(timer); sub.remove(); };
  }, []);
}
