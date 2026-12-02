import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, User as FirebaseUser } from 'firebase/auth';
import { BossHudOverlay } from './components/BossHudOverlay';
import { BossSelectModal } from './components/BossSelectModal';
import { FailedModal } from './components/FailedModal';
import { FriendsModal, FriendsTab } from './components/FriendsModal';
import { GameHud } from './components/GameHud';
import { InviteBanner } from './components/InviteBanner';
import { LevelSelectModal } from './components/LevelSelectModal';
import { MainMenu } from './components/MainMenu';
import { MobileControls } from './components/MobileControls';
import { MultiplayerModal } from './components/MultiplayerModal';
import { PauseModal } from './components/PauseModal';
import { PowerBar } from './components/PowerBar';
import { RewardsModal } from './components/RewardsModal';
import { SettingsModal } from './components/SettingsModal';
import { ShopModal } from './components/ShopModal';
import { VictoryModal } from './components/VictoryModal';
import { MusicTrack, soundEngine } from './game/audio';
import { auth, signInWithGooglePopup, signOutFirebase } from './game/firebase';
import {
  acceptFriendRequest,
  ensurePlayerProfile,
  FriendRequestRecord,
  FriendshipRecord,
  GameInviteRecord,
  PlayerDirectoryEntry,
  PlayerProfile,
  RecentPlayerRecord,
  recordRecentTeammate,
  rejectOrCancelFriendRequest,
  removeFriendship,
  respondToGameInvitation,
  sendFriendRequest,
  sendGameInvitation,
  subscribeToSocialGraph,
  syncProfileMetadata,
} from './game/friendsService';
import {
  getSavedPlayerName,
  multiplayerClient,
  MultiplayerSnapshot,
  setSavedPlayerName,
} from './game/multiplayerClient';
import {
  CoopRoomStateSync,
  MultiplayerGameEvent,
  MultiplayerRoom,
  RemotePlayerSyncState,
  RoomMode,
} from './game/multiplayerTypes';
import { BOSS_DEFS, getBossLevelById, isBossUnlocked } from './game/bosses';
import { getCoopMissionByNumber } from './game/coopMissions';
import {
  canClaimDailyToday,
  claimAchievementReward,
  claimDailyReward,
  DEFAULT_UNLOCKED_POWERS,
  equipShopItem,
  getClaimableAchievementsCount,
  getLevelCoins,
  POWER_DEFS,
  POWER_ORDER,
  purchaseShopItem,
  reconcileUnlockedPowers,
  SHOP_ITEMS,
} from './game/economy';
import {
  enterGameMode,
  exitImmersiveMode,
  isFullscreenActive,
  requestScreenWakeLock,
  useViewportOrientation,
} from './game/fullscreen';
import { GravitySceneEngine } from './game/GravitySceneEngine';
import { LEVELS } from './game/levels';
import { installRotatedTouchScroll } from './game/rotatedTouchScroll';
import { getWorldForLevel } from './game/worlds';
import {
  computeHighestUnlocked,
  DEFAULT_SAVE,
  getCompletedCount,
  getLevelStat,
  getTotalStars,
  loadSaveData,
  writeSaveData,
} from './game/storage';
import {
  AchievementDef,
  BossId,
  DailyRewardTier,
  FailSummary,
  GamePhase,
  GameSettings,
  GravityDir,
  HudSnapshot,
  PowerId,
  SaveData,
  ShopCategory,
  ShopItem,
  VictorySummary,
} from './game/types';

const INITIAL_HUD: HudSnapshot = {
  levelId: LEVELS[0].id,
  levelNumber: LEVELS[0].number,
  levelName: LEVELS[0].name,
  objective: LEVELS[0].objective,
  score: 0,
  crystalsCollected: 0,
  totalCrystals: LEVELS[0].crystals.length,
  coinsCollected: 0,
  totalCoins: getLevelCoins(LEVELS[0]).length,
  sessionCoinsEarned: 0,
  gravity: LEVELS[0].initialGravity,
  elapsedTime: 0,
  deaths: 0,
  shields: 3,
  maxShields: 3,
  switchesActive: 0,
  totalSwitches: LEVELS[0].switches?.length ?? 0,
  portalLocked: Boolean(
    (LEVELS[0].portalUnlockSwitches && LEVELS[0].portalUnlockSwitches.length > 0) ||
      (LEVELS[0].portalRequiredCrystals && LEVELS[0].portalRequiredCrystals > 0),
  ),
  portalStatusNote: null,
  activeCueTitle: null,
  activeCueSubtitle: null,
  boss: null,
  powers: POWER_ORDER.map((id) => ({
    id,
    unlocked: DEFAULT_UNLOCKED_POWERS.includes(id),
    cooldownRemaining: 0,
    cooldownTotal: POWER_DEFS[id].cooldown,
    activeRemaining: 0,
    activeTotal: POWER_DEFS[id].duration,
  })),
  shieldActive: false,
  timeFrozen: false,
};

export default function App() {
  const mountRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<GravitySceneEngine | null>(null);
  const [saveData, setSaveData] = useState<SaveData>(() => loadSaveData());
  const saveDataRef = useRef<SaveData>(saveData);
  saveDataRef.current = saveData;

  const viewport = useViewportOrientation(saveData.settings.preferLandscape);
  const [phase, setPhase] = useState<GamePhase>('menu');
  const [activeLevelIndex, setActiveLevelIndex] = useState(0);
  const [activeBossId, setActiveBossId] = useState<BossId | null>(null);
  const activeBossIdRef = useRef<BossId | null>(null);
  activeBossIdRef.current = activeBossId;
  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [victorySummary, setVictorySummary] = useState<VictorySummary | null>(null);
  const [failSummary, setFailSummary] = useState<FailSummary | null>(null);
  const [showLevels, setShowLevels] = useState(false);
  const [showBosses, setShowBosses] = useState(false);
  const [showShop, setShowShop] = useState(false);
  const [shopInitialCategory, setShopInitialCategory] = useState<ShopCategory>('skins');
  const [showRewards, setShowRewards] = useState(false);
  const [rewardsInitialTab, setRewardsInitialTab] = useState<'daily' | 'achievements'>('daily');
  const [showSettings, setShowSettings] = useState(false);
  const [showMultiplayer, setShowMultiplayer] = useState(false);
  const [multiplayerModalMode, setMultiplayerModalMode] = useState<RoomMode>('versus');
  const [showFriends, setShowFriends] = useState(false);
  const [friendsInitialTab, setFriendsInitialTab] = useState<FriendsTab>('friends');
  const [authReady, setAuthReady] = useState(false);
  const [authUser, setAuthUser] = useState<FirebaseUser | null>(null);
  const [playerProfile, setPlayerProfile] = useState<PlayerProfile | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [friends, setFriends] = useState<FriendshipRecord[]>([]);
  const [incomingRequests, setIncomingRequests] = useState<FriendRequestRecord[]>([]);
  const [outgoingRequests, setOutgoingRequests] = useState<FriendRequestRecord[]>([]);
  const [incomingInvites, setIncomingInvites] = useState<GameInviteRecord[]>([]);
  const [outgoingInvites, setOutgoingInvites] = useState<GameInviteRecord[]>([]);
  const [recentPlayers, setRecentPlayers] = useState<RecentPlayerRecord[]>([]);
  const [inviteBannerBusy, setInviteBannerBusy] = useState(false);
  const recordedPeersRef = useRef<Set<string>>(new Set());
  const [mpSnapshot, setMpSnapshot] = useState<MultiplayerSnapshot>(() =>
    multiplayerClient.getSnapshot(),
  );
  const [playerName, setPlayerName] = useState<string>(() => getSavedPlayerName());
  const [initialJoinCode, setInitialJoinCode] = useState<string | null>(null);
  const [isMultiplayerSession, setIsMultiplayerSession] = useState(false);
  const isMultiplayerSessionRef = useRef(false);
  isMultiplayerSessionRef.current = isMultiplayerSession;
  const [isCoopSession, setIsCoopSession] = useState(false);
  const isCoopSessionRef = useRef(false);
  isCoopSessionRef.current = isCoopSession;
  const [activeCoopMissionNumber, setActiveCoopMissionNumber] = useState<number | null>(null);
  const [reconnectNowMs, setReconnectNowMs] = useState(() => Date.now());
  const [contextLost, setContextLost] = useState(false);
  const [transitionVeil, setTransitionVeil] = useState<{
    title: string;
    worldTitle?: string;
    worldSubtitle?: string;
    uiTextClass?: string;
  } | null>(null);
  const lastLaunchedWorldIdRef = useRef<string | null>(null);
  const transitionTimerRef = useRef<number | null>(null);
  const autoPausedByPortraitRef = useRef(false);
  const victoryAwardedRef = useRef(false);
  const portraitBlocked = viewport.isPortraitBlocked && saveData.settings.preferLandscape;

  const triggerTransitionVeil = useCallback(
    (
      opts?: {
        title?: string;
        worldTitle?: string;
        worldSubtitle?: string;
        uiTextClass?: string;
        durationMs?: number;
      },
    ) => {
      if (transitionTimerRef.current !== null) {
        clearTimeout(transitionTimerRef.current);
      }
      setTransitionVeil({
        title: opts?.title ?? '',
        worldTitle: opts?.worldTitle,
        worldSubtitle: opts?.worldSubtitle,
        uiTextClass: opts?.uiTextClass,
      });
      transitionTimerRef.current = window.setTimeout(() => {
        setTransitionVeil(null);
        transitionTimerRef.current = null;
      }, opts?.durationMs ?? 280);
    },
    [],
  );

  useEffect(() => {
    const cleanupRotatedScroll = installRotatedTouchScroll();
    return () => {
      cleanupRotatedScroll();
      if (transitionTimerRef.current !== null) {
        clearTimeout(transitionTimerRef.current);
      }
    };
  }, []);

  // Sync sound engine, graphics quality, and landscape/fullscreen DOM flags with settings
  useEffect(() => {
    soundEngine.setSfxVolume(saveData.settings.sfxVolume);
    soundEngine.setSfxEnabled(saveData.settings.sfxEnabled);
    soundEngine.setMusicVolume(saveData.settings.musicVolume);
    soundEngine.setMusicEnabled(saveData.settings.musicEnabled);
    engineRef.current?.setCameraMode(saveData.settings.cameraMode);
    engineRef.current?.setGraphicsQuality(saveData.settings.graphicsQuality);
    engineRef.current?.setShadowQuality(saveData.settings.shadowQuality);
    engineRef.current?.setRenderScale(saveData.settings.renderScale);
    document.documentElement.dataset.preferLandscape = String(saveData.settings.preferLandscape);
    document.documentElement.dataset.autoFullscreen = String(saveData.settings.autoFullscreen);
  }, [saveData.settings]);

  // Apply selected character skin, armor set, colors, and energy effect live
  useEffect(() => {
    engineRef.current?.setAppearance(saveData.equipped);
  }, [saveData.equipped]);

  // Sync unlocked Special Gravity Powers live
  useEffect(() => {
    engineRef.current?.setUnlockedPowers(saveData.unlockedPowers);
  }, [saveData.unlockedPowers]);

  const handleToggleFullscreen = useCallback(() => {
    soundEngine.unlock();
    soundEngine.playUiClick();
    if (viewport.isFullscreen) {
      (window as Window & { __manualFullscreenExit?: boolean }).__manualFullscreenExit = true;
      void exitImmersiveMode();
    } else {
      void enterGameMode(saveData.settings.preferLandscape);
    }
  }, [viewport.isFullscreen, saveData.settings.preferLandscape]);

  const handleVictory = useCallback((summary: VictorySummary) => {
    if (victoryAwardedRef.current) return;
    victoryAwardedRef.current = true;

    const prev = saveDataRef.current;
    const isBossArena = Boolean(summary.isBoss && activeBossIdRef.current);
    const isCampaignFinale = !isBossArena && summary.levelNumber >= LEVELS.length;
    const isMidMilestone = !isBossArena && summary.levelNumber === 50;

    const newCoinIds = summary.collectedCoinIds.filter(
      (id) => !prev.claimedCoinIds.includes(id),
    );
    const newCrystalIds = summary.collectedCrystalIds.filter(
      (id) => !prev.claimedCrystalIds.includes(id),
    );

    const collectibleCoinsEarned = newCoinIds.length * 15;
    const skippedDuplicateCoins = summary.collectedCoinIds.length - newCoinIds.length;
    const skippedDuplicateCrystals =
      summary.collectedCrystalIds.length - newCrystalIds.length;

    let isNewBest = false;
    let crystalsEarned = newCrystalIds.length;
    let firstClearBonusCoins = 0;
    let completionCoinsEarned = 0;
    let milestoneRewardText: string | null = null;
    let legendaryRewardTitle: string | null = null;
    let duplicateRewardsPrevented =
      skippedDuplicateCoins > 0 || skippedDuplicateCrystals > 0;

    let nextLevelStats = prev.levelStats;
    let nextHighestUnlocked = prev.highestUnlocked;
    let nextClaimedClearBonuses = prev.claimedClearBonuses;
    let nextClaimedStarRewards = prev.claimedStarRewards;
    let nextBossStats = prev.bossStats;
    let nextDefeatedBossIds = prev.defeatedBossIds;
    let nextCoopStats = prev.coopStats ?? {};

    let bossRewardTitle: string | null = null;
    let coopFirstClearBonus = false;
    if (summary.isCoop) {
      const prevCoop = nextCoopStats[summary.levelId];
      isNewBest = summary.totalScore > (prevCoop?.bestScore ?? 0);
      const alreadyCleared =
        Boolean(prevCoop?.completed) || prev.claimedClearBonuses.includes(summary.levelId);
      coopFirstClearBonus = !alreadyCleared;
      firstClearBonusCoins = alreadyCleared ? 0 : 120 + summary.levelNumber * 12;

      const prevRewardedStars = prev.claimedStarRewards[summary.levelId] ?? 0;
      const deltaStars = Math.max(0, summary.stars - prevRewardedStars);
      completionCoinsEarned =
        deltaStars * 30 + newCrystalIds.length * 20 + (alreadyCleared ? 40 : 60);
      crystalsEarned += alreadyCleared ? 1 : 3;
      duplicateRewardsPrevented = duplicateRewardsPrevented || alreadyCleared;

      nextCoopStats = {
        ...nextCoopStats,
        [summary.levelId]: {
          completed: true,
          bestScore: Math.max(prevCoop?.bestScore ?? 0, summary.totalScore),
          bestTime:
            prevCoop?.bestTime && prevCoop.bestTime > 0
              ? Math.min(prevCoop.bestTime, summary.elapsedTime)
              : summary.elapsedTime,
          stars: Math.max(prevCoop?.stars ?? 0, summary.stars),
          completions: (prevCoop?.completions ?? 0) + 1,
          revivesTotal: (prevCoop?.revivesTotal ?? 0) + (summary.coopRevives ?? 0),
        },
      };
      nextClaimedClearBonuses = alreadyCleared
        ? prev.claimedClearBonuses
        : [...prev.claimedClearBonuses, summary.levelId];
      nextClaimedStarRewards = {
        ...prev.claimedStarRewards,
        [summary.levelId]: Math.max(prevRewardedStars, summary.stars),
      };
    } else if (isBossArena && summary.bossId) {
      const bossDef = BOSS_DEFS.find((b) => b.id === summary.bossId);
      const prevBossStat = prev.bossStats[summary.bossId];
      isNewBest = summary.totalScore > (prevBossStat?.bestScore ?? 0);
      const alreadyDefeated =
        Boolean(prevBossStat?.defeated) || prev.defeatedBossIds.includes(summary.bossId);

      firstClearBonusCoins = !alreadyDefeated && bossDef ? bossDef.firstClearBonusCoins : 0;
      completionCoinsEarned = bossDef ? bossDef.rewardCoins : 250;
      crystalsEarned += !alreadyDefeated && bossDef
        ? bossDef.rewardCrystals
        : bossDef
          ? Math.max(1, Math.floor(bossDef.rewardCrystals / 3))
          : 2;
      duplicateRewardsPrevented = duplicateRewardsPrevented || alreadyDefeated;
      if (bossDef) {
        bossRewardTitle = alreadyDefeated
          ? `${bossDef.uniqueRewardName} (Owned in Hangar Shop)`
          : `${bossDef.uniqueRewardName} Unlocked in Hangar Shop!`;
      }

      nextBossStats = {
        ...prev.bossStats,
        [summary.bossId]: {
          defeated: true,
          bestScore: Math.max(prevBossStat?.bestScore ?? 0, summary.totalScore),
          bestTime:
            prevBossStat?.bestTime && prevBossStat.bestTime > 0
              ? Math.min(prevBossStat.bestTime, summary.elapsedTime)
              : summary.elapsedTime,
          victories: (prevBossStat?.victories ?? 0) + 1,
        },
      };
      nextDefeatedBossIds = prev.defeatedBossIds.includes(summary.bossId)
        ? prev.defeatedBossIds
        : [...prev.defeatedBossIds, summary.bossId];
    } else {
      const prevStat = getLevelStat(prev, summary.levelId);
      isNewBest = summary.totalScore > prevStat.bestScore;
      const alreadyCleared = prev.claimedClearBonuses.includes(summary.levelId);
      firstClearBonusCoins = alreadyCleared ? 0 : 60 + summary.levelNumber * 10;

      const prevRewardedStars = prev.claimedStarRewards[summary.levelId] ?? 0;
      const deltaStars = Math.max(0, summary.stars - prevRewardedStars);
      completionCoinsEarned =
        deltaStars * 25 + newCrystalIds.length * 20 + (alreadyCleared ? 15 : 25);

      if (!alreadyCleared) {
        if (summary.levelNumber === 50) {
          completionCoinsEarned += 500;
          crystalsEarned += 10;
          milestoneRewardText =
            'Omega Sanctum Conquered! Sectors 51–100 Advanced Worlds Unlocked (+500 Coins, +10 Crystals)';
        } else if (summary.levelNumber === 60) {
          completionCoinsEarned += 250;
          crystalsEarned += 5;
          milestoneRewardText =
            'Advanced Gravity Worlds Mastered (+250 Bonus Coins, +5 Crystals)';
        } else if (summary.levelNumber === 70) {
          completionCoinsEarned += 350;
          crystalsEarned += 7;
          milestoneRewardText =
            'Time Challenge Worlds Conquered (+350 Bonus Coins, +7 Crystals)';
        } else if (summary.levelNumber === 80) {
          completionCoinsEarned += 450;
          crystalsEarned += 9;
          milestoneRewardText =
            'Dark Dimension Worlds Cleared (+450 Bonus Coins, +9 Crystals)';
        } else if (summary.levelNumber === 90) {
          completionCoinsEarned += 600;
          crystalsEarned += 12;
          milestoneRewardText =
            'Extreme Challenge Overlord Vanquished — Legendary Worlds Unlocked (+600 Coins, +12 Crystals)';
        } else if (summary.levelNumber === 95) {
          completionCoinsEarned += 500;
          crystalsEarned += 10;
          milestoneRewardText =
            'Celestial Warden Defeated (+500 Bonus Coins, +10 Crystals)';
        } else if (summary.levelNumber === 99) {
          completionCoinsEarned += 750;
          crystalsEarned += 15;
          milestoneRewardText =
            'Chronos Emperor Shattered — Sector 100 Final Gate Unsealed (+750 Coins, +15 Crystals)';
        }
      }

      if (isCampaignFinale) {
        crystalsEarned += alreadyCleared ? 5 : 25;
        if (!alreadyCleared) {
          completionCoinsEarned += 1500;
          legendaryRewardTitle =
            'Aetherion Sovereign Suit & Celestial Ascendancy Aura Unlocked (+1,500 Coins, +25 Crystals)';
        } else {
          legendaryRewardTitle =
            'Aetherion Sovereign Suit & Celestial Ascendancy Aura';
        }
      }
      duplicateRewardsPrevented = duplicateRewardsPrevented || alreadyCleared;

      nextLevelStats = {
        ...prev.levelStats,
        [summary.levelId]: {
          completed: true,
          bestScore: Math.max(prevStat.bestScore, summary.totalScore),
          bestCrystals: Math.max(prevStat.bestCrystals, summary.crystalsCollected),
          bestTime:
            prevStat.bestTime > 0
              ? Math.min(prevStat.bestTime, summary.elapsedTime)
              : summary.elapsedTime,
          stars: Math.max(prevStat.stars, summary.stars),
        },
      };
      nextHighestUnlocked = computeHighestUnlocked(
        nextLevelStats,
        Math.max(prev.highestUnlocked, summary.levelNumber + 1),
      );
      nextClaimedClearBonuses = alreadyCleared
        ? prev.claimedClearBonuses
        : [...prev.claimedClearBonuses, summary.levelId];
      nextClaimedStarRewards = {
        ...prev.claimedStarRewards,
        [summary.levelId]: Math.max(prevRewardedStars, summary.stars),
      };
    }

    const coinsEarned =
      collectibleCoinsEarned + firstClearBonusCoins + completionCoinsEarned;

    const mergedGravityDirs = Array.from(
      new Set([...prev.stats.usedGravityDirs, ...summary.usedGravityDirs]),
    );

    const draftSave: SaveData = {
      ...prev,
      coins: prev.coins + coinsEarned,
      crystals: prev.crystals + crystalsEarned,
      highestUnlocked: nextHighestUnlocked,
      levelStats: nextLevelStats,
      bossStats: nextBossStats,
      coopStats: nextCoopStats,
      defeatedBossIds: nextDefeatedBossIds,
      claimedClearBonuses: nextClaimedClearBonuses,
      claimedStarRewards: nextClaimedStarRewards,
      claimedCoinIds:
        newCoinIds.length > 0
          ? [...prev.claimedCoinIds, ...newCoinIds]
          : prev.claimedCoinIds,
      claimedCrystalIds:
        newCrystalIds.length > 0
          ? [...prev.claimedCrystalIds, ...newCrystalIds]
          : prev.claimedCrystalIds,
      stats: {
        totalCoinsCollected: prev.stats.totalCoinsCollected + newCoinIds.length,
        totalCoinsEarned: prev.stats.totalCoinsEarned + coinsEarned,
        totalCrystalsCollected:
          prev.stats.totalCrystalsCollected + newCrystalIds.length,
        totalGravityShifts: prev.stats.totalGravityShifts + summary.gravityShiftsUsed,
        zeroDeathClears:
          prev.stats.zeroDeathClears + (summary.deaths === 0 ? 1 : 0),
        usedGravityDirs: mergedGravityDirs,
      },
    };

    const reconciled = reconcileUnlockedPowers(draftSave);
    const updated: SaveData = {
      ...draftSave,
      unlockedPowers: reconciled.unlockedPowers,
      ownedItemIds: reconciled.ownedItemIds,
    };

    const prevClaimable = getClaimableAchievementsCount(prev);
    const nextClaimable = getClaimableAchievementsCount(updated);
    const newlyUnlockedAchievements = Math.max(0, nextClaimable - prevClaimable);

    writeSaveData(updated);
    saveDataRef.current = updated;
    setSaveData(updated);

    if (newlyUnlockedAchievements > 0) {
      window.setTimeout(() => {
        soundEngine.playAchievementUnlock();
      }, 280);
    }

    setVictorySummary({
      ...summary,
      isBossArena,
      isMidMilestone,
      isCampaignFinale,
      coopFirstClearBonus,
      bossRewardTitle,
      legendaryRewardTitle,
      milestoneRewardText,
      isNewBest,
      coinsEarned,
      crystalsEarned,
      firstClearBonusCoins,
      collectibleCoinsEarned,
      completionCoinsEarned,
      duplicateRewardsPrevented,
      newlyUnlockedAchievements,
      newlyUnlockedPowers: reconciled.newlyUnlocked,
    });
    setFailSummary(null);
    setPhase('victory');
  }, []);

  const handleFailed = useCallback((summary: FailSummary) => {
    setVictorySummary(null);
    setFailSummary(summary);
    setPhase('failed');
  }, []);

  const launchLevel = useCallback(
    (levelIndex: number) => {
      const safeIdx = Math.max(0, Math.min(LEVELS.length - 1, levelIndex));
      const level = LEVELS[safeIdx] ?? LEVELS[0];
      soundEngine.unlock();
      soundEngine.playUiClick();

      if (saveData.settings.autoFullscreen) {
        void enterGameMode(saveData.settings.preferLandscape);
      } else {
        void requestScreenWakeLock();
      }

      victoryAwardedRef.current = false;
      autoPausedByPortraitRef.current = false;
      activeBossIdRef.current = null;
      setIsMultiplayerSession(false);
      setIsCoopSession(false);
      setActiveCoopMissionNumber(null);
      engineRef.current?.setMultiplayerActive(false);
      engineRef.current?.setCoopMode(false, 0, null);
      setActiveBossId(null);
      setActiveLevelIndex(safeIdx);
      setVictorySummary(null);
      setFailSummary(null);
      setShowLevels(false);
      setShowBosses(false);
      setShowShop(false);
      setShowRewards(false);
      setShowSettings(false);
      setShowMultiplayer(false);
      setShowFriends(false);
      const world = getWorldForLevel(level.number, level.id);
      const isNewWorld = lastLaunchedWorldIdRef.current !== world.id;
      lastLaunchedWorldIdRef.current = world.id;
      engineRef.current?.loadLevel(level, false);
      triggerTransitionVeil({
        title: `SECTOR ${String(level.number).padStart(2, '0')} · ${level.name.toUpperCase()}`,
        worldTitle: `WORLD ${String(world.number).padStart(2, '0')} · ${world.name.toUpperCase()}`,
        worldSubtitle: isNewWorld ? world.subtitle : undefined,
        uiTextClass: world.uiTextClass,
        durationMs: isNewWorld ? 720 : 320,
      });
      engineRef.current?.setPhase('playing');
      setPhase('playing');
    },
    [saveData.settings.autoFullscreen, saveData.settings.preferLandscape, triggerTransitionVeil],
  );

  const launchMultiplayerLevel = useCallback(
    (
      levelNumber: number,
      mode: RoomMode = 'versus',
      room?: MultiplayerRoom | null,
      coopState?: CoopRoomStateSync | null,
      elapsedOffset = 0,
    ) => {
      const isCoop = mode === 'coop';
      const coopMission = isCoop ? getCoopMissionByNumber(levelNumber) : null;
      const idx = LEVELS.findIndex((l) => l.number === levelNumber);
      const safeIdx = idx >= 0 ? idx : 0;
      const level = coopMission ?? LEVELS[safeIdx] ?? LEVELS[0];
      soundEngine.unlock();
      soundEngine.playUiClick();

      if (saveData.settings.autoFullscreen) {
        void enterGameMode(saveData.settings.preferLandscape);
      } else {
        void requestScreenWakeLock();
      }

      victoryAwardedRef.current = false;
      autoPausedByPortraitRef.current = false;
      activeBossIdRef.current = null;
      setActiveBossId(null);
      if (isCoop) {
        setActiveCoopMissionNumber(level.number);
      } else {
        setActiveCoopMissionNumber(null);
        setActiveLevelIndex(safeIdx);
      }
      setVictorySummary(null);
      setFailSummary(null);
      setShowLevels(false);
      setShowBosses(false);
      setShowShop(false);
      setShowRewards(false);
      setShowSettings(false);
      setShowMultiplayer(false);
      setShowFriends(false);
      setIsMultiplayerSession(true);
      setIsCoopSession(isCoop);

      const snap = multiplayerClient.getSnapshot();
      const activeRoom = room ?? snap.room;
      const localClientId = snap.clientId;
      const spawnIdx: 0 | 1 =
        isCoop &&
        activeRoom &&
        localClientId &&
        activeRoom.members.findIndex((m) => m.clientId === localClientId) === 1
          ? 1
          : 0;

      const world = getWorldForLevel(level.number, level.id);
      lastLaunchedWorldIdRef.current = world.id;
      engineRef.current?.setMultiplayerActive(true);
      engineRef.current?.setCoopMode(isCoop, spawnIdx, localClientId);
      engineRef.current?.loadLevel(level, false);
      if (isCoop && coopState) {
        engineRef.current?.applyCoopStateSync(coopState);
      }
      if (elapsedOffset > 0) {
        engineRef.current?.restoreElapsedTime(elapsedOffset);
      }
      triggerTransitionVeil({
        title: isCoop
          ? `CO-OP MISSION ${String(level.number).padStart(2, '0')} · ${level.name.toUpperCase()}`
          : `ONLINE MATCH · SECTOR ${String(level.number).padStart(2, '0')}`,
        worldTitle: `WORLD ${String(world.number).padStart(2, '0')} · ${world.name.toUpperCase()}`,
        worldSubtitle: isCoop ? level.subtitle : level.name,
        uiTextClass: world.uiTextClass,
        durationMs: 650,
      });
      engineRef.current?.setPhase('playing');
      setPhase('playing');
    },
    [saveData.settings.autoFullscreen, saveData.settings.preferLandscape, triggerTransitionVeil],
  );

  const launchBossLevel = useCallback(
    (bossId: BossId) => {
      const level = getBossLevelById(bossId);
      if (!level) return;
      soundEngine.unlock();
      soundEngine.playUiClick();

      if (saveData.settings.autoFullscreen) {
        void enterGameMode(saveData.settings.preferLandscape);
      } else {
        void requestScreenWakeLock();
      }

      victoryAwardedRef.current = false;
      autoPausedByPortraitRef.current = false;
      setIsMultiplayerSession(false);
      setIsCoopSession(false);
      setActiveCoopMissionNumber(null);
      engineRef.current?.setMultiplayerActive(false);
      engineRef.current?.setCoopMode(false, 0, null);
      activeBossIdRef.current = bossId;
      setActiveBossId(bossId);
      setVictorySummary(null);
      setFailSummary(null);
      setShowLevels(false);
      setShowBosses(false);
      setShowShop(false);
      setShowRewards(false);
      setShowSettings(false);
      setShowMultiplayer(false);
      setShowFriends(false);
      const world = getWorldForLevel(level.number, level.id);
      lastLaunchedWorldIdRef.current = world.id;
      engineRef.current?.loadLevel(level, false);
      triggerTransitionVeil({
        title: `BOSS ARENA · ${level.boss?.name ?? level.name.toUpperCase()}`,
        worldTitle: `WORLD ${String(world.number).padStart(2, '0')} · ${world.name.toUpperCase()}`,
        worldSubtitle: world.subtitle,
        uiTextClass: world.uiTextClass,
        durationMs: 650,
      });
      engineRef.current?.setPhase('playing');
      setPhase('playing');
    },
    [saveData.settings.autoFullscreen, saveData.settings.preferLandscape, triggerTransitionVeil],
  );

  const handleRestart = useCallback(() => {
    soundEngine.unlock();
    soundEngine.playUiClick();
    if (isCoopSessionRef.current) {
      multiplayerClient.restartCoopMission();
      return;
    }
    if (saveData.settings.autoFullscreen) {
      void enterGameMode(saveData.settings.preferLandscape);
    }
    victoryAwardedRef.current = false;
    autoPausedByPortraitRef.current = false;
    setVictorySummary(null);
    setFailSummary(null);
    triggerTransitionVeil();
    engineRef.current?.resetLevelState(false);
    engineRef.current?.setPhase('playing');
    setPhase('playing');
  }, [saveData.settings.autoFullscreen, saveData.settings.preferLandscape, triggerTransitionVeil]);

  const handlePause = useCallback(() => {
    soundEngine.playUiClick();
    autoPausedByPortraitRef.current = false;
    engineRef.current?.setPhase('paused');
    setPhase('paused');
  }, []);

  const handleResume = useCallback(() => {
    soundEngine.unlock();
    soundEngine.playUiClick();
    if (saveData.settings.autoFullscreen) {
      void enterGameMode(saveData.settings.preferLandscape);
    } else {
      void requestScreenWakeLock();
    }
    autoPausedByPortraitRef.current = false;
    engineRef.current?.setPhase('playing');
    setPhase('playing');
  }, [saveData.settings.autoFullscreen, saveData.settings.preferLandscape]);

  const handleMainMenu = useCallback(() => {
    soundEngine.playUiClick();
    victoryAwardedRef.current = false;
    activeBossIdRef.current = null;
    setIsMultiplayerSession(false);
    setIsCoopSession(false);
    setActiveCoopMissionNumber(null);
    engineRef.current?.setMultiplayerActive(false);
    engineRef.current?.setCoopMode(false, 0, null);
    setActiveBossId(null);
    setVictorySummary(null);
    setFailSummary(null);
    setShowLevels(false);
    setShowBosses(false);
    setShowShop(false);
    setShowRewards(false);
    setShowSettings(false);
    setShowMultiplayer(false);
    setShowFriends(false);
    triggerTransitionVeil();
    engineRef.current?.loadLevel(LEVELS[0], true);
    engineRef.current?.setPhase('menu');
    setPhase('menu');
  }, [triggerTransitionVeil]);

  const handleLeaveMultiplayerMatch = useCallback(() => {
    multiplayerClient.leaveRoom();
    handleMainMenu();
  }, [handleMainMenu]);

  const handleReturnToMultiplayerRoom = useCallback(() => {
    soundEngine.playUiClick();
    multiplayerClient.returnToLobby();
  }, []);

  const handleJoystickMove = useCallback((x: number, y: number) => {
    engineRef.current?.setJoystick(x, y);
  }, []);

  const handleShiftGravity = useCallback((dir: GravityDir) => {
    engineRef.current?.shiftGravity(dir);
  }, []);

  const handleJump = useCallback(() => {
    engineRef.current?.triggerJump();
  }, []);

  const handleTriggerPower = useCallback((id: PowerId) => {
    engineRef.current?.triggerPower(id);
  }, []);

  const callbacksRef = useRef({
    onHudUpdate: setHud,
    onVictory: handleVictory,
    onFailed: handleFailed,
    onPauseRequest: handlePause,
    onRestartRequest: handleRestart,
    onContextLost: setContextLost,
    onLocalSyncState: (state: Omit<RemotePlayerSyncState, 'clientId' | 'name'>) => {
      if (isMultiplayerSessionRef.current) {
        multiplayerClient.sendPlayerState(state);
      }
    },
    onLocalSyncEvent: (ev: MultiplayerGameEvent) => {
      if (isMultiplayerSessionRef.current) {
        multiplayerClient.sendPlayerEvent(ev);
      }
    },
    onCoopSwitchesHeld: (held: string[], latched: string[]) => {
      if (isCoopSessionRef.current) {
        multiplayerClient.sendCoopSwitchesHeld(held, latched);
      }
    },
    onCoopCollect: (kind: 'crystal' | 'coin', id: string, value?: number) => {
      if (isCoopSessionRef.current) {
        multiplayerClient.sendCoopCollect(kind, id, value);
      }
    },
    onCoopDowned: (pos: { x: number; y: number; z: number }) => {
      if (isCoopSessionRef.current) {
        multiplayerClient.sendCoopDowned(pos);
      }
    },
    onCoopReviveTeammate: (targetClientId?: string) => {
      if (isCoopSessionRef.current) {
        multiplayerClient.sendCoopRevive(targetClientId);
      }
    },
    onCoopPortalState: (atPortal: boolean) => {
      if (isCoopSessionRef.current) {
        multiplayerClient.sendCoopPortalState(atPortal);
      }
    },
  });

  callbacksRef.current = {
    onHudUpdate: setHud,
    onVictory: handleVictory,
    onFailed: handleFailed,
    onPauseRequest: handlePause,
    onRestartRequest: handleRestart,
    onContextLost: setContextLost,
    onLocalSyncState: (state: Omit<RemotePlayerSyncState, 'clientId' | 'name'>) => {
      if (isMultiplayerSessionRef.current) {
        multiplayerClient.sendPlayerState(state);
      }
    },
    onLocalSyncEvent: (ev: MultiplayerGameEvent) => {
      if (isMultiplayerSessionRef.current) {
        multiplayerClient.sendPlayerEvent(ev);
      }
    },
    onCoopSwitchesHeld: (held: string[], latched: string[]) => {
      if (isCoopSessionRef.current) {
        multiplayerClient.sendCoopSwitchesHeld(held, latched);
      }
    },
    onCoopCollect: (kind: 'crystal' | 'coin', id: string, value?: number) => {
      if (isCoopSessionRef.current) {
        multiplayerClient.sendCoopCollect(kind, id, value);
      }
    },
    onCoopDowned: (pos: { x: number; y: number; z: number }) => {
      if (isCoopSessionRef.current) {
        multiplayerClient.sendCoopDowned(pos);
      }
    },
    onCoopReviveTeammate: (targetClientId?: string) => {
      if (isCoopSessionRef.current) {
        multiplayerClient.sendCoopRevive(targetClientId);
      }
    },
    onCoopPortalState: (atPortal: boolean) => {
      if (isCoopSessionRef.current) {
        multiplayerClient.sendCoopPortalState(atPortal);
      }
    },
  };

  // Mount Three.js engine once in isolated container
  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    const engine = new GravitySceneEngine(mount, {
      onHudUpdate: (snap) => callbacksRef.current.onHudUpdate(snap),
      onVictory: (sum) => callbacksRef.current.onVictory(sum),
      onFailed: (sum) => callbacksRef.current.onFailed(sum),
      onPauseRequest: () => callbacksRef.current.onPauseRequest(),
      onRestartRequest: () => callbacksRef.current.onRestartRequest(),
      onContextLost: (lost) => callbacksRef.current.onContextLost(lost),
      onLocalSyncState: (st) => callbacksRef.current.onLocalSyncState(st),
      onLocalSyncEvent: (ev) => callbacksRef.current.onLocalSyncEvent(ev),
      onCoopSwitchesHeld: (held, latched) =>
        callbacksRef.current.onCoopSwitchesHeld(held, latched),
      onCoopCollect: (kind, id, val) =>
        callbacksRef.current.onCoopCollect(kind, id, val),
      onCoopDowned: (pos) => callbacksRef.current.onCoopDowned(pos),
      onCoopReviveTeammate: (tid) =>
        callbacksRef.current.onCoopReviveTeammate(tid),
      onCoopPortalState: (atPortal) =>
        callbacksRef.current.onCoopPortalState(atPortal),
    });

    engine.setCameraMode(saveData.settings.cameraMode);
    engine.setGraphicsQuality(saveData.settings.graphicsQuality);
    engine.setShadowQuality(saveData.settings.shadowQuality);
    engine.setRenderScale(saveData.settings.renderScale);
    engine.setAppearance(saveData.equipped);
    engine.setUnlockedPowers(saveData.unlockedPowers);
    engineRef.current = engine;

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Subscribe to WebSocket multiplayer state, Co-op sync, reconnect & invite deep-link (?room=XXXXXX)
  useEffect(() => {
    const unsubSnap = multiplayerClient.subscribe(setMpSnapshot);
    const unsubPeerState = multiplayerClient.onPeerState((state) => {
      engineRef.current?.setRemotePlayerState(state);
    });
    const unsubPeerEvent = multiplayerClient.onPeerEvent(({ event }) => {
      engineRef.current?.triggerRemotePlayerEvent(event);
    });
    const unsubStart = multiplayerClient.onGameStarted(
      ({ levelNumber, mode, room, coopState }) => {
        launchMultiplayerLevel(levelNumber, mode, room, coopState, 0);
      },
    );
    const unsubRejoin = multiplayerClient.onGameRejoined(
      ({ levelNumber, mode, elapsedTime, room, coopState }) => {
        launchMultiplayerLevel(levelNumber, mode, room, coopState, elapsedTime);
      },
    );
    const unsubCoopSync = multiplayerClient.onCoopStateSync((coopState) => {
      engineRef.current?.applyCoopStateSync(coopState);
    });
    const unsubCoopCompleted = multiplayerClient.onCoopMissionCompleted(
      ({ room, coopState, sharedTimeSeconds, stars }) => {
        const myId = multiplayerClient.getSnapshot().clientId;
        const partner = room.members.find((m) => m.clientId !== myId);
        engineRef.current?.triggerCoopVictory(
          sharedTimeSeconds,
          stars,
          partner?.name ?? null,
          coopState.revivesCount,
          coopState.completedSyncGroups.length,
        );
      },
    );
    const unsubCoopBothDowned = multiplayerClient.onCoopBothDowned(() => {
      engineRef.current?.triggerCoopBothDowned(
        'Both pilots entered stasis collapse! Retry the mission together.',
      );
    });
    const unsubCoopRestarted = multiplayerClient.onCoopMissionRestarted(
      ({ levelNumber, room, coopState }) => {
        launchMultiplayerLevel(levelNumber, room.mode, room, coopState, 0);
      },
    );
    const unsubReturn = multiplayerClient.onReturnedToLobby((room) => {
      victoryAwardedRef.current = false;
      activeBossIdRef.current = null;
      setIsMultiplayerSession(false);
      setIsCoopSession(false);
      setActiveCoopMissionNumber(null);
      setMultiplayerModalMode(room.mode);
      engineRef.current?.setMultiplayerActive(false);
      engineRef.current?.setCoopMode(false, 0, null);
      setActiveBossId(null);
      setVictorySummary(null);
      setFailSummary(null);
      engineRef.current?.loadLevel(LEVELS[0], true);
      engineRef.current?.setPhase('menu');
      setPhase('menu');
      setShowMultiplayer(true);
    });

    const params = new URLSearchParams(window.location.search);
    const inviteCode = params.get('room');
    if (inviteCode && /^\d{6}$/.test(inviteCode)) {
      setInitialJoinCode(inviteCode);
      setShowMultiplayer(true);
      void multiplayerClient.connect().catch(() => {
        // handled in MultiplayerModal status
      });
    } else if (multiplayerClient.hasReconnectSession()) {
      void multiplayerClient.connect().catch(() => {
        // automatic reconnect attempt if session saved
      });
    }

    return () => {
      unsubSnap();
      unsubPeerState();
      unsubPeerEvent();
      unsubStart();
      unsubRejoin();
      unsubCoopSync();
      unsubCoopCompleted();
      unsubCoopBothDowned();
      unsubCoopRestarted();
      unsubReturn();
    };
  }, [launchMultiplayerLevel]);

  // 1s ticker for reconnect grace countdown banner
  useEffect(() => {
    if (!mpSnapshot.peerReconnecting) return;
    setReconnectNowMs(Date.now());
    const id = window.setInterval(() => setReconnectNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [mpSnapshot.peerReconnecting]);

  // Keep peer character rig cleared if partner permanently leaves during active match
  useEffect(() => {
    if (!isMultiplayerSession) return;
    const room = mpSnapshot.room;
    if (!room || room.members.length < 2) {
      engineRef.current?.clearRemotePlayer();
    }
  }, [isMultiplayerSession, mpSnapshot.room]);

  // Firebase Auth -> Player Profile + Firestore Social Subscriptions + WS Presence Auth
  useEffect(() => {
    let unsubSocial: (() => void) | null = null;
    let cancelled = false;

    const unsubAuth = onAuthStateChanged(auth, (user) => {
      if (unsubSocial) {
        unsubSocial();
        unsubSocial = null;
      }
      setAuthUser(user);
      setAuthReady(true);

      if (!user) {
        setPlayerProfile(null);
        setProfileLoading(false);
        setFriends([]);
        setIncomingRequests([]);
        setOutgoingRequests([]);
        setIncomingInvites([]);
        setOutgoingInvites([]);
        setRecentPlayers([]);
        multiplayerClient.setAuthProvider(null);
        return;
      }

      setProfileLoading(true);
      void ensurePlayerProfile(
        user,
        getSavedPlayerName(),
        saveDataRef.current.equipped.skinId,
      )
        .then(async (prof) => {
          if (cancelled) return;
          setPlayerProfile(prof);
          setProfileLoading(false);

          multiplayerClient.setAuthProvider(async () => {
            const cur = auth.currentUser;
            if (!cur) return null;
            const idToken = await cur.getIdToken();
            return {
              idToken,
              playerId: prof.playerId,
              callsign: getSavedPlayerName(),
            };
          });

          const idToken = await user.getIdToken();
          void multiplayerClient.authenticateWithFirebase(
            idToken,
            prof.playerId,
            prof.callsign,
          );

          unsubSocial = subscribeToSocialGraph(prof.uid, {
            onFriends: setFriends,
            onIncomingRequests: setIncomingRequests,
            onOutgoingRequests: setOutgoingRequests,
            onIncomingInvites: setIncomingInvites,
            onOutgoingInvites: setOutgoingInvites,
            onRecentPlayers: setRecentPlayers,
            onError: () => {
              // surfaced cleanly by Firestore error handler
            },
          });
        })
        .catch(() => {
          if (!cancelled) {
            setProfileLoading(false);
          }
        });
    });

    const unsubInvitePush = multiplayerClient.onLiveGameInvite(() => {
      soundEngine.playUiClick();
    });
    const unsubSocialPush = multiplayerClient.onSocialPush(() => {
      soundEngine.playUiClick();
    });

    return () => {
      cancelled = true;
      unsubAuth();
      unsubInvitePush();
      unsubSocialPush();
      if (unsubSocial) unsubSocial();
    };
  }, []);

  // Broadcast Online / In-Game presence whenever phase or level changes
  useEffect(() => {
    if (!playerProfile) return;
    const isInGame = phase === 'playing' || phase === 'paused';
    const lvlNum =
      (activeBossId ? getBossLevelById(activeBossId)?.number : null) ??
      LEVELS[activeLevelIndex]?.number ??
      1;
    multiplayerClient.updatePresence(
      isInGame ? 'in-game' : 'online',
      isInGame ? lvlNum : undefined,
      playerName,
    );
  }, [playerProfile, phase, activeLevelIndex, activeBossId, playerName]);

  // Sync callsign or equipped suit changes to Firestore profile
  useEffect(() => {
    if (!playerProfile) return;
    if (
      playerProfile.callsign === playerName &&
      playerProfile.equippedSkinId === saveData.equipped.skinId
    ) {
      return;
    }
    void syncProfileMetadata(playerProfile, playerName, saveData.equipped.skinId)
      .then((updated) => setPlayerProfile(updated))
      .catch(() => {
        // non-fatal sync retry on next change
      });
  }, [playerProfile, playerName, saveData.equipped.skinId]);

  // Record recent multiplayer teammates automatically when matched in a room
  useEffect(() => {
    if (!playerProfile || !mpSnapshot.room) return;
    const room = mpSnapshot.room;
    for (const m of room.members) {
      if (!m.uid || !m.playerId || m.uid === playerProfile.uid) continue;
      const recordKey = `${room.code}:${m.uid}`;
      if (recordedPeersRef.current.has(recordKey)) continue;
      recordedPeersRef.current.add(recordKey);
      void recordRecentTeammate(playerProfile.uid, {
        uid: m.uid,
        playerId: m.playerId,
        callsign: m.name,
        skinId: m.appearance.skinId,
        levelNumber: room.levelNumber,
        roomCode: room.code,
      });
    }
  }, [playerProfile, mpSnapshot.room]);

  const continueIndex = Math.max(
    0,
    Math.min(LEVELS.length - 1, saveData.highestUnlocked - 1),
  );
  const continueLevel = LEVELS[continueIndex] ?? LEVELS[0];

  // Unlock Web Audio and keep WakeLock active on user interaction (no random tap fullscreen hijack)
  useEffect(() => {
    const onPointerUp = () => {
      soundEngine.unlock();
      if (isFullscreenActive() || phase === 'playing') {
        void requestScreenWakeLock();
      }
    };
    window.addEventListener('pointerup', onPointerUp, { passive: true });
    return () => window.removeEventListener('pointerup', onPointerUp);
  }, [phase]);

  // Auto-pause on visibilitychange (tab/app switch), suspend/resume audio, and re-acquire WakeLock on return
  useEffect(() => {
    const onVisibilityChange = () => {
      soundEngine.setAppHidden(document.hidden);
      if (document.hidden) {
        if (phase === 'playing') {
          autoPausedByPortraitRef.current = false;
          engineRef.current?.setPhase('paused');
          setPhase('paused');
        }
      } else if (saveData.settings.autoFullscreen || phase === 'playing') {
        void requestScreenWakeLock();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, [phase, saveData.settings.autoFullscreen]);

  // Pause game while in portrait orientation and resume automatically when rotated back to landscape
  useEffect(() => {
    (window as Window & { gamePaused?: boolean }).gamePaused =
      portraitBlocked || phase === 'paused';
    if (portraitBlocked && phase === 'playing') {
      autoPausedByPortraitRef.current = true;
      engineRef.current?.setPhase('paused');
      setPhase('paused');
    } else if (!portraitBlocked && autoPausedByPortraitRef.current) {
      autoPausedByPortraitRef.current = false;
      if (!document.hidden && phase === 'paused') {
        engineRef.current?.setPhase('playing');
        setPhase('playing');
      }
    }
  }, [portraitBlocked, phase]);

  const anyModalOpen =
    showLevels ||
    showBosses ||
    showShop ||
    showRewards ||
    showSettings ||
    showMultiplayer ||
    showFriends;

  // Suspend background WebGL rendering while fullscreen modals (such as Shop 3D preview) are open
  useEffect(() => {
    engineRef.current?.setRenderSuspended(anyModalOpen);
  }, [anyModalOpen]);

  // Route adaptive background music track across menu, gameplay, boss battles, and victory
  useEffect(() => {
    let track: MusicTrack = 'menu';
    if (phase === 'victory') {
      track = 'victory';
    } else if (phase === 'failed') {
      track = 'silent';
    } else if (phase === 'playing' || phase === 'paused') {
      track = activeBossId || LEVELS[activeLevelIndex]?.boss ? 'boss' : 'gameplay';
    } else {
      track = 'menu';
    }
    const mutedOrFiltered = phase === 'paused' || anyModalOpen || portraitBlocked;
    soundEngine.setMusicTrack(track, mutedOrFiltered);
  }, [phase, activeBossId, anyModalOpen, portraitBlocked]);

  // Keyboard shortcuts for Menu / Pause / Modals
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (portraitBlocked) return;
      if (anyModalOpen) {
        if (e.code === 'Escape') {
          e.preventDefault();
          setShowLevels(false);
          setShowBosses(false);
          setShowShop(false);
          setShowRewards(false);
          setShowSettings(false);
          setShowMultiplayer(false);
          setShowFriends(false);
        }
        return;
      }
      if (phase === 'menu') {
        const activeTag = document.activeElement?.tagName;
        if (
          activeTag === 'BUTTON' ||
          activeTag === 'INPUT' ||
          activeTag === 'A' ||
          document.activeElement?.getAttribute('role') === 'button'
        ) {
          return;
        }
        if (e.code === 'Enter' || e.code === 'Space') {
          e.preventDefault();
          launchLevel(continueIndex);
        }
      } else if (phase === 'paused') {
        if (e.code === 'Escape') {
          e.preventDefault();
          handleResume();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [phase, anyModalOpen, launchLevel, continueIndex, handleResume, portraitBlocked]);

  const updateSettings = (patch: Partial<GameSettings>) => {
    soundEngine.unlock();
    soundEngine.playUiClick();
    setSaveData((prev) => {
      const next: SaveData = {
        ...prev,
        settings: { ...prev.settings, ...patch },
      };
      writeSaveData(next);
      return next;
    });
  };

  const resetProgress = () => {
    soundEngine.playUiClick();
    const fresh = structuredClone(DEFAULT_SAVE);
    fresh.settings = { ...saveData.settings };
    writeSaveData(fresh);
    saveDataRef.current = fresh;
    setSaveData(fresh);
  };

  const toggleMute = () => {
    const currentlyOn = saveData.settings.sfxEnabled || saveData.settings.musicEnabled;
    const nextEnabled = !currentlyOn;
    updateSettings({
      sfxEnabled: nextEnabled,
      musicEnabled: nextEnabled,
      ...(nextEnabled && saveData.settings.sfxVolume <= 0.01 ? { sfxVolume: 0.75 } : {}),
      ...(nextEnabled && saveData.settings.musicVolume <= 0.01 ? { musicVolume: 0.45 } : {}),
    });
  };

  const handlePurchaseItem = (item: ShopItem): { ok: boolean; reason?: string } => {
    soundEngine.unlock();
    const res = purchaseShopItem(saveDataRef.current, item);
    if (!res.ok) {
      return { ok: false, reason: res.reason };
    }
    soundEngine.playPurchase();
    writeSaveData(res.updated);
    saveDataRef.current = res.updated;
    setSaveData(res.updated);
    return { ok: true };
  };

  const handleEquipItem = (item: ShopItem): void => {
    soundEngine.unlock();
    const updated = equipShopItem(saveDataRef.current, item);
    soundEngine.playEquip();
    writeSaveData(updated);
    saveDataRef.current = updated;
    setSaveData(updated);
    if (mpSnapshot.room) {
      multiplayerClient.updateProfile(playerName, updated.equipped);
    }
  };

  const handleChangePlayerName = (nextName: string) => {
    const cleaned = setSavedPlayerName(nextName);
    setPlayerName(cleaned);
    if (mpSnapshot.room) {
      multiplayerClient.updateProfile(cleaned, saveDataRef.current.equipped);
    }
  };

  const handleClaimDaily = (): DailyRewardTier | null => {
    soundEngine.unlock();
    const res = claimDailyReward(saveDataRef.current);
    if (!res) return null;
    soundEngine.playRewardClaim();
    writeSaveData(res.updated);
    saveDataRef.current = res.updated;
    setSaveData(res.updated);
    return res.claimed;
  };

  const handleClaimAchievement = (achId: string): AchievementDef | null => {
    soundEngine.unlock();
    const res = claimAchievementReward(saveDataRef.current, achId);
    if (!res) return null;
    soundEngine.playRewardClaim();
    writeSaveData(res.updated);
    saveDataRef.current = res.updated;
    setSaveData(res.updated);
    return res.achievement;
  };

  const handleSignInWithGoogle = async () => {
    soundEngine.unlock();
    soundEngine.playUiClick();
    await signInWithGooglePopup();
  };

  const handleSignOut = async () => {
    soundEngine.playUiClick();
    multiplayerClient.setAuthProvider(null);
    await signOutFirebase();
    setPlayerProfile(null);
  };

  const ensureActiveWaitingRoomCode = useCallback(async (): Promise<{
    code: string;
    levelNumber: number;
  }> => {
    const currentSnap = multiplayerClient.getSnapshot();
    if (
      currentSnap.room &&
      currentSnap.room.status === 'waiting' &&
      currentSnap.room.members.length < 2
    ) {
      return {
        code: currentSnap.room.code,
        levelNumber: currentSnap.room.levelNumber,
      };
    }

    const modeToUse: RoomMode = multiplayerModalMode === 'coop' ? 'coop' : 'versus';
    const fallbackLevelNum =
      modeToUse === 'coop'
        ? 1
        : LEVELS[
            Math.max(0, Math.min(LEVELS.length - 1, saveDataRef.current.highestUnlocked - 1))
          ]?.number ?? 1;

    const sent = await multiplayerClient.createRoom(
      playerName,
      saveDataRef.current.equipped,
      fallbackLevelNum,
      modeToUse,
    );
    if (!sent) {
      throw new Error('Could not connect to multiplayer server to create a room.');
    }

    const createdRoom = await new Promise<{ code: string; levelNumber: number }>(
      (resolve, reject) => {
        const timeout = window.setTimeout(() => {
          unsub();
          reject(new Error('Timed out creating multiplayer room.'));
        }, 5000);
        const unsub = multiplayerClient.subscribe((snap) => {
          if (snap.room && snap.room.status === 'waiting') {
            window.clearTimeout(timeout);
            unsub();
            resolve({ code: snap.room.code, levelNumber: snap.room.levelNumber });
          } else if (snap.lastError) {
            window.clearTimeout(timeout);
            unsub();
            reject(new Error(snap.lastError));
          }
        });
      },
    );
    return createdRoom;
  }, [playerName, multiplayerModalMode]);

  const handleInviteFriendToRoom = useCallback(
    async (friendUid: string) => {
      if (!playerProfile) {
        throw new Error('Please sign in first to invite friends.');
      }
      const room = await ensureActiveWaitingRoomCode();
      await sendGameInvitation(playerProfile, friendUid, room.code, room.levelNumber);
    },
    [playerProfile, ensureActiveWaitingRoomCode],
  );

  const handleAcceptGameInvite = useCallback(
    async (invite: GameInviteRecord) => {
      soundEngine.unlock();
      soundEngine.playUiClick();
      setInviteBannerBusy(true);
      try {
        await respondToGameInvitation(invite, 'accepted');
        setShowFriends(false);
        setShowMultiplayer(true);
        await multiplayerClient.joinRoom(
          invite.roomCode,
          playerName,
          saveDataRef.current.equipped,
        );
      } finally {
        setInviteBannerBusy(false);
      }
    },
    [playerName],
  );

  const handleDeclineGameInvite = useCallback(async (invite: GameInviteRecord) => {
    soundEngine.playUiClick();
    setInviteBannerBusy(true);
    try {
      await respondToGameInvitation(invite, 'declined');
    } finally {
      setInviteBannerBusy(false);
    }
  }, []);

  const onlineFriendsCount = useMemo(
    () =>
      friends.filter((f) => {
        const st = mpSnapshot.presenceByUid[f.friendUid]?.status;
        return st === 'online' || st === 'in-game';
      }).length,
    [friends, mpSnapshot.presenceByUid],
  );

  const friendsNotificationCount = incomingRequests.length + incomingInvites.length;

  const showTouchControls =
    phase === 'playing' && saveData.settings.touchControls !== 'off';

  const currentLevel =
    (activeCoopMissionNumber !== null ? getCoopMissionByNumber(activeCoopMissionNumber) : null) ??
    (activeBossId ? getBossLevelById(activeBossId) : null) ??
    LEVELS[activeLevelIndex] ??
    LEVELS[0];
  const totalStars = getTotalStars(saveData);
  const completedCount = getCompletedCount(saveData);
  const equippedSkinName =
    SHOP_ITEMS.find((i) => i.skinId === saveData.equipped.skinId)?.name ??
    'Aegis Vanguard';
  const dailyAvailable = canClaimDailyToday(saveData);
  const claimableRewardsCount =
    (dailyAvailable ? 1 : 0) + getClaimableAchievementsCount(saveData);

  const nextBossForVictory =
    victorySummary?.isBossArena && victorySummary.bossId
      ? (() => {
          const idx = BOSS_DEFS.findIndex((b) => b.id === victorySummary.bossId);
          const candidate = idx >= 0 ? BOSS_DEFS[idx + 1] : undefined;
          return candidate && isBossUnlocked(saveData, candidate) ? candidate : null;
        })()
      : null;

  return (
    <div className="fixed inset-0 w-full h-full overflow-hidden bg-[#060a12] select-none overscroll-none touch-manipulation">
      {/* Isolated 100% Fullscreen WebGL Viewport Container (rotates cleanly inside #gameRoot) */}
      <div
        ref={mountRef}
        className="fixed inset-0 w-full h-full z-0 overscroll-none touch-none"
      />

      {/* WebGL Context Lost Fallback */}
      {contextLost && (
        <div className="fixed inset-0 z-50 safe-area-screen flex items-center justify-center bg-[#060a12] text-center">
          <div className="max-w-sm bg-[#0b1322] border border-slate-700 rounded-xl p-6">
            <h2 className="font-display font-bold text-lg text-slate-100">
              Graphics Context Paused
            </h2>
            <p className="text-sm text-slate-400 mt-2">
              Your device temporarily suspended WebGL rendering. Reload or return to continue.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-4 px-5 py-2.5 rounded-lg bg-cyan-500 text-slate-950 font-display font-bold text-sm cursor-pointer"
            >
              Reload Game
            </button>
          </div>
        </div>
      )}

      {/* Main Menu */}
      {phase === 'menu' && !anyModalOpen && (
        <MainMenu
          coins={saveData.coins}
          crystals={saveData.crystals}
          totalStars={totalStars}
          completedCount={completedCount}
          continueLevelNumber={continueLevel.number}
          continueLevelName={continueLevel.name}
          equippedSkinName={equippedSkinName}
          claimableRewardsCount={claimableRewardsCount}
          dailyAvailable={dailyAvailable}
          defeatedBossCount={saveData.defeatedBossIds.length}
          audioEnabled={saveData.settings.sfxEnabled || saveData.settings.musicEnabled}
          viewport={viewport}
          onPlay={() => launchLevel(continueIndex)}
          onOpenLevels={() => {
            soundEngine.unlock();
            soundEngine.playUiClick();
            setShowLevels(true);
          }}
          onOpenCoop={() => {
            soundEngine.unlock();
            soundEngine.playUiClick();
            setMultiplayerModalMode('coop');
            setShowMultiplayer(true);
            void multiplayerClient.connect().catch(() => {
              // handled in MultiplayerModal
            });
          }}
          onOpenCharacters={() => {
            soundEngine.unlock();
            soundEngine.playUiClick();
            setShopInitialCategory('skins');
            setShowShop(true);
          }}
          onOpenShop={() => {
            soundEngine.unlock();
            soundEngine.playUiClick();
            setShopInitialCategory('armor');
            setShowShop(true);
          }}
          onOpenAchievements={() => {
            soundEngine.unlock();
            soundEngine.playUiClick();
            setRewardsInitialTab('achievements');
            setShowRewards(true);
          }}
          onOpenDailyRewards={() => {
            soundEngine.unlock();
            soundEngine.playUiClick();
            setRewardsInitialTab('daily');
            setShowRewards(true);
          }}
          onOpenBosses={() => {
            soundEngine.unlock();
            soundEngine.playUiClick();
            setShowBosses(true);
          }}
          onOpenMultiplayer={() => {
            soundEngine.unlock();
            soundEngine.playUiClick();
            setMultiplayerModalMode('versus');
            setShowMultiplayer(true);
            void multiplayerClient.connect().catch(() => {
              // handled in MultiplayerModal
            });
          }}
          onOpenFriends={() => {
            soundEngine.unlock();
            soundEngine.playUiClick();
            setFriendsInitialTab(
              incomingInvites.length > 0
                ? 'invites'
                : incomingRequests.length > 0
                  ? 'requests'
                  : 'friends',
            );
            setShowFriends(true);
          }}
          friendsNotificationCount={friendsNotificationCount}
          onlineFriendsCount={onlineFriendsCount}
          multiplayerRoomCode={mpSnapshot.room?.code ?? null}
          multiplayerRoomMode={mpSnapshot.room?.mode ?? null}
          multiplayerPlayerCount={mpSnapshot.room?.members.length ?? 0}
          onOpenSettings={() => {
            soundEngine.unlock();
            soundEngine.playUiClick();
            setShowSettings(true);
          }}
          onToggleMute={toggleMute}
          onToggleFullscreen={handleToggleFullscreen}
        />
      )}

      {/* Live Incoming Room Invitation Banner in Lobby */}
      {phase === 'menu' && !anyModalOpen && incomingInvites.length > 0 && (
        <InviteBanner
          invite={incomingInvites[0]}
          busy={inviteBannerBusy}
          onAccept={(inv) => void handleAcceptGameInvite(inv)}
          onDecline={(inv) => void handleDeclineGameInvite(inv)}
        />
      )}

      {/* Active Gameplay HUD, Boss Bar, Special Powers & Controls */}
      {phase === 'playing' && (
        <>
          <GameHud
            hud={hud}
            coins={saveData.coins}
            audioEnabled={saveData.settings.sfxEnabled || saveData.settings.musicEnabled}
            viewport={viewport}
            multiplayerInfo={
              isMultiplayerSession && mpSnapshot.room
                ? (() => {
                    const peer = mpSnapshot.room.members.find(
                      (m) => m.clientId !== mpSnapshot.clientId,
                    );
                    const recon = mpSnapshot.peerReconnecting;
                    const remainingSeconds = recon
                      ? Math.max(
                          0,
                          recon.graceSeconds -
                            Math.floor((reconnectNowMs - recon.startedAtMs) / 1000),
                        )
                      : 0;
                    return {
                      roomCode: mpSnapshot.room.code,
                      mode: mpSnapshot.room.mode,
                      connectionStatus: mpSnapshot.connectionStatus,
                      peerName: peer?.name ?? null,
                      peerOnline: Boolean(peer?.connected),
                      peerFinished: Boolean(peer?.finished),
                      peerFinishTime: peer?.finishTime ?? null,
                      latencyMs: mpSnapshot.latencyMs,
                      notice: mpSnapshot.notice,
                      peerReconnecting: recon
                        ? { name: recon.name, remainingSeconds }
                        : null,
                      onCoopRevive: isCoopSession
                        ? () => engineRef.current?.tryManualCoopRevive()
                        : undefined,
                      onCoopStasisRequest: isCoopSession
                        ? () => engineRef.current?.requestTrapDowned()
                        : undefined,
                    };
                  })()
                : isMultiplayerSession
                  ? {
                      roomCode: 'OFFLINE',
                      mode: isCoopSession ? 'coop' : 'versus',
                      connectionStatus: mpSnapshot.connectionStatus,
                      peerName: null,
                      peerOnline: false,
                      peerFinished: false,
                      peerFinishTime: null,
                      latencyMs: null,
                      notice: mpSnapshot.lastError ?? mpSnapshot.notice,
                      peerReconnecting: null,
                    }
                  : null
            }
            onPause={handlePause}
            onRestart={handleRestart}
            onToggleMute={toggleMute}
            onToggleFullscreen={handleToggleFullscreen}
          />
          <BossHudOverlay
            boss={hud.boss}
            playerHp={hud.shields}
            playerMaxHp={hud.maxShields}
            shieldActive={hud.shieldActive}
            timeFrozen={hud.timeFrozen}
            viewport={viewport}
            onSkipIntro={() => engineRef.current?.skipBossIntro()}
          />
          <PowerBar
            powers={hud.powers}
            viewport={viewport}
            introBlocking={Boolean(hud.boss?.introActive)}
            onTriggerPower={handleTriggerPower}
          />
          <MobileControls
            activeGravity={hud.gravity}
            sensitivity={saveData.settings.joystickSensitivity}
            visible={showTouchControls}
            viewport={viewport}
            onJoystickMove={handleJoystickMove}
            onShiftGravity={handleShiftGravity}
            onJump={handleJump}
          />
        </>
      )}

      {/* Pause, Victory, Failed & Sub-Modals */}
      {phase === 'paused' && !anyModalOpen && (
        <PauseModal
          levelNumber={currentLevel.number}
          levelName={currentLevel.name}
          isBoss={Boolean(activeBossId)}
          isMultiplayer={isMultiplayerSession}
          isCoop={isCoopSession}
          roomCode={mpSnapshot.room?.code ?? null}
          onResume={handleResume}
          onRestart={handleRestart}
          onOpenLevels={() => {
            soundEngine.playUiClick();
            if (activeBossId) {
              setShowBosses(true);
            } else {
              setShowLevels(true);
            }
          }}
          onOpenSettings={() => {
            soundEngine.playUiClick();
            setShowSettings(true);
          }}
          onLeaveRoom={handleLeaveMultiplayerMatch}
          onMainMenu={handleMainMenu}
        />
      )}

      {phase === 'victory' && victorySummary && !anyModalOpen && (
        <VictoryModal
          summary={victorySummary}
          hasNextLevel={
            victorySummary.isBossArena
              ? Boolean(nextBossForVictory)
              : activeLevelIndex + 1 < LEVELS.length
          }
          multiplayerInfo={
            isMultiplayerSession && mpSnapshot.room
              ? (() => {
                  const peer = mpSnapshot.room.members.find(
                    (m) => m.clientId !== mpSnapshot.clientId,
                  );
                  return {
                    roomCode: mpSnapshot.room.code,
                    peerName: peer?.name ?? null,
                    peerFinished: Boolean(peer?.finished),
                    peerFinishTime: peer?.finishTime ?? null,
                    isFirstFinisher: mpSnapshot.room.winnerId
                      ? mpSnapshot.room.winnerId === mpSnapshot.clientId
                      : null,
                    onReturnToRoom: handleReturnToMultiplayerRoom,
                    onLeaveRoom: handleLeaveMultiplayerMatch,
                  };
                })()
              : null
          }
          onNextLevel={() => {
            if (victorySummary.isBossArena && nextBossForVictory) {
              launchBossLevel(nextBossForVictory.id);
            } else {
              launchLevel(activeLevelIndex + 1);
            }
          }}
          onReplay={handleRestart}
          onOpenShop={() => {
            soundEngine.playUiClick();
            setShopInitialCategory('skins');
            setShowShop(true);
          }}
          onOpenRewards={() => {
            soundEngine.playUiClick();
            setRewardsInitialTab('achievements');
            setShowRewards(true);
          }}
          onMainMenu={handleMainMenu}
        />
      )}

      {phase === 'failed' && failSummary && !anyModalOpen && (
        <FailedModal
          summary={failSummary}
          isMultiplayer={isMultiplayerSession}
          isCoop={isCoopSession}
          onRetry={handleRestart}
          onOpenLevels={() => {
            soundEngine.playUiClick();
            if (activeBossId) {
              setShowBosses(true);
            } else {
              setShowLevels(true);
            }
          }}
          onLeaveRoom={handleLeaveMultiplayerMatch}
          onMainMenu={handleMainMenu}
        />
      )}

      {showMultiplayer && (
        <MultiplayerModal
          snapshot={mpSnapshot}
          playerName={playerName}
          equipped={saveData.equipped}
          initialJoinCode={initialJoinCode}
          initialMode={multiplayerModalMode}
          coopStats={saveData.coopStats ?? {}}
          hasReconnectSession={multiplayerClient.hasReconnectSession()}
          friends={friends}
          presenceByUid={mpSnapshot.presenceByUid}
          isSignedIn={Boolean(playerProfile)}
          onChangePlayerName={handleChangePlayerName}
          onConnect={() => {
            void multiplayerClient.connect().catch(() => {
              // handled by snapshot error
            });
          }}
          onReconnectRoom={() => {
            soundEngine.playUiClick();
            void multiplayerClient.attemptReconnectRoom();
          }}
          onCreateRoom={(lvlNum, mode) => {
            soundEngine.playUiClick();
            void multiplayerClient.createRoom(playerName, saveData.equipped, lvlNum, mode);
          }}
          onJoinRoom={(code) => {
            soundEngine.playUiClick();
            void multiplayerClient.joinRoom(code, playerName, saveData.equipped);
          }}
          onLeaveRoom={() => {
            soundEngine.playUiClick();
            multiplayerClient.leaveRoom();
          }}
          onSetReady={(ready) => {
            soundEngine.playUiClick();
            multiplayerClient.setReady(ready);
          }}
          onSelectLevel={(lvlNum, mode) => {
            soundEngine.playUiClick();
            multiplayerClient.selectLevel(lvlNum, mode);
          }}
          onSetRoomMode={(mode) => {
            soundEngine.playUiClick();
            multiplayerClient.setRoomMode(mode);
          }}
          onStartGame={() => {
            soundEngine.playUiClick();
            multiplayerClient.startGame();
          }}
          onInviteFriend={handleInviteFriendToRoom}
          onOpenFriends={() => {
            soundEngine.playUiClick();
            setShowMultiplayer(false);
            setShowFriends(true);
          }}
          onSendChat={(text) => multiplayerClient.sendRoomChat(text)}
          onDismissChatError={() => multiplayerClient.clearChatError()}
          onDismissError={() => multiplayerClient.clearError()}
          onDismissNotice={() => multiplayerClient.clearNotice()}
          onClose={() => {
            soundEngine.playUiClick();
            setShowMultiplayer(false);
          }}
        />
      )}

      {showFriends && (
        <FriendsModal
          authReady={authReady}
          authUser={authUser}
          profile={playerProfile}
          profileLoading={profileLoading}
          friends={friends}
          incomingRequests={incomingRequests}
          outgoingRequests={outgoingRequests}
          incomingInvites={incomingInvites}
          outgoingInvites={outgoingInvites}
          recentPlayers={recentPlayers}
          presenceByUid={mpSnapshot.presenceByUid}
          activeRoomCode={mpSnapshot.room?.code ?? null}
          initialTab={friendsInitialTab}
          onSignIn={handleSignInWithGoogle}
          onSignOut={handleSignOut}
          onSendFriendRequest={async (target: PlayerDirectoryEntry) => {
            if (!playerProfile) throw new Error('Sign in required.');
            await sendFriendRequest(playerProfile, target);
          }}
          onAcceptFriendRequest={async (req) => {
            if (!playerProfile) throw new Error('Sign in required.');
            await acceptFriendRequest(playerProfile, req);
          }}
          onRejectOrCancelRequest={async (req) => {
            await rejectOrCancelFriendRequest(req.pairId);
          }}
          onRemoveFriend={async (friendship) => {
            await removeFriendship(friendship.pairId, friendship.friendUid);
          }}
          onInviteFriendToRoom={handleInviteFriendToRoom}
          onAcceptGameInvite={handleAcceptGameInvite}
          onDeclineGameInvite={handleDeclineGameInvite}
          onClose={() => {
            soundEngine.playUiClick();
            setShowFriends(false);
          }}
        />
      )}

      {showLevels && (
        <LevelSelectModal
          saveData={saveData}
          onSelectLevel={(id) => {
            const idx = LEVELS.findIndex((l) => l.id === id);
            launchLevel(idx >= 0 ? idx : 0);
          }}
          onClose={() => {
            soundEngine.playUiClick();
            setShowLevels(false);
          }}
        />
      )}

      {showBosses && (
        <BossSelectModal
          saveData={saveData}
          onSelectBoss={launchBossLevel}
          onClose={() => {
            soundEngine.playUiClick();
            setShowBosses(false);
          }}
        />
      )}

      {showShop && (
        <ShopModal
          saveData={saveData}
          initialCategory={shopInitialCategory}
          onPurchase={handlePurchaseItem}
          onEquip={handleEquipItem}
          onClose={() => {
            soundEngine.playUiClick();
            setShowShop(false);
          }}
        />
      )}

      {showRewards && (
        <RewardsModal
          saveData={saveData}
          initialTab={rewardsInitialTab}
          onClaimDaily={handleClaimDaily}
          onClaimAchievement={handleClaimAchievement}
          onClose={() => {
            soundEngine.playUiClick();
            setShowRewards(false);
          }}
        />
      )}

      {showSettings && (
        <SettingsModal
          settings={saveData.settings}
          isFullscreen={viewport.isFullscreen}
          onUpdate={updateSettings}
          onToggleFullscreen={handleToggleFullscreen}
          onResetProgress={resetProgress}
          onClose={() => {
            soundEngine.playUiClick();
            setShowSettings(false);
          }}
        />
      )}

      {/* Smooth Cinematic World & Sector Launch Curtain */}
      {transitionVeil !== null && (
        <div className="fixed inset-0 z-[60] pointer-events-none flex flex-col items-center justify-center bg-[#04070e]/55 px-4 text-center transition-opacity duration-300">
          {transitionVeil.worldTitle && (
            <div
              className={`font-display font-bold text-base sm:text-2xl tracking-[0.22em] ${
                transitionVeil.uiTextClass ?? 'text-cyan-300'
              }`}
            >
              {transitionVeil.worldTitle}
            </div>
          )}
          {transitionVeil.worldSubtitle && (
            <div className="text-xs sm:text-sm text-slate-300 tracking-wide mt-1">
              {transitionVeil.worldSubtitle}
            </div>
          )}
          {transitionVeil.title && (
            <span className="font-display font-semibold text-xs sm:text-base tracking-[0.2em] text-slate-100 mt-2">
              {transitionVeil.title}
            </span>
          )}
        </div>
      )}

    </div>
  );
}
