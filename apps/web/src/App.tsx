import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  convertUnitQuantity,
  resolveFoodPortionProfile,
  type FoodRecord,
  type FreshnessTimerRecord,
  type HouseholdUnit,
  type HouseRecipeRecord,
  type MealLogRecord,
  type MealSlot,
  type OilLevel,
  type PreparationBasis,
  type ProfileRecord,
} from '@nutrilens/shared';
import type { DockTab } from './components/BottomDock.js';
import { db } from './db/schema.js';
import { useCatalogSeeder } from './db/useCatalogSeeder.js';
import { CameraViewfinder } from './features/camera/CameraViewfinder.js';
import { TodayHome } from './features/home/TodayHome.js';
import { OnboardingFlow } from './features/onboarding/OnboardingFlow.js';
import { ProfileSwitcherSheet } from './features/profiles/ProfileSwitcherSheet.js';
import { useProfiles } from './features/profiles/useProfiles.js';
import { HouseRecipesModal } from './features/recipes/HouseRecipesModal.js';
import {
  createDraftItemFromFood,
  expandHouseRecipeToDraftItems,
  hydrateMealLogToDraftItems,
  saveDraftAsHouseRecipe,
  type ConfirmDraftItem,
} from './features/recipes/recipeHelpers.js';
import { SearchSheet } from './features/search/SearchSheet.js';
import { SettingsScreen } from './features/settings/SettingsScreen.js';
import {
  ConfirmSheet,
  type ConfirmPlateVisionSession,
} from './features/verdict/ConfirmSheet.js';
import {
  buildPreMealVerdict,
  createMealLogFromVerdict,
} from './features/verdict/verdictEngine.js';
import { VerdictScreen } from './features/verdict/VerdictScreen.js';
import type { VisionCandidateChip } from './features/vision-t2/siglipRanking.js';
import { useVisionModel } from './features/vision-t2/useVisionModel.js';
import {
  clampToTodayIso,
  formatDateStepperLabel,
  getTodayIso,
  guessCurrentMealSlot,
  isPastDateIso,
  MEAL_SLOT_LABELS,
  stepDateIso,
} from './lib/date.js';
import { revokePreparedPlateImage, type PreparedPlateImage } from './lib/imagePrep.js';
import {
  hasActiveByokConfig,
  loadCloudAuthConfig,
  type CloudAuthConfig,
} from './lib/tier3Vision.js';
import { useHistoryNavigation } from './lib/useHistoryNavigation.js';
import { recognizePlateOnlineFirst } from './lib/visionRouting.js';

const LazyFreshnessScreen = lazy(() => import('./features/freshness/FreshnessScreen.js'));
const LazyLeftoverQuickModal = lazy(() =>
  import('./features/freshness/LeftoverQuickModal.js').then((mod) => ({
    default: mod.LeftoverQuickModal,
  })),
);

export function App() {
  const seeder = useCatalogSeeder();
  const profilesState = useProfiles();
  const vision = useVisionModel();

  const [activeSlot, setActiveSlot] = useState<MealSlot>(() => guessCurrentMealSlot());
  const [draftItems, setDraftItems] = useState<ConfirmDraftItem[]>([]);
  const draftItemsRef = useRef<ConfirmDraftItem[]>([]);
  draftItemsRef.current = draftItems;

  const [dayLogs, setDayLogs] = useState<MealLogRecord[]>([]);
  const [selectedDateIso, setSelectedDateIso] = useState<string>(() => getTodayIso());
  const [editingLog, setEditingLog] = useState<MealLogRecord | null>(null);
  const [editingDateIso, setEditingDateIso] = useState<string | null>(null);
  const [editingTargetDayLogs, setEditingTargetDayLogs] = useState<MealLogRecord[] | null>(null);
  const [houseRecipes, setHouseRecipes] = useState<HouseRecipeRecord[]>([]);
  const [activeTimers, setActiveTimers] = useState<FreshnessTimerRecord[]>([]);
  const [launchToCamera, setLaunchToCamera] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [visionBannerDismissed, setVisionBannerDismissed] = useState(false);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [cloudAuth, setCloudAuth] = useState<CloudAuthConfig>({
    familyToken: null,
    byokKey: null,
    byokConsentTs: null,
  });
  const [plateSession, setPlateSession] = useState<
    (ConfirmPlateVisionSession & {
      image: PreparedPlateImage;
      embedding: Float32Array | null;
      userEdited: boolean;
    }) | null
  >(null);
  const bootLaunchAppliedRef = useRef(false);
  const activeCaptureSeqRef = useRef(0);
  const plateUserEditedRef = useRef(false);

  // Load cloud auth config on demand (also refreshed when leaving Settings via Back gesture)
  const refreshCloudAuth = useCallback(async () => {
    const cfg = await loadCloudAuthConfig(db);
    setCloudAuth(cfg);
  }, []);

  const nav = useHistoryNavigation({
    canRestoreRoute: (candidate) => {
      if (candidate.name === 'verdict') return draftItemsRef.current.length > 0;
      return true;
    },
    onPopStateApplied: (prev, next) => {
      if (prev.route.name === 'settings' && next.route.name !== 'settings') {
        void refreshCloudAuth();
      }
      if (next.route.name === 'home') {
        setEditingLog(null);
        setEditingDateIso(null);
        setEditingTargetDayLogs(null);
      }
    },
  });

  const route = nav.snapshot.route;
  const activeTab = nav.snapshot.activeTab;
  const switcherOpen = nav.snapshot.overlay === 'switcher';
  const manageRecipesOpen = nav.snapshot.overlay === 'recipes';
  const leftoverModalLabel =
    nav.snapshot.overlay === 'leftover' ? nav.snapshot.leftoverLabel : null;

  const todayIso = getTodayIso();
  const activeDateIso = clampToTodayIso(selectedDateIso, todayIso);
  const effectiveLogDateIso =
    editingLog && editingDateIso ? clampToTodayIso(editingDateIso, todayIso) : activeDateIso;
  const activeProfile = profilesState.activeProfile;

  useEffect(() => {
    let cancelled = false;
    void db.settings.get('launch_to_camera').then((setting) => {
      if (cancelled) return;
      const enabled = setting?.value === true;
      setLaunchToCamera(enabled);
      if (enabled && !bootLaunchAppliedRef.current) {
        bootLaunchAppliedRef.current = true;
        nav.navigatePush({ route: { name: 'camera' }, overlay: 'none' });
      }
    });
    void loadCloudAuthConfig(db).then((cfg) => {
      if (!cancelled) setCloudAuth(cfg);
    });

    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      cancelled = true;
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [nav.navigatePush]);

  const refreshHomeData = useCallback(async () => {
    const [recipes, timers] = await Promise.all([
      db.house_recipes.orderBy('usage_count').reverse().toArray(),
      db.freshness_timers.where('status').equals('active').toArray(),
    ]);
    setHouseRecipes(recipes);
    setActiveTimers(timers.sort((a, b) => a.expires_at - b.expires_at));
    if (activeProfile) {
      const logs = await db.meal_logs
        .where('[profile_id+date_iso]')
        .equals([activeProfile.id, activeDateIso])
        .toArray();
      setDayLogs(logs);
    } else {
      setDayLogs([]);
    }
  }, [activeProfile, activeDateIso]);

  useEffect(() => {
    void refreshHomeData();
  }, [refreshHomeData]);

  useEffect(() => {
    if (!activeProfile || !editingLog || effectiveLogDateIso === activeDateIso) {
      setEditingTargetDayLogs(null);
      return;
    }
    let cancelled = false;
    void db.meal_logs
      .where('[profile_id+date_iso]')
      .equals([activeProfile.id, effectiveLogDateIso])
      .toArray()
      .then((logs) => {
        if (!cancelled) setEditingTargetDayLogs(logs);
      });
    return () => {
      cancelled = true;
    };
  }, [activeProfile, editingLog, effectiveLogDateIso, activeDateIso]);

  const verdict = useMemo(() => {
    if (!activeProfile || draftItems.length === 0) return null;
    const priorLogs =
      editingLog && effectiveLogDateIso !== activeDateIso
        ? (editingTargetDayLogs ?? [])
        : dayLogs;
    return buildPreMealVerdict({
      profile: activeProfile,
      draftItems,
      todayLogs: priorLogs,
      mealSlot: activeSlot,
      excludeLogId: editingLog?.id,
    });
  }, [
    activeProfile,
    draftItems,
    dayLogs,
    editingTargetDayLogs,
    activeSlot,
    editingLog,
    effectiveLogDateIso,
    activeDateIso,
  ]);

  const clearEditSession = useCallback(() => {
    setEditingLog(null);
    setEditingDateIso(null);
    setEditingTargetDayLogs(null);
  }, []);

  const clearPlateSession = useCallback(() => {
    activeCaptureSeqRef.current += 1;
    setPlateSession((prev) => {
      if (prev) revokePreparedPlateImage(prev.image);
      return null;
    });
  }, []);

  if (profilesState.loading) {
    return (
      <main className="app-shell">
        <section className="nl-card stack-sm">
          <h1 className="nl-heading">NutriLens</h1>
          <p className="nl-muted">Loading local household profiles…</p>
        </section>
      </main>
    );
  }

  // First-run onboarding or explicit edit/add family member flow
  if (!activeProfile || route.name === 'onboarding') {
    const editingProfile =
      route.name === 'onboarding' && route.editingProfileId
        ? (profilesState.profiles.find((p) => p.id === route.editingProfileId) ?? activeProfile)
        : null;
    return (
      <OnboardingFlow
        initialProfile={editingProfile}
        canCancel={Boolean(activeProfile)}
        onCancel={() => nav.navigateBack({ route: { name: 'home' }, overlay: 'none' })}
        onComplete={async (savedProfile) => {
          await profilesState.saveProfile(savedProfile);
          nav.navigateResetHome();
          setStatusNotice(null);
        }}
      />
    );
  }

  function handleSelectDockTab(tab: DockTab) {
    setStatusNotice(null);
    if (tab === activeTab && route.name === 'home') return;
    if (tab === 'today' && route.name === 'home' && activeTab === 'freshness') {
      nav.navigateBack({ route: { name: 'home' }, activeTab: 'today', overlay: 'none' });
      return;
    }
    nav.navigatePush({ route: { name: 'home' }, activeTab: tab, overlay: 'none' });
  }

  async function handleSelectHouseRecipe(recipe: HouseRecipeRecord) {
    const expanded = await expandHouseRecipeToDraftItems(db, recipe);
    if (expanded.length === 0) {
      setStatusNotice('Could not resolve items for that House Recipe.');
      return;
    }
    await db.house_recipes.update(recipe.id, {
      usage_count: recipe.usage_count + 1,
      updated_at: Date.now(),
    });
    setDraftItems((prev) => [...prev, ...expanded]);
    if (route.name === 'search') {
      nav.navigateReplace({ route: { name: 'confirm' }, overlay: 'none' });
    } else {
      nav.navigatePush({ route: { name: 'confirm' }, overlay: 'none' });
    }
    void refreshHomeData();
  }

  function handleSelectFood(food: FoodRecord) {
    setDraftItems((prev) => [
      ...prev,
      createDraftItemFromFood(food, activeProfile?.vessel_calibration),
    ]);
    if (route.name === 'search') {
      nav.navigateReplace({ route: { name: 'confirm' }, overlay: 'none' });
    } else {
      nav.navigatePush({ route: { name: 'confirm' }, overlay: 'none' });
    }
  }

  function handleBarcodeFoodFound(food: FoodRecord) {
    setActiveSlot(guessCurrentMealSlot());
    setDraftItems([createDraftItemFromFood(food, activeProfile?.vessel_calibration)]);
    nav.navigatePush({ route: { name: 'verdict' }, overlay: 'none' });
  }

  async function applyVisionChipToDraft(chip: VisionCandidateChip) {
    if (!activeProfile) return;
    plateUserEditedRef.current = true;
    if (chip.kind === 'house_recipe' && chip.recipe) {
      const expanded = await expandHouseRecipeToDraftItems(db, chip.recipe);
      if (expanded.length > 0) {
        setDraftItems(expanded);
        setPlateSession((prev) =>
          prev ? { ...prev, selectedChipId: chip.id, userEdited: true } : null,
        );
      }
      return;
    }
    if (chip.kind === 'food' && chip.food) {
      setDraftItems([createDraftItemFromFood(chip.food, activeProfile.vessel_calibration)]);
      setPlateSession((prev) =>
        prev ? { ...prev, selectedChipId: chip.id, userEdited: true } : null,
      );
    }
  }

  async function handlePlateCaptured(image: PreparedPlateImage) {
    if (!activeProfile) {
      revokePreparedPlateImage(image);
      return;
    }
    const seq = activeCaptureSeqRef.current + 1;
    activeCaptureSeqRef.current = seq;
    plateUserEditedRef.current = false;
    const captureSlot = guessCurrentMealSlot();

    setPlateSession((prev) => {
      if (prev) revokePreparedPlateImage(prev.image);
      return {
        image,
        previewUrl: image.previewUrl,
        analyzing: false,
        chips: [],
        selectedChipId: null,
        statusMessage: null,
        backend: null,
        durationMs: null,
        hasEmbedding: false,
        needsDownload: false,
        cloudRefining: false,
        cloudTargetLabel: null,
        cloudSlowHint: false,
        cloudProvider: null,
        cloudDurationMs: null,
        cloudLocalModePill: null,
        embedding: null,
        userEdited: false,
      };
    });
    setActiveSlot(captureSlot);
    setDraftItems([]);
    nav.navigatePush({ route: { name: 'confirm' }, overlay: 'none' });

    // Online-first: check connectivity & trust frontier Cloud AI first; fall back to SigLIP only when offline/unavailable.
    const outcome = await recognizePlateOnlineFirst({
      db,
      image,
      profile: activeProfile,
      mealSlot: captureSlot,
      capabilities: vision.capabilities ?? undefined,
      onCloudStart: (targetLabel) => {
        if (activeCaptureSeqRef.current !== seq) return;
        setPlateSession((prev) =>
          prev
            ? {
                ...prev,
                cloudRefining: true,
                cloudTargetLabel: targetLabel,
                cloudSlowHint: false,
                cloudLocalModePill: null,
              }
            : null,
        );
      },
      onCloudSlowHint: () => {
        if (activeCaptureSeqRef.current !== seq) return;
        setPlateSession((prev) => (prev ? { ...prev, cloudSlowHint: true } : null));
      },
      onFallbackToSiglip: (pill) => {
        if (activeCaptureSeqRef.current !== seq) return;
        setPlateSession((prev) =>
          prev
            ? {
                ...prev,
                cloudRefining: false,
                cloudSlowHint: false,
                cloudLocalModePill: pill,
                analyzing: true,
              }
            : null,
        );
      },
    });
    if (activeCaptureSeqRef.current !== seq) return;

    if (outcome.source === 'cloud') {
      const { cloud, unmatchedDishNames } = outcome;
      if (!plateUserEditedRef.current && cloud.draftItems.length > 0) {
        setDraftItems(cloud.draftItems);
      }
      setPlateSession((prev) =>
        prev
          ? {
              ...prev,
              analyzing: false,
              cloudRefining: false,
              cloudSlowHint: false,
              cloudProvider: cloud.provider,
              cloudDurationMs: cloud.durationMs,
              chips: [],
              selectedChipId: null,
              needsDownload: false,
              statusMessage:
                cloud.draftItems.length > 0
                  ? null
                  : unmatchedDishNames.length > 0
                    ? `Cloud AI saw: ${unmatchedDishNames.join(', ')} — tap "+ Add another dish" below to select a close match.`
                    : 'No matching dish found in local catalog — search or add a dish below.',
            }
          : null,
      );
      return;
    }

    // Offline or fallback path: surface on-device SigLIP results
    const res = outcome.tier2;
    if (res.status === 'ok') {
      const topChip = res.chips[0] ?? null;
      let initialDrafts: ConfirmDraftItem[] = [];
      if (topChip?.kind === 'house_recipe' && topChip.recipe) {
        initialDrafts = await expandHouseRecipeToDraftItems(db, topChip.recipe);
      } else if (topChip?.kind === 'food' && topChip.food) {
        initialDrafts = [createDraftItemFromFood(topChip.food, activeProfile.vessel_calibration)];
      }
      if (activeCaptureSeqRef.current !== seq) return;

      if (!plateUserEditedRef.current) {
        setDraftItems((prev) => (prev.length === 0 ? initialDrafts : prev));
      }
      setPlateSession((prev) =>
        prev
          ? {
              ...prev,
              analyzing: false,
              cloudRefining: false,
              cloudSlowHint: false,
              cloudLocalModePill: outcome.fallbackPill,
              chips: res.chips,
              selectedChipId: prev.userEdited ? prev.selectedChipId : (topChip?.id ?? null),
              statusMessage:
                res.chips.length === 0
                  ? 'No close catalog match found — search or add a dish below.'
                  : null,
              backend: res.backend,
              durationMs: res.durationMs,
              hasEmbedding: res.embedding !== null,
              needsDownload: false,
              embedding: res.embedding,
            }
          : null,
      );
      return;
    }

    setPlateSession((prev) =>
      prev
        ? {
            ...prev,
            analyzing: false,
            cloudRefining: false,
            cloudSlowHint: false,
            cloudLocalModePill: outcome.fallbackPill,
            chips: [],
            statusMessage: res.message ?? 'Search or add dishes manually below.',
            needsDownload: res.status === 'not_downloaded',
            hasEmbedding: false,
            embedding: null,
          }
        : null,
    );
  }

  async function handleStartEditLog(log: MealLogRecord) {
    if (!activeProfile) return;
    clearPlateSession();
    const hydrated = await hydrateMealLogToDraftItems(db, log, activeProfile.vessel_calibration);
    setEditingLog(log);
    setEditingDateIso(log.date_iso);
    setActiveSlot(log.meal_slot);
    setDraftItems(hydrated);
    setStatusNotice(null);
    nav.navigatePush({ route: { name: 'confirm' }, overlay: 'none' });
  }

  async function handleDeleteEditingMeal() {
    if (!editingLog) return;
    await db.meal_logs.delete(editingLog.id);
    setDraftItems([]);
    clearPlateSession();
    clearEditSession();
    nav.navigateResetHome();
    setStatusNotice(`Deleted ${MEAL_SLOT_LABELS[editingLog.meal_slot]} meal.`);
    await refreshHomeData();
  }

  async function handleLogMeal() {
    if (!activeProfile) return;
    if (draftItems.length === 0) {
      if (editingLog) {
        await handleDeleteEditingMeal();
      }
      return;
    }
    if (!verdict) return;

    const targetDateIso = effectiveLogDateIso;
    const isTargetPast = isPastDateIso(targetDateIso, todayIso);
    const record = createMealLogFromVerdict({
      profileId: activeProfile.id,
      dateIso: targetDateIso,
      mealSlot: activeSlot,
      draftItems,
      verdict,
      existingLog: editingLog
        ? { id: editingLog.id, logged_at: editingLog.logged_at }
        : undefined,
    });
    await db.meal_logs.put(record);
    const wasEditing = Boolean(editingLog);
    if (wasEditing && targetDateIso !== activeDateIso) {
      setSelectedDateIso(targetDateIso);
    }
    setDraftItems([]);
    clearPlateSession();
    clearEditSession();
    nav.navigateResetHome();
    const dateLabel = formatDateStepperLabel(targetDateIso, todayIso);
    if (wasEditing) {
      setStatusNotice(
        isTargetPast
          ? `Updated ${MEAL_SLOT_LABELS[activeSlot]} (${dateLabel}).`
          : `Updated ${MEAL_SLOT_LABELS[activeSlot]}.`,
      );
    } else {
      setStatusNotice(
        isTargetPast
          ? `Logged to ${activeProfile.name}'s ${activeSlot} (${dateLabel}).`
          : `Logged to ${activeProfile.name}'s ${activeSlot}.`,
      );
    }
    await refreshHomeData();
  }

  async function handleToggleLaunchToCamera(next: boolean) {
    setLaunchToCamera(next);
    await db.settings.put({ key: 'launch_to_camera', value: next });
  }

  async function handleQuickExportIcs(timer: FreshnessTimerRecord) {
    try {
      const { downloadLeftoverIcs } = await import('./features/freshness/icsDownload.js');
      const { filename } = downloadLeftoverIcs(timer);
      setStatusNotice(`Downloaded ${filename} — open to add Calendar alert.`);
    } catch (err) {
      setStatusNotice(err instanceof Error ? err.message : 'Could not build calendar alert.');
    }
  }

  return (
    <>
      {route.name === 'camera' ? (
        <CameraViewfinder
          profile={activeProfile}
          topRecipe={houseRecipes[0] ?? null}
          vision={vision}
          isOnline={isOnline}
          hasByokCloud={hasActiveByokConfig(cloudAuth)}
          hasRelayCloud={Boolean(cloudAuth.familyToken)}
          activeLeftoverCount={activeTimers.length}
          onBackHome={() => nav.navigateBack({ route: { name: 'home' }, overlay: 'none' })}
          onOpenProfileSwitcher={() => nav.navigatePush({ overlay: 'switcher' })}
          onOpenFreshness={() => {
            setStatusNotice(null);
            nav.navigatePush({
              route: { name: 'freshness', tab: 'timers', returnTo: 'camera' },
              overlay: 'none',
            });
          }}
          onOpenSearch={(initialQuery) => {
            setActiveSlot(guessCurrentMealSlot());
            setDraftItems([]);
            clearPlateSession();
            nav.navigatePush({ route: { name: 'search', initialQuery }, overlay: 'none' });
          }}
          onQuickUseRecipe={(recipe) => {
            setActiveSlot(guessCurrentMealSlot());
            setDraftItems([]);
            clearPlateSession();
            void handleSelectHouseRecipe(recipe);
          }}
          onBarcodeFoodFound={handleBarcodeFoodFound}
          onPlateCaptured={(image) => void handlePlateCaptured(image)}
        />
      ) : route.name === 'settings' ? (
        <SettingsScreen
          profile={activeProfile}
          launchToCamera={launchToCamera}
          seeder={seeder}
          vision={vision}
          onToggleLaunchToCamera={handleToggleLaunchToCamera}
          onUpdateProfile={profilesState.saveProfile}
          onEditProfileFull={() =>
            nav.navigatePush({
              route: { name: 'onboarding', editingProfileId: activeProfile.id },
              overlay: 'none',
            })
          }
          onOpenManageRecipes={() => nav.navigatePush({ overlay: 'recipes' })}
          onBackupRestored={async () => {
            await profilesState.refresh();
            await refreshHomeData();
            await refreshCloudAuth();
            const setting = await db.settings.get('launch_to_camera');
            setLaunchToCamera(setting?.value === true);
          }}
          onBack={() => {
            void refreshCloudAuth();
            nav.navigateBack({ route: { name: 'home' }, overlay: 'none' });
          }}
        />
      ) : route.name === 'search' ? (
        <SearchSheet
          mealSlot={activeSlot}
          selectedDateIso={effectiveLogDateIso}
          todayIso={todayIso}
          preferredCuisines={activeProfile.preferred_cuisines}
          vessel={activeProfile.vessel_calibration}
          existingDraftCount={draftItems.length}
          initialQuery={route.initialQuery}
          onSelectFood={handleSelectFood}
          onSelectHouseRecipe={(recipe) => void handleSelectHouseRecipe(recipe)}
          onBack={() =>
            nav.navigateBack({
              route: draftItems.length > 0 ? { name: 'confirm' } : { name: 'home' },
              overlay: 'none',
            })
          }
        />
      ) : route.name === 'confirm' ? (
        <ConfirmSheet
          mealSlot={activeSlot}
          selectedDateIso={effectiveLogDateIso}
          todayIso={todayIso}
          editMode={Boolean(editingLog)}
          profileId={activeProfile.id}
          items={draftItems}
          vessel={activeProfile.vessel_calibration}
          visionSession={editingLog ? null : plateSession}
          visionDownloading={vision.downloading}
          visionDownloadPct={vision.progressPct}
          onSelectVisionChip={(chip) => void applyVisionChipToDraft(chip)}
          onDownloadVision={() => void vision.downloadNow()}
          onChangeMealSlot={(nextSlot) => setActiveSlot(nextSlot)}
          onChangeDateIso={(nextDate) => setEditingDateIso(clampToTodayIso(nextDate, todayIso))}
          onSaveChanges={handleLogMeal}
          onDeleteMeal={handleDeleteEditingMeal}
          onUpdateUnit={(draftId, nextUnit: HouseholdUnit) => {
            plateUserEditedRef.current = true;
            setPlateSession((prev) => (prev ? { ...prev, userEdited: true } : null));
            setDraftItems((prev) =>
              prev.map((item) => {
                if (item.draft_id !== draftId) return item;
                const profile = resolveFoodPortionProfile(
                  item.food,
                  activeProfile.vessel_calibration,
                );
                const converted = convertUnitQuantity({
                  currentUnit: item.unit,
                  currentQty: item.qty,
                  currentGramsPerUnit: item.custom_grams_per_unit,
                  nextUnit,
                  profile,
                });
                const isWeight = nextUnit === 'g' || nextUnit === 'ml';
                return {
                  ...item,
                  unit: nextUnit,
                  qty: converted.qty,
                  custom_grams_per_unit: isWeight ? undefined : converted.gramsPerUnit,
                };
              }),
            );
          }}
          onUpdateQty={(draftId, nextQty) => {
            plateUserEditedRef.current = true;
            setPlateSession((prev) => (prev ? { ...prev, userEdited: true } : null));
            setDraftItems((prev) =>
              prev.map((item) => (item.draft_id === draftId ? { ...item, qty: nextQty } : item)),
            );
          }}
          onUpdateOil={(draftId, nextOil: OilLevel) => {
            plateUserEditedRef.current = true;
            setPlateSession((prev) => (prev ? { ...prev, userEdited: true } : null));
            setDraftItems((prev) =>
              prev.map((item) =>
                item.draft_id === draftId
                  ? { ...item, oil_level: nextOil, oil_tsp_override: undefined }
                  : item,
              ),
            );
          }}
          onUpdateOilTspOverride={(draftId, nextTsp: number) => {
            plateUserEditedRef.current = true;
            setPlateSession((prev) => (prev ? { ...prev, userEdited: true } : null));
            setDraftItems((prev) =>
              prev.map((item) =>
                item.draft_id === draftId
                  ? { ...item, oil_level: 'normal', oil_tsp_override: nextTsp }
                  : item,
              ),
            );
          }}
          onUpdatePreparationBasis={(draftId, nextBasis: PreparationBasis) => {
            plateUserEditedRef.current = true;
            setPlateSession((prev) => (prev ? { ...prev, userEdited: true } : null));
            setDraftItems((prev) =>
              prev.map((item) =>
                item.draft_id === draftId ? { ...item, preparation_basis: nextBasis } : item,
              ),
            );
          }}
          onRemoveItem={(draftId) => {
            plateUserEditedRef.current = true;
            setPlateSession((prev) => (prev ? { ...prev, userEdited: true } : null));
            setDraftItems((prev) => {
              const next = prev.filter((item) => item.draft_id !== draftId);
              if (next.length === 0 && !plateSession && !editingLog) {
                nav.navigateBack({ route: { name: 'home' } });
              }
              return next;
            });
          }}
          onAddMore={() => nav.navigatePush({ route: { name: 'search' }, overlay: 'none' })}
          onSaveCombo={async (name) => {
            await saveDraftAsHouseRecipe(db, name, draftItems, plateSession?.embedding ?? null);
            await refreshHomeData();
          }}
          onSeeVerdict={() => nav.navigatePush({ route: { name: 'verdict' }, overlay: 'none' })}
          onCancel={() => {
            setDraftItems([]);
            clearPlateSession();
            clearEditSession();
            nav.navigateResetHome();
          }}
        />
      ) : route.name === 'verdict' && verdict ? (
        <VerdictScreen
          profile={activeProfile}
          mealSlot={activeSlot}
          selectedDateIso={effectiveLogDateIso}
          todayIso={todayIso}
          editMode={Boolean(editingLog)}
          verdict={verdict}
          onBack={() => nav.navigateBack({ route: { name: 'confirm' }, overlay: 'none' })}
          onOpenProfileSwitcher={() => nav.navigatePush({ overlay: 'switcher' })}
          onOpenLeftoverTimer={() => {
            const defaultLabel = draftItems.map((d) => d.food.name_en).slice(0, 2).join(' + ');
            nav.navigatePush({
              overlay: 'leftover',
              leftoverLabel: defaultLabel || 'Cooked Leftover',
            });
          }}
          onOpenPackageDateCheck={() => {
            nav.navigatePush({
              route: { name: 'freshness', tab: 'dates', returnTo: 'verdict' },
              overlay: 'none',
            });
          }}
          onLogMeal={handleLogMeal}
        />
      ) : route.name === 'freshness' ? (
        <Suspense
          fallback={
            <main className="app-shell">
              <section className="nl-card stack-sm">
                <h1 className="nl-heading">Freshness</h1>
                <p className="nl-muted">Loading Freshness &amp; Storage tools…</p>
              </section>
            </main>
          }
        >
          <LazyFreshnessScreen
            timers={activeTimers}
            initialTab={route.tab}
            showBottomDock={false}
            onCloseDrawer={() => {
              const fallbackRoute =
                route.returnTo === 'camera'
                  ? ({ name: 'camera' } as const)
                  : route.returnTo === 'verdict' && verdict
                    ? ({ name: 'verdict' } as const)
                    : ({ name: 'home' } as const);
              nav.navigateBack({ route: fallbackRoute, overlay: 'none' });
            }}
            onTimersChanged={refreshHomeData}
          />
        </Suspense>
      ) : activeTab === 'freshness' ? (
        <Suspense
          fallback={
            <main className="app-shell">
              <section className="nl-card stack-sm">
                <h1 className="nl-heading">Freshness</h1>
                <p className="nl-muted">Loading Freshness &amp; Storage tools…</p>
              </section>
            </main>
          }
        >
          <LazyFreshnessScreen
            timers={activeTimers}
            initialTab="timers"
            showBottomDock={true}
            onSelectDockTab={handleSelectDockTab}
            onOpenScan={() => {
              setActiveSlot(guessCurrentMealSlot());
              setDraftItems([]);
              setStatusNotice(null);
              nav.navigatePush({ route: { name: 'camera' }, overlay: 'none' });
            }}
            onTimersChanged={refreshHomeData}
          />
        </Suspense>
      ) : (
        <TodayHome
          profile={activeProfile}
          selectedDateIso={activeDateIso}
          todayIso={todayIso}
          dayLogs={dayLogs}
          houseRecipes={houseRecipes}
          activeTimers={activeTimers}
          seeder={seeder}
          vision={vision}
          visionBannerDismissed={visionBannerDismissed}
          onDismissVisionBanner={() => setVisionBannerDismissed(true)}
          activeTab={activeTab}
          statusNotice={statusNotice}
          onPrevDay={() => {
            setStatusNotice(null);
            setSelectedDateIso((curr) => stepDateIso(curr, -1, todayIso));
          }}
          onNextDay={() => {
            setStatusNotice(null);
            setSelectedDateIso((curr) => stepDateIso(curr, 1, todayIso));
          }}
          onSelectDate={(dateIso) => {
            setStatusNotice(null);
            setSelectedDateIso(clampToTodayIso(dateIso, todayIso));
          }}
          onBackToToday={() => {
            setStatusNotice(null);
            setSelectedDateIso(todayIso);
          }}
          onSelectTab={handleSelectDockTab}
          onOpenProfileSwitcher={() => nav.navigatePush({ overlay: 'switcher' })}
          onOpenSettings={() => {
            setStatusNotice(null);
            nav.navigatePush({ route: { name: 'settings' }, overlay: 'none' });
          }}
          onOpenSearchForSlot={(slot) => {
            clearEditSession();
            setActiveSlot(slot);
            setDraftItems([]);
            setStatusNotice(null);
            nav.navigatePush({ route: { name: 'search' }, overlay: 'none' });
          }}
          onOpenScan={() => {
            clearEditSession();
            setActiveSlot(guessCurrentMealSlot());
            setDraftItems([]);
            setStatusNotice(null);
            nav.navigatePush({ route: { name: 'camera' }, overlay: 'none' });
          }}
          onQuickUseRecipe={(recipe) => {
            clearEditSession();
            setActiveSlot(guessCurrentMealSlot());
            setDraftItems([]);
            void handleSelectHouseRecipe(recipe);
          }}
          onOpenManageRecipes={() => nav.navigatePush({ overlay: 'recipes' })}
          onQuickExportIcs={(timer) => void handleQuickExportIcs(timer)}
          onEditLog={(log) => void handleStartEditLog(log)}
          onSaveLeftoverFromLog={(log) => {
            const label = log.items.map((it) => it.display_name).slice(0, 2).join(' + ');
            nav.navigatePush({
              overlay: 'leftover',
              leftoverLabel: label || 'Cooked Leftover',
            });
          }}
          onDeleteLog={async (logId) => {
            await db.meal_logs.delete(logId);
            await refreshHomeData();
          }}
        />
      )}

      {switcherOpen ? (
        <ProfileSwitcherSheet
          profiles={profilesState.profiles}
          activeProfileId={activeProfile.id}
          onSelect={(profileId) => profilesState.selectProfile(profileId)}
          onEditActive={() =>
            nav.navigateReplace({
              route: { name: 'onboarding', editingProfileId: activeProfile.id },
              overlay: 'none',
            })
          }
          onAddMember={() =>
            nav.navigateReplace({
              route: { name: 'onboarding', editingProfileId: null },
              overlay: 'none',
            })
          }
          onClose={() => nav.navigateBack({ overlay: 'none' })}
        />
      ) : null}

      {manageRecipesOpen ? (
        <HouseRecipesModal
          recipes={houseRecipes}
          onUseRecipe={(recipe) => {
            setActiveSlot(guessCurrentMealSlot());
            setDraftItems([]);
            void handleSelectHouseRecipe(recipe);
          }}
          onDeleteRecipe={async (recipeId) => {
            await db.house_recipes.delete(recipeId);
            await refreshHomeData();
          }}
          onClose={() => nav.navigateBack({ overlay: 'none' })}
        />
      ) : null}
      {leftoverModalLabel !== null ? (
        <Suspense fallback={null}>
          <LazyLeftoverQuickModal
            initialLabel={leftoverModalLabel}
            onSaveTimer={async (timer) => {
              await db.freshness_timers.put(timer);
              await refreshHomeData();
            }}
            onClose={() => nav.navigateBack({ overlay: 'none', leftoverLabel: null })}
          />
        </Suspense>
      ) : null}
    </>
  );
}
