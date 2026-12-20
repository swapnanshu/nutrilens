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
  type ProfileRecord,
} from '@nutrilens/shared';
import type { DockTab } from './components/BottomDock.js';
import { db } from './db/schema.js';
import { useCatalogSeeder } from './db/useCatalogSeeder.js';
import { CameraViewfinder } from './features/camera/CameraViewfinder.js';
import type { FreshnessTab } from './features/freshness/FreshnessScreen.js';
import { TodayHome } from './features/home/TodayHome.js';
import { OnboardingFlow } from './features/onboarding/OnboardingFlow.js';
import { ProfileSwitcherSheet } from './features/profiles/ProfileSwitcherSheet.js';
import { useProfiles } from './features/profiles/useProfiles.js';
import { HouseRecipesModal } from './features/recipes/HouseRecipesModal.js';
import {
  createDraftItemFromFood,
  expandHouseRecipeToDraftItems,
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
import { getTodayIso, guessCurrentMealSlot } from './lib/date.js';
import { revokePreparedPlateImage, type PreparedPlateImage } from './lib/imagePrep.js';
import {
  hasActiveByokConfig,
  loadCloudAuthConfig,
  type CloudAuthConfig,
} from './lib/tier3Vision.js';
import { recognizePlateOnlineFirst } from './lib/visionRouting.js';

const LazyFreshnessScreen = lazy(() => import('./features/freshness/FreshnessScreen.js'));
const LazyLeftoverQuickModal = lazy(() =>
  import('./features/freshness/LeftoverQuickModal.js').then((mod) => ({
    default: mod.LeftoverQuickModal,
  })),
);

type RouteView =
  | { name: 'home' }
  | { name: 'camera' }
  | { name: 'settings' }
  | { name: 'onboarding'; editingProfile: ProfileRecord | null }
  | { name: 'search'; initialQuery?: string }
  | { name: 'confirm' }
  | { name: 'verdict' }
  | { name: 'freshness'; tab: FreshnessTab; returnTo: 'camera' | 'verdict' | 'home' };

export function App() {
  const seeder = useCatalogSeeder();
  const profilesState = useProfiles();
  const vision = useVisionModel();

  const [route, setRoute] = useState<RouteView>({ name: 'home' });
  const [activeTab, setActiveTab] = useState<DockTab>('today');
  const [activeSlot, setActiveSlot] = useState<MealSlot>(() => guessCurrentMealSlot());
  const [draftItems, setDraftItems] = useState<ConfirmDraftItem[]>([]);
  const [todayLogs, setTodayLogs] = useState<MealLogRecord[]>([]);
  const [houseRecipes, setHouseRecipes] = useState<HouseRecipeRecord[]>([]);
  const [activeTimers, setActiveTimers] = useState<FreshnessTimerRecord[]>([]);
  const [leftoverModalLabel, setLeftoverModalLabel] = useState<string | null>(null);
  const [launchToCamera, setLaunchToCamera] = useState(false);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [manageRecipesOpen, setManageRecipesOpen] = useState(false);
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

  const todayIso = getTodayIso();
  const activeProfile = profilesState.activeProfile;

  // Load launch_to_camera + cloud auth config on boot and track online/offline status
  const refreshCloudAuth = useCallback(async () => {
    const cfg = await loadCloudAuthConfig(db);
    setCloudAuth(cfg);
  }, []);

  useEffect(() => {
    let cancelled = false;
    void db.settings.get('launch_to_camera').then((setting) => {
      if (cancelled) return;
      const enabled = setting?.value === true;
      setLaunchToCamera(enabled);
      if (enabled && !bootLaunchAppliedRef.current) {
        bootLaunchAppliedRef.current = true;
        setRoute({ name: 'camera' });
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
  }, []);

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
        .equals([activeProfile.id, todayIso])
        .toArray();
      setTodayLogs(logs);
    } else {
      setTodayLogs([]);
    }
  }, [activeProfile, todayIso]);

  useEffect(() => {
    void refreshHomeData();
  }, [refreshHomeData]);

  const verdict = useMemo(() => {
    if (!activeProfile || draftItems.length === 0) return null;
    return buildPreMealVerdict({
      profile: activeProfile,
      draftItems,
      todayLogs,
      mealSlot: activeSlot,
    });
  }, [activeProfile, draftItems, todayLogs, activeSlot]);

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
    const editingProfile = route.name === 'onboarding' ? route.editingProfile : null;
    return (
      <OnboardingFlow
        initialProfile={editingProfile}
        canCancel={Boolean(activeProfile)}
        onCancel={() => setRoute({ name: 'home' })}
        onComplete={async (savedProfile) => {
          await profilesState.saveProfile(savedProfile);
          setRoute({ name: 'home' });
          setStatusNotice(null);
        }}
      />
    );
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
    setRoute({ name: 'confirm' });
    void refreshHomeData();
  }

  function handleSelectFood(food: FoodRecord) {
    setDraftItems((prev) => [
      ...prev,
      createDraftItemFromFood(food, activeProfile?.vessel_calibration),
    ]);
    setRoute({ name: 'confirm' });
  }

  function handleBarcodeFoodFound(food: FoodRecord) {
    setActiveSlot(guessCurrentMealSlot());
    setDraftItems([createDraftItemFromFood(food, activeProfile?.vessel_calibration)]);
    setRoute({ name: 'verdict' });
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
    setRoute({ name: 'confirm' });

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

  async function handleLogMeal() {
    if (!activeProfile || !verdict) return;
    const record = createMealLogFromVerdict({
      profileId: activeProfile.id,
      dateIso: todayIso,
      mealSlot: activeSlot,
      draftItems,
      verdict,
    });
    await db.meal_logs.put(record);
    setDraftItems([]);
    clearPlateSession();
    setRoute({ name: 'home' });
    setStatusNotice(`Logged to ${activeProfile.name}'s ${activeSlot}.`);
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
          onBackHome={() => setRoute({ name: 'home' })}
          onOpenProfileSwitcher={() => setSwitcherOpen(true)}
          onOpenFreshness={() => {
            setStatusNotice(null);
            setRoute({ name: 'freshness', tab: 'timers', returnTo: 'camera' });
          }}
          onOpenSearch={(initialQuery) => {
            setActiveSlot(guessCurrentMealSlot());
            setDraftItems([]);
            clearPlateSession();
            setRoute({ name: 'search', initialQuery });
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
            setRoute({ name: 'onboarding', editingProfile: activeProfile })
          }
          onOpenManageRecipes={() => setManageRecipesOpen(true)}
          onBackupRestored={async () => {
            await profilesState.refresh();
            await refreshHomeData();
            await refreshCloudAuth();
            const setting = await db.settings.get('launch_to_camera');
            setLaunchToCamera(setting?.value === true);
          }}
          onBack={() => {
            void refreshCloudAuth();
            setRoute({ name: 'home' });
          }}
        />
      ) : route.name === 'search' ? (
        <SearchSheet
          mealSlot={activeSlot}
          preferredCuisines={activeProfile.preferred_cuisines}
          vessel={activeProfile.vessel_calibration}
          existingDraftCount={draftItems.length}
          initialQuery={route.initialQuery}
          onSelectFood={handleSelectFood}
          onSelectHouseRecipe={(recipe) => void handleSelectHouseRecipe(recipe)}
          onBack={() => setRoute(draftItems.length > 0 ? { name: 'confirm' } : { name: 'home' })}
        />
      ) : route.name === 'confirm' ? (
        <ConfirmSheet
          mealSlot={activeSlot}
          items={draftItems}
          vessel={activeProfile.vessel_calibration}
          visionSession={plateSession}
          visionDownloading={vision.downloading}
          visionDownloadPct={vision.progressPct}
          onSelectVisionChip={(chip) => void applyVisionChipToDraft(chip)}
          onDownloadVision={() => void vision.downloadNow()}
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
          onRemoveItem={(draftId) => {
            plateUserEditedRef.current = true;
            setPlateSession((prev) => (prev ? { ...prev, userEdited: true } : null));
            setDraftItems((prev) => {
              const next = prev.filter((item) => item.draft_id !== draftId);
              if (next.length === 0 && !plateSession) setRoute({ name: 'home' });
              return next;
            });
          }}
          onAddMore={() => setRoute({ name: 'search' })}
          onSaveCombo={async (name) => {
            await saveDraftAsHouseRecipe(db, name, draftItems, plateSession?.embedding ?? null);
            await refreshHomeData();
          }}
          onSeeVerdict={() => setRoute({ name: 'verdict' })}
          onCancel={() => {
            setDraftItems([]);
            clearPlateSession();
            setRoute({ name: 'home' });
          }}
        />
      ) : route.name === 'verdict' && verdict ? (
        <VerdictScreen
          profile={activeProfile}
          mealSlot={activeSlot}
          verdict={verdict}
          onBack={() => setRoute({ name: 'confirm' })}
          onOpenProfileSwitcher={() => setSwitcherOpen(true)}
          onOpenLeftoverTimer={() => {
            const defaultLabel = draftItems.map((d) => d.food.name_en).slice(0, 2).join(' + ');
            setLeftoverModalLabel(defaultLabel || 'Cooked Leftover');
          }}
          onOpenPackageDateCheck={() => {
            setRoute({ name: 'freshness', tab: 'dates', returnTo: 'verdict' });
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
              if (route.returnTo === 'camera') setRoute({ name: 'camera' });
              else if (route.returnTo === 'verdict' && verdict) setRoute({ name: 'verdict' });
              else setRoute({ name: 'home' });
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
            onSelectDockTab={(tab) => {
              setActiveTab(tab);
              setStatusNotice(null);
            }}
            onOpenScan={() => {
              setActiveSlot(guessCurrentMealSlot());
              setDraftItems([]);
              setStatusNotice(null);
              setRoute({ name: 'camera' });
            }}
            onTimersChanged={refreshHomeData}
          />
        </Suspense>
      ) : (
        <TodayHome
          profile={activeProfile}
          todayLogs={todayLogs}
          houseRecipes={houseRecipes}
          activeTimers={activeTimers}
          seeder={seeder}
          vision={vision}
          visionBannerDismissed={visionBannerDismissed}
          onDismissVisionBanner={() => setVisionBannerDismissed(true)}
          activeTab={activeTab}
          statusNotice={statusNotice}
          onSelectTab={(tab) => {
            setActiveTab(tab);
            setStatusNotice(null);
          }}
          onOpenProfileSwitcher={() => setSwitcherOpen(true)}
          onOpenSettings={() => {
            setStatusNotice(null);
            setRoute({ name: 'settings' });
          }}
          onOpenSearchForSlot={(slot) => {
            setActiveSlot(slot);
            setDraftItems([]);
            setStatusNotice(null);
            setRoute({ name: 'search' });
          }}
          onOpenScan={() => {
            setActiveSlot(guessCurrentMealSlot());
            setDraftItems([]);
            setStatusNotice(null);
            setRoute({ name: 'camera' });
          }}
          onQuickUseRecipe={(recipe) => {
            setActiveSlot(guessCurrentMealSlot());
            setDraftItems([]);
            void handleSelectHouseRecipe(recipe);
          }}
          onOpenManageRecipes={() => setManageRecipesOpen(true)}
          onQuickExportIcs={(timer) => void handleQuickExportIcs(timer)}
          onSaveLeftoverFromLog={(log) => {
            const label = log.items.map((it) => it.display_name).slice(0, 2).join(' + ');
            setLeftoverModalLabel(label || 'Cooked Leftover');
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
          onEditActive={() => setRoute({ name: 'onboarding', editingProfile: activeProfile })}
          onAddMember={() => setRoute({ name: 'onboarding', editingProfile: null })}
          onClose={() => setSwitcherOpen(false)}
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
          onClose={() => setManageRecipesOpen(false)}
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
            onClose={() => setLeftoverModalLabel(null)}
          />
        </Suspense>
      ) : null}
    </>
  );
}
