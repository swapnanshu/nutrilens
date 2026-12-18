import { useCallback, useEffect, useState } from 'react';
import type { ProfileRecord } from '@nutrilens/shared';
import { db } from '../../db/schema.js';

const ACTIVE_PROFILE_KEY = 'nutrilens_active_profile_id';

export interface UseProfilesResult {
  profiles: ProfileRecord[];
  activeProfile: ProfileRecord | null;
  loading: boolean;
  saveProfile: (profile: ProfileRecord) => Promise<void>;
  selectProfile: (profileId: string) => void;
  deleteProfile: (profileId: string) => Promise<void>;
  refresh: () => Promise<void>;
}

export function useProfiles(): UseProfilesResult {
  const [profiles, setProfiles] = useState<ProfileRecord[]>([]);
  const [activeId, setActiveId] = useState<string | null>(() => {
    try {
      return window.localStorage.getItem(ACTIVE_PROFILE_KEY);
    } catch {
      return null;
    }
  });
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    const all = await db.profiles.orderBy('updated_at').reverse().toArray();
    setProfiles(all);
    setActiveId((prev) => {
      if (prev && all.some((p) => p.id === prev)) return prev;
      const fallback = all[0]?.id ?? null;
      try {
        if (fallback) window.localStorage.setItem(ACTIVE_PROFILE_KEY, fallback);
      } catch {
        // Ignore storage errors in restricted contexts
      }
      return fallback;
    });
    setLoading(false);
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const selectProfile = useCallback((profileId: string) => {
    setActiveId(profileId);
    try {
      window.localStorage.setItem(ACTIVE_PROFILE_KEY, profileId);
    } catch {
      // Ignore storage errors
    }
  }, []);

  const saveProfile = useCallback(
    async (profile: ProfileRecord) => {
      await db.profiles.put(profile);
      selectProfile(profile.id);
      await refresh();
    },
    [refresh, selectProfile],
  );

  const deleteProfile = useCallback(
    async (profileId: string) => {
      await db.profiles.delete(profileId);
      await refresh();
    },
    [refresh],
  );

  const activeProfile = profiles.find((p) => p.id === activeId) ?? profiles[0] ?? null;

  return {
    profiles,
    activeProfile,
    loading,
    saveProfile,
    selectProfile,
    deleteProfile,
    refresh,
  };
}
