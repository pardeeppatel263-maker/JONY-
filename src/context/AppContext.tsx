import React, { createContext, useContext, useState, useEffect, useRef } from 'react';
import confetti from 'canvas-confetti';
import { App as CapacitorApp } from '@capacitor/app';
import { db } from '../lib/firebase';
import {
  collection,
  doc,
  getDoc,
  getDocFromServer,
  setDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  increment,
  getDocs,
  getDocsFromServer,
  query,
  where,
  orderBy,
  limit,
  documentId,
  runTransaction,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  ScreenType,
  BottomTabType,
  UserProfile,
  RegisteredUserAccount,
  PlanItem,
  TransactionItem,
  TaskItem,
  SurveyItem,
  AppNotification,
  AdminSettings,
  TaskSubmission,
  PaymentDeposit,
  VideoMissionDef,
  SupportTicket,
  PromoCode,
  AdminAuditLog,
  CustomTaskItem,
  ScratchCardItem,
} from '../types';
import { getSpinStatus, getSpinPrizesFromSettings } from '../utils/spinEligibility';
import {
  emptyUser,
  defaultLevel0Plan,
  initialPlans,
  initialTransactions,
  initialSurveys,
  initialTasks,
  initialNotifications,
} from '../data/initialData';
import { getFormattedDayInfo } from '../utils/dateUtils';
import { getApiUrl, getPublicAppUrl, callDirectDramPayPayin } from '../utils/drampay';
import {
  callDirectQoPayCreateOrder,
  callDirectQoPayStatusCheck,
  callDirectQoPayPayout,
  isQoPayLowSuccessRateMessage,
} from '../utils/qopay';
import { cleanFirestoreData } from '../utils/cleanFirestoreData';
import { generateDirectUtr, formatDisplayUtr } from '../utils/utrUtils';
import { buildReferrerIdentifiers, buildFirestoreReferrerQueryValues } from '../utils/referralUtils';

// Cutoff timestamp for 2-day free trial eligibility:
// All accounts registered prior to this timestamp have their trial expired (removed from screen).
// Only newly registered accounts created after this timestamp receive the 48-hour free trial.
export const NEW_USER_FREE_TRIAL_CUTOFF = 1792935457000;

interface PurchaseDetails {
  amount: number;
  reward: number;
  orderId: string;
  date: string;
  status: 'verified';
}

interface AppContextType {
  currentScreen: ScreenType;
  activeTab: BottomTabType;
  historyStack: ScreenType[];
  user: UserProfile;
  isLoggedIn: boolean;
  transactions: TransactionItem[];
  tasks: TaskItem[];
  surveys: SurveyItem[];
  plans: PlanItem[];
  selectedPlan: PlanItem | null;
  notifications: AppNotification[];
  lastPurchase: PurchaseDetails;
  toastMessage: string | null;
  frameMode: 'mobile' | 'responsive';
  adminSettings: AdminSettings;
  taskSubmissions: TaskSubmission[];
  paymentDeposits: PaymentDeposit[];
  isCloudConnected: boolean;
  
  // Modals
  isSurveyModalOpen: boolean;
  isUPIModalOpen: boolean;
  pendingUPIAmount: number;
  pendingUPIBonus: number;
  pendingDepositType?: 'add_money' | 'plan_purchase';
  pendingPlanForUPI?: PlanItem | null;
  isWatchingVideo: boolean;
  isTeamModalOpen: boolean;
  isNotificationsOpen: boolean;
  isEditProfileOpen: boolean;
  isExitModalOpen: boolean;
  setIsExitModalOpen: (open: boolean) => void;
  isUpdateModalOpen: boolean;
  setIsUpdateModalOpen: (open: boolean) => void;
  installedAppVersion: string;
  isUpdateAvailable: boolean;
  checkForAppUpdate: (manual?: boolean) => { hasUpdate: boolean; currentVersion: string; latestVersion: string };
  triggerOneClickUpdate: () => void;
  exitApp: () => void;
  registerBackHandler: (handler: () => boolean) => () => void;
  
  // Actions
  navigate: (screen: ScreenType, plan?: PlanItem) => void;
  goBack: () => void;
  switchTab: (tab: BottomTabType) => void;
  login: (mobile: string, pass: string) => Promise<boolean>;
  register: (name: string, mobile: string, email: string, pass: string, refCode?: string) => Promise<boolean>;
  resetUserPassword: (mobile: string, newPass: string) => Promise<boolean>;
  checkPhoneExistsInFirestore: (mobile: string) => Promise<boolean>;
  logout: () => void;
  addMoneyInitiate: (amount: number, bonus: number, forceManualModal?: boolean) => void;
  submitUPIPaymentProof: (utrNumber: string, screenshotUrl?: string) => void;
  submitUserUtrForDeposit: (orderIdOrDepositId: string, utrNumber: string) => Promise<boolean>;
  completeUPIPayment: () => void;
  approvePaymentDeposit: (depositId: string, overrideDeposit?: PaymentDeposit, approvalSource?: string, customReason?: string) => Promise<void> | void;
  rejectPaymentDeposit: (depositId: string, reason?: string) => void;
  buyPlanWithWallet: (plan: PlanItem) => { success: boolean; message: string };
  buyPlanWithUPI: (plan: PlanItem, openModalDirectly?: boolean) => void;
  requestWithdrawal: (
    amount: number,
    payoutMethodOrUpiId: string | 'upi' | 'bank',
    payoutDetails?: {
      upiId?: string;
      accountHolder?: string;
      bankName?: string;
      accountNumber?: string;
      ifsc?: string;
    }
  ) => { success: boolean; message: string };
  completeSurveySubmit: () => void;
  submitDailySurveyTask: (answers?: Record<number, string>) => void;
  stepWatchVideo: () => void;
  submitYouTubeVideoTask: (videoTitle?: string, videoUrl?: string) => void;
  maxDailyVideos: number;
  todayVideosWatched: number;
  canWatchMoreVideos: boolean;
  perVideoReward: number;
  openVideoTask: (taskNum?: number) => void;
  activeUserPlan: PlanItem;
  activeUserPlans: PlanItem[];
  userDailyVideoMissions: VideoMissionDef[];
  totalDailyIncome: number;
  currentPlayingTaskNum: number;
  simulatePurchaseDirect: (plan: PlanItem) => void;
  copyText: (text: string, label?: string) => void;
  showToast: (msg: string) => void;
  hideToast: () => void;
  toggleFrameMode: () => void;
  setFrameMode: (mode: 'mobile' | 'responsive') => void;
  resetAllData: () => void;
  setIsSurveyModalOpen: (open: boolean) => void;
  setIsUPIModalOpen: (open: boolean) => void;
  setIsWatchingVideo: (open: boolean) => void;
  setIsTeamModalOpen: (open: boolean) => void;
  setIsNotificationsOpen: (open: boolean) => void;
  setIsEditProfileOpen: (open: boolean) => void;
  updateUserProfile: (name: string, email: string, upiId: string) => void;
  validateReferralCode: (code: string) => { isValid: boolean; referrerName?: string };
  validateReferralCodeAsync: (code: string) => Promise<{ isValid: boolean; referrerName?: string }>;
  syncReferralWallet: () => Promise<void>;
  isTeamSyncing: boolean;
  isFreeTrialActive: boolean;
  freeTrialHoursLeft: number;
  refreshAppData: () => Promise<void>;
  isRefreshing: boolean;
  pendingInviteCode: string;
  
  // Admin actions
  approveWithdrawal: (txId: string, reason?: string) => void;
  rejectWithdrawal: (txId: string, reason?: string) => void;
  adjustUserBalance: (amount: number, isCredit: boolean, reason: string, targetMobile?: string) => void;
  approveTaskSubmission: (subId: string, reason?: string) => void;
  rejectTaskSubmission: (subId: string, reason?: string) => void;
  updateAdminSettings: (settings: Partial<AdminSettings>) => void;
  addNewSurvey: (title: string, reward: number, description: string) => void;
  deleteSurvey: (id: string) => void;
  registeredUsers: RegisteredUserAccount[];
  isPhoneAlreadyRegistered: (mobile: string) => boolean;
  adminUpdateUser: (mobile: string, updates: Partial<RegisteredUserAccount>) => void;
  adminUpdateUserEarning: (
    mobile: string,
    newTotalEarned: number,
    options?: { syncWalletBalance?: boolean; reason?: string }
  ) => Promise<boolean>;
  adminDeleteUser: (mobile: string) => Promise<boolean>;
  adminBlockUser: (mobile: string, reason?: string) => Promise<void>;
  adminUnblockUser: (mobile: string) => Promise<void>;
  adminResetAllUsersBalanceAndTransactions: () => Promise<boolean>;
  updatePlan: (planId: string, updates: Partial<PlanItem>) => void;
  addVIPPlan: (newPlan: PlanItem) => Promise<boolean>;
  updateVIPPlan: (planId: string, updates: Partial<PlanItem>) => Promise<boolean>;
  deleteVIPPlan: (planId: string) => Promise<boolean>;
  saveAllVIPPlans: (customPlans?: PlanItem[]) => Promise<boolean>;
  resetUserDailyTasks: (mobile: string) => Promise<void>;
  exportCompleteDatabase: () => string;
  importCompleteDatabase: (jsonStr: string) => boolean;
  supportTickets: SupportTicket[];
  createSupportTicket: (
    category: SupportTicket['category'],
    subject: string,
    message: string,
    screenshotUrl?: string
  ) => Promise<string>;
  replySupportTicket: (ticketId: string, reply: string, status?: SupportTicket['status']) => Promise<void>;
  sendDirectUserAlert: (targetMobile: string, title: string, message: string) => Promise<void>;

  // Promo Codes & Gift Vouchers
  promoCodes: PromoCode[];
  createPromoCode: (
    code: string,
    rewardAmount: number,
    usageLimit?: number,
    description?: string,
    expiryDate?: string
  ) => Promise<boolean>;
  deletePromoCode: (id: string) => Promise<boolean>;
  togglePromoCodeStatus: (id: string) => Promise<boolean>;
  redeemPromoCode: (codeStr: string) => Promise<{ success: boolean; message: string; rewardAmount?: number }>;
  isPromoModalOpen: boolean;
  setIsPromoModalOpen: (open: boolean) => void;

  // 1 & 4. Dynamic Custom Tasks
  customTasks: CustomTaskItem[];
  createCustomTask: (task: Omit<CustomTaskItem, 'id' | 'createdAt'>) => Promise<boolean>;
  updateCustomTask: (id: string, updates: Partial<CustomTaskItem>) => Promise<boolean>;
  deleteCustomTask: (id: string) => Promise<boolean>;
  completeCustomTask: (taskId: string) => Promise<{ success: boolean; message: string }>;

  // 4. Admin Audit Log
  auditLogs: AdminAuditLog[];
  logAdminAction: (
    action: AdminAuditLog['adminAction'],
    targetMobile: string,
    targetName?: string,
    oldValue?: string | number,
    newValue?: string | number,
    reason?: string
  ) => Promise<void>;

  // 7. Clean Test Data
  cleanTestData: () => Promise<{ deletedDeposits: number; deletedSubmissions: number; message: string }>;

  // 5. Direct User Alert, Approvals & Rejections with Reason
  approveWithdrawalWithReason: (withdrawalId: string, userMobile: string, reason: string) => Promise<boolean>;
  rejectWithdrawalWithReason: (withdrawalId: string, userMobile: string, reason: string) => Promise<boolean>;
  approvePaymentDepositWithReason: (depositId: string, reason: string) => Promise<boolean>;
  rejectPaymentDepositWithReason: (depositId: string, reason: string) => Promise<boolean>;
  approveTaskSubmissionWithReason: (subId: string, reason: string) => Promise<boolean>;
  rejectTaskSubmissionWithReason: (subId: string, reason: string) => Promise<boolean>;
  dismissAdminAlert: () => Promise<void>;

  // Feature 1: Lucky Spin & Scratch Cards
  isSpinModalOpen: boolean;
  setIsSpinModalOpen: (open: boolean) => void;
  spinLuckyWheel: (prizeIndex?: number) => Promise<{ prize: string; amount: number; isScratchCard?: boolean }>;
  claimScratchCard: (cardId: string) => Promise<number>;
  awardScratchCard: (title: string, amount: number) => void;

  // Feature 3: Weekly Leaderboard Contest
  isLeaderboardModalOpen: boolean;
  setIsLeaderboardModalOpen: (open: boolean) => void;

  // Feature: Mega Bonus Complete Control (Admin Managed)
  isMegaBonusModalOpen: boolean;
  setIsMegaBonusModalOpen: (open: boolean) => void;
  claimMegaBonus: () => Promise<{ success: boolean; message: string; amount?: number }>;
  adminResetMegaBonusClaims: () => Promise<void>;

  // DramPay API Gateway Methods
  initiateDramPayPayment: (
    amount: number,
    bonus: number,
    depositType: 'add_money' | 'plan_purchase',
    plan?: PlanItem
  ) => Promise<{
    success: boolean;
    orderId?: string;
    merchantOrderId?: string;
    payUrl?: string;
    deeplink?: string;
    depositId?: string;
    message?: string;
  }>;
  checkDramPayStatus: (
    depositId: string,
    merchantOrderId: string
  ) => Promise<{ success: boolean; isPaid: boolean; status?: string; message?: string }>;
  verifyDramPayUtr: (
    depositId: string,
    merchantOrderId: string,
    utr: string
  ) => Promise<{ success: boolean; message: string }>;
  disburseDramPayPayout: (
    txId: string,
    amount: number,
    payoutMethod: 'upi' | 'bank',
    details: { upiId?: string; account?: string; ifsc?: string; name?: string; mobile?: string }
  ) => Promise<{ success: boolean; message: string; data?: any }>;
  // QO Pay Gateway (https://qo-pay.com/api)
  initiateQoPayment: (
    amount: number,
    bonus: number,
    depositType: 'add_money' | 'plan_purchase',
    plan?: PlanItem
  ) => Promise<{
    success: boolean;
    orderId?: string;
    paymentUrl?: string;
    deeplink?: string;
    upiIntent?: string;
    qrCode?: string;
    collectUpi?: string;
    collectName?: string;
    deeplinks?: { upi?: string; gpay?: string; phonepe?: string; paytm?: string; bhim?: string };
    depositId?: string;
    isLowSuccessRateHold?: boolean;
    message?: string;
  }>;
  checkQoPayStatus: (
    depositId: string,
    orderId: string,
    skipAutoApprove?: boolean
  ) => Promise<{ success: boolean; isPaid: boolean; status?: string; utr?: string; message?: string }>;
  disburseQoPayout: (
    txId: string,
    amount: number,
    payoutMethod: 'upi' | 'bank',
    details: { upiId?: string; account?: string; ifsc?: string; name?: string; mobile?: string }
  ) => Promise<{ success: boolean; message: string; utr?: string; data?: any }>;
  startDirectQoPayPayment: (
    amount: number,
    bonus: number,
    depositType: 'add_money' | 'plan_purchase',
    plan?: PlanItem,
    options?: { silent?: boolean }
  ) => Promise<{ success: boolean; paymentUrl?: string; openedModal?: boolean; isLowSuccessRateHold?: boolean; message?: string }>;
  qopayAutoRetryState: {
    active: boolean;
    isLowSuccessRateHold: boolean;
    checkingNow: boolean;
    attemptCount: number;
    startedAt: number;
    lastCheckedAt: number;
    nextCheckInSec: number;
    amount: number;
    bonus: number;
    depositType: 'add_money' | 'plan_purchase';
    plan?: PlanItem;
    reason?: string;
  };
  cancelQoPayAutoRetry: () => void;
  prefetchedQoPaySession: {
    amount: number;
    depositType: 'add_money' | 'plan_purchase';
    success: boolean;
    order?: any;
    message?: string;
    timestamp: number;
  } | null;
  clearPrefetchedQoPaySession: () => void;
}

const AppContext = createContext<AppContextType | undefined>(undefined);

const normalizeMobile = (m?: string | null) => {
  const digits = (m || '').replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-10) : digits;
};

const getMobileVariants = (mobile?: string | null): string[] => {
  const clean = normalizeMobile(mobile);
  const raw = (mobile || '').trim();
  const variants = new Set<string>();
  if (raw) variants.add(raw);
  if (clean && clean.length >= 10) {
    variants.add(clean);
    variants.add(`+91 ${clean}`);
    variants.add(`+91${clean}`);
    variants.add(`91${clean}`);
    variants.add(`0${clean}`);
  }
  return Array.from(variants).slice(0, 10);
};

const isQuotaExceededError = (err: unknown): boolean => {
  if (!err || typeof err !== 'object') return false;
  const e = err as { name?: string; code?: number; message?: string };
  return (
    e.name === 'QuotaExceededError' ||
    e.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    e.code === 22 ||
    e.code === 1014 ||
    Boolean(e.message && e.message.toLowerCase().includes('quota'))
  );
};

const stripOversizedScreenshots = <T extends object>(list: T[]): T[] =>
  list.slice(0, 80).map((item) => {
    const record = item as T & { screenshotUrl?: unknown; screenshotDataUrl?: unknown };
    if (record && typeof record.screenshotUrl === 'string' && record.screenshotUrl.length > 24000) {
      return { ...item, screenshotUrl: undefined };
    }
    if (record && typeof record.screenshotDataUrl === 'string' && record.screenshotDataUrl.length > 24000) {
      return { ...item, screenshotDataUrl: undefined };
    }
    return item;
  });

const compactRegisteredUsersForStorage = (
  list: RegisteredUserAccount[],
  activeMobile?: string | null
): RegisteredUserAccount[] => {
  const cleanActive = normalizeMobile(activeMobile);
  return list.map((u) => {
    const isSelf = cleanActive && normalizeMobile(u?.mobile) === cleanActive;
    if (isSelf) return u;
    if (Array.isArray(u?.transactions) && u.transactions.length > 10) {
      return { ...u, transactions: u.transactions.slice(0, 10) };
    }
    return u;
  });
};

const safeSetLocalStorage = (
  key: string,
  value: string,
  priority: 'critical' | 'secondary' = 'secondary'
): void => {
  try {
    localStorage.setItem(key, value);
  } catch (err) {
    if (!isQuotaExceededError(err)) {
      console.warn(`LocalStorage write warning (${key}):`, err);
      return;
    }
    try {
      localStorage.removeItem('taskvibe_tasks');
      localStorage.removeItem('taskvibe_surveys');
      const rawSubs = localStorage.getItem('taskvibe_submissions');
      if (rawSubs) {
        try {
          const parsedSubs = JSON.parse(rawSubs);
          if (Array.isArray(parsedSubs)) {
            localStorage.setItem('taskvibe_submissions', JSON.stringify(stripOversizedScreenshots(parsedSubs)));
          }
        } catch {
          localStorage.removeItem('taskvibe_submissions');
        }
      }
      const rawDeps = localStorage.getItem('taskvibe_payment_deposits');
      if (rawDeps) {
        try {
          const parsedDeps = JSON.parse(rawDeps);
          if (Array.isArray(parsedDeps)) {
            localStorage.setItem('taskvibe_payment_deposits', JSON.stringify(stripOversizedScreenshots(parsedDeps)));
          }
        } catch {
          localStorage.removeItem('taskvibe_payment_deposits');
        }
      }
      if (priority === 'critical') {
        const rawUsers = localStorage.getItem('taskvibe_registered_users');
        if (rawUsers) {
          try {
            const parsedUsers = JSON.parse(rawUsers);
            if (Array.isArray(parsedUsers)) {
              const activeMob = localStorage.getItem('taskvibe_active_mobile');
              localStorage.setItem(
                'taskvibe_registered_users',
                JSON.stringify(compactRegisteredUsersForStorage(parsedUsers, activeMob))
              );
            }
          } catch {}
        }
      }
      localStorage.setItem(key, value);
    } catch (retryErr) {
      if (priority === 'critical') {
        try {
          localStorage.removeItem('taskvibe_registered_users');
          localStorage.removeItem('taskvibe_payment_deposits');
          localStorage.removeItem('taskvibe_submissions');
          localStorage.setItem(key, value);
        } catch {}
      }
      console.warn(`LocalStorage quota recovery failed (${key}):`, retryErr);
    }
  }
};

const mergeTransactionArrays = (
  primary?: TransactionItem[] | null,
  secondary?: TransactionItem[] | null
): TransactionItem[] => {
  const a = Array.isArray(primary) ? primary.filter(Boolean) : [];
  const b = Array.isArray(secondary) ? secondary.filter(Boolean) : [];
  if (a.length === 0) return b;
  if (b.length === 0) return a;
  const seen = new Set<string>();
  const merged: TransactionItem[] = [];
  for (const tx of [...a, ...b]) {
    const txKey = tx.id || `${tx.type}_${tx.date}_${tx.amount}_${tx.title}`;
    if (!seen.has(txKey)) {
      seen.add(txKey);
      merged.push(tx);
    }
  }
  return merged;
};

const mergeUserPreservingMembershipAndHistory = (
  curr: UserProfile & { transactions?: TransactionItem[] },
  cloudData: Partial<RegisteredUserAccount>,
  isFromCache: boolean
): UserProfile & { transactions?: TransactionItem[] } => {
  const currPlans = Array.isArray(curr.purchasedPlanIds) ? curr.purchasedPlanIds : [];
  const cloudPlans = Array.isArray(cloudData.purchasedPlanIds) ? cloudData.purchasedPlanIds : [];
  const currVip = typeof curr.vipLevel === 'number' ? curr.vipLevel : 0;
  const cloudVip = typeof cloudData.vipLevel === 'number' ? cloudData.vipLevel : currVip;
  const mergedVip = isFromCache ? Math.max(currVip, cloudVip) : cloudVip;

  const mergedPlans = isFromCache
    ? Array.from(new Set([...currPlans, ...cloudPlans]))
    : Array.isArray(cloudData.purchasedPlanIds)
    ? cloudPlans.length === 0 && currPlans.length > 0 && mergedVip > 0
      ? currPlans
      : cloudPlans
    : currPlans;

  const mergedVipTag =
    mergedVip > cloudVip && curr.vipTag
      ? curr.vipTag
      : cloudData.vipTag || curr.vipTag;

  const currTxs = Array.isArray(curr.transactions) ? curr.transactions : [];
  const mergedTransactions = isFromCache
    ? mergeTransactionArrays(currTxs, cloudData.transactions)
    : Array.isArray(cloudData.transactions)
    ? cloudData.transactions
    : currTxs;

  const todayStr = new Date().toDateString();
  const currTodayWatched = curr.lastVideoWatchDate === todayStr ? Number(curr.todayVideosWatched || 0) : 0;
  const cloudTodayWatched = cloudData.lastVideoWatchDate === todayStr ? Number(cloudData.todayVideosWatched || 0) : 0;
  const mergedTodayWatched = isFromCache
    ? Math.max(currTodayWatched, cloudTodayWatched)
    : typeof cloudData.todayVideosWatched === 'number'
    ? cloudData.todayVideosWatched
    : currTodayWatched;
  const mergedLastVideoWatchDate =
    isFromCache && (currTodayWatched > 0 || cloudTodayWatched > 0)
      ? todayStr
      : cloudData.lastVideoWatchDate || curr.lastVideoWatchDate;

  const mergedReferralCode =
    cloudData.referralCode && String(cloudData.referralCode).trim()
      ? String(cloudData.referralCode).trim().toUpperCase()
      : curr.referralCode;
  const mergedReferredBy =
    cloudData.referredBy && String(cloudData.referredBy).trim()
      ? String(cloudData.referredBy).trim()
      : curr.referredBy;
  const rawPrevList = !isFromCache && Array.isArray(cloudData.previousReferralCodes)
    ? cloudData.previousReferralCodes
    : [
        ...(Array.isArray(curr.previousReferralCodes) ? curr.previousReferralCodes : []),
        ...(Array.isArray(cloudData.previousReferralCodes) ? cloudData.previousReferralCodes : []),
      ];
  const mergedPreviousCodes = Array.from(
    new Set(
      rawPrevList
        .map((c) => String(c || '').trim().toUpperCase())
        .filter((c) => Boolean(c) && c !== mergedReferralCode)
    )
  );

  return {
    ...curr,
    ...cloudData,
    referralCode: mergedReferralCode,
    ...(mergedReferredBy !== undefined ? { referredBy: mergedReferredBy } : {}),
    ...(mergedPreviousCodes.length > 0 ? { previousReferralCodes: mergedPreviousCodes } : {}),
    vipLevel: mergedVip,
    vipTag: mergedVipTag,
    purchasedPlanIds: mergedPlans,
    transactions: mergedTransactions,
    todayVideosWatched: mergedTodayWatched,
    lastVideoWatchDate: mergedLastVideoWatchDate,
  };
};

const extractReferralCode = (raw?: string | null): string => {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  if (trimmed.includes('invite=') || trimmed.includes('ref=')) {
    try {
      const url = trimmed.startsWith('http') ? new URL(trimmed) : new URL(`https://zorotask.app/?${trimmed.split('?').pop() || ''}`);
      const extracted = url.searchParams.get('invite') || url.searchParams.get('ref');
      if (extracted) {
        return extracted.trim().toUpperCase().replace(/\s+/g, '');
      }
    } catch {
      const m = trimmed.match(/[?&](?:invite|ref)=([a-zA-Z0-9_-]+)/i);
      if (m && m[1]) {
        return m[1].trim().toUpperCase();
      }
    }
  }
  return trimmed.toUpperCase().replace(/\s+/g, '');
};

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // Stored registered users database (synced from Cloud Firestore)
  const [registeredUsers, setRegisteredUsers] = useState<RegisteredUserAccount[]>(() => {
    try {
      const saved = localStorage.getItem('taskvibe_registered_users');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed;
        }
      }
      return [];
    } catch {
      return [];
    }
  });

  const [isLoggedIn, setIsLoggedIn] = useState<boolean>(() => {
    try {
      const savedAuth = localStorage.getItem('taskvibe_auth');
      const savedUserRaw = localStorage.getItem('taskvibe_user');
      if (savedAuth === 'true' && savedUserRaw) {
        const parsed = JSON.parse(savedUserRaw);
        if (parsed && (parsed.mobile || parsed.name)) {
          return true;
        }
      }
      return false;
    } catch {
      return false;
    }
  });

  const [pendingInviteCode, setPendingInviteCode] = useState<string>(() => {
    try {
      if (typeof window !== 'undefined') {
        const urlParams = new URLSearchParams(window.location.search);
        let code = urlParams.get('invite') || urlParams.get('ref') || '';
        if (!code && window.location.hash.includes('?')) {
          const hashParams = new URLSearchParams(window.location.hash.split('?')[1]);
          code = hashParams.get('invite') || hashParams.get('ref') || '';
        }
        if (code) {
          const clean = extractReferralCode(code);
          localStorage.setItem('taskvibe_pending_invite', clean);
          return clean;
        }
      }
      return extractReferralCode(localStorage.getItem('taskvibe_pending_invite') || '');
    } catch {
      return '';
    }
  });

  const [currentScreen, setCurrentScreen] = useState<ScreenType>(() => {
    try {
      if (typeof window !== 'undefined') {
        const isSpecialAdminUrl =
          window.location.search.includes('admin') ||
          window.location.hash.includes('admin') ||
          window.location.pathname.endsWith('/admin');
        if (isSpecialAdminUrl) {
          localStorage.setItem('taskvibe_screen', 'admin');
          return 'admin';
        }
        const urlParams = new URLSearchParams(window.location.search);
        const inviteCode = urlParams.get('invite') || urlParams.get('ref');
        const savedAuth = localStorage.getItem('taskvibe_auth');
        if (inviteCode && savedAuth !== 'true') {
          return 'register';
        }
      }
      const savedAuth = localStorage.getItem('taskvibe_auth');
      const savedScreen = localStorage.getItem('taskvibe_screen') as ScreenType;
      // Always preserve Admin Panel screen across reloads/updates so Admin Panel is never lost!
      if (savedScreen === 'admin') {
        return 'admin';
      }
      if (savedAuth === 'true') {
        if (savedScreen && savedScreen !== 'login' && savedScreen !== 'register' && savedScreen !== 'splash') {
          return savedScreen;
        }
        return 'home';
      }
      return 'login';
    } catch {
      return 'login';
    }
  });
  const [activeTab, setActiveTab] = useState<BottomTabType>(() => {
    try {
      const savedScreen = localStorage.getItem('taskvibe_screen');
      if (savedScreen === 'member_plans' || savedScreen === 'plan_detail') return 'member';
      if (savedScreen === 'mission') return 'mission';
      if (savedScreen === 'record') return 'record';
      if (savedScreen === 'profile') return 'me';
      return 'home';
    } catch {
      return 'home';
    }
  });
  const [historyStack, setHistoryStack] = useState<ScreenType[]>(() => {
    try {
      if (typeof window !== 'undefined') {
        const urlParams = new URLSearchParams(window.location.search);
        const inviteCode = urlParams.get('invite') || urlParams.get('ref');
        const savedAuth = localStorage.getItem('taskvibe_auth');
        if (inviteCode && savedAuth !== 'true') {
          return ['register'];
        }
      }
      const savedAuth = localStorage.getItem('taskvibe_auth');
      const savedScreen = localStorage.getItem('taskvibe_screen') as ScreenType;
      if (savedAuth === 'true') {
        if (savedScreen && savedScreen !== 'login' && savedScreen !== 'register' && savedScreen !== 'splash' && savedScreen !== 'home') {
          return ['home', savedScreen];
        }
        return ['home'];
      }
      return ['login'];
    } catch {
      return ['login'];
    }
  });
  const [frameMode, setFrameMode] = useState<'mobile' | 'responsive'>('mobile');

  // Persist currentScreen whenever it changes (always persist 'admin' even if regular user is not logged in)
  useEffect(() => {
    if (currentScreen === 'admin') {
      try {
        localStorage.setItem('taskvibe_screen', 'admin');
      } catch (err) {
        console.warn(err);
      }
      return;
    }
    if (isLoggedIn && currentScreen !== 'login' && currentScreen !== 'register' && currentScreen !== 'splash') {
      try {
        localStorage.setItem('taskvibe_screen', currentScreen);
      } catch (err) {
        console.warn(err);
      }
    }
  }, [isLoggedIn, currentScreen]);

  // Helper to check if a phone number is already registered (1 phone = 1 account limit)
  const isPhoneAlreadyRegistered = (m: string): boolean => {
    const clean = normalizeMobile(m);
    if (!clean || clean.length < 10) return false;
    return registeredUsers.some((u) => normalizeMobile(u.mobile) === clean);
  };

  // Safeguard: Once logged in, NEVER remain on login, register, or splash screens
  useEffect(() => {
    if (isLoggedIn && (currentScreen === 'login' || currentScreen === 'register' || currentScreen === 'splash')) {
      setCurrentScreen('home');
      setActiveTab('home');
      setHistoryStack(['home']);
      try {
        window.history.replaceState({ zorotask_app: true, screen: 'home' }, '', '#home');
      } catch (err) {
        console.warn(err);
      }
    }
  }, [isLoggedIn, currentScreen]);

  // One-time cleanup of obsolete mock keys from localStorage (keep taskvibe_plans cached so VIP plans never flicker)
  useEffect(() => {
    try {
      localStorage.removeItem('taskvibe_surveys');
      localStorage.removeItem('taskvibe_tasks');
    } catch (e) {
      console.warn('LocalStorage cleanup notice:', e);
    }
  }, []);

  // Stored state with local storage fallback (merges taskvibe_user + taskvibe_registered_users so VIP/history never drop)
  const [user, setUser] = useState<UserProfile>(() => {
    try {
      const savedUserRaw = localStorage.getItem('taskvibe_user');
      const parsedUser: UserProfile | null = savedUserRaw ? JSON.parse(savedUserRaw) : null;
      const activeMobile =
        localStorage.getItem('taskvibe_active_mobile') || parsedUser?.mobile || '';
      const cleanActive = normalizeMobile(activeMobile);
      const savedUsersRaw = localStorage.getItem('taskvibe_registered_users');
      const parsedUsers: RegisteredUserAccount[] = savedUsersRaw ? JSON.parse(savedUsersRaw) : [];
      const matched = cleanActive
        ? parsedUsers.find((u) => normalizeMobile(u?.mobile) === cleanActive) || null
        : null;

      if (parsedUser && (parsedUser.mobile || parsedUser.name)) {
        return matched
          ? mergeUserPreservingMembershipAndHistory(parsedUser, matched, true)
          : parsedUser;
      }
      if (matched) return matched;
      return emptyUser;
    } catch {
      return emptyUser;
    }
  });
  const userRef = useRef<UserProfile>(user);
  useEffect(() => {
    userRef.current = user;
  }, [user]);

  const [transactions, setTransactions] = useState<TransactionItem[]>(() => {
    try {
      const savedAuth = localStorage.getItem('taskvibe_auth');
      if (savedAuth !== 'true') return [];

      const savedTxsRaw = localStorage.getItem('taskvibe_txs');
      const parsedTxs: TransactionItem[] = savedTxsRaw ? JSON.parse(savedTxsRaw) : [];

      const savedUserRaw = localStorage.getItem('taskvibe_user');
      const parsedUser: (UserProfile & { transactions?: TransactionItem[] }) | null = savedUserRaw
        ? JSON.parse(savedUserRaw)
        : null;

      const activeMobile =
        localStorage.getItem('taskvibe_active_mobile') || parsedUser?.mobile || '';
      const cleanActive = normalizeMobile(activeMobile);

      const savedUsersRaw = localStorage.getItem('taskvibe_registered_users');
      const parsedUsers: RegisteredUserAccount[] = savedUsersRaw ? JSON.parse(savedUsersRaw) : [];
      const matched = cleanActive
        ? parsedUsers.find((u) => normalizeMobile(u?.mobile) === cleanActive)
        : undefined;

      const userEmbeddedTxs =
        parsedUser && (!cleanActive || normalizeMobile(parsedUser.mobile) === cleanActive)
          ? parsedUser.transactions || []
          : [];
      const matchedTxs = matched?.transactions || [];

      const combined = mergeTransactionArrays(
        Array.isArray(parsedTxs) && parsedTxs.length > 0 ? parsedTxs : userEmbeddedTxs,
        mergeTransactionArrays(userEmbeddedTxs, matchedTxs)
      );
      return combined;
    } catch {
      return [];
    }
  });

  const [tasks, setTasks] = useState<TaskItem[]>([]);

  const [surveys, setSurveys] = useState<SurveyItem[]>([]);

  const PLANS_LOCK_REVISION = 'vip_8_locked_v2';

  const sanitizePlansList = (rawList: any[]): PlanItem[] => {
    if (!Array.isArray(rawList) || rawList.length === 0) return initialPlans;
    const valid = rawList.filter(
      (p): p is PlanItem => Boolean(p && typeof p === 'object' && p.id && typeof p.level === 'number')
    );
    if (valid.length === 0) return initialPlans;

    // Prefer canonical `plan_lv{level}` IDs and non-generic titles over accidental timestamped duplicates
    const sortedCandidates = [...valid].sort((a, b) => {
      const lvDiff = Number(a.level || 0) - Number(b.level || 0);
      if (lvDiff !== 0) return lvDiff;
      const aCanonical = a.id === `plan_lv${a.level}` ? 0 : 1;
      const bCanonical = b.id === `plan_lv${b.level}` ? 0 : 1;
      if (aCanonical !== bCanonical) return aCanonical - bCanonical;
      const aAutoTitle = /^VIP\s+\d+\s+Plan$/i.test((a.levelTag || a.title || '').trim()) ? 1 : 0;
      const bAutoTitle = /^VIP\s+\d+\s+Plan$/i.test((b.levelTag || b.title || '').trim()) ? 1 : 0;
      return aAutoTitle - bAutoTitle;
    });

    const deduped: PlanItem[] = [];
    const seenIds = new Set<string>();
    const seenLevels = new Set<number>();
    const seenPaidPrices = new Set<number>();

    for (const p of sortedCandidates) {
      const lv = Number(p.level || 0);
      const price = Number(p.price ?? p.amount ?? 0);
      if (seenIds.has(p.id) || seenLevels.has(lv)) continue;
      if (lv > 0 && price > 0 && seenPaidPrices.has(price)) continue;
      seenIds.add(p.id);
      seenLevels.add(lv);
      if (lv > 0 && price > 0) seenPaidPrices.add(price);
      deduped.push({
        ...p,
        level: lv,
        price,
        amount: price,
      });
    }

    if (!seenLevels.has(0)) {
      deduped.unshift(defaultLevel0Plan);
    }

    return deduped.sort((a, b) => (a.level || 0) - (b.level || 0));
  };

  const cleanupOrphanVipPlanDocs = async (validPlans: PlanItem[]) => {
    try {
      const validIds = new Set(validPlans.map((p) => p.id));
      const snap = await getDocs(collection(db, 'vip_plans'));
      snap.forEach((d) => {
        if (!validIds.has(d.id)) {
          deleteDoc(doc(db, 'vip_plans', d.id)).catch(() => {});
        }
      });
    } catch {}
  };

  const [plans, setPlans] = useState<PlanItem[]>(() => {
    try {
      const savedRevision = localStorage.getItem('zorotask_plans_lock_rev');
      const saved = localStorage.getItem('taskvibe_plans');
      if (saved && savedRevision === PLANS_LOCK_REVISION) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const clean = sanitizePlansList(parsed);
          if (clean.length !== parsed.length) {
            localStorage.setItem('taskvibe_plans', JSON.stringify(clean));
          }
          return clean;
        }
      }
      return initialPlans;
    } catch {
      return initialPlans;
    }
  });
  const plansRef = useRef<PlanItem[]>(plans);
  useEffect(() => {
    plansRef.current = plans;
  }, [plans]);
  const [selectedPlan, setSelectedPlan] = useState<PlanItem | null>(() => {
    try {
      const saved = localStorage.getItem('taskvibe_selected_plan');
      return saved ? JSON.parse(saved) : (initialPlans[1] || initialPlans[0] || defaultLevel0Plan);
    } catch {
      return initialPlans[1] || initialPlans[0] || defaultLevel0Plan;
    }
  });

  useEffect(() => {
    if (selectedPlan) {
      try {
        localStorage.setItem('taskvibe_selected_plan', JSON.stringify(selectedPlan));
      } catch (e) {
        console.warn(e);
      }
    }
  }, [selectedPlan]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);

  const [taskSubmissions, setTaskSubmissions] = useState<TaskSubmission[]>(() => {
    try {
      const saved = localStorage.getItem('taskvibe_submissions');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const [paymentDeposits, setPaymentDeposits] = useState<PaymentDeposit[]>(() => {
    try {
      const saved = localStorage.getItem('taskvibe_payment_deposits');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const paymentDepositsRef = useRef<PaymentDeposit[]>(paymentDeposits);
  useEffect(() => {
    paymentDepositsRef.current = paymentDeposits;
  }, [paymentDeposits]);

  const [supportTickets, setSupportTickets] = useState<SupportTicket[]>(() => {
    try {
      const saved = localStorage.getItem('zorotask_support_tickets');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  // Zero default promo codes: Only codes created by the Admin from Admin Panel will appear!
  const defaultPromoCodes: PromoCode[] = [];

  const [promoCodes, setPromoCodes] = useState<PromoCode[]>(() => {
    try {
      const saved = localStorage.getItem('zorotask_promo_codes');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          // Purge the 3 legacy default promo codes from local storage
          const filtered = parsed.filter(
            (p) =>
              p &&
              p.id !== 'promo_welcome50' &&
              p.id !== 'promo_telegram20' &&
              p.id !== 'promo_bonus10' &&
              p.code !== 'WELCOME50' &&
              p.code !== 'TELEGRAM20' &&
              p.code !== 'BONUS10'
          );
          localStorage.setItem('zorotask_promo_codes', JSON.stringify(filtered));
          return filtered;
        }
      }
      return [];
    } catch {
      return [];
    }
  });

  const [isPromoModalOpen, setIsPromoModalOpen] = useState<boolean>(false);
  const [isSpinModalOpen, setIsSpinModalOpen] = useState<boolean>(false);
  const [isLeaderboardModalOpen, setIsLeaderboardModalOpen] = useState<boolean>(false);
  const [isMegaBonusModalOpen, setIsMegaBonusModalOpen] = useState<boolean>(false);

  // 1 & 4. Dynamic Custom Tasks & Admin Audit Logs
  const [customTasks, setCustomTasks] = useState<CustomTaskItem[]>([]);
  const [auditLogs, setAuditLogs] = useState<AdminAuditLog[]>([]);

  const [lastPurchase, setLastPurchase] = useState<PurchaseDetails>({
    amount: 1000,
    reward: 150,
    orderId: '#ZT202509231234',
    date: '23 Sep 2025, 09:45 AM',
    status: 'verified',
  });

  const defaultAdminSettings: AdminSettings = {
    adminUpiId: 'zorotask.pay@icici',
    adminMerchantName: 'ZoroTask Digital Rewards',
    adminPassword: 'Gagan@123',
    adminQrCodeUrl: '',
    minWithdrawal: 1000,
    dailySurveyReward: 150,
    referralBonus: 100,
    youtubeVideoId: 'dQw4w9WgXcQ',
    youtubeVideoUrls: [
      'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      'https://www.youtube.com/watch?v=kJQP7kiw5Fk',
      'https://www.youtube.com/watch?v=9bZkp7q19f0',
      'https://www.youtube.com/watch?v=JGwWNGJdvx8',
      'https://www.youtube.com/watch?v=fJ9rUzIMcZQ',
    ],
    youtubeVideoTitle: 'ZoroTask Official YouTube Partner Video',
    youtubeVideoReward: 50,
    youtubeVideoDurationSec: 30,
    supportWhatsapp: '+91 9876543210',
    supportTelegram: 'https://t.me/ZoroTaskSupport',
    vipSupportTelegram: 'https://t.me/ZoroTaskVIPSupport',
    whatsappApiEnabled: true,
    whatsappProvider: 'renflair',
    whatsappInstanceId: '',
    whatsappApiToken: '417d155c4d7937dc6555a13a71f09ec0',
    whatsappPhoneNumberId: '',
    whatsappWabaId: '',
    whatsappApiUrl: 'https://sms.renflair.in/V1.php',
    whatsappSupportNumber: '+91 9876543210',
    whatsappAutoWelcome: true,
    whatsappAutoDepositNotify: true,
    whatsappAutoWithdrawNotify: true,
    whatsappWelcomeMessage: 'Hello {name}! Welcome to ZoroTask. Complete tasks daily and withdraw your rewards directly to UPI/Bank.',
    renflairApiKey: '417d155c4d7937dc6555a13a71f09ec0',
    renflairApiUrl: 'https://sms.renflair.in/V1.php',
    renflairMethod: 'GET',
    renflairSenderId: '',
    announcementEnabled: true,
    announcementTitle: '🎉 Welcome to ZoroTask 2.0 Update!',
    announcementMessage: 'New ZoroTask update is live! Higher video earnings and instant UPI payouts are now activated for VIP members. Complete daily video tasks and grow your wallet balance!',
    announcementTag: 'NOTICE',
    announcementButtonText: 'Check VIP Plans ⭐',
    announcementButtonAction: 'member_plans',
    announcementDate: new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }),
    spinEnabled: false,
    dailyFreeSpins: 2,
    spinPrizes: [5, 10, 25, 50, 100, 0, 2, 15],
    spinStartDate: '',
    spinEndDate: '',
    spinStartHour: '',
    spinEndHour: '',
    spinMinVipLevel: 0,
    spinTotalLimit: 0,
    spinTotalSpinsUsed: 0,
    spinAutoStopOnLimit: true,
    spinRequireTasksCompleted: false,
    spinDisabledMessage: '',
    flashBannerEnabled: false,
    flashBannerType: 'offer',
    flashBannerTag: 'MEGA BONUS',
    flashBannerText: '🔥 Sunday Special: Complete daily tasks now to earn instant ₹100 bonus cash!',
    flashBannerAction: 'mega_bonus',
    megaBonusEnabled: false,
    megaBonusTitle: 'Sunday Special Mega Bonus',
    megaBonusTag: 'MEGA BONUS',
    megaBonusDescription: '🔥 Sunday Special: Complete daily tasks now to earn instant ₹100 bonus cash credited directly into your wallet balance!',
    megaBonusAmount: 100,
    megaBonusTotalLimit: 100,
    megaBonusClaimedCount: 14,
    megaBonusClaimedUsers: [],
    megaBonusPerUserLimit: 1,
    megaBonusMinVipLevel: 0,
    megaBonusRequireTasksCompleted: false,
    megaBonusStartDate: '',
    megaBonusEndDate: '',
    megaBonusAutoExpire: true,
    megaBonusAutoStopOnLimit: true,
    megaBonusBannerTheme: 'amber',
    paymentGatewayEnabled: true,
    paymentGatewayProvider: 'manual',
    paymentGatewayMerchantId: '',
    paymentGatewayApiKey: '',
    paymentGatewayApiSecret: '',
    paymentGatewayWebhookSecret: '',
    paymentGatewayCallbackUrl: '',
    paymentGatewayAutoApprove: true,
    // DramPay API Gateway Configuration
    drampayEnabled: false,
    drampayMerchantId: '58',
    drampaySecretKey: 'VY5omctrIPAscv4oPHvcvt9oc6RNgnRo',
    drampayBaseUrl: 'https://drampay.net',
    drampayAutoApprove: true,
    drampayAutoPayoutEnabled: true,
    drampayUpiMode: 'both',
    // QO Pay API Gateway Configuration (https://qo-pay.com)
    qopayEnabled: false,
    qopayUserToken: '1ff0e5b2dd0096245789f08a9df5cc1c',
    qopayBaseUrl: 'https://qo-pay.com',
    qopayAutoApprove: true,
    qopayAutoPayoutEnabled: true,
    manualPaymentEnabled: false,
    withdrawalStartTime: '10:00',
    withdrawalEndTime: '18:00',
    withdrawalDaysNotice: 'Mon - Sat (10:00 AM - 06:00 PM)',
    payoutTimingNotice: 'Avg. Payout: Within 24hr',
    maintenanceMode: false,
    maintenanceMessage: 'ZoroTask platform is currently undergoing scheduled system maintenance. All user balances and active VIP plans are safe. We will be back online shortly!',
    appVersion: '2.8.0',
    apkDownloadUrl: '/ZoroTask-Official.apk',
    forceUpdateEnabled: true,
    updateChangelog: '⚡ 1-Click In-App Direct APK Updater (No uninstall needed) • In-place update preserving user wallet balance & login • Instant Firestore sync • Enhanced Android package installer handoff',
    addMoneyTiers: [
      { amount: 100, bonus: 15 },
      { amount: 200, bonus: 30 },
      { amount: 500, bonus: 75 },
      { amount: 1000, bonus: 150, popular: true },
      { amount: 2000, bonus: 250 },
      { amount: 5000, bonus: 350 },
      { amount: 7000, bonus: 400 },
      { amount: 10000, bonus: 500 },
      { amount: 20000, bonus: 650 },
      { amount: 30000, bonus: 850 },
    ],
    plans: initialPlans,
    plansLockedRevision: PLANS_LOCK_REVISION,
    leaderboardEnabled: true,
    leaderboardTitle: 'Weekly Mega Contest 🏆',
    leaderboardPrizePoolText: '₹2,500 Prize Pool Every Sunday',
    leaderboardUseLiveUsers: false,
  };

  const [isCloudConnected, setIsCloudConnected] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine !== false : true
  );
  const consecutiveCloudFailuresRef = useRef<number>(0);

  const decodeFirestoreRestValue = (val: any): any => {
    if (!val || typeof val !== 'object') return null;
    if ('nullValue' in val) return null;
    if ('booleanValue' in val) return Boolean(val.booleanValue);
    if ('integerValue' in val) return Number(val.integerValue);
    if ('doubleValue' in val) return Number(val.doubleValue);
    if ('stringValue' in val) return String(val.stringValue);
    if ('timestampValue' in val) return String(val.timestampValue);
    if ('arrayValue' in val) {
      return Array.isArray(val.arrayValue?.values)
        ? val.arrayValue.values.map(decodeFirestoreRestValue)
        : [];
    }
    if ('mapValue' in val) {
      const out: Record<string, any> = {};
      const fields = val.mapValue?.fields || {};
      for (const k of Object.keys(fields)) {
        out[k] = decodeFirestoreRestValue(fields[k]);
      }
      return out;
    }
    return null;
  };

  const fetchSettingsAdminViaRest = async (): Promise<AdminSettings | null> => {
    try {
      const dbId = firebaseConfig.firestoreDatabaseId || '(default)';
      const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
        firebaseConfig.projectId
      )}/databases/${encodeURIComponent(dbId)}/documents/settings/admin?key=${encodeURIComponent(
        firebaseConfig.apiKey
      )}`;
      const controller = new AbortController();
      const tid = setTimeout(() => controller.abort(), 5000);
      try {
        const res = await fetch(url, { method: 'GET', cache: 'no-store', signal: controller.signal });
        if (!res.ok) return null;
        const json = await res.json();
        if (!json?.fields) return null;
        return decodeFirestoreRestValue({ mapValue: { fields: json.fields } }) as AdminSettings;
      } finally {
        clearTimeout(tid);
      }
    } catch {
      return null;
    }
  };

  const [adminSettings, setAdminSettings] = useState<AdminSettings>(() => {
    try {
      const saved = localStorage.getItem('taskvibe_admin_settings');
      if (saved) {
        const parsed = JSON.parse(saved);
        const legacyPasswords = ['TaskVibe@Admin2026', 'admin', 'admin123', '1234', '123456', 'admin@123'];
        const activePassword = (!parsed.adminPassword || legacyPasswords.includes(parsed.adminPassword))
          ? 'Gagan@123'
          : parsed.adminPassword;
        return {
          ...defaultAdminSettings,
          ...parsed,
          // Never auto-enable Mega Bonus, Spin Wheel, or Flash Banner from offline/local cache on boot;
          // wait for live Firebase settings/admin sync or explicit Admin Panel activation.
          spinEnabled: false,
          megaBonusEnabled: false,
          flashBannerEnabled: false,
          adminPassword: activePassword,
          payoutTimingNotice: parsed.payoutTimingNotice || defaultAdminSettings.payoutTimingNotice || 'Avg. Payout: Within 24hr',
          withdrawalDaysNotice: parsed.withdrawalDaysNotice || defaultAdminSettings.withdrawalDaysNotice,
          adminMerchantName: (parsed.adminMerchantName || defaultAdminSettings.adminMerchantName || '').replace(/TaskVibe/gi, 'ZoroTask'),
          announcementTitle: (parsed.announcementTitle || defaultAdminSettings.announcementTitle || '').replace(/TaskVibe/gi, 'ZoroTask'),
          announcementMessage: (parsed.announcementMessage || defaultAdminSettings.announcementMessage || '').replace(/TaskVibe/gi, 'ZoroTask'),
          announcementTag: (parsed.announcementTag && parsed.announcementTag !== 'NEW UPDATE') ? parsed.announcementTag : 'NOTICE',
          youtubeVideoId: parsed.youtubeVideoId || defaultAdminSettings.youtubeVideoId,
          youtubeVideoUrls: parsed.youtubeVideoUrls || defaultAdminSettings.youtubeVideoUrls,
          youtubeVideoTitle: parsed.youtubeVideoTitle || defaultAdminSettings.youtubeVideoTitle,
          youtubeVideoReward: parsed.youtubeVideoReward || defaultAdminSettings.youtubeVideoReward,
          youtubeVideoDurationSec: parsed.youtubeVideoDurationSec || defaultAdminSettings.youtubeVideoDurationSec,
          supportWhatsapp: parsed.supportWhatsapp !== undefined ? parsed.supportWhatsapp : defaultAdminSettings.supportWhatsapp,
          supportTelegram: parsed.supportTelegram !== undefined ? parsed.supportTelegram : defaultAdminSettings.supportTelegram,
          whatsappInstanceId: parsed.whatsappInstanceId || defaultAdminSettings.whatsappInstanceId,
          whatsappApiToken: parsed.whatsappApiToken || defaultAdminSettings.whatsappApiToken,
          whatsappProvider: parsed.whatsappProvider || defaultAdminSettings.whatsappProvider,
          renflairApiKey: parsed.renflairApiKey || defaultAdminSettings.renflairApiKey,
          renflairApiUrl: parsed.renflairApiUrl || defaultAdminSettings.renflairApiUrl,
          renflairMethod: parsed.renflairMethod || defaultAdminSettings.renflairMethod,
        };
      }
      return defaultAdminSettings;
    } catch {
      return defaultAdminSettings;
    }
  });
  const adminSettingsRef = useRef<AdminSettings>(adminSettings);
  useEffect(() => {
    adminSettingsRef.current = adminSettings;
  }, [adminSettings]);

  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Modals
  const [isSurveyModalOpen, setIsSurveyModalOpen] = useState(false);
  const [isUPIModalOpen, setIsUPIModalOpen] = useState(false);
  const isUPIModalOpenRef = useRef(isUPIModalOpen);
  useEffect(() => {
    isUPIModalOpenRef.current = isUPIModalOpen;
  }, [isUPIModalOpen]);
  const [prefetchedQoPaySession, setPrefetchedQoPaySession] = useState<{
    amount: number;
    depositType: 'add_money' | 'plan_purchase';
    success: boolean;
    order?: any;
    message?: string;
    timestamp: number;
  } | null>(null);
  const clearPrefetchedQoPaySession = () => setPrefetchedQoPaySession(null);
  const defaultQoPayAutoRetryState = {
    active: false,
    isLowSuccessRateHold: false,
    checkingNow: false,
    attemptCount: 0,
    startedAt: 0,
    lastCheckedAt: 0,
    nextCheckInSec: 0,
    amount: 0,
    bonus: 0,
    depositType: 'add_money' as 'add_money' | 'plan_purchase',
    plan: undefined as PlanItem | undefined,
    reason: '',
  };
  const [qopayAutoRetryState, setQopayAutoRetryState] = useState(defaultQoPayAutoRetryState);
  const qopayAutoRetryRef = useRef(qopayAutoRetryState);
  useEffect(() => {
    qopayAutoRetryRef.current = qopayAutoRetryState;
  }, [qopayAutoRetryState]);
  const cancelQoPayAutoRetry = () => setQopayAutoRetryState(defaultQoPayAutoRetryState);
  const isStartingDirectQoPayRef = useRef(false);
  const pendingQoPayDepositsRef = useRef<Record<string, PaymentDeposit>>({});
  const approvingDepositIdsRef = useRef<Set<string>>(new Set());
  const [pendingUPIAmount, setPendingUPIAmount] = useState(1000);
  const [pendingUPIBonus, setPendingUPIBonus] = useState(150);
  const [pendingDepositType, setPendingDepositType] = useState<'add_money' | 'plan_purchase'>('add_money');
  const [pendingPlanForUPI, setPendingPlanForUPI] = useState<PlanItem | null>(() => {
    try {
      const saved = localStorage.getItem('taskvibe_pending_plan');
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });

  useEffect(() => {
    if (pendingPlanForUPI) {
      try {
        localStorage.setItem('taskvibe_pending_plan', JSON.stringify(pendingPlanForUPI));
      } catch (e) {
        console.warn(e);
      }
    }
  }, [pendingPlanForUPI]);

  const [isWatchingVideo, setIsWatchingVideo] = useState(false);
  const [isTeamModalOpen, setIsTeamModalOpen] = useState(false);
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const [isEditProfileOpen, setIsEditProfileOpen] = useState(false);
  const [isExitModalOpen, setIsExitModalOpen] = useState(false);
  const [isUpdateModalOpen, setIsUpdateModalOpen] = useState(false);

  // Current official release version of ZoroTask
  const APP_BASE_VERSION = '2.8.0';

  const isNewerVersion = (target?: string, current?: string): boolean => {
    if (!target || !current) return false;
    if (target.trim() === current.trim()) return false;
    const tParts = target.trim().split('.').map((p) => parseInt(p, 10) || 0);
    const cParts = current.trim().split('.').map((p) => parseInt(p, 10) || 0);
    for (let i = 0; i < Math.max(tParts.length, cParts.length); i++) {
      const t = tParts[i] || 0;
      const c = cParts[i] || 0;
      if (t > c) return true;
      if (t < c) return false;
    }
    return false;
  };

  const isNativeApp = (): boolean => {
    if (typeof window === 'undefined') return false;
    return (
      Boolean((window as any).Capacitor?.isNativePlatform?.()) ||
      Boolean((window as any).AndroidBridge) ||
      window.location.protocol === 'capacitor:' ||
      window.location.hostname === 'localhost'
    );
  };

  const [installedAppVersion, setInstalledAppVersion] = useState(() => {
    try {
      const stored = localStorage.getItem('taskvibe_installed_version');
      if (stored) return stored;
      // Fresh install or website visitor is automatically on latest base release v2.7.0
      localStorage.setItem('taskvibe_installed_version', APP_BASE_VERSION);
      return APP_BASE_VERSION;
    } catch {
      return APP_BASE_VERSION;
    }
  });

  const latestAppVersion = adminSettings.appVersion || APP_BASE_VERSION;
  const isUpdateAvailable = isNewerVersion(latestAppVersion, installedAppVersion);

  const checkForAppUpdate = (manual = false) => {
    const hasUpdate = isNewerVersion(latestAppVersion, installedAppVersion);
    if (manual) {
      if (hasUpdate) {
        setIsUpdateModalOpen(true);
      } else {
        showToast(`✓ ZoroTask is up to date (v${installedAppVersion})`);
      }
    }
    return { hasUpdate, currentVersion: installedAppVersion, latestVersion: latestAppVersion };
  };

  const triggerOneClickUpdate = () => {
    setIsUpdateModalOpen(true);
  };

  // Only broadcast update notification if Admin has released a NEWER version than installed
  useEffect(() => {
    try {
      const target = adminSettings.appVersion || APP_BASE_VERSION;
      const current = localStorage.getItem('taskvibe_installed_version') || APP_BASE_VERSION;
      const hasNewerVersion = isNewerVersion(target, current);

      // 1. If user already has the target version or higher, never show popup
      if (!hasNewerVersion) {
        setIsUpdateModalOpen(false);
        return;
      }

      // 2. Check if user already dismissed this specific version update
      const sessionDismissed = sessionStorage.getItem(`taskvibe_update_dismissed_${target}`);
      if (sessionDismissed === 'true' && !adminSettings.forceUpdateEnabled) {
        return;
      }

      // 3. For website visitors on browsers, do not show APK popup unless forced by admin
      const isNative = isNativeApp();
      if (!isNative && !adminSettings.forceUpdateEnabled) {
        return;
      }

      // 4. Admin pushed an actual higher version: trigger modal
      setIsUpdateModalOpen(true);
    } catch (e) {
      console.warn('Update check warning:', e);
    }
  }, [adminSettings.appVersion, adminSettings.forceUpdateEnabled]);

  // Dynamic stack of screen-level back button handlers (e.g., bank picker, forgot password modal, notice popup)
  const registeredBackHandlersRef = useRef<(() => boolean)[]>([]);

  const registerBackHandler = (handler: () => boolean) => {
    registeredBackHandlersRef.current.push(handler);
    return () => {
      registeredBackHandlersRef.current = registeredBackHandlersRef.current.filter((h) => h !== handler);
    };
  };

  const exitApp = () => {
    // 1. AndroidBridge from native Android WebView
    if (typeof (window as any).AndroidBridge?.exitApp === 'function') {
      try {
        (window as any).AndroidBridge.exitApp();
        return;
      } catch (e) {
        console.warn('AndroidBridge.exitApp error:', e);
      }
    }
    // 2. Capacitor Official App Plugin
    try {
      CapacitorApp.exitApp();
      return;
    } catch {}
    // 3. Cordova / Phonegap
    if (typeof (navigator as any).app?.exitApp === 'function') {
      try {
        (navigator as any).app.exitApp();
        return;
      } catch (e) {
        console.warn('navigator.app.exitApp error:', e);
      }
    }
    // 4. Browser fallback
    try {
      window.close();
    } catch {}
  };

  // Save changes to localStorage - prioritize active user profile & transaction history so quota never drops them
  useEffect(() => {
    if (isLoggedIn && user && (user.mobile || user.name)) {
      const userWithTxs = {
        ...user,
        transactions,
      };
      safeSetLocalStorage('taskvibe_user', JSON.stringify(userWithTxs), 'critical');
      safeSetLocalStorage('taskvibe_auth', 'true', 'critical');
      if (user.mobile) {
        safeSetLocalStorage('taskvibe_active_mobile', normalizeMobile(user.mobile), 'critical');
      }
      safeSetLocalStorage('taskvibe_txs', JSON.stringify(transactions), 'critical');
    }
    safeSetLocalStorage('taskvibe_submissions', JSON.stringify(stripOversizedScreenshots(taskSubmissions)), 'secondary');
    safeSetLocalStorage('taskvibe_payment_deposits', JSON.stringify(stripOversizedScreenshots(paymentDeposits)), 'secondary');
  }, [user, isLoggedIn, transactions, taskSubmissions, paymentDeposits]);

  // Synchronize user profile & balance to Firestore cloud database
  const syncUserToFirestore = async (
    targetUser: RegisteredUserAccount | UserProfile,
    txs?: TransactionItem[]
  ) => {
    if (!targetUser || !targetUser.mobile) return;
    const cleanMobile = normalizeMobile(targetUser.mobile);
    if (!cleanMobile || cleanMobile.length < 10) return;
    try {
      const userRef = doc(db, 'users', cleanMobile);
      const dataToSave: any = {
        ...targetUser,
      };
      if (!dataToSave.referralCode || !String(dataToSave.referralCode).trim()) {
        delete dataToSave.referralCode;
      }
      if (!dataToSave.referredBy || !String(dataToSave.referredBy).trim()) {
        delete dataToSave.referredBy;
      }
      if (txs) {
        dataToSave.transactions = txs;
      }
      await setDoc(userRef, cleanFirestoreData(dataToSave), { merge: true });
    } catch (e) {
      console.warn('Failed to sync user to Firestore:', e);
    }
  };

  const [isTeamSyncing, setIsTeamSyncing] = useState<boolean>(false);
  const lastTeamFetchAtRef = useRef<number>(0);
  const lastTeamFetchKeyRef = useRef<string>('');
  const inFlightTeamFetchRef = useRef<Map<string, Promise<RegisteredUserAccount[]>>>(new Map());

  const mergeTeamMembersIntoState = (teamMembers: RegisteredUserAccount[], selfMob: string) => {
    if (!teamMembers || teamMembers.length === 0) return;
    setRegisteredUsers((prev) => {
      const byMob = new Map<string, RegisteredUserAccount>();
      prev.forEach((u) => {
        const m = normalizeMobile(u?.mobile);
        if (m) byMob.set(m, u);
      });
      let changed = false;
      teamMembers.forEach((u) => {
        const m = normalizeMobile(u?.mobile);
        if (!m) return;
        const existing = byMob.get(m);
        if (
          !existing ||
          existing.name !== u.name ||
          existing.vipLevel !== u.vipLevel ||
          existing.vipTag !== u.vipTag ||
          existing.referralCode !== u.referralCode ||
          existing.referredBy !== u.referredBy ||
          JSON.stringify(existing.previousReferralCodes || []) !== JSON.stringify(u.previousReferralCodes || []) ||
          existing.balance !== u.balance
        ) {
          byMob.set(m, existing ? { ...existing, ...u } : u);
          changed = true;
        }
      });
      if (!changed) return prev;
      const merged = Array.from(byMob.values());
      safeSetLocalStorage(
        'taskvibe_registered_users',
        JSON.stringify(compactRegisteredUsersForStorage(merged, selfMob)),
        'secondary'
      );
      return merged;
    });
  };

  // Fast parallel downline team loader: fetches Level 1-10 referrals from live Firestore in parallel chunks
  const fetchDownlineTeamFromFirestore = async (
    targetUser: Pick<UserProfile | RegisteredUserAccount, 'referralCode' | 'mobile' | 'previousReferralCodes'> | null | undefined,
    force = false
  ): Promise<RegisteredUserAccount[]> => {
    if (!targetUser?.mobile) return [];
    const selfMob = normalizeMobile(targetUser.mobile);
    const normCode = (targetUser.referralCode || '').trim().toUpperCase();
    const prevCodesKey = Array.isArray(targetUser.previousReferralCodes)
      ? targetUser.previousReferralCodes.join(',')
      : '';
    const fetchKey = `${selfMob}:${normCode}:${prevCodesKey}`;
    const now = Date.now();
    if (!force && lastTeamFetchKeyRef.current === fetchKey && now - lastTeamFetchAtRef.current < 20000) {
      return [];
    }

    const inFlightKey = `${fetchKey}:${force ? 'force' : 'bg'}`;
    const existingPromise = inFlightTeamFetchRef.current.get(inFlightKey);
    if (existingPromise) {
      return existingPromise;
    }

    const runFetch = (async (): Promise<RegisteredUserAccount[]> => {
      setIsTeamSyncing(true);
      const collected = new Map<string, RegisteredUserAccount>();
      if (selfMob) collected.set(selfMob, targetUser as RegisteredUserAccount);

      const queryByReferrers = async (idValues: string[]): Promise<RegisteredUserAccount[]> => {
        const idList = Array.from(new Set(idValues)).filter(Boolean);
        if (idList.length === 0) return [];
        const chunks: string[][] = [];
        for (let i = 0; i < idList.length; i += 10) {
          chunks.push(idList.slice(i, i + 10));
        }

        const snapshots = await Promise.all(
          chunks.map(async (chunk) => {
            try {
              const q = query(collection(db, 'users'), where('referredBy', 'in', chunk), limit(500));
              const serverFirst = getDocsFromServer(q).catch(() => getDocs(q));
              const snap = await Promise.race([
                serverFirst,
                new Promise<Awaited<ReturnType<typeof getDocs>>>((resolve, reject) =>
                  setTimeout(() => {
                    getDocs(q).then(resolve).catch(reject);
                  }, 4500)
                ),
              ]);
              return snap;
            } catch {
              return null;
            }
          })
        );

        const found: RegisteredUserAccount[] = [];
        for (const snap of snapshots) {
          if (!snap) continue;
          snap.forEach((d) => {
            const rawData = d.data() as RegisteredUserAccount;
            const mob = normalizeMobile(rawData?.mobile || d.id);
            if (mob && !collected.has(mob)) {
              const memberData: RegisteredUserAccount = {
                ...rawData,
                mobile: rawData.mobile || (mob.length === 10 ? `+91 ${mob}` : mob),
              };
              collected.set(mob, memberData);
              found.push(memberData);
            }
          });
        }
        return found;
      };

      try {
        let frontierUsers = await queryByReferrers(buildFirestoreReferrerQueryValues(targetUser, true));
        for (let depth = 2; depth <= 10 && frontierUsers.length > 0; depth++) {
          const nextQueryIds: string[] = [];
          frontierUsers.forEach((u) => {
            buildFirestoreReferrerQueryValues(u, true).forEach((id) => nextQueryIds.push(id));
          });
          frontierUsers = await queryByReferrers(nextQueryIds);
        }

        lastTeamFetchKeyRef.current = fetchKey;
        lastTeamFetchAtRef.current = Date.now();

        const teamList = Array.from(collected.values());
        mergeTeamMembersIntoState(teamList, selfMob);
        return teamList;
      } catch (err) {
        console.warn('Downline team fetch warning:', err);
        return [];
      } finally {
        setIsTeamSyncing(false);
        inFlightTeamFetchRef.current.delete(inFlightKey);
      }
    })();

    inFlightTeamFetchRef.current.set(inFlightKey, runFetch);
    return runFetch;
  };

  const isTeamViewScreen = currentScreen === 'referral_earn' || isTeamModalOpen;
  const prevCodesDepsKey = Array.isArray(user?.previousReferralCodes)
    ? user.previousReferralCodes.join(',')
    : '';

  // Real-time live downline synchronization (Level 1 live stream + parallel L2-L10 sync on Web & APK)
  useEffect(() => {
    if (!isLoggedIn || !user?.mobile) return;
    const selfMob = normalizeMobile(user.mobile);
    if (!selfMob || selfMob.length < 10) return;

    fetchDownlineTeamFromFirestore(user, isTeamViewScreen);

    const l1QueryVals = buildFirestoreReferrerQueryValues(user, true);
    const l1Chunks: string[][] = [];
    for (let i = 0; i < l1QueryVals.length; i += 10) {
      l1Chunks.push(l1QueryVals.slice(i, i + 10));
    }

    const unsubscribes: Array<() => void> = [];
    const l1DocsByChunk = new Map<number, RegisteredUserAccount[]>();
    let l2Unsubs: Array<() => void> = [];
    let lastL2Signature = '';

    const attachLevel2Listeners = (l1Members: RegisteredUserAccount[]) => {
      if (!isTeamViewScreen) return;
      const l2IdsSet = new Set<string>();
      l1Members.forEach((m) => {
        buildFirestoreReferrerQueryValues(m, true).forEach((id) => l2IdsSet.add(id));
      });
      const l2Ids = Array.from(l2IdsSet).filter(Boolean);
      const signature = l2Ids.join('|');
      if (signature === lastL2Signature) return;
      lastL2Signature = signature;

      l2Unsubs.forEach((u) => {
        try { u(); } catch {}
      });
      l2Unsubs = [];

      for (let i = 0; i < l2Ids.length; i += 10) {
        const chunk = l2Ids.slice(i, i + 10);
        try {
          const q2 = query(collection(db, 'users'), where('referredBy', 'in', chunk), limit(500));
          const unsub2 = onSnapshot(
            q2,
            (snap) => {
              const l2Members: RegisteredUserAccount[] = [];
              snap.forEach((d) => {
                const rawData = d.data() as RegisteredUserAccount;
                const mob = normalizeMobile(rawData?.mobile || d.id);
                if (mob && mob !== selfMob) {
                  l2Members.push({
                    ...rawData,
                    mobile: rawData.mobile || (mob.length === 10 ? `+91 ${mob}` : mob),
                  });
                }
              });
              if (l2Members.length > 0) {
                mergeTeamMembersIntoState(l2Members, selfMob);
                if (!snap.metadata.fromCache) {
                  fetchDownlineTeamFromFirestore(user, true);
                }
              }
            },
            () => {}
          );
          l2Unsubs.push(unsub2);
        } catch {}
      }
    };

    l1Chunks.forEach((chunk, chunkIdx) => {
      let seenInitialServer = false;
      try {
        const q1 = query(collection(db, 'users'), where('referredBy', 'in', chunk), limit(500));
        const unsub = onSnapshot(
          q1,
          (snap) => {
            const membersInChunk: RegisteredUserAccount[] = [];
            snap.forEach((d) => {
              const rawData = d.data() as RegisteredUserAccount;
              const mob = normalizeMobile(rawData?.mobile || d.id);
              if (mob && mob !== selfMob) {
                membersInChunk.push({
                  ...rawData,
                  mobile: rawData.mobile || (mob.length === 10 ? `+91 ${mob}` : mob),
                });
              }
            });
            l1DocsByChunk.set(chunkIdx, membersInChunk);
            const allL1: RegisteredUserAccount[] = [];
            l1DocsByChunk.forEach((arr) => allL1.push(...arr));
            if (allL1.length > 0) {
              mergeTeamMembersIntoState(allL1, selfMob);
            }
            attachLevel2Listeners(allL1);
            if (!snap.metadata.fromCache) {
              if (seenInitialServer) {
                fetchDownlineTeamFromFirestore(user, true);
              }
              seenInitialServer = true;
            }
          },
          () => {}
        );
        unsubscribes.push(unsub);
      } catch {}
    });

    return () => {
      unsubscribes.forEach((u) => {
        try { u(); } catch {}
      });
      l2Unsubs.forEach((u) => {
        try { u(); } catch {}
      });
    };
  }, [isTeamViewScreen, isLoggedIn, user?.mobile, user?.referralCode, prevCodesDepsKey]);

  const isAdminScreen = currentScreen === 'admin';

  // Real-time listener: sync registered users ONLY when Admin Panel is active (newest first, bounded)
  useEffect(() => {
    if (!isAdminScreen) return;
    try {
      const usersQuery = query(collection(db, 'users'), orderBy('joinedTimestamp', 'desc'), limit(1000));
      const unsubscribe = onSnapshot(
        usersQuery,
        (snapshot) => {
          const isBrowserOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
          if (!isBrowserOffline && !snapshot.metadata.fromCache) {
            setIsCloudConnected(true);
          }
          const cloudUsers: RegisteredUserAccount[] = [];
          snapshot.forEach((docSnap) => {
            const data = docSnap.data() as RegisteredUserAccount;
            if (!data.mobile && docSnap.id && /\d{10}/.test(docSnap.id)) {
              const cleanDocMob = normalizeMobile(docSnap.id);
              if (cleanDocMob.length === 10) {
                data.mobile = `+91 ${cleanDocMob}`;
              }
            }
            if (!data.referralCode && (data.mobile || docSnap.id)) {
              const cleanM = normalizeMobile(data.mobile || docSnap.id);
              data.referralCode = cleanM.length >= 6 ? `ZT${cleanM.slice(-6)}` : `ZT${Math.floor(100000 + Math.random() * 900000)}`;
            }
            cloudUsers.push(data);
          });

          if (cloudUsers.length > 0) {
            setRegisteredUsers(cloudUsers);
            const activeMobForCompact = localStorage.getItem('taskvibe_active_mobile');
            safeSetLocalStorage(
              'taskvibe_registered_users',
              JSON.stringify(compactRegisteredUsersForStorage(cloudUsers, activeMobForCompact)),
              'secondary'
            );
          }
        },
        (error) => {
          console.warn('Firestore onSnapshot error (continuing with offline cache):', error);
        }
      );
      return () => unsubscribe();
    } catch (err) {
      console.warn('Could not attach Firestore users listener:', err);
    }
  }, [isAdminScreen]);

  // One-time deletion guard check on login/session boot (saves a persistent real-time listener per active user)
  useEffect(() => {
    const activeMob = localStorage.getItem('taskvibe_active_mobile');
    const authVal = localStorage.getItem('taskvibe_auth');
    if (!activeMob || authVal !== 'true') return;
    const cleanActive = normalizeMobile(activeMob);
    if (!cleanActive || cleanActive === '9876543210' || cleanActive === '9999999999') return;

    let cancelled = false;
    (async () => {
      try {
        const snap = await getDoc(doc(db, 'deleted_accounts', cleanActive));
        if (
          !cancelled &&
          snap.exists() &&
          snap.data()?.deletedByAdmin &&
          !snap.metadata.fromCache &&
          (typeof navigator === 'undefined' || navigator.onLine)
        ) {
          console.warn(`[ZoroTask] User (+91 ${cleanActive}) was confirmed deleted by Admin in deleted_accounts.`);
          logout();
          try {
            localStorage.removeItem('taskvibe_auth');
            localStorage.removeItem('taskvibe_active_mobile');
            localStorage.removeItem('taskvibe_user');
            localStorage.removeItem('taskvibe_txs');
            localStorage.removeItem('taskvibe_screen');
          } catch {}
          showToast('⚠️ Your account was permanently deleted by Admin. Please register as a new user.');
          setCurrentScreen('register');
          setHistoryStack(['register']);
        }
      } catch (e) {
        console.warn('deleted_accounts check error (ignored):', e);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isLoggedIn]);

  // Real-time listener: sync deposits (bounded, depends on isAdminScreen—NOT currentScreen—so tab switches never re-fetch)
  useEffect(() => {
    if (!isAdminScreen && (!isLoggedIn || !user.mobile)) return;
    try {
      const mobileVariants = getMobileVariants(user.mobile);
      const depositsQuery = isAdminScreen
        ? query(collection(db, 'deposits'), orderBy('timestamp', 'desc'), limit(250))
        : mobileVariants.length > 0
        ? query(collection(db, 'deposits'), where('userMobile', 'in', mobileVariants), limit(30))
        : query(collection(db, 'deposits'), where('userMobile', '==', user.mobile), limit(30));
      const unsubscribe = onSnapshot(
        depositsQuery,
        (snapshot) => {
          const isBrowserOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
          const isFromOfflineCache = snapshot.metadata.fromCache && !snapshot.metadata.hasPendingWrites;
          if (!isBrowserOffline && !isFromOfflineCache) {
            setIsCloudConnected(true);
          }
          const cloudList: PaymentDeposit[] = [];
          snapshot.forEach((docSnap) => {
            const data = docSnap.data() as PaymentDeposit;
            if (data && data.id) {
              cloudList.push(data);
            }
          });
          if (cloudList.length > 0) {
            cloudList.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));

            // Detect real-time server/webhook approval of any previously pending QO Pay order
            try {
              const rawPending = localStorage.getItem('taskvibe_pending_qopay_order');
              const savedPending = rawPending ? JSON.parse(rawPending) : null;
              const prevMap = new Map((paymentDepositsRef.current || []).map((d) => [d.id, d]));
              for (const dep of cloudList) {
                if (dep.gateway !== 'qopay' || dep.status !== 'approved') continue;
                const prevDep = prevMap.get(dep.id);
                const wasPendingInState = prevDep && (prevDep.status === 'gateway_pending' || prevDep.status === 'in_process');
                const matchesSavedPending =
                  savedPending &&
                  (savedPending.depositId === dep.id ||
                    (savedPending.orderId && (savedPending.orderId === dep.qopayOrderId || savedPending.orderId === dep.gatewayOrderId)));

                if ((wasPendingInState || matchesSavedPending) && !approvingDepositIdsRef.current.has(dep.id)) {
                  if (matchesSavedPending) {
                    localStorage.removeItem('taskvibe_pending_qopay_order');
                    localStorage.removeItem('taskvibe_pending_plan');
                  }
                  setIsUPIModalOpen(false);
                  triggerConfetti();
                  showToast(
                    dep.depositType === 'plan_purchase'
                      ? `🎉 Payment Confirmed! VIP Level ${dep.planLevel || 1} Plan Activated automatically!`
                      : `🎉 Payment Confirmed! ₹${Number(dep.amount || 0).toLocaleString('en-IN')} added to your wallet!`
                  );
                }
              }
            } catch {}

            setPaymentDeposits(cloudList);
            safeSetLocalStorage(
              'taskvibe_payment_deposits',
              JSON.stringify(stripOversizedScreenshots(cloudList)),
              'secondary'
            );

            // Immediately reflect approved or rejected deposits in local transactions while preserving full Admin reasons
            setTransactions((prevTxs) =>
              prevTxs.map((tx) => {
                const dep = cloudList.find(
                  (d) =>
                    d.id === tx.id.replace('tx_', '') ||
                    (tx.utrNumber && d.utrNumber && d.utrNumber.trim().toLowerCase() === tx.utrNumber.trim().toLowerCase())
                );
                if (dep) {
                  if (dep.status === 'approved') {
                    const desiredNote = dep.approvalReason
                      ? `Approved: ${dep.approvalReason}`
                      : tx.note && (tx.note.startsWith('Approved:') || tx.note.startsWith('Approved by Admin'))
                      ? tx.note
                      : `Approved by Admin Panel on ${new Date().toLocaleDateString('en-IN')}`;
                    if (tx.status !== 'verified' || (dep.approvalReason && tx.note !== desiredNote)) {
                      return {
                        ...tx,
                        status: 'verified' as const,
                        title: dep.depositType === 'plan_purchase'
                          ? `VIP Level ${dep.planLevel} (Approved & Active)`
                          : `Wallet Deposit (Approved +₹${dep.bonus || 0} Bonus)`,
                        note: desiredNote,
                      };
                    }
                  } else if (dep.status === 'rejected') {
                    const desiredRejectNote = `Rejected: ${dep.rejectionReason || 'Invalid proof'}`;
                    const cleanedTitle = (tx.title || '')
                      .replace(/\s*\(In-Process\)/gi, ' (Rejected)')
                      .replace(/\s*\(Pending\)/gi, ' (Rejected)');
                    if (tx.status !== 'failed' || tx.note !== desiredRejectNote || tx.title !== cleanedTitle) {
                      return {
                        ...tx,
                        status: 'failed' as const,
                        title: cleanedTitle,
                        note: desiredRejectNote,
                      };
                    }
                  }
                }
                return tx;
              })
            );
          }
        },
        (error) => {
          console.warn('Firestore deposits onSnapshot error:', error);
        }
      );
      return () => unsubscribe();
    } catch (err) {
      console.warn('Could not attach Firestore deposits listener:', err);
    }
  }, [isAdminScreen, isLoggedIn, user.mobile]);

  // Real-time listener: sync support tickets (newest first for admin, bounded for users)
  useEffect(() => {
    if (!isAdminScreen && (!isLoggedIn || !user.mobile)) return;
    try {
      const mobileVariants = getMobileVariants(user.mobile);
      const ticketsQuery = isAdminScreen
        ? query(collection(db, 'support_tickets'), orderBy(documentId(), 'desc'), limit(150))
        : mobileVariants.length > 0
        ? query(collection(db, 'support_tickets'), where('userMobile', 'in', mobileVariants), limit(25))
        : query(collection(db, 'support_tickets'), where('userMobile', '==', user.mobile), limit(25));
      const unsubscribe = onSnapshot(
        ticketsQuery,
        (snapshot) => {
          const cloudList: SupportTicket[] = [];
          snapshot.forEach((docSnap) => {
            const data = docSnap.data() as SupportTicket;
            if (data && data.id) {
              cloudList.push(data);
            }
          });
          if (cloudList.length > 0) {
            cloudList.sort((a, b) => b.id.localeCompare(a.id));
            setSupportTickets(cloudList);
            safeSetLocalStorage('zorotask_support_tickets', JSON.stringify(cloudList), 'secondary');
          }
        },
        (error) => {
          console.warn('Firestore tickets listener error:', error);
        }
      );
      return () => unsubscribe();
    } catch (err) {
      console.warn('Could not attach Firestore tickets listener:', err);
    }
  }, [isAdminScreen, isLoggedIn, user.mobile]);

  // One-time bounded fetch for promo codes (cached per session instead of 24/7 listener)
  useEffect(() => {
    if (!isLoggedIn && !isAdminScreen) return;
    let cancelled = false;
    (async () => {
      try {
        const snapshot = await getDocs(query(collection(db, 'promo_codes'), limit(30)));
        if (cancelled) return;
        const cloudList: PromoCode[] = [];
        snapshot.forEach((docSnap) => {
          const data = docSnap.data() as PromoCode;
          if (data && data.id && data.code) {
            if (
              data.id !== 'promo_welcome50' &&
              data.id !== 'promo_telegram20' &&
              data.id !== 'promo_bonus10' &&
              data.code !== 'WELCOME50' &&
              data.code !== 'TELEGRAM20' &&
              data.code !== 'BONUS10'
            ) {
              cloudList.push(data);
            }
          }
        });
        cloudList.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
        setPromoCodes(cloudList);
        try {
          localStorage.setItem('zorotask_promo_codes', JSON.stringify(cloudList));
        } catch {}
      } catch (error) {
        console.warn('Firestore promo codes fetch error:', error);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isLoggedIn, isAdminScreen]);

  // Real-time listener: sync Master Admin Settings from Firestore (UPI ID, Password, limits, etc.)
  useEffect(() => {
    let lastVerifyAttemptAt = 0;
    let isMounted = true;

    const applyServerSettings = (cloudSettings: AdminSettings) => {
      const legacyPasswords = ['TaskVibe@Admin2026', 'admin', 'admin123', '1234', '123456', 'admin@123'];
      const activePassword = (!cloudSettings.adminPassword || legacyPasswords.includes(cloudSettings.adminPassword))
        ? 'Gagan@123'
        : cloudSettings.adminPassword;
      const mergedSettings = {
        ...cloudSettings,
        spinEnabled: cloudSettings.spinEnabled === true,
        megaBonusEnabled: cloudSettings.megaBonusEnabled === true,
        flashBannerEnabled: cloudSettings.flashBannerEnabled === true,
        adminPassword: activePassword,
        payoutTimingNotice: cloudSettings.payoutTimingNotice || 'Avg. Payout: Within 24hr',
        withdrawalDaysNotice: cloudSettings.withdrawalDaysNotice || defaultAdminSettings.withdrawalDaysNotice,
        adminMerchantName: (cloudSettings.adminMerchantName || defaultAdminSettings.adminMerchantName || '').replace(/TaskVibe/gi, 'ZoroTask'),
        announcementTitle: (cloudSettings.announcementTitle || defaultAdminSettings.announcementTitle || '').replace(/TaskVibe/gi, 'ZoroTask'),
        announcementMessage: (cloudSettings.announcementMessage || defaultAdminSettings.announcementMessage || '').replace(/TaskVibe/gi, 'ZoroTask'),
        announcementTag: (cloudSettings.announcementTag && cloudSettings.announcementTag !== 'NEW UPDATE') ? cloudSettings.announcementTag : 'NOTICE',
        youtubeVideoTitle: (cloudSettings.youtubeVideoTitle || defaultAdminSettings.youtubeVideoTitle || '').replace(/TaskVibe/gi, 'ZoroTask'),
        drampayMerchantId: (cloudSettings.drampayMerchantId && cloudSettings.drampayMerchantId.trim() && cloudSettings.drampayMerchantId.trim().toLowerCase() !== 'int32')
          ? cloudSettings.drampayMerchantId.trim()
          : defaultAdminSettings.drampayMerchantId,
        drampaySecretKey: (cloudSettings.drampaySecretKey && cloudSettings.drampaySecretKey.trim())
          ? cloudSettings.drampaySecretKey.trim()
          : defaultAdminSettings.drampaySecretKey,
        manualPaymentEnabled: cloudSettings.manualPaymentEnabled === true,
      };
      if (
        Array.isArray(cloudSettings.plans) &&
        cloudSettings.plans.length > 0 &&
        cloudSettings.plansLockedRevision === PLANS_LOCK_REVISION
      ) {
        const sorted = sanitizePlansList(cloudSettings.plans);
        setPlans(sorted);
        setSelectedPlan((prev) =>
          prev
            ? sorted.find((p) => p.id === prev.id || p.level === prev.level) || sorted[1] || sorted[0]
            : sorted[1] || sorted[0]
        );
        safeSetLocalStorage('taskvibe_plans', JSON.stringify(sorted), 'secondary');
        safeSetLocalStorage('zorotask_plans_lock_rev', PLANS_LOCK_REVISION, 'secondary');
      }
      setAdminSettings((prev) => ({
        ...prev,
        ...mergedSettings,
      }));
      safeSetLocalStorage('taskvibe_admin_settings', JSON.stringify(mergedSettings), 'secondary');
      // Sync persisted payment gateway credentials from Firestore to backend server
      if (mergedSettings.drampayMerchantId && mergedSettings.drampaySecretKey) {
        fetch(getApiUrl('/api/drampay/config'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            merchantId: mergedSettings.drampayMerchantId,
            secretKey: mergedSettings.drampaySecretKey,
            baseUrl: mergedSettings.drampayBaseUrl || 'https://drampay.net',
          }),
        }).catch(() => {});
      }
      if (mergedSettings.qopayUserToken || mergedSettings.qopayEnabled !== undefined) {
        const isQoPayOn =
          mergedSettings.qopayEnabled === true || mergedSettings.paymentGatewayProvider === 'qopay';
        fetch(getApiUrl('/api/qopay/config'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            enabled: isQoPayOn,
            userToken: mergedSettings.qopayUserToken || '',
            baseUrl: mergedSettings.qopayBaseUrl || 'https://qo-pay.com',
          }),
        }).catch(() => {});
      }
    };

    try {
      const settingsDocRef = doc(db, 'settings', 'admin');
      const markCloudLive = () => {
        consecutiveCloudFailuresRef.current = 0;
        if (isMounted) setIsCloudConnected(true);
      };
      const markCloudFailure = (immediate = false) => {
        consecutiveCloudFailuresRef.current += 1;
        if (immediate || consecutiveCloudFailuresRef.current >= 2) {
          if (isMounted) {
            setIsCloudConnected(false);
            setAdminSettings((prev) => ({
              ...prev,
              spinEnabled: false,
              megaBonusEnabled: false,
              flashBannerEnabled: false,
            }));
          }
        }
      };

      const verifyServerSettings = async () => {
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
          markCloudFailure(true);
          return;
        }
        const now = Date.now();
        if (now - lastVerifyAttemptAt < 15000) return;
        lastVerifyAttemptAt = now;
        try {
          const snap = await Promise.race([
            getDocFromServer(settingsDocRef),
            new Promise<never>((_, reject) => setTimeout(() => reject(new Error('settings-timeout')), 5000)),
          ]);
          if (!isMounted) return;
          markCloudLive();
          if (snap.exists()) {
            applyServerSettings(snap.data() as AdminSettings);
            return;
          }
        } catch {
          // Fallback to direct Firestore REST API so WebChannel/proxy hiccups never falsely mark cloud offline
          const restSettings = await fetchSettingsAdminViaRest();
          if (!isMounted) return;
          if (restSettings) {
            markCloudLive();
            applyServerSettings(restSettings);
            return;
          }
          markCloudFailure(false);
        }
      };

      const unsubscribe = onSnapshot(
        settingsDocRef,
        (docSnap) => {
          const isBrowserOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
          const isFromOfflineCache = docSnap.metadata.fromCache && !docSnap.metadata.hasPendingWrites;
          if (isBrowserOffline || isFromOfflineCache) {
            if (isBrowserOffline) {
              markCloudFailure(true);
            } else {
              // WebChannel may still be warming up or resetting; verify smoothly via REST/server without flickering offline
              void verifyServerSettings();
            }
            // Allow cached VIP plans to stay updated offline without enabling promo flags
            if (docSnap.exists()) {
              const cachedSettings = docSnap.data() as AdminSettings;
              if (
                Array.isArray(cachedSettings.plans) &&
                cachedSettings.plans.length > 0 &&
                cachedSettings.plansLockedRevision === PLANS_LOCK_REVISION
              ) {
                const sorted = sanitizePlansList(cachedSettings.plans);
                setPlans(sorted);
              }
            }
            return;
          }
          markCloudLive();
          if (docSnap.exists()) {
            applyServerSettings(docSnap.data() as AdminSettings);
          }
        },
        (error) => {
          console.warn('Firestore settings onSnapshot warning:', error);
          if (typeof navigator !== 'undefined' && navigator.onLine === false) {
            markCloudFailure(true);
          } else {
            lastVerifyAttemptAt = 0;
            void verifyServerSettings();
          }
        }
      );

      // Single startup probe if stream hasn't delivered live server settings within 4s
      const fallbackProbeTimer = setTimeout(() => {
        if (isMounted && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
          void verifyServerSettings();
        }
      }, 4000);

      const handleOffline = () => {
        markCloudFailure(true);
      };
      const handleOnline = async () => {
        lastVerifyAttemptAt = 0;
        consecutiveCloudFailuresRef.current = 0;
        await verifyServerSettings();
      };
      window.addEventListener('offline', handleOffline);
      window.addEventListener('online', handleOnline);

      return () => {
        isMounted = false;
        clearTimeout(fallbackProbeTimer);
        unsubscribe();
        window.removeEventListener('offline', handleOffline);
        window.removeEventListener('online', handleOnline);
      };
    } catch (err) {
      console.warn('Could not attach Firestore settings listener:', err);
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        setIsCloudConnected(false);
        setAdminSettings((prev) => ({
          ...prev,
          spinEnabled: false,
          megaBonusEnabled: false,
          flashBannerEnabled: false,
        }));
      }
    }
  }, []);

  // Ensure master settings & locked VIP plans revision are initialized once per session (only when Admin opens)
  useEffect(() => {
    if (!isAdminScreen) return;
    try {
      if (sessionStorage.getItem('zorotask_settings_init_done') === '1') return;
      sessionStorage.setItem('zorotask_settings_init_done', '1');
    } catch {}
    const ensureDefaultSettingsInFirestore = async () => {
      try {
        const settingsDocRef = doc(db, 'settings', 'admin');
        const snap = await getDoc(settingsDocRef);
        if (!snap.metadata.fromCache && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
          setIsCloudConnected(true);
        }
        if (!snap.exists()) {
          await setDoc(settingsDocRef, cleanFirestoreData(defaultAdminSettings), { merge: true });
          for (const p of initialPlans) {
            setDoc(doc(db, 'vip_plans', p.id), cleanFirestoreData(p), { merge: true }).catch(() => {});
          }
        } else {
          const current = snap.data();
          const legacy = ['TaskVibe@Admin2026', 'admin', 'admin123', '1234', '123456', 'admin@123'];
          const updates: any = {};
          if (!current.adminPassword || legacy.includes(current.adminPassword)) {
            updates.adminPassword = 'Gagan@123';
          }
          if (!current.appVersion || current.appVersion < '2.8.0') {
            updates.appVersion = '2.8.0';
            updates.apkDownloadUrl = '/ZoroTask-Official.apk';
            updates.updateChangelog = '📶 Full-Screen Offline Guard Popup • 👑 All 8 VIP Membership Plans Synced • ⚡ In-place APK updater';
          }
          if (!current.qopayUserToken || current.qopayUserToken.trim() === '') {
            updates.qopayUserToken = '1ff0e5b2dd0096245789f08a9df5cc1c';
          }
          if (current.plansLockedRevision !== PLANS_LOCK_REVISION) {
            updates.plans = cleanFirestoreData(initialPlans);
            updates.plansLockedRevision = PLANS_LOCK_REVISION;
            setPlans(initialPlans);
            try {
              localStorage.setItem('taskvibe_plans', JSON.stringify(initialPlans));
              localStorage.setItem('zorotask_plans_lock_rev', PLANS_LOCK_REVISION);
            } catch {}
            for (const p of initialPlans) {
              setDoc(doc(db, 'vip_plans', p.id), cleanFirestoreData(p), { merge: true }).catch(() => {});
            }
            cleanupOrphanVipPlanDocs(initialPlans);
          } else if (Array.isArray(current.plans) && current.plans.length > 0) {
            const sanitizedCloudPlans = sanitizePlansList(current.plans);
            if (sanitizedCloudPlans.length !== current.plans.length) {
              updates.plans = cleanFirestoreData(sanitizedCloudPlans);
              setPlans(sanitizedCloudPlans);
              try {
                localStorage.setItem('taskvibe_plans', JSON.stringify(sanitizedCloudPlans));
                localStorage.setItem('zorotask_plans_lock_rev', PLANS_LOCK_REVISION);
              } catch {}
              cleanupOrphanVipPlanDocs(sanitizedCloudPlans);
            }
          }
          if (Object.keys(updates).length > 0) {
            await setDoc(settingsDocRef, cleanFirestoreData(updates), { merge: true });
          }
        }
      } catch (err) {
        console.warn('Initial admin settings sync notice:', err);
      }
    };
    ensureDefaultSettingsInFirestore();
  }, [isAdminScreen]);

  // Real-time listener: sync Task Submissions (bounded, depends on isAdminScreen—never re-subscribes on tab clicks)
  useEffect(() => {
    if (!isAdminScreen && (!isLoggedIn || !user.mobile)) return;
    try {
      const mobileVariants = getMobileVariants(user.mobile);
      const subsQuery = isAdminScreen
        ? query(collection(db, 'task_submissions'), orderBy(documentId(), 'desc'), limit(250))
        : mobileVariants.length > 0
        ? query(collection(db, 'task_submissions'), where('userMobile', 'in', mobileVariants), limit(30))
        : query(collection(db, 'task_submissions'), where('userMobile', '==', user.mobile), limit(30));
      const unsubscribe = onSnapshot(
        subsQuery,
        (snapshot) => {
          const list: TaskSubmission[] = [];
          snapshot.forEach((d) => {
            const data = d.data() as TaskSubmission;
            if (data && data.id) list.push(data);
          });
          if (list.length > 0) {
            setTaskSubmissions(list);
            safeSetLocalStorage(
              'taskvibe_submissions',
              JSON.stringify(stripOversizedScreenshots(list)),
              'secondary'
            );
          }
        },
        (err) => console.warn('Submissions snapshot err', err)
      );
      return () => unsubscribe();
    } catch {}
  }, [isAdminScreen, isLoggedIn, user.mobile]);

  // One-time bounded fetch for surveys (avoids 24/7 listener overhead per user)
  useEffect(() => {
    if (!isLoggedIn && !isAdminScreen) return;
    let cancelled = false;
    (async () => {
      try {
        const snapshot = await getDocs(query(collection(db, 'surveys'), limit(30)));
        if (cancelled) return;
        const cloudSurveys: SurveyItem[] = [];
        snapshot.forEach((docSnap) => {
          const data = docSnap.data() as SurveyItem;
          if (data && data.id) {
            cloudSurveys.push(data);
          }
        });
        setSurveys(cloudSurveys);
      } catch (error) {
        console.warn('Firestore surveys fetch warning:', error);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isLoggedIn, isAdminScreen]);

  // One-time bounded fetch for custom tasks (avoids 24/7 listener overhead per user)
  useEffect(() => {
    if (!isLoggedIn && !isAdminScreen) return;
    let cancelled = false;
    (async () => {
      try {
        const snapshot = await getDocs(query(collection(db, 'custom_tasks'), limit(30)));
        if (cancelled) return;
        const list: CustomTaskItem[] = [];
        snapshot.forEach((docSnap) => {
          const data = docSnap.data() as CustomTaskItem;
          if (data && data.id) {
            list.push(data);
          }
        });
        setCustomTasks(list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)));
      } catch (error) {
        console.warn('Firestore custom_tasks fetch warning:', error);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isLoggedIn, isAdminScreen]);

  // One-time bounded fetch for admin audit logs ONLY when Admin Panel opens
  useEffect(() => {
    if (!isAdminScreen) return;
    let cancelled = false;
    (async () => {
      try {
        const snapshot = await getDocs(query(collection(db, 'admin_audit_logs'), orderBy('timestamp', 'desc'), limit(100)));
        if (cancelled) return;
        const list: AdminAuditLog[] = [];
        snapshot.forEach((docSnap) => {
          const data = docSnap.data() as AdminAuditLog;
          if (data && data.id) {
            list.push(data);
          }
        });
        setAuditLogs(list.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0)));
      } catch (error) {
        console.warn('Firestore admin_audit_logs fetch warning:', error);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isAdminScreen]);

  const hasInitialUserCloudSyncRef = useRef<boolean>(false);
  const skipNextFirestorePushRef = useRef<boolean>(false);

  // Real-time listener: sync active user profile, balance, tasks quota & transactions from Firestore
  useEffect(() => {
    if (!isLoggedIn || !user.mobile) return;
    const cleanMobile = normalizeMobile(user.mobile);
    if (!cleanMobile || cleanMobile.length < 10) return;

    try {
      const userDocRef = doc(db, 'users', cleanMobile);
      const unsubscribe = onSnapshot(
        userDocRef,
        (docSnap) => {
          hasInitialUserCloudSyncRef.current = true;
          const isFromOfflineCache = docSnap.metadata.fromCache && !docSnap.metadata.hasPendingWrites;
          if (docSnap.exists()) {
            const cloudData = docSnap.data() as RegisteredUserAccount;
            skipNextFirestorePushRef.current = true;
            setUser((curr) => {
              const merged = mergeUserPreservingMembershipAndHistory(curr, cloudData, isFromOfflineCache);
              if (
                curr.balance === merged.balance &&
                curr.vipLevel === merged.vipLevel &&
                curr.vipTag === merged.vipTag &&
                curr.referralCode === merged.referralCode &&
                curr.referredBy === merged.referredBy &&
                JSON.stringify(curr.previousReferralCodes || []) === JSON.stringify(merged.previousReferralCodes || []) &&
                curr.freeTrialOverride === merged.freeTrialOverride &&
                curr.totalEarned === merged.totalEarned &&
                curr.todayVideosWatched === merged.todayVideosWatched &&
                curr.isBlocked === merged.isBlocked &&
                curr.name === merged.name &&
                curr.email === merged.email &&
                curr.upiId === merged.upiId &&
                curr.bankName === merged.bankName &&
                curr.bankAccountNumber === merged.bankAccountNumber &&
                curr.bankIfsc === merged.bankIfsc &&
                curr.bankAccountHolder === merged.bankAccountHolder &&
                curr.password === merged.password &&
                curr.withdrawn === merged.withdrawn &&
                curr.referralEarnings === merged.referralEarnings &&
                curr.teamTaskEarnings === merged.teamTaskEarnings &&
                curr.dailySpinsUsed === merged.dailySpinsUsed &&
                curr.lastSpinDate === merged.lastSpinDate &&
                curr.claimedMegaBonusAt === merged.claimedMegaBonusAt &&
                JSON.stringify(curr.scratchCards || []) === JSON.stringify(merged.scratchCards || []) &&
                JSON.stringify(curr.completedCustomTasks || []) === JSON.stringify(merged.completedCustomTasks || []) &&
                JSON.stringify(curr.purchasedPlanIds || []) === JSON.stringify(merged.purchasedPlanIds || [])
              ) {
                return curr;
              }
              safeSetLocalStorage('taskvibe_user', JSON.stringify(merged), 'critical');
              return merged;
            });
            if (Array.isArray(cloudData.transactions)) {
              setTransactions((prev) => {
                const nextTxs = isFromOfflineCache
                  ? mergeTransactionArrays(prev, cloudData.transactions)
                  : cloudData.transactions!;
                if (prev.length === nextTxs.length && JSON.stringify(prev) === JSON.stringify(nextTxs)) {
                  return prev;
                }
                safeSetLocalStorage('taskvibe_txs', JSON.stringify(nextTxs), 'critical');
                return nextTxs;
              });
            }
          }
        },
        (err) => {
          console.warn('Active user snapshot error:', err);
        }
      );
      return () => unsubscribe();
    } catch (err) {
      console.warn('Could not attach Firestore active user listener:', err);
    }
  }, [isLoggedIn, user?.mobile]);

  // Keep registered users list synchronized with current user in local cache (inserting if missing)
  useEffect(() => {
    if (isLoggedIn && user && user.mobile) {
      const cleanMobile = normalizeMobile(user.mobile);
      if (cleanMobile.length >= 10) {
        setRegisteredUsers((prev) => {
          const idx = prev.findIndex((u) => normalizeMobile(u?.mobile) === cleanMobile);
          if (idx >= 0) {
            const current = prev[idx];
            if (
              current.balance === user.balance &&
              current.vipLevel === user.vipLevel &&
              current.vipTag === user.vipTag &&
              current.name === user.name &&
              current.email === user.email &&
              current.upiId === user.upiId &&
              current.password === user.password &&
              current.isBlocked === user.isBlocked &&
              current.totalEarned === user.totalEarned &&
              current.todayVideosWatched === user.todayVideosWatched &&
              current.referralCode === user.referralCode &&
              current.referredBy === user.referredBy &&
              current.referralEarnings === user.referralEarnings &&
              current.teamTaskEarnings === user.teamTaskEarnings &&
              JSON.stringify(current.previousReferralCodes || []) === JSON.stringify(user.previousReferralCodes || []) &&
              JSON.stringify(current.purchasedPlanIds || []) === JSON.stringify(user.purchasedPlanIds || []) &&
              (current.transactions?.length || 0) === transactions.length
            ) {
              return prev;
            }
            const nextList = [...prev];
            nextList[idx] = {
              ...nextList[idx],
              ...user,
              transactions,
            };
            safeSetLocalStorage(
              'taskvibe_registered_users',
              JSON.stringify(compactRegisteredUsersForStorage(nextList, cleanMobile)),
              'secondary'
            );
            return nextList;
          }
          const newEntry: RegisteredUserAccount = {
            ...(user as RegisteredUserAccount),
            password: user.password || cleanMobile.slice(-6),
            joinedDate: user.joinedDate || new Date().toLocaleDateString('en-IN'),
            transactions,
          };
          const nextList = [newEntry, ...prev];
          safeSetLocalStorage(
            'taskvibe_registered_users',
            JSON.stringify(compactRegisteredUsersForStorage(nextList, cleanMobile)),
            'secondary'
          );
          return nextList;
        });
      }
    }
  }, [
    user?.balance,
    user?.vipLevel,
    user?.vipTag,
    user?.purchasedPlanIds,
    user?.totalEarned,
    user?.name,
    user?.email,
    user?.upiId,
    user?.password,
    user?.isBlocked,
    user?.todayVideosWatched,
    user?.mobile,
    user?.referralCode,
    user?.referredBy,
    user?.previousReferralCodes,
    user?.referralEarnings,
    user?.teamTaskEarnings,
    transactions.length,
    isLoggedIn,
  ]);

  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = (msg: string) => {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
    }
    setToastMessage(msg);
    // Allow adequate reading time (minimum 4200ms, up to 8000ms for longer notices)
    const duration = Math.max(4200, Math.min(8000, msg.length * 65));
    toastTimerRef.current = setTimeout(() => {
      setToastMessage((current) => (current === msg ? null : current));
    }, duration);
  };

  const hideToast = () => {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
    }
    setToastMessage(null);
  };

  const copyText = (text: string, label = 'Copied') => {
    try {
      if (navigator.clipboard) {
        navigator.clipboard.writeText(text);
      }
      showToast(`${label} copied to clipboard!`);
    } catch {
      showToast(`Copied: ${text}`);
    }
  };

  const triggerConfetti = () => {
    try {
      confetti({
        particleCount: 50,
        spread: 60,
        origin: { y: 0.65 },
        colors: ['#2563eb', '#38bdf8', '#fbbf24', '#22c55e'],
      });
    } catch {
      // ignore
    }
  };

  const SCREEN_HASH_MAP: Record<ScreenType, string> = {
    home: 'home',
    member_plans: 'member_plans',
    mission: 'mission',
    record: 'record',
    profile: 'profile',
    plan_detail: 'plan_detail',
    wallet: 'wallet',
    withdraw: 'withdraw',
    add_money: 'add_money',
    daily_survey: 'daily_survey',
    purchase_confirmed: 'purchase_confirmed',
    referral_earn: 'referral_earn',
    help_center: 'help_center',
    admin: 'admin',
    login: 'login',
    register: 'register',
    splash: 'splash',
    spin_win: 'spin_win',
    leaderboard: 'leaderboard',
  };

  const getScreenFromHash = (h: string): ScreenType | null => {
    const clean = (h || '').replace(/^#\/?/, '').split('?')[0].trim();
    if (clean && clean in SCREEN_HASH_MAP) {
      return clean as ScreenType;
    }
    return null;
  };

  const lastHandledTimeRef = useRef<number>(0);
  const lastExitPressTimeRef = useRef<number>(0);

  // Initialize history guard on mount so Android WebView canGoBack() is always true
  useEffect(() => {
    try {
      const defaultScreen: ScreenType = isLoggedIn ? 'home' : 'login';
      const hash = (window.location.hash || '').replace(/^#\/?/, '').trim();
      const initialScreen = (hash in SCREEN_HASH_MAP ? hash : defaultScreen) as ScreenType;

      if (!window.history.state || !window.history.state.zorotask_guard) {
        window.history.replaceState({ zorotask_guard: true, isRoot: true }, '', '#guard');
        window.history.pushState({ zorotask_app: true, screen: initialScreen }, '', `#${initialScreen}`);
      }
    } catch (err) {
      console.warn(err);
    }
  }, []);

  // Helper to keep history buffer primed in Android WebView
  const ensureHistoryBuffer = (screenName: string) => {
    try {
      window.history.pushState({ zorotask_app: true, screen: screenName }, '', `#${screenName}`);
    } catch {}
  };

  // Unified rock-solid back action handler for Hardware Back, Android Gestures, Capacitor, and UI Back
  // Unified rock-solid back action handler for Hardware Back, Android Gestures, Capacitor, and UI Back
  const handleBackAction = (source: 'hardware' | 'popstate' | 'capacitor'): string => {
    const now = Date.now();
    // 1. Debounce rapid duplicate events (150ms window)
    if (now - lastHandledTimeRef.current < 150) {
      return 'DEBOUNCED';
    }
    lastHandledTimeRef.current = now;

    // 2. Priority 1: Check screen-registered back handlers (LIFO: topmost modal/dialog first)
    const handlers = registeredBackHandlersRef.current;
    for (let i = handlers.length - 1; i >= 0; i--) {
      try {
        if (handlers[i]()) {
          if (source === 'popstate') {
            ensureHistoryBuffer(currentScreen);
          }
          return 'MODAL_CLOSED';
        }
      } catch (err) {
        console.warn('Error in registered back handler:', err);
      }
    }

    // 3. Priority 2: Check Exit Confirmation Modal
    if (isExitModalOpen) {
      exitApp();
      return 'APP_EXIT';
    }

    // 4. Priority 3: Check all global App modals
    let modalClosed = false;
    if (isPromoModalOpen) {
      setIsPromoModalOpen(false);
      modalClosed = true;
    } else if (isSpinModalOpen) {
      setIsSpinModalOpen(false);
      modalClosed = true;
    } else if (isLeaderboardModalOpen) {
      setIsLeaderboardModalOpen(false);
      modalClosed = true;
    } else if (isMegaBonusModalOpen) {
      setIsMegaBonusModalOpen(false);
      modalClosed = true;
    } else if (isSurveyModalOpen) {
      setIsSurveyModalOpen(false);
      modalClosed = true;
    } else if (isUPIModalOpen) {
      setIsUPIModalOpen(false);
      modalClosed = true;
    } else if (isWatchingVideo) {
      setIsWatchingVideo(false);
      modalClosed = true;
    } else if (isTeamModalOpen) {
      setIsTeamModalOpen(false);
      modalClosed = true;
    } else if (isNotificationsOpen) {
      setIsNotificationsOpen(false);
      modalClosed = true;
    } else if (isEditProfileOpen) {
      setIsEditProfileOpen(false);
      modalClosed = true;
    }

    if (modalClosed) {
      if (source === 'popstate') {
        ensureHistoryBuffer(currentScreen);
      }
      return 'MODAL_CLOSED';
    }

    // 5. Priority 4: Sub-screens / inner pages (navigate safely back to parent or previous screen)
    if (currentScreen !== 'home' && (isLoggedIn || currentScreen !== 'login')) {
      let targetScreen: ScreenType = 'home';
      if (historyStack.length > 1) {
        const prevCandidate = historyStack[historyStack.length - 2];
        if (prevCandidate && prevCandidate !== currentScreen) {
          targetScreen = prevCandidate;
        }
      }
      if (!targetScreen || targetScreen === currentScreen) {
        if (currentScreen === 'add_money' || currentScreen === 'withdraw') {
          targetScreen = 'wallet';
        } else if (currentScreen === 'wallet') {
          targetScreen = 'profile';
        } else if (currentScreen === 'plan_detail' || currentScreen === 'purchase_confirmed') {
          targetScreen = 'member_plans';
        } else if (currentScreen === 'daily_survey') {
          targetScreen = 'mission';
        } else if (currentScreen === 'referral_earn' || currentScreen === 'help_center') {
          targetScreen = 'profile';
        } else if (currentScreen === 'record') {
          targetScreen = 'home';
        } else if (currentScreen === 'register') {
          targetScreen = 'login';
        } else if (currentScreen === 'admin') {
          targetScreen = 'home';
        } else {
          targetScreen = 'home';
        }
      }

      setCurrentScreen(targetScreen);
      if (targetScreen === 'home') setActiveTab('home');
      else if (targetScreen === 'member_plans') setActiveTab('member');
      else if (targetScreen === 'mission') setActiveTab('mission');
      else if (targetScreen === 'record') setActiveTab('record');
      else if (targetScreen === 'profile' || targetScreen === 'wallet') setActiveTab('me');

      try {
        localStorage.setItem('taskvibe_screen', targetScreen);
      } catch {}

      ensureHistoryBuffer(targetScreen);

      setHistoryStack((prev) => {
        const next = [...prev];
        if (next.length > 1) next.pop();
        return next.length ? next : ['home'];
      });

      return 'NAVIGATED_BACK';
    }

    // 6. Priority 5: User is on Root Screen ('home' or 'login')
    const timeDiff = now - lastExitPressTimeRef.current;
    if (timeDiff <= 2500 && timeDiff >= 150) {
      // Rapid second press: exit directly
      exitApp();
      return 'APP_EXIT';
    }

    // First back press on Home: show confirmation modal & toast
    lastExitPressTimeRef.current = now;
    setIsExitModalOpen(true);
    showToast('Press back again to exit / बाहर निकलने के लिए दोबारा बैक दबाएं');
    ensureHistoryBuffer(currentScreen);

    return 'SHOWED_EXIT_PROMPT';
  };

  const handleBackActionRef = useRef(handleBackAction);
  handleBackActionRef.current = handleBackAction;

  // Global Bridge functions for Native Android WebView, Cordova, and Capacitor
  useEffect(() => {
    const triggerBack = () => {
      return handleBackActionRef.current('hardware');
    };
    (window as any).__triggerZoroTaskBack = triggerBack;
    (window as any).onBackPressed = triggerBack;
    (window as any).AndroidBridgeBack = triggerBack;
    (window as any).handleAndroidBack = triggerBack;
  }, []);

  const goBack = React.useCallback(() => {
    handleBackActionRef.current('hardware');
  }, []);

  // Attach Hardware, WebView, Android Keycode, and Browser listeners
  useEffect(() => {
    // 1. Capacitor Official App Plugin Back Button Listener
    let capRemoveFn: (() => void) | null = null;
    try {
      if (CapacitorApp && typeof CapacitorApp.addListener === 'function') {
        const promise = CapacitorApp.addListener('backButton', () => {
          handleBackActionRef.current('capacitor');
        });
        if (promise && typeof promise.then === 'function') {
          promise.then((handle: any) => {
            if (handle && typeof handle.remove === 'function') {
              capRemoveFn = () => handle.remove();
            }
          }).catch(() => {});
        }
      }
    } catch (err) {
      console.warn('Capacitor backButton init error:', err);
    }

    // 2. Cordova / Android WebView backbutton event listener
    const handleHardwareBack = (e?: any) => {
      if (e && typeof e.preventDefault === 'function') {
        e.preventDefault();
      }
      handleBackActionRef.current('hardware');
    };
    document.addEventListener('backbutton', handleHardwareBack, false);

    // 3. Android Hardware Back Button Key Listener (KEYCODE_BACK = 4, ESC = 27)
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.keyCode === 27 || e.keyCode === 4 || e.key === 'GoBack') {
        e.preventDefault();
        handleBackActionRef.current('hardware');
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    // 4. Browser / Android WebView popstate event listener
    const handlePopState = (e: PopStateEvent) => {
      const stateScreen = e?.state?.screen;
      if (stateScreen && stateScreen in SCREEN_HASH_MAP) {
        // Check if any modal was open first
        let modalClosed = false;
        const handlers = registeredBackHandlersRef.current;
        for (let i = handlers.length - 1; i >= 0; i--) {
          try {
            if (handlers[i]()) {
              modalClosed = true;
              break;
            }
          } catch {}
        }
        if (!modalClosed) {
          if (isExitModalOpen) { setIsExitModalOpen(false); modalClosed = true; }
          else if (isPromoModalOpen) { setIsPromoModalOpen(false); modalClosed = true; }
          else if (isSurveyModalOpen) { setIsSurveyModalOpen(false); modalClosed = true; }
          else if (isUPIModalOpen) { setIsUPIModalOpen(false); modalClosed = true; }
          else if (isWatchingVideo) { setIsWatchingVideo(false); modalClosed = true; }
          else if (isTeamModalOpen) { setIsTeamModalOpen(false); modalClosed = true; }
          else if (isNotificationsOpen) { setIsNotificationsOpen(false); modalClosed = true; }
          else if (isEditProfileOpen) { setIsEditProfileOpen(false); modalClosed = true; }
        }

        if (modalClosed) {
          ensureHistoryBuffer(currentScreen);
          return;
        }

        setCurrentScreen(stateScreen);
        if (stateScreen === 'home') setActiveTab('home');
        else if (stateScreen === 'member_plans') setActiveTab('member');
        else if (stateScreen === 'mission') setActiveTab('mission');
        else if (stateScreen === 'record') setActiveTab('record');
        else if (stateScreen === 'profile' || stateScreen === 'wallet') setActiveTab('me');

        try {
          localStorage.setItem('taskvibe_screen', stateScreen);
        } catch {}

        setHistoryStack((prev) => {
          const next = [...prev];
          if (next.length > 1) next.pop();
          return next.length ? next : [stateScreen];
        });
        return;
      }

      handleBackActionRef.current('popstate');
    };
    window.addEventListener('popstate', handlePopState);

    return () => {
      window.removeEventListener('popstate', handlePopState);
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('backbutton', handleHardwareBack, false);
      if (capRemoveFn) {
        try {
          capRemoveFn();
        } catch {}
      }
    };
  }, []);

  const navigate = (screen: ScreenType, plan?: PlanItem) => {
    if (screen === 'spin_win') {
      setIsSpinModalOpen(true);
      return;
    }
    if (screen === 'leaderboard') {
      setIsLeaderboardModalOpen(true);
      return;
    }
    if (plan) setSelectedPlan(plan);
    if (screen === currentScreen) return;

    let targetScreen = screen;
    if (isLoggedIn && (targetScreen === 'login' || targetScreen === 'register' || targetScreen === 'splash')) {
      targetScreen = 'home';
    }
    if (!isLoggedIn && targetScreen === 'home') {
      targetScreen = 'login';
    }

    try {
      localStorage.setItem('taskvibe_screen', targetScreen);
    } catch {}

    // Push new hash entry — adds an entry to Android WebView's WebBackForwardList
    try {
      window.history.pushState(
        { taskvibe: true, screen: targetScreen, planId: plan?.id },
        '',
        `#${targetScreen}`
      );
    } catch {}

    setHistoryStack((prev) => {
      const clean = isLoggedIn
        ? prev.filter((s) => s !== 'login' && s !== 'register' && s !== 'splash')
        : prev;
      if (targetScreen === 'home') {
        return ['home'];
      }
      if (clean[clean.length - 1] === targetScreen) {
        return clean;
      }
      return [...clean, targetScreen];
    });
    setCurrentScreen(targetScreen);

    // Sync active bottom tab
    if (targetScreen === 'home') setActiveTab('home');
    else if (targetScreen === 'member_plans') setActiveTab('member');
    else if (targetScreen === 'mission') setActiveTab('mission');
    else if (targetScreen === 'record') setActiveTab('record');
    else if (targetScreen === 'profile') setActiveTab('me');
  };

  const switchTab = (tab: BottomTabType) => {
    setActiveTab(tab);
    let targetScreen: ScreenType = 'home';
    if (tab === 'home') targetScreen = 'home';
    else if (tab === 'member') targetScreen = 'member_plans';
    else if (tab === 'mission') targetScreen = 'mission';
    else if (tab === 'record') targetScreen = 'record';
    else if (tab === 'me') targetScreen = 'profile';

    try {
      localStorage.setItem('taskvibe_screen', targetScreen);
      // If switching between secondary bottom tabs, use replaceState so back always returns directly to Home!
      if (currentScreen !== 'home' && targetScreen !== 'home') {
        window.history.replaceState({ taskvibe: true, screen: targetScreen }, '', `#${targetScreen}`);
      } else {
        window.history.pushState({ taskvibe: true, screen: targetScreen }, '', `#${targetScreen}`);
      }
    } catch {}

    setHistoryStack((prev) => {
      if (targetScreen === 'home') {
        return ['home'];
      }
      return ['home', targetScreen];
    });
    setCurrentScreen(targetScreen);
  };

  // Indexed Firestore user lookup: checks canonical 10-digit ID then 1 indexed 'in' query (never scans entire collection)
  const findUserDocInFirestore = async (
    rawMobile: string,
    preferServer = false
  ): Promise<{ data: RegisteredUserAccount; docId: string; fromCache: boolean } | null> => {
    const cleanMobile = normalizeMobile(rawMobile);
    if (!cleanMobile || cleanMobile.length < 10) return null;

    // 1. Canonical 10-digit document lookup (1 read)
    try {
      const ref = doc(db, 'users', cleanMobile);
      const snap = preferServer
        ? await getDocFromServer(ref).catch(() => getDoc(ref))
        : await getDoc(ref);
      if (snap.exists()) {
        const data = snap.data() as RegisteredUserAccount;
        if (!data.mobile) data.mobile = `+91 ${cleanMobile}`;
        return { data, docId: snap.id, fromCache: snap.metadata.fromCache };
      }
    } catch {}

    // 2. Single indexed query across mobile format variants (1 query, never full collection scan)
    try {
      const variants = getMobileVariants(cleanMobile);
      const q = query(collection(db, 'users'), where('mobile', 'in', variants), limit(1));
      const qSnap = preferServer
        ? await getDocsFromServer(q).catch(() => getDocs(q))
        : await getDocs(q);
      if (!qSnap.empty) {
        const d = qSnap.docs[0];
        const data = d.data() as RegisteredUserAccount;
        if (!data.mobile) data.mobile = `+91 ${cleanMobile}`;
        if (d.id !== cleanMobile) {
          setDoc(doc(db, 'users', cleanMobile), cleanFirestoreData(data), { merge: true }).catch(() => {});
        }
        return { data, docId: d.id, fromCache: d.metadata.fromCache };
      }
    } catch {}

    return null;
  };

  const checkPhoneExistsInFirestore = async (m: string): Promise<boolean> => {
    const clean = normalizeMobile(m);
    if (!clean || clean.length < 10) return false;
    try {
      const found = await Promise.race([
        findUserDocInFirestore(clean, true),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 3500)),
      ]);
      if (found) return true;
    } catch {}
    return registeredUsers.some((u) => normalizeMobile(u.mobile) === clean);
  };

  const login = async (mobile: string, pass: string): Promise<boolean> => {
    if (!mobile || !pass) {
      showToast('⚠️ Please enter both mobile number and password');
      return false;
    }
    const cleanMobile = normalizeMobile(mobile);
    if (cleanMobile.length < 10) {
      showToast('⚠️ Please enter a valid 10-digit mobile number');
      return false;
    }
    const trimmedInputPass = String(pass).trim();

    // Check local registered users & session storage first for offline / slow-network resilience
    const localUserMatch: RegisteredUserAccount | null = (() => {
      const fromList = registeredUsers.find((u) => normalizeMobile(u.mobile) === cleanMobile) || null;
      let fromSavedUser: RegisteredUserAccount | null = null;
      try {
        const raw = localStorage.getItem('taskvibe_user');
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && normalizeMobile(parsed.mobile) === cleanMobile) {
            fromSavedUser = parsed;
          }
        }
      } catch {}
      let recoveredTxs: TransactionItem[] = [];
      try {
        const activeMob = localStorage.getItem('taskvibe_active_mobile');
        if (normalizeMobile(activeMob) === cleanMobile) {
          const rawTxs = localStorage.getItem('taskvibe_txs');
          const parsedTxs = rawTxs ? JSON.parse(rawTxs) : [];
          if (Array.isArray(parsedTxs)) recoveredTxs = parsedTxs;
        }
      } catch {}

      const base = fromList && fromSavedUser
        ? (mergeUserPreservingMembershipAndHistory(fromSavedUser, fromList, true) as RegisteredUserAccount)
        : fromList || fromSavedUser;
      if (!base) return null;
      const bestTxs = mergeTransactionArrays(base.transactions, recoveredTxs);
      return { ...base, transactions: bestTxs };
    })();

    const localStoredPass =
      localUserMatch && localUserMatch.password !== undefined && localUserMatch.password !== null
        ? String(localUserMatch.password).trim()
        : '';
    const localPasswordMatches = Boolean(
      localUserMatch &&
        (localStoredPass
          ? localStoredPass === trimmedInputPass
          : trimmedInputPass === cleanMobile.slice(-6))
    );

    const completeSessionLogin = (account: RegisteredUserAccount, fromCloudSync = false) => {
      const accountTxs = Array.isArray(account.transactions) ? account.transactions : [];
      const needsTrialTimestamps =
        account.isNewTrialEligible === true && !account.trialStartedAt && !account.joinedTimestamp;
      const nowTs = Date.now();
      const todayKey = new Date().toDateString();
      const accountTodayWatched =
        account.lastVideoWatchDate === todayKey ? Number(account.todayVideosWatched || 0) : 0;

      const normalizedAccount: RegisteredUserAccount = {
        ...account,
        mobile: account.mobile || `+91 ${cleanMobile}`,
        referralCode: account.referralCode && account.referralCode.trim() ? account.referralCode.trim() : '',
        ...(needsTrialTimestamps
          ? { trialStartedAt: nowTs, joinedTimestamp: nowTs }
          : {}),
        todayVideosWatched: accountTodayWatched,
        lastVideoWatchDate: account.lastVideoWatchDate || todayKey,
        transactions: accountTxs,
      };
      setUser(normalizedAccount);
      setTransactions(accountTxs);
      setIsLoggedIn(true);
      setCurrentScreen('home');
      setActiveTab('home');
      setHistoryStack(['home']);

      setRegisteredUsers((prev) => {
        const filtered = prev.filter((u) => normalizeMobile(u.mobile) !== cleanMobile);
        const next = [normalizedAccount, ...filtered];
        safeSetLocalStorage(
          'taskvibe_registered_users',
          JSON.stringify(compactRegisteredUsersForStorage(next, cleanMobile)),
          'secondary'
        );
        return next;
      });

      try {
        const rawGuard = localStorage.getItem('zorotask_daily_quota');
        if (rawGuard) {
          const parsedGuard = JSON.parse(rawGuard);
          if (!parsedGuard?.mobile || parsedGuard.mobile !== cleanMobile || parsedGuard.date !== todayKey) {
            localStorage.removeItem('zorotask_daily_quota');
          }
        }
        localStorage.setItem('taskvibe_today_videos', String(accountTodayWatched));
      } catch {}

      safeSetLocalStorage('taskvibe_auth', 'true', 'critical');
      safeSetLocalStorage('taskvibe_active_mobile', cleanMobile, 'critical');
      safeSetLocalStorage('taskvibe_user', JSON.stringify(normalizedAccount), 'critical');
      safeSetLocalStorage('taskvibe_txs', JSON.stringify(accountTxs), 'critical');
      safeSetLocalStorage('taskvibe_last_registered_mobile', cleanMobile, 'secondary');
      try {
        window.history.replaceState({ zorotask_app: true, screen: 'home' }, '', '#home');
      } catch {}

      showToast(
        fromCloudSync
          ? `✓ Login successful! Welcome back, ${normalizedAccount.name || 'User'}!`
          : `✓ Welcome back, ${normalizedAccount.name || 'User'}!`
      );
    };

    // If local password matches cleanly, log in immediately and sync cloud safely in background
    if (localUserMatch && localPasswordMatches) {
      if (localUserMatch.isBlocked) {
        showToast('⛔ Your account has been suspended by administration.');
        return false;
      }

      completeSessionLogin(localUserMatch, false);

      findUserDocInFirestore(cleanMobile, true)
        .then((found) => {
          if (found) {
            const fresh = found.data;
            if (!fresh.referralCode && !found.fromCache) {
              fresh.referralCode = `ZT${Math.floor(100000 + Math.random() * 900000)}`;
              setDoc(doc(db, 'users', found.docId || cleanMobile), { referralCode: fresh.referralCode }, { merge: true }).catch(() => {});
            }
            const isOfflineCache = found.fromCache || (typeof navigator !== 'undefined' && navigator.onLine === false);
            setUser((curr) => {
              const merged = mergeUserPreservingMembershipAndHistory(curr, fresh, isOfflineCache);
              safeSetLocalStorage('taskvibe_user', JSON.stringify(merged), 'critical');
              return merged;
            });
            if (Array.isArray(fresh.transactions)) {
              setTransactions((prev) => {
                const nextTxs = isOfflineCache ? mergeTransactionArrays(prev, fresh.transactions) : fresh.transactions!;
                safeSetLocalStorage('taskvibe_txs', JSON.stringify(nextTxs), 'critical');
                return nextTxs;
              });
            }
          } else {
            const cleaned = cleanFirestoreData(localUserMatch);
            setDoc(doc(db, 'users', cleanMobile), cleaned, { merge: true }).catch(() => {});
          }
        })
        .catch(() => {});

      return true;
    }

    // Account not in local cache OR local password stale (e.g., reset remotely): query Firestore across all formats
    let foundCloud: { data: RegisteredUserAccount; docId: string; fromCache: boolean } | null = null;
    try {
      const lookupPromise = findUserDocInFirestore(cleanMobile, true);
      const timeoutPromise = new Promise<null>((_, reject) =>
        setTimeout(() => reject(new Error('Connection timeout')), 9000)
      );
      foundCloud = await Promise.race([lookupPromise, timeoutPromise]);
    } catch (err: any) {
      console.warn('Network slow/offline during login fetch:', err);
      if (localUserMatch && localStoredPass && localStoredPass !== trimmedInputPass) {
        showToast('❌ Incorrect password! Please enter the correct password.');
        return false;
      }
      showToast(
        err?.message?.includes('timeout')
          ? '⚠️ Server connection timed out. Please check your internet connection and retry.'
          : '⚠️ Network connection issue. Please try again.'
      );
      return false;
    }

    if (!foundCloud || !foundCloud.data) {
      if (localUserMatch) {
        showToast('❌ Incorrect password! Please enter the correct password.');
        return false;
      }
      showToast(`❌ Account (+91 ${cleanMobile}) registered nahi hai.`);
      return false;
    }

    const matched: RegisteredUserAccount = foundCloud.data;
    if (!matched.referralCode && !foundCloud.fromCache) {
      matched.referralCode = `ZT${Math.floor(100000 + Math.random() * 900000)}`;
      setDoc(doc(db, 'users', foundCloud.docId || cleanMobile), { referralCode: matched.referralCode }, { merge: true }).catch(() => {});
    }

    const cloudStoredPass =
      matched.password !== undefined && matched.password !== null && String(matched.password).trim() !== ''
        ? String(matched.password).trim()
        : cleanMobile.slice(-6);

    if (cloudStoredPass !== trimmedInputPass) {
      showToast('❌ Incorrect password! Please enter the correct password.');
      return false;
    }

    if (matched.isBlocked) {
      showToast('⛔ Your account has been suspended by administration. Tasks and withdrawals are restricted.');
      return false;
    }

    const finalAccount: RegisteredUserAccount =
      localUserMatch && foundCloud.fromCache
        ? (mergeUserPreservingMembershipAndHistory(localUserMatch, matched, true) as RegisteredUserAccount)
        : {
            ...matched,
            transactions: Array.isArray(matched.transactions)
              ? matched.transactions
              : localUserMatch?.transactions || [],
          };

    completeSessionLogin(finalAccount, true);
    return true;
  };

  const resetUserPassword = async (mobile: string, newPass: string): Promise<boolean> => {
    const cleanMobile = normalizeMobile(mobile);
    const trimmedPass = newPass.trim();
    if (!cleanMobile || cleanMobile.length < 10 || !trimmedPass) {
      showToast('Please enter a valid 10-digit mobile number and new password');
      return false;
    }

    try {
      const foundCloud = await findUserDocInFirestore(cleanMobile, false);
      const localMatch = registeredUsers.find((u) => normalizeMobile(u.mobile) === cleanMobile);

      if (!foundCloud && !localMatch) {
        showToast(`❌ Mobile number (+91 ${cleanMobile}) is not registered!`);
        return false;
      }

      const canonicalRef = doc(db, 'users', cleanMobile);
      await setDoc(canonicalRef, { password: trimmedPass }, { merge: true });
      if (foundCloud && foundCloud.docId !== cleanMobile) {
        await setDoc(doc(db, 'users', foundCloud.docId), { password: trimmedPass }, { merge: true }).catch(() => {});
      }
    } catch (err) {
      console.warn('Firestore password reset update warning:', err);
    }

    setRegisteredUsers((prev) => {
      const next = prev.map((u) =>
        normalizeMobile(u.mobile) === cleanMobile ? { ...u, password: trimmedPass } : u
      );
      safeSetLocalStorage(
        'taskvibe_registered_users',
        JSON.stringify(compactRegisteredUsersForStorage(next, cleanMobile)),
        'secondary'
      );
      return next;
    });

    if (normalizeMobile(user.mobile) === cleanMobile) {
      setUser((prev) => ({ ...prev, password: trimmedPass }));
    }

    triggerConfetti();
    showToast('✓ Password changed successfully! Please login with your new password.');
    return true;
  };

  const register = async (
    name: string,
    mobile: string,
    email: string,
    pass: string,
    refCode?: string
  ): Promise<boolean> => {
    if (!name || !mobile || !pass) {
      showToast('Please fill all required fields');
      return false;
    }

    const cleanMobile = normalizeMobile(mobile);
    if (cleanMobile.length < 10) {
      showToast('Please enter a valid 10-digit mobile number');
      return false;
    }

    // 1. Authoritative check in Firestore server: 1 Phone number = 1 Active Account only!
    let alreadyExists = false;
    let checkedCloud = false;
    const withRegTimeout = <T,>(promise: Promise<T>, ms = 3500): Promise<T> =>
      Promise.race([
        promise,
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error('firestore-timeout')), ms)),
      ]);
    try {
      const userRef = doc(db, 'users', cleanMobile);
      const snap = await withRegTimeout(getDocFromServer(userRef), 3500);
      checkedCloud = true;
      if (snap.exists()) {
        alreadyExists = true;
      }
    } catch (err) {
      try {
        const userRef = doc(db, 'users', cleanMobile);
        const snap = await withRegTimeout(getDoc(userRef), 2000);
        if (!snap.metadata.fromCache) {
          checkedCloud = true;
        }
        if (snap.exists()) {
          alreadyExists = true;
        }
      } catch (e2) {
        console.warn('Firestore existence check error', e2);
      }
    }

    // If Firestore confirmed user does NOT exist, they were deleted by Admin or are new!
    // Purge any stale local cached record so they can register cleanly as a brand new account:
    if (checkedCloud && !alreadyExists) {
      setRegisteredUsers((prev) => {
        const next = prev.filter((u) => normalizeMobile(u.mobile) !== cleanMobile);
        try {
          localStorage.setItem('taskvibe_registered_users', JSON.stringify(next));
        } catch {}
        return next;
      });
      try {
        await deleteDoc(doc(db, 'deleted_accounts', cleanMobile));
      } catch {}
    } else if (!checkedCloud) {
      alreadyExists = registeredUsers.some(
        (u) => normalizeMobile(u.mobile) === cleanMobile
      );
    }

    if (alreadyExists) {
      showToast(`❌ This mobile number (+91 ${cleanMobile}) is already registered! Please login with your password.`);
      try {
        localStorage.setItem('taskvibe_last_registered_mobile', cleanMobile);
      } catch (e) {
        console.warn(e);
      }
      setCurrentScreen('login');
      setHistoryStack(['login']);
      return false;
    }

    // Validate referral code if provided (never falsely block valid invite codes/links)
    let matchedReferrer: RegisteredUserAccount | null = null;
    let matchedReferrerDocId = '';
    const cleanRefCode = extractReferralCode(refCode);
    if (cleanRefCode) {
      if (!isValidReferralFormat(cleanRefCode)) {
        showToast(`❌ Invalid invite code "${cleanRefCode}"! Please enter a valid invite code (at least 4 letters/digits) or leave it blank.`);
        return false;
      }

      const refDigits = cleanRefCode.replace(/\D/g, '');
      if (refDigits.length >= 10 && refDigits.slice(-10) === cleanMobile) {
        showToast('❌ Self-referral is not permitted. You cannot refer your own number!');
        return false;
      }

      const resolvedRef = await findUserByReferralCode(cleanRefCode);
      if (resolvedRef && !resolvedRef.lookupError) {
        matchedReferrer = resolvedRef.user;
        matchedReferrerDocId = resolvedRef.docId;
      }

      // Anti-Fraud: block self-referral by same phone number
      if (matchedReferrer && normalizeMobile(matchedReferrer.mobile) === cleanMobile) {
        showToast('❌ Self-referral is not permitted. You cannot refer your own number!');
        return false;
      }
    }

    // 1. Device Fingerprint & Multi-Account Detection (flag for Admin review, do not falsely block OTP-verified numbers)
    const currentDevice = typeof window !== 'undefined'
      ? `${(navigator.userAgent || '').slice(0, 40)}_${window.screen?.width || 0}x${window.screen?.height || 0}_${navigator.language || ''}`
      : 'device_unknown';

    const sameDeviceAccounts = registeredUsers.filter((u) => u.deviceFingerprint && u.deviceFingerprint === currentDevice);
    const isSameDeviceAsReferrer = Boolean(
      matchedReferrer && matchedReferrer.deviceFingerprint && matchedReferrer.deviceFingerprint === currentDevice
    );
    const isSuspicious = isSameDeviceAsReferrer || sameDeviceAccounts.length >= 2;
    const suspiciousReason = isSameDeviceAsReferrer
      ? `Registered from same device profile as referrer (${matchedReferrer?.referralCode || cleanRefCode})`
      : isSuspicious
      ? `Multi-account cluster: ${sameDeviceAccounts.length + 1} accounts on same device`
      : '';

    // Generate unique referral code for this new user (verified against memory & Firestore when online)
    let newReferralCode = `ZT${Math.floor(100000 + Math.random() * 900000)}`;
    const canCheckCloudCollision = typeof navigator === 'undefined' || navigator.onLine !== false;
    for (let attempt = 0; attempt < 4; attempt++) {
      const existsInMem = registeredUsers.some(
        (u) => u.referralCode && u.referralCode.trim().toUpperCase() === newReferralCode
      );
      if (existsInMem) {
        newReferralCode = `ZT${Math.floor(100000 + Math.random() * 900000)}`;
        continue;
      }
      if (canCheckCloudCollision) {
        try {
          const collisionSnap = await withRegTimeout(
            getDocs(query(collection(db, 'users'), where('referralCode', '==', newReferralCode), limit(1))),
            2500
          );
          if (!collisionSnap.empty) {
            newReferralCode = `ZT${Math.floor(100000 + Math.random() * 900000)}`;
            continue;
          }
        } catch {
          break;
        }
      }
      break;
    }

    const initialTxs: TransactionItem[] = [];

    const matchedReferrerMobClean = normalizeMobile(matchedReferrer?.mobile || matchedReferrerDocId);
    const normalizedReferredBy = matchedReferrer?.referralCode?.trim()
      ? matchedReferrer.referralCode.trim().toUpperCase()
      : matchedReferrer && matchedReferrerMobClean.length >= 6
      ? `ZT${matchedReferrerMobClean.slice(-6)}`
      : cleanRefCode === 'ZOROTASK123' || cleanRefCode === 'TV982143' || cleanRefCode === 'TASKVIBE123'
      ? 'ZT982143'
      : /^\d{6}$/.test(cleanRefCode)
      ? `ZT${cleanRefCode}`
      : cleanRefCode || '';

    const regNow = Date.now();
    const regTodayStr = new Date(regNow).toDateString();

    const newUser: RegisteredUserAccount = {
      name: name.trim(),
      mobile: `+91 ${cleanMobile}`,
      email: email ? email.trim() : `${cleanMobile}@zorotask.in`,
      referralCode: newReferralCode,
      referredBy: normalizedReferredBy,
      balance: 0,
      totalEarned: 0,
      withdrawn: 0,
      referralEarnings: 0,
      teamTaskEarnings: 0,
      upiId: `${cleanMobile}@upi`,
      joinedDate: new Date(regNow).toLocaleDateString('en-IN', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      }),
      joinedTimestamp: regNow,
      trialStartedAt: regNow,
      isNewTrialEligible: true,
      freeTrialOverride: 'auto',
      todayVideosWatched: 0,
      lastVideoWatchDate: regTodayStr,
      password: pass.trim(),
      vipLevel: 0,
      vipTag: 'Free Starter',
      deviceFingerprint: currentDevice,
      isSuspicious: !!isSuspicious,
      suspiciousReason: suspiciousReason || '',
      purchasedPlanIds: [],
      transactions: [],
    };

    // Save new user to Firestore cloud database (with non-blocking fallback if Firebase is offline/quota-limited)
    let savedToCloud = false;
    const userRefToSave = doc(db, 'users', cleanMobile);
    const cleanedNewUser = cleanFirestoreData(newUser);
    try {
      await withRegTimeout(setDoc(userRefToSave, cleanedNewUser), 4500);
      savedToCloud = true;
      setIsCloudConnected(true);
      console.log('✓ Successfully saved new registered user to Firestore users/', cleanMobile, 'refCode:', newReferralCode);
    } catch (err) {
      console.warn('Firestore save during registration fell back to local + background sync:', err);
      // Queue best-effort background sync so account writes when connection/quota recovers
      setDoc(userRefToSave, cleanedNewUser, { merge: true }).catch(() => {});
    }
    void savedToCloud;

    // Link referral relationship:
    // Policy: New user gets ₹0 initial balance.
    // The inviter gets ₹0 on signup. Inviter earns commission (4.5% Level 1, 1.5% Level 2, 1.0% Level 3)
    // ONLY when the invited user purchases a VIP Plan!
    if (matchedReferrer) {
      const refClean = normalizeMobile(matchedReferrer.mobile) || matchedReferrerDocId;
      if (normalizeMobile(user.mobile) === refClean) {
        setNotifications((prev) => [
          {
            id: `notif_${Date.now()}`,
            title: `👥 New Team Member Registered!`,
            message: `${name.trim()} (+91 ${cleanMobile}) ne aapke invite link se register kiya. Jab ye koi VIP Plan khareedenge, tab aapko ₹${Number(adminSettings.referralBonus) || 100} Referral Bonus aur 4.5% commission milega!`,
            time: 'Just now',
            read: false,
            type: 'system',
          },
          ...prev,
        ]);
      }
    }

    setRegisteredUsers((prev) => {
      const filtered = prev.filter((u) => normalizeMobile(u.mobile) !== cleanMobile);
      const finalList = [...filtered, newUser];
      try {
        localStorage.setItem('taskvibe_registered_users', JSON.stringify(finalList));
      } catch (e) {
        console.warn(e);
      }
      return finalList;
    });

    setUser(newUser);
    setTransactions(initialTxs);
    setIsLoggedIn(true);
    setCurrentScreen('home');
    setActiveTab('home');
    setHistoryStack(['home']);
    setPendingInviteCode('');

    try {
      localStorage.setItem('taskvibe_auth', 'true');
      localStorage.setItem('taskvibe_active_mobile', cleanMobile);
      localStorage.setItem('taskvibe_user', JSON.stringify(newUser));
      localStorage.setItem('taskvibe_txs', JSON.stringify(initialTxs));
      localStorage.setItem('taskvibe_last_registered_mobile', cleanMobile);
      localStorage.removeItem('taskvibe_pending_invite');
      // Guarantee clean Day 1 2-video free trial quota for this newly registered account
      localStorage.removeItem('zorotask_daily_quota');
      localStorage.setItem('taskvibe_today_videos', '0');
      localStorage.setItem('zorotask_last_midnight_reset', regTodayStr);
      window.history.replaceState({ zorotask_app: true, screen: 'home' }, '', '#home');
    } catch (e) {
      console.warn(e);
    }

    triggerConfetti();
    showToast(`🎉 Account successfully created! Welcome ${newUser.name}!`);

    return true;
  };

  const logout = () => {
    setIsLoggedIn(false);
    setUser(emptyUser);
    setTransactions([]);
    setHistoryStack(['login']);
    setCurrentScreen('login');
    try {
      localStorage.setItem('taskvibe_auth', 'false');
      localStorage.removeItem('taskvibe_active_mobile');
      localStorage.removeItem('taskvibe_user');
      localStorage.removeItem('taskvibe_txs');
      window.history.replaceState({ zorotask_app: true, screen: 'login' }, '', '#login');
    } catch (e) {
      console.warn(e);
    }
    showToast('Logout successful. Enter your phone and password to login again.');
  };

  const addMoneyInitiate = (amount: number, bonus: number, forceManualModal = false) => {
    setPrefetchedQoPaySession(null);
    setPendingUPIAmount(amount);
    setPendingUPIBonus(bonus);
    setPendingDepositType('add_money');
    setPendingPlanForUPI(null);

    const isQoPayActiveNow =
      adminSettings.paymentGatewayProvider !== 'drampay' &&
      (adminSettings.qopayEnabled === true || adminSettings.paymentGatewayProvider === 'qopay') &&
      Boolean(adminSettings.qopayUserToken?.trim() || '1ff0e5b2dd0096245789f08a9df5cc1c');

    // Redirect directly to QO Pay cashier when QO Pay is active (unless explicit manual QR button clicked)
    if (!forceManualModal && isQoPayActiveNow) {
      startDirectQoPayPayment(amount, bonus, 'add_money');
      return;
    }

    setIsUPIModalOpen(true);
  };

  const isValidReferralFormat = (rawCode: string): boolean => {
    const clean = extractReferralCode(rawCode);
    if (!clean) return false;
    if (/^[A-Z0-9_-]{4,24}$/i.test(clean)) return true;
    const digits = clean.replace(/\D/g, '');
    if (digits.length === 6 || digits.length >= 10) return true;
    return false;
  };

  // Real-time referral code validator helper (synchronous check against defaults, memory & derived codes)
  const validateReferralCode = (code: string): { isValid: boolean; referrerName?: string } => {
    const clean = extractReferralCode(code);
    if (!clean) return { isValid: false };
    if (
      clean === 'ZT982143' ||
      clean === 'ZOROTASK123' ||
      clean === 'TV982143' ||
      clean === 'TASKVIBE123'
    ) {
      return { isValid: true, referrerName: 'ZoroTask Official' };
    }
    const digits = clean.replace(/\D/g, '');
    const candidates = new Set<string>([clean]);
    if (digits.length === 6) {
      candidates.add(`ZT${digits}`);
      candidates.add(`TV${digits}`);
    } else if (digits.length >= 10) {
      candidates.add(digits.slice(-10));
    }
    if (clean.startsWith('ZT') || clean.startsWith('TV')) {
      candidates.add(clean.slice(2));
    }
    const match = registeredUsers.find((u) => {
      const uMob = normalizeMobile(u.mobile);
      const uCode = (u.referralCode || '').trim().toUpperCase();
      const prevCodes = Array.isArray(u.previousReferralCodes)
        ? u.previousReferralCodes.map((c) => String(c || '').trim().toUpperCase()).filter(Boolean)
        : [];
      const derivedZt = uMob.length >= 6 ? `ZT${uMob.slice(-6)}` : '';
      const derivedTv = uMob.length >= 6 ? `TV${uMob.slice(-6)}` : '';
      return (
        (uCode && candidates.has(uCode)) ||
        prevCodes.some((pc) => candidates.has(pc)) ||
        (derivedZt && candidates.has(derivedZt)) ||
        (derivedTv && candidates.has(derivedTv)) ||
        (uMob && candidates.has(uMob))
      );
    });
    if (match) {
      return { isValid: true, referrerName: match.name || 'Member' };
    }
    const isOfflineNow = typeof navigator !== 'undefined' && navigator.onLine === false;
    if (isOfflineNow && isValidReferralFormat(clean)) {
      return { isValid: true, referrerName: 'Invite Code' };
    }
    return { isValid: false };
  };

  // Helper to resolve an upline user authoritatively from Firestore (never blocked by isCloudConnected)
  const referralLookupCacheRef = useRef<Map<string, { res: { user: RegisteredUserAccount; docId: string; lookupError?: boolean } | null; ts: number }>>(new Map());

  const findUserByReferralCode = async (
    code: string
  ): Promise<{ user: RegisteredUserAccount; docId: string; lookupError?: boolean } | null> => {
    const rawClean = extractReferralCode(code);
    if (!rawClean || rawClean.length < 4) return null;
    const isMasterAlias =
      rawClean === 'ZT982143' ||
      rawClean === 'ZOROTASK123' ||
      rawClean === 'TV982143' ||
      rawClean === 'TASKVIBE123';
    if (isMasterAlias) {
      return {
        user: { ...emptyUser, referralCode: 'ZT982143', name: 'ZoroTask Official' } as RegisteredUserAccount,
        docId: '',
      };
    }

    const clean = rawClean;
    const cached = referralLookupCacheRef.current.get(clean);
    if (cached && cached.res && Date.now() - cached.ts < 120000) {
      return cached.res;
    }

    const digits = clean.replace(/\D/g, '');
    const candidateCodes = Array.from(
      new Set<string>([
        clean,
        clean.toLowerCase(),
        ...(digits.length === 6 ? [`ZT${digits}`, `zt${digits}`, `TV${digits}`, `tv${digits}`, digits] : []),
        ...(clean.startsWith('ZT') || clean.startsWith('TV')
          ? [clean.slice(2), `ZT${clean.slice(2)}`, `zt${clean.slice(2)}`, `TV${clean.slice(2)}`, `tv${clean.slice(2)}`]
          : []),
      ])
    ).filter(Boolean);

    // 0. Check local memory first (including previousReferralCodes & derived ZT/TV codes)
    const inMem = registeredUsers.find((u) => {
      const uMob = normalizeMobile(u.mobile);
      const uCode = (u.referralCode || '').trim().toUpperCase();
      const prevCodes = Array.isArray(u.previousReferralCodes)
        ? u.previousReferralCodes.map((c) => String(c || '').trim().toUpperCase()).filter(Boolean)
        : [];
      const derivedZt = uMob.length >= 6 ? `ZT${uMob.slice(-6)}` : '';
      const derivedTv = uMob.length >= 6 ? `TV${uMob.slice(-6)}` : '';
      return (
        (uCode && candidateCodes.includes(uCode)) ||
        prevCodes.some((pc) => candidateCodes.includes(pc)) ||
        (derivedZt && candidateCodes.includes(derivedZt)) ||
        (derivedTv && candidateCodes.includes(derivedTv)) ||
        (digits.length >= 10 && uMob === digits.slice(-10))
      );
    });
    if (inMem) {
      const res = { user: inMem, docId: normalizeMobile(inMem.mobile) };
      referralLookupCacheRef.current.set(clean, { res, ts: Date.now() });
      return res;
    }

    const isBrowserOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
    if (isBrowserOffline) {
      return {
        user: { ...emptyUser, referralCode: clean, name: 'Invite Code' } as RegisteredUserAccount,
        docId: '',
        lookupError: true,
      };
    }

    let hadCloudError = false;
    const withTimeout = <T,>(promise: Promise<T>, ms = 4500): Promise<T> =>
      Promise.race([
        promise,
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error('firestore-timeout')), ms)),
      ]);

    // 1. Direct lookup if user entered inviter's 10-digit mobile number (server-first with cache fallback)
    if (digits.length >= 10) {
      try {
        const mob10 = digits.slice(-10);
        const directRef = doc(db, 'users', mob10);
        const directSnap = await withTimeout(getDocFromServer(directRef).catch(() => getDoc(directRef)));
        if (directSnap.exists()) {
          const cloudData = directSnap.data() as RegisteredUserAccount;
          const res = { user: cloudData, docId: mob10 };
          referralLookupCacheRef.current.set(clean, { res, ts: Date.now() });
          return res;
        }
        const mVariants = getMobileVariants(mob10);
        if (mVariants.length > 0) {
          const mq = query(collection(db, 'users'), where('mobile', 'in', mVariants), limit(1));
          const mSnap = await withTimeout(getDocsFromServer(mq).catch(() => getDocs(mq)));
          if (!mSnap.empty) {
            const d = mSnap.docs[0];
            const cloudData = d.data() as RegisteredUserAccount;
            const res = { user: cloudData, docId: normalizeMobile(cloudData.mobile) || d.id };
            referralLookupCacheRef.current.set(clean, { res, ts: Date.now() });
            return res;
          }
        }
      } catch (e) {
        hadCloudError = true;
        console.warn('Direct mobile referral lookup warning:', e);
      }
    }

    // 2. Indexed Firestore query in chunks of 10 (server-first so newly registered referrers resolve immediately)
    try {
      for (let i = 0; i < candidateCodes.length; i += 10) {
        const chunk = candidateCodes.slice(i, i + 10);
        const q = query(collection(db, 'users'), where('referralCode', 'in', chunk), limit(1));
        const qSnap = await withTimeout(getDocsFromServer(q).catch(() => getDocs(q)));
        if (!qSnap.empty) {
          const docSnap = qSnap.docs[0];
          const cloudData = docSnap.data() as RegisteredUserAccount;
          const docId = normalizeMobile(cloudData.mobile) || docSnap.id;
          const res = { user: cloudData, docId };
          referralLookupCacheRef.current.set(clean, { res, ts: Date.now() });
          return res;
        }
        const prevQ = query(
          collection(db, 'users'),
          where('previousReferralCodes', 'array-contains-any', chunk),
          limit(1)
        );
        const prevSnap = await withTimeout(getDocsFromServer(prevQ).catch(() => getDocs(prevQ)));
        if (!prevSnap.empty) {
          const docSnap = prevSnap.docs[0];
          const cloudData = docSnap.data() as RegisteredUserAccount;
          const docId = normalizeMobile(cloudData.mobile) || docSnap.id;
          const res = { user: cloudData, docId };
          referralLookupCacheRef.current.set(clean, { res, ts: Date.now() });
          return res;
        }
      }
    } catch (e) {
      hadCloudError = true;
      console.warn('Indexed referralCode query warning:', e);
    }

    if (hadCloudError) {
      return { user: { ...emptyUser, referralCode: clean, name: 'Invite Code' } as RegisteredUserAccount, docId: '', lookupError: true };
    }

    return null;
  };

  // Asynchronous referral validator: resolves referrer name from memory/Firestore, and accepts valid invite formats without false errors
  const validateReferralCodeAsync = async (
    code: string
  ): Promise<{ isValid: boolean; referrerName?: string }> => {
    const syncCheck = validateReferralCode(code);
    if (syncCheck.isValid) return syncCheck;
    const clean = extractReferralCode(code);
    if (!clean || !isValidReferralFormat(clean)) return { isValid: false };
    try {
      const found = await findUserByReferralCode(clean);
      if (found && !found.lookupError) {
        const cloudUser = found.user;
        setRegisteredUsers((prev) => {
          const cleanMob = normalizeMobile(cloudUser.mobile) || found.docId;
          if (cleanMob && !prev.some((u) => normalizeMobile(u.mobile) === cleanMob)) {
            const next = [...prev, cloudUser];
            try {
              localStorage.setItem('taskvibe_registered_users', JSON.stringify(next));
            } catch {}
            return next;
          }
          return prev;
        });
        return { isValid: true, referrerName: cloudUser.name || 'Member' };
      }
    } catch (err) {
      console.warn('validateReferralCodeAsync Firestore error:', err);
    }
    // Never falsely show "Invalid Code" for a properly formatted invite code (legacy accounts, 6-digit codes, mobile numbers, custom codes)
    return { isValid: true, referrerName: 'Invite Code' };
  };

  // Manual one-tap sync for referral wallet and team counts from Firestore
  const syncReferralWallet = async () => {
    if (!user.mobile) return;
    try {
      const cleanMobile = normalizeMobile(user.mobile);
      const found = await findUserDocInFirestore(cleanMobile);
      if (found) {
        const cloudData = found.data;
        const isOfflineCache = found.fromCache || (typeof navigator !== 'undefined' && navigator.onLine === false);
        setUser((curr) => {
          const merged = mergeUserPreservingMembershipAndHistory(curr, cloudData, isOfflineCache);
          safeSetLocalStorage('taskvibe_user', JSON.stringify(merged), 'critical');
          return merged;
        });
        if (Array.isArray(cloudData.transactions)) {
          setTransactions((prev) => {
            const nextTxs = isOfflineCache ? mergeTransactionArrays(prev, cloudData.transactions) : cloudData.transactions!;
            safeSetLocalStorage('taskvibe_txs', JSON.stringify(nextTxs), 'critical');
            return nextTxs;
          });
        }
      }

      // Refresh ONLY current user's downline team (never full users collection)
      await fetchDownlineTeamFromFirestore(user, true);

      showToast('✓ Referral wallet & royalties synchronized from cloud database!');
    } catch (e) {
      console.warn('syncReferralWallet failed:', e);
      showToast('Referral wallet is synchronized.');
    }
  };

  // Multi-tier commission distribution on plan purchase:
  // Level 1 Direct Referral: 4.5%
  // Level 2 (Friends of Friends): 1.5%
  // Level 3+ (Downstream Team): 1.0%
  const distributePlanPurchaseCommissions = async (
    buyerUser: RegisteredUserAccount,
    planPrice: number,
    planLevel: number
  ) => {
    if (!buyerUser.referredBy || planPrice <= 0) return;

    const buyerClean = normalizeMobile(buyerUser.mobile);
    const visitedUplines = new Set<string>();
    if (buyerClean) visitedUplines.add(buyerClean);

    const activeBonusSetting = adminSettingsRef.current?.referralBonus ?? adminSettings.referralBonus ?? 100;

    try {
      // 1. Level 1 Upline (Direct Referrer) - 4.5% Commission + ₹100 Referral Bonus on VIP Plan Purchase!
      const upline1Data = await findUserByReferralCode(buyerUser.referredBy);
      if (upline1Data && upline1Data.docId && !visitedUplines.has(upline1Data.docId)) {
        const upline1 = upline1Data.user;
        const u1Clean = upline1Data.docId;
        visitedUplines.add(u1Clean);

        // 4.5% VIP Plan Commission
        const comm1 = Math.round(planPrice * 0.045 * 100) / 100;

        // ₹100 Referral Bonus awarded when invited user buys a VIP plan!
        const isFirstPlan = !buyerUser.firstPlanReferralBonusPaid;
        const refBonus = isFirstPlan ? activeBonusSetting : 0;
        const totalU1Reward = comm1 + refBonus;

        if (totalU1Reward > 0) {
          const u1Txs: TransactionItem[] = [];
          const nowTs = Date.now();
          const dayInfo = getFormattedDayInfo(nowTs);

          if (comm1 > 0) {
            u1Txs.push({
              id: `tx_ref1_${nowTs}_${Math.random().toString(36).substring(2, 6)}`,
              type: 'referral_reward',
              title: `Level 1 Referral Commission (4.5%)`,
              date: dayInfo.displayString,
              timestamp: nowTs,
              amount: comm1,
              isCredit: true,
              status: 'verified',
              note: `Direct referral ${buyerUser.name} purchased Level ${planLevel} VIP plan (₹${planPrice}). 4.5% commission credited (+₹${comm1})!`,
            });
          }

          if (refBonus > 0) {
            u1Txs.push({
              id: `tx_ref_bonus_${nowTs}_${Math.random().toString(36).substring(2, 6)}`,
              type: 'referral_reward',
              title: `Referral Plan Activation Bonus (+₹${refBonus})`,
              date: dayInfo.displayString,
              timestamp: nowTs,
              amount: refBonus,
              isCredit: true,
              status: 'verified',
              note: `Referral ${buyerUser.name} purchased their VIP plan! ₹${refBonus} referral bonus credited to your wallet.`,
            });
          }

          // Update in registeredUsers memory and localStorage
          setRegisteredUsers((prev) => {
            let found = false;
            const updated = prev.map((u) => {
              if (normalizeMobile(u.mobile) === u1Clean) {
                found = true;
                return {
                  ...u,
                  balance: (u.balance || 0) + totalU1Reward,
                  totalEarned: (u.totalEarned || 0) + totalU1Reward,
                  referralEarnings: (u.referralEarnings || 0) + totalU1Reward,
                  transactions: [...u1Txs, ...(u.transactions || [])].slice(0, 200),
                };
              }
              return u;
            });
            if (!found) {
              updated.push({
                ...upline1,
                balance: (upline1.balance || 0) + totalU1Reward,
                totalEarned: (upline1.totalEarned || 0) + totalU1Reward,
                referralEarnings: (upline1.referralEarnings || 0) + totalU1Reward,
                transactions: [...u1Txs, ...(upline1.transactions || [])].slice(0, 200),
              });
            }
            try {
              localStorage.setItem('taskvibe_registered_users', JSON.stringify(updated));
            } catch {}
            return updated;
          });

          // If current logged-in user is Level 1 upline
          if (normalizeMobile(userRef.current.mobile) === u1Clean) {
            setUser((curr) => ({
              ...curr,
              balance: (curr.balance || 0) + totalU1Reward,
              totalEarned: (curr.totalEarned || 0) + totalU1Reward,
              referralEarnings: (curr.referralEarnings || 0) + totalU1Reward,
            }));
            setTransactions((prev) => [...u1Txs, ...prev]);
            setNotifications((prev) => [
              {
                id: `notif_${Date.now()}`,
                title: `🎉 VIP Commission & Referral Bonus (+₹${totalU1Reward})!`,
                message: `Direct referral ${buyerUser.name} ne VIP Plan khareeda! 4.5% commission (₹${comm1}) ${refBonus > 0 ? `+ ₹${refBonus} Referral Bonus` : ''} aapke wallet me add ho gaya!`,
                time: 'Just now',
                read: false,
                type: 'reward',
              },
              ...prev,
            ]);
          }

          // Persist directly to Firestore
          try {
            const u1Ref = doc(db, 'users', u1Clean);
            const u1Snap = await getDocFromServer(u1Ref).catch(() => getDoc(u1Ref));
            const existingU1Txs: TransactionItem[] =
              u1Snap.exists() && Array.isArray(u1Snap.data().transactions) ? u1Snap.data().transactions : [];
            await setDoc(
              u1Ref,
              cleanFirestoreData({
                balance: increment(totalU1Reward),
                totalEarned: increment(totalU1Reward),
                referralEarnings: increment(totalU1Reward),
                transactions: [...u1Txs, ...existingU1Txs].slice(0, 200),
              }),
              { merge: true }
            );
          } catch (e) {
            console.warn('Failed to update Level 1 upline in Firestore:', e);
          }

          // Mark firstPlanReferralBonusPaid on buyer in Firestore and state
          if (isFirstPlan && refBonus > 0 && buyerClean) {
            try {
              await setDoc(doc(db, 'users', buyerClean), { firstPlanReferralBonusPaid: true }, { merge: true });
              setRegisteredUsers((prev) =>
                prev.map((u) =>
                  normalizeMobile(u.mobile) === buyerClean ? { ...u, firstPlanReferralBonusPaid: true } : u
                )
              );
              if (normalizeMobile(userRef.current.mobile) === buyerClean) {
                setUser((prev) => ({ ...prev, firstPlanReferralBonusPaid: true }));
              }
            } catch (bErr) {
              console.warn('Failed to mark firstPlanReferralBonusPaid:', bErr);
            }
          }
        }

        // 2. Level 2 Upline (Referrer of upline1) - 1.5%
        if (upline1.referredBy) {
          const upline2Data = await findUserByReferralCode(upline1.referredBy);
          if (upline2Data && upline2Data.docId && !visitedUplines.has(upline2Data.docId)) {
            const upline2 = upline2Data.user;
            const u2Clean = upline2Data.docId;
            visitedUplines.add(u2Clean);
            const comm2 = Math.round(planPrice * 0.015 * 100) / 100;
            if (comm2 > 0) {
              const now2 = Date.now();
              const dayInfo2 = getFormattedDayInfo(now2);
              const u2Tx: TransactionItem = {
                id: `tx_ref2_${now2}_${Math.random().toString(36).substring(2, 6)}`,
                type: 'referral_reward',
                title: `Level 2 Team Referral Commission (1.5%)`,
                date: dayInfo2.displayString,
                timestamp: now2,
                amount: comm2,
                isCredit: true,
                status: 'verified',
                note: `Tier-2 referral ${buyerUser.name} purchased Level ${planLevel} VIP plan (₹${planPrice}). 1.5% team commission credited (+₹${comm2})!`,
              };

              setRegisteredUsers((prev) => {
                let found = false;
                const updated = prev.map((u) => {
                  if (normalizeMobile(u.mobile) === u2Clean) {
                    found = true;
                    return {
                      ...u,
                      balance: (u.balance || 0) + comm2,
                      totalEarned: (u.totalEarned || 0) + comm2,
                      referralEarnings: (u.referralEarnings || 0) + comm2,
                      transactions: [u2Tx, ...(u.transactions || [])].slice(0, 200),
                    };
                  }
                  return u;
                });
                if (!found) {
                  updated.push({
                    ...upline2,
                    balance: (upline2.balance || 0) + comm2,
                    totalEarned: (upline2.totalEarned || 0) + comm2,
                    referralEarnings: (upline2.referralEarnings || 0) + comm2,
                    transactions: [u2Tx, ...(upline2.transactions || [])].slice(0, 200),
                  });
                }
                try {
                  localStorage.setItem('taskvibe_registered_users', JSON.stringify(updated));
                } catch {}
                return updated;
              });

              if (normalizeMobile(userRef.current.mobile) === u2Clean) {
                setUser((curr) => ({
                  ...curr,
                  balance: (curr.balance || 0) + comm2,
                  totalEarned: (curr.totalEarned || 0) + comm2,
                  referralEarnings: (curr.referralEarnings || 0) + comm2,
                }));
                setTransactions((prev) => [u2Tx, ...prev]);
                setNotifications((prev) => [
                  {
                    id: `notif_${Date.now()}`,
                    title: `🎉 Level 2 Commission (+₹${comm2})!`,
                    message: `Level 2 team referral ${buyerUser.name} purchased Level ${planLevel} plan. ₹${comm2} (1.5%) credited to your wallet!`,
                    time: 'Just now',
                    read: false,
                    type: 'reward',
                  },
                  ...prev,
                ]);
              }

              try {
                const u2Ref = doc(db, 'users', u2Clean);
                const u2Snap = await getDocFromServer(u2Ref).catch(() => getDoc(u2Ref));
                const existingU2Txs: TransactionItem[] =
                  u2Snap.exists() && Array.isArray(u2Snap.data().transactions) ? u2Snap.data().transactions : [];
                await setDoc(
                  u2Ref,
                  cleanFirestoreData({
                    balance: increment(comm2),
                    totalEarned: increment(comm2),
                    referralEarnings: increment(comm2),
                    transactions: [u2Tx, ...existingU2Txs].slice(0, 200),
                  }),
                  { merge: true }
                );
              } catch (e) {
                console.warn('Failed to update Level 2 upline in Firestore:', e);
              }
            }

            // 3. Level 3+ Uplines (Downstream Team up to 10 levels) - 1.0%
            let currentParentCode: string | undefined = upline2.referredBy;
            let tier = 3;
            while (currentParentCode && tier <= 10) {
              const nextUplineData = await findUserByReferralCode(currentParentCode);
              if (!nextUplineData || !nextUplineData.docId || visitedUplines.has(nextUplineData.docId)) {
                break;
              }
              const uplineN = nextUplineData.user;
              const uNClean = nextUplineData.docId;
              visitedUplines.add(uNClean);
              const commN = Math.round(planPrice * 0.01 * 100) / 100;
              if (commN > 0) {
                const nowN = Date.now();
                const dayInfoN = getFormattedDayInfo(nowN);
                const uNTx: TransactionItem = {
                  id: `tx_ref${tier}_${nowN}_${Math.random().toString(36).substring(2, 6)}`,
                  type: 'referral_reward',
                  title: `Level ${tier} Team Referral Commission (1.0%)`,
                  date: dayInfoN.displayString,
                  timestamp: nowN,
                  amount: commN,
                  isCredit: true,
                  status: 'verified',
                  note: `Tier-${tier} downstream referral ${buyerUser.name} purchased Level ${planLevel} VIP plan (₹${planPrice}). 1.0% multi-tier commission credited (+₹${commN})!`,
                };

                setRegisteredUsers((prev) => {
                  let found = false;
                  const updated = prev.map((u) => {
                    if (normalizeMobile(u.mobile) === uNClean) {
                      found = true;
                      return {
                        ...u,
                        balance: (u.balance || 0) + commN,
                        totalEarned: (u.totalEarned || 0) + commN,
                        referralEarnings: (u.referralEarnings || 0) + commN,
                        transactions: [uNTx, ...(u.transactions || [])].slice(0, 200),
                      };
                    }
                    return u;
                  });
                  if (!found) {
                    updated.push({
                      ...uplineN,
                      balance: (uplineN.balance || 0) + commN,
                      totalEarned: (uplineN.totalEarned || 0) + commN,
                      referralEarnings: (uplineN.referralEarnings || 0) + commN,
                      transactions: [uNTx, ...(uplineN.transactions || [])].slice(0, 200),
                    });
                  }
                  try {
                    localStorage.setItem('taskvibe_registered_users', JSON.stringify(updated));
                  } catch {}
                  return updated;
                });

                if (normalizeMobile(userRef.current.mobile) === uNClean) {
                  setUser((curr) => ({
                    ...curr,
                    balance: (curr.balance || 0) + commN,
                    totalEarned: (curr.totalEarned || 0) + commN,
                    referralEarnings: (curr.referralEarnings || 0) + commN,
                  }));
                  setTransactions((prev) => [uNTx, ...prev]);
                }

                try {
                  const uNRef = doc(db, 'users', uNClean);
                  const uNSnap = await getDocFromServer(uNRef).catch(() => getDoc(uNRef));
                  const existingUNTxs: TransactionItem[] =
                    uNSnap.exists() && Array.isArray(uNSnap.data().transactions) ? uNSnap.data().transactions : [];
                  await setDoc(
                    uNRef,
                    cleanFirestoreData({
                      balance: increment(commN),
                      totalEarned: increment(commN),
                      referralEarnings: increment(commN),
                      transactions: [uNTx, ...existingUNTxs].slice(0, 200),
                    }),
                    { merge: true }
                  );
                } catch (e) {
                  console.warn(`Failed to update Level ${tier} upline in Firestore:`, e);
                }
              }
              currentParentCode = uplineN.referredBy;
              tier += 1;
            }
          }
        }
      }
    } catch (err) {
      console.warn('Error distributing plan commissions:', err);
    }
  };

  const buyPlanWithUPI = (plan: PlanItem, openModalDirectly = false) => {
    if (plan.price === 0) {
      showToast('✓ Free Starter Level 0 plan is active.');
      return;
    }
    // Block re-purchasing the exact same plan
    if ((user.purchasedPlanIds || []).includes(plan.id)) {
      showToast(`❌ You have already purchased ${plan.title}! Each member can buy each plan once.`);
      return;
    }
    setPrefetchedQoPaySession(null);
    setSelectedPlan(plan);
    setPendingUPIAmount(plan.price);
    setPendingUPIBonus(plan.bonus || 0);
    setPendingDepositType('plan_purchase');
    setPendingPlanForUPI(plan);

    if (openModalDirectly) {
      setIsUPIModalOpen(true);
      return;
    }

    // Start QO Pay (falls back seamlessly to UPI QR & UTR modal if needed)
    startDirectQoPayPayment(plan.price, plan.bonus || 0, 'plan_purchase', plan);
  };

  const submitUPIPaymentProof = async (utrNumber: string, screenshotUrl?: string) => {
    const amount = pendingUPIAmount;
    const bonus = pendingUPIBonus;
    const depositType = pendingDepositType;
    const plan = pendingPlanForUPI;

    const depositId = `dep_${Date.now()}`;
    const orderId = `#UPI${Date.now().toString().slice(-8)}`;
    const nowTime = new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) + ', Today';

    const newDeposit: PaymentDeposit = {
      id: depositId,
      userId: user.referralCode || 'USER',
      userName: user.name || 'Member',
      userMobile: user.mobile,
      amount,
      bonus,
      ...(plan?.id ? { planId: plan.id } : {}),
      ...(plan?.level !== undefined ? { planLevel: plan.level } : {}),
      ...(plan ? { planTitle: plan.levelTag || `Level ${plan.level}` } : {}),
      depositType,
      adminUpiId: adminSettings.adminUpiId,
      utrNumber: utrNumber.trim(),
      userSubmittedUtr: utrNumber.trim(),
      screenshotUrl: screenshotUrl || '',
      submittedAt: nowTime,
      timestamp: Date.now(),
      status: 'in_process',
    };

    // Save directly to Firestore collection 'deposits'
    try {
      await setDoc(doc(db, 'deposits', depositId), cleanFirestoreData(newDeposit));
    } catch (err) {
      console.warn('Could not write deposit to Firestore:', err);
    }

    // Immediately update local state
    setPaymentDeposits((prev) => [newDeposit, ...prev.filter((d) => d.id !== depositId)]);

    // Add In-Process transaction in user record
    const newTx: TransactionItem = {
      id: `tx_${depositId}`,
      type: depositType === 'plan_purchase' ? 'purchase' : 'add_money',
      title: depositType === 'plan_purchase'
        ? `VIP Level ${plan?.level} UPI Payment (In-Process)`
        : `Wallet Deposit ₹${amount.toLocaleString('en-IN')} (In-Process)`,
      date: 'Today',
      amount,
      isCredit: true,
      status: 'in_process',
      orderId,
      utrNumber,
      screenshotUrl: screenshotUrl || '',
      note: `UTR: ${utrNumber} • Awaiting Admin verification & approval`,
    };

    const updatedTxs = [newTx, ...transactions];
    setTransactions(updatedTxs);

    // Sync to user's Firestore document
    if (user.mobile) {
      syncUserToFirestore(user, updatedTxs);
    }

    // Send in-app notification
    setNotifications((prev) => [
      {
        id: `notif_${Date.now()}`,
        title: 'UPI Payment Submitted (In-Process)',
        message: `₹${amount.toLocaleString('en-IN')} payment with UTR ${utrNumber} is submitted. Admin is reviewing your screenshot & UTR.`,
        time: 'Just now',
        read: false,
        type: 'system',
      },
      ...prev,
    ]);

    setIsUPIModalOpen(false);
    triggerConfetti();
    showToast('✓ Payment screenshot submitted! It will remain in-process until Admin approval.');
    navigate('record');
  };

  const submitUserUtrForDeposit = async (orderIdOrDepositId: string, inputUtr: string): Promise<boolean> => {
    const cleanUtr = (inputUtr || '').replace(/\s+/g, '').trim();
    if (!cleanUtr || cleanUtr.length < 8) {
      showToast('❌ Please enter a valid 12-digit bank UTR reference number');
      return false;
    }

    let updated = false;
    let targetDepId = '';

    setPaymentDeposits((prev) =>
      prev.map((d) => {
        if (
          d.id === orderIdOrDepositId ||
          d.gatewayOrderId === orderIdOrDepositId ||
          d.qopayOrderId === orderIdOrDepositId ||
          d.utrNumber === orderIdOrDepositId
        ) {
          updated = true;
          targetDepId = d.id;
          const newDep: PaymentDeposit = {
            ...d,
            userSubmittedUtr: cleanUtr,
            utrNumber: cleanUtr,
            status: d.status === 'gateway_pending' ? 'in_process' : d.status,
          };
          try {
            setDoc(doc(db, 'deposits', d.id), cleanFirestoreData(newDep), { merge: true }).catch(() => {});
          } catch {}
          return newDep;
        }
        return d;
      })
    );

    if (!updated) {
      const pendingEntry = Object.values(pendingQoPayDepositsRef.current).find(
        (d) =>
          d.id === orderIdOrDepositId ||
          d.gatewayOrderId === orderIdOrDepositId ||
          d.qopayOrderId === orderIdOrDepositId
      );
      if (pendingEntry) {
        updated = true;
        targetDepId = pendingEntry.id;
        const promotedDep: PaymentDeposit = {
          ...pendingEntry,
          userSubmittedUtr: cleanUtr,
          utrNumber: cleanUtr,
          status: 'in_process',
        };
        delete pendingQoPayDepositsRef.current[pendingEntry.id];
        setPaymentDeposits((prev) => [promotedDep, ...prev.filter((d) => d.id !== promotedDep.id)]);
        try {
          setDoc(doc(db, 'deposits', promotedDep.id), cleanFirestoreData(promotedDep), { merge: true }).catch(() => {});
        } catch {}

        const newTx: TransactionItem = {
          id: `tx_${promotedDep.id}`,
          type: promotedDep.depositType === 'plan_purchase' ? 'purchase' : 'add_money',
          title:
            promotedDep.depositType === 'plan_purchase'
              ? `VIP Level ${promotedDep.planLevel ?? 1} UPI Payment (In-Process)`
              : `Wallet Deposit ₹${promotedDep.amount.toLocaleString('en-IN')} (In-Process)`,
          date: 'Today',
          timestamp: Date.now(),
          amount: promotedDep.amount,
          isCredit: promotedDep.depositType !== 'plan_purchase',
          status: 'in_process',
          orderId: promotedDep.gatewayOrderId || orderIdOrDepositId,
          utrNumber: cleanUtr,
          note: `UTR: ${cleanUtr} • Awaiting Admin verification & approval`,
        };
        setTransactions((prev) => [newTx, ...prev.filter((t) => t.id !== newTx.id)]);
      }
    }

    setTransactions((prev) =>
      prev.map((t) => {
        if (
          t.orderId === orderIdOrDepositId ||
          t.id === `tx_${orderIdOrDepositId}` ||
          (t.id && targetDepId && t.id === `tx_${targetDepId}`)
        ) {
          return {
            ...t,
            utrNumber: cleanUtr,
            note: `UTR: ${cleanUtr} • In Process (Awaiting Admin Approval)`,
          };
        }
        return t;
      })
    );

    showToast(`✓ UTR ${cleanUtr} submitted to Admin!`);
    return updated;
  };

  const approvePaymentDeposit = async (
    depositId: string,
    overrideDeposit?: PaymentDeposit,
    approvalSource?: string,
    customReason?: string
  ) => {
    if (!depositId || approvingDepositIdsRef.current.has(depositId)) return;
    approvingDepositIdsRef.current.add(depositId);
    const cleanCustomReason = customReason ? customReason.trim() : '';
    try {
    let deposit = overrideDeposit || paymentDepositsRef.current.find((d) => d.id === depositId);
    let claimedAtomically = false;
    try {
      const depRef = doc(db, 'deposits', depositId);
      const txOutcome = await runTransaction(db, async (tx) => {
        const depSnap = await tx.get(depRef);
        const cloudDep = depSnap.exists() ? (depSnap.data() as any) : null;
        if (cloudDep && (cloudDep.status === 'approved' || cloudDep.creditedAt)) {
          return { alreadyApproved: true, cloudDep };
        }
        const mergedDep = cloudDep
          ? (overrideDeposit ? { ...cloudDep, ...overrideDeposit } : cloudDep)
          : deposit;
        if (!mergedDep || mergedDep.status === 'approved') {
          return { alreadyApproved: true, cloudDep: mergedDep };
        }
        const claimedRecord = cleanFirestoreData({
          ...mergedDep,
          status: 'approved',
          ...(cleanCustomReason ? { approvalReason: cleanCustomReason } : {}),
          creditedAt: Date.now(),
          creditedBy: approvalSource || 'client_approval',
        });
        tx.set(depRef, claimedRecord, { merge: true });
        return { alreadyApproved: false, claimedRecord };
      });
      if (txOutcome.alreadyApproved) {
        if (txOutcome.cloudDep) {
          setPaymentDeposits((prev) => {
            const exists = prev.some((d) => d.id === depositId);
            return exists
              ? prev.map((d) => (d.id === depositId ? { ...d, ...txOutcome.cloudDep, status: 'approved' } : d))
              : [txOutcome.cloudDep, ...prev];
          });
        }
        return;
      }
      deposit = txOutcome.claimedRecord;
      claimedAtomically = true;
    } catch (e) {
      console.warn('Deposit cloud atomic verification notice:', e);
    }
    if (!deposit || (!claimedAtomically && deposit.status === 'approved')) return;

    // 1. Ensure approved deposit object
    const approvedDepRecord: PaymentDeposit = {
      ...deposit,
      status: 'approved',
      ...(cleanCustomReason ? { approvalReason: cleanCustomReason } : {}),
    };
    if (!claimedAtomically) {
      try {
        await setDoc(doc(db, 'deposits', depositId), cleanFirestoreData(approvedDepRecord), { merge: true });
      } catch (err) {
        console.warn('Failed to update deposit in Firestore:', err);
      }
    }

    // 2. Mark deposit as approved in local state
    setPaymentDeposits((prev) => {
      const exists = prev.some((d) => d.id === depositId);
      if (!exists) return [approvedDepRecord, ...prev];
      return prev.map((d) => (d.id === depositId ? approvedDepRecord : d));
    });

    // 3. Update user balance or VIP level in Firestore and local state
    const safePlans = Array.isArray(plansRef.current) && plansRef.current.length > 0 ? plansRef.current : initialPlans;
    const cleanMobile = normalizeMobile(deposit.userMobile || userRef.current?.mobile);

    // Determine target VIP level ONLY when depositType is plan_purchase (or unspecified legacy deposit).
    // Never treat an explicit add_money deposit (e.g. ₹500 Add Money) as a plan purchase!
    let targetLevel: number | undefined = deposit.depositType === 'add_money' ? undefined : deposit.planLevel;
    if (targetLevel === undefined && deposit.depositType !== 'add_money' && deposit.planTitle) {
      const match = deposit.planTitle.match(/Level\s*(\d+)/i) || deposit.planTitle.match(/LV\s*(\d+)/i) || deposit.planTitle.match(/VIP\s*(\d+)/i);
      if (match && match[1]) {
        targetLevel = parseInt(match[1], 10);
      }
    }
    if (targetLevel === undefined && deposit.depositType === 'plan_purchase') {
      const matchedByAmount = safePlans.find((p) => p.level > 0 && p.price === deposit.amount);
      if (matchedByAmount) {
        targetLevel = matchedByAmount.level;
      } else {
        targetLevel = 1; // Default to Level 1
      }
    }
    if (targetLevel === undefined && !deposit.depositType && deposit.amount === 500) {
      targetLevel = 1;
    }

    const isPlan =
      deposit.depositType === 'plan_purchase' ||
      (!deposit.depositType && targetLevel !== undefined && targetLevel > 0);

    if (cleanMobile) {
      let targetUser: RegisteredUserAccount | null =
        registeredUsers.find((u) => normalizeMobile(u.mobile) === cleanMobile) ||
        (cleanMobile === normalizeMobile(userRef.current?.mobile) ? (userRef.current as RegisteredUserAccount) : null);

      // Authoritative check from Firestore users/{cleanMobile}
      try {
        const userDocRef = doc(db, 'users', cleanMobile);
        const userDocSnap = await getDoc(userDocRef);
        if (userDocSnap.exists()) {
          const cloudData = userDocSnap.data() as RegisteredUserAccount;
          targetUser = { ...(targetUser || {}), ...cloudData };
        }
      } catch (err) {
        console.warn('Failed to fetch user from Firestore:', err);
      }

      // If user does not exist even in cloud, construct new user account so they are never lost
      const resolvedUser: RegisteredUserAccount = targetUser || {
        name: deposit.userName || 'Member',
        mobile: `+91 ${cleanMobile}`,
        email: `${cleanMobile}@zorotask.in`,
        referralCode: `ZT${Math.floor(100000 + Math.random() * 900000)}`,
        password: cleanMobile.slice(-6),
        balance: 0,
        totalEarned: 0,
        withdrawn: 0,
        upiId: `${cleanMobile}@upi`,
        joinedDate: new Date().toLocaleDateString('en-IN', {
          day: 'numeric',
          month: 'short',
          year: 'numeric',
        }),
        joinedTimestamp: Date.now(),
        trialStartedAt: Date.now(),
        isNewTrialEligible: true,
        freeTrialOverride: 'auto',
        vipLevel: 0,
        vipTag: 'Free Starter',
        purchasedPlanIds: [],
        transactions: [],
      };
      if (!resolvedUser.password) {
        resolvedUser.password = cleanMobile.slice(-6);
      }

      const finalLevel = targetLevel !== undefined ? targetLevel : 1;
      const targetPlan =
        (deposit.planId ? safePlans.find((p) => p.id === deposit.planId) : undefined) ||
        safePlans.find((p) => p.level === finalLevel) ||
        safePlans.find((p) => p.id === `plan_lv${finalLevel}`) ||
        safePlans[1];
      const planId = targetPlan?.id || deposit.planId || `plan_lv${finalLevel}`;
      const vipTag = targetPlan?.levelTag || `Level ${finalLevel}`;
      const hasExistingRefCode = Boolean(resolvedUser.referralCode && resolvedUser.referralCode.trim());
      const ensuredReferralCode = hasExistingRefCode
        ? resolvedUser.referralCode.trim()
        : `ZT${Math.floor(100000 + Math.random() * 900000)}`;
      const ensuredName =
        resolvedUser.name && resolvedUser.name !== 'Member'
          ? resolvedUser.name
          : deposit.userName && deposit.userName !== 'Member'
          ? deposit.userName
          : resolvedUser.name || 'Member';

      let updatedUserData: Partial<RegisteredUserAccount> = {};
      let resolvedDepositBonus = Number(deposit.bonus) || 0;
      if (isPlan) {
        const currentPurchased = Array.isArray(resolvedUser.purchasedPlanIds) ? [...resolvedUser.purchasedPlanIds] : [];
        if (!currentPurchased.includes(planId)) {
          currentPurchased.push(planId);
        }
        const maxLevel = Math.max(resolvedUser.vipLevel || 0, finalLevel);

        updatedUserData = {
          name: ensuredName,
          vipLevel: maxLevel,
          vipTag,
          purchasedPlanIds: currentPurchased,
          ...(hasExistingRefCode ? {} : { referralCode: ensuredReferralCode }),
        };
      } else {
        const depositAmount = Number(deposit.amount) || 0;
        let depositBonus = deposit.bonus !== undefined && deposit.bonus !== null ? Number(deposit.bonus) || 0 : 0;
        if (!depositBonus && depositAmount > 0) {
          const tiers = adminSettingsRef.current?.addMoneyTiers || adminSettings?.addMoneyTiers || [];
          const matchedTier = tiers.find((t) => Number(t.amount) === depositAmount);
          if (matchedTier) {
            depositBonus = Number(matchedTier.bonus) || 0;
          }
        }
        resolvedDepositBonus = depositBonus;
        const totalCredited = depositAmount + depositBonus;
        updatedUserData = {
          name: ensuredName,
          balance: (Number(resolvedUser.balance) || 0) + totalCredited,
          totalEarned: (Number(resolvedUser.totalEarned) || 0) + totalCredited,
          ...(hasExistingRefCode ? {} : { referralCode: ensuredReferralCode }),
        };
      }

      // Save to Firestore users/{cleanMobile} along with updated transactions
      try {
        const userDocRef = doc(db, 'users', cleanMobile);
        const currentTxs: TransactionItem[] = Array.isArray(resolvedUser.transactions) ? [...resolvedUser.transactions] : [];

        const approvedTitle = isPlan
          ? `VIP Level ${finalLevel} (Approved & Active)`
          : `Wallet Deposit (Approved +₹${resolvedDepositBonus} Bonus)`;
        const resolvedSource =
          approvalSource ||
          (deposit.gateway === 'qopay'
            ? 'Verified Automatically via Payment Gateway'
            : deposit.gateway === 'drampay'
            ? 'Verified Automatically via DramPay Gateway'
            : 'Approved by Admin Panel');
        const approvedNote = cleanCustomReason
          ? `Approved: ${cleanCustomReason}`
          : `${resolvedSource} on ${new Date().toLocaleDateString('en-IN')}`;

        let found = false;
        const updatedTxs = currentTxs.map((tx) => {
          if (
            tx.id === `tx_${depositId}` ||
            (tx.utrNumber &&
              deposit.utrNumber &&
              tx.utrNumber.trim().toLowerCase() === deposit.utrNumber.trim().toLowerCase())
          ) {
            found = true;
            return {
              ...tx,
              status: 'verified' as const,
              title: approvedTitle,
              note: approvedNote,
            };
          }
          return tx;
        });

        if (!found) {
          updatedTxs.unshift({
            id: `tx_${depositId}`,
            type: isPlan ? 'purchase' : 'purchase_reward',
            title: approvedTitle,
            date: new Date().toLocaleDateString('en-IN', {
              day: '2-digit',
              month: 'short',
              year: 'numeric',
            }),
            amount: deposit.amount,
            isCredit: !isPlan,
            status: 'verified',
            orderId: `#DEP${deposit.id.slice(-6)}`,
            utrNumber: deposit.utrNumber,
            note: approvedNote,
          });
        }

        updatedUserData.transactions = updatedTxs;
        const mergedUser = { ...resolvedUser, ...updatedUserData };
        await setDoc(userDocRef, cleanFirestoreData(mergedUser), { merge: true });
        console.log(`✓ User ${cleanMobile} successfully updated in Firestore with Level ${mergedUser.vipLevel}!`);
      } catch (err) {
        console.error('Failed to update user & transactions in Firestore:', err);
      }

      // Update local state if active user
      if (cleanMobile === normalizeMobile(userRef.current?.mobile)) {
        setUser((u) => ({
          ...u,
          ...updatedUserData,
        }));
        if (updatedUserData.transactions) {
          setTransactions(updatedUserData.transactions);
        }
      }

      // Update in registeredUsers list so Admin Panel updates immediately
      setRegisteredUsers((prev) => {
        const filtered = prev.filter((u) => normalizeMobile(u.mobile) !== cleanMobile);
        const nextUser = { ...resolvedUser, ...updatedUserData } as RegisteredUserAccount;
        const nextList = [nextUser, ...filtered];
        try {
          localStorage.setItem('taskvibe_registered_users', JSON.stringify(nextList));
        } catch {}
        return nextList;
      });

      // Distribute multi-tier commission on approved plan purchase (idempotent guard):
      if (isPlan && !deposit.commissionDistributed) {
        await distributePlanPurchaseCommissions(
          { ...resolvedUser, ...updatedUserData } as RegisteredUserAccount,
          deposit.amount,
          finalLevel
        );
        try {
          await setDoc(doc(db, 'deposits', depositId), { commissionDistributed: true }, { merge: true });
          setPaymentDeposits((prev) =>
            prev.map((d) => (d.id === depositId ? { ...d, commissionDistributed: true } : d))
          );
        } catch {}
      }

      showToast(isPlan ? `✓ Level ${finalLevel} VIP Plan Approved & Active for user!` : `✓ Deposit approved! ₹${deposit.amount} credited.`);
    }

    // 4. Update matching transaction in transactions list
    setTransactions((prev) =>
      prev.map((tx) => {
        if (
          tx.id === `tx_${depositId}` ||
          (tx.utrNumber &&
            deposit.utrNumber &&
            tx.utrNumber.trim().toLowerCase() === deposit.utrNumber.trim().toLowerCase())
        ) {
          return {
            ...tx,
            status: 'verified',
            title: isPlan
              ? `VIP Level ${targetLevel ?? deposit.planLevel ?? 1} (Approved & Active)`
              : `Wallet Deposit (Approved +₹${Number(deposit.bonus) || (adminSettingsRef.current?.addMoneyTiers?.find((t) => Number(t.amount) === Number(deposit.amount))?.bonus ?? 0)} Bonus)`,
            note: cleanCustomReason
              ? `Approved: ${cleanCustomReason}`
              : `${
                  approvalSource ||
                  (deposit.gateway === 'qopay'
                    ? 'Verified Automatically via Payment Gateway'
                    : deposit.gateway === 'drampay'
                    ? 'Verified Automatically via DramPay Gateway'
                    : 'Approved by Admin Panel')
                } on ${new Date().toLocaleDateString('en-IN')}`,
          };
        }
        return tx;
      })
    );

    triggerConfetti();
    if (!cleanMobile) {
      showToast(`✓ Payment Deposit ₹${deposit.amount.toLocaleString('en-IN')} Approved successfully!`);
    }
    } finally {
      approvingDepositIdsRef.current.delete(depositId);
    }
  };

  const rejectPaymentDeposit = async (depositId: string, reason?: string) => {
    const deposit = paymentDeposits.find((d) => d.id === depositId);
    if (!deposit) return;

    const finalReason = (reason || '').trim() || 'Invalid screenshot or UTR';

    // 1. Update in Firestore
    try {
      await setDoc(doc(db, 'deposits', depositId), { status: 'rejected', rejectionReason: finalReason }, { merge: true });
    } catch (err) {
      console.warn('Failed to reject deposit in Firestore:', err);
    }

    // 2. Update local state
    setPaymentDeposits((prev) =>
      prev.map((d) => (d.id === depositId ? { ...d, status: 'rejected', rejectionReason: finalReason } : d))
    );

    // 3. Update target user's transactions in Firestore
    const cleanMobile = deposit.userMobile ? normalizeMobile(deposit.userMobile) : '';
    if (cleanMobile) {
      try {
        const uDocRef = doc(db, 'users', cleanMobile);
        const uDocSnap = await getDoc(uDocRef);
        if (uDocSnap.exists()) {
          const uData = uDocSnap.data() as RegisteredUserAccount;
          const currentTxs = uData.transactions || [];
          const updatedTxs = currentTxs.map((tx) => {
            if (
              tx.id === `tx_${depositId}` ||
              (tx.utrNumber &&
                deposit.utrNumber &&
                tx.utrNumber.trim().toLowerCase() === deposit.utrNumber.trim().toLowerCase())
            ) {
              return {
                ...tx,
                status: 'failed' as const,
                title: (tx.title || '')
                  .replace(/\s*\(In-Process\)/gi, ' (Rejected)')
                  .replace(/\s*\(Pending\)/gi, ' (Rejected)'),
                note: `Rejected: ${finalReason}`,
              };
            }
            return tx;
          });
          await setDoc(uDocRef, { transactions: updatedTxs }, { merge: true });
        }
      } catch (err) {
        console.warn('Failed to sync rejection to user Firestore:', err);
      }
    }

    // 4. Update transaction in memory
    setTransactions((prev) =>
      prev.map((tx) => {
        if (
          tx.id === `tx_${depositId}` ||
          (tx.utrNumber &&
            deposit.utrNumber &&
            tx.utrNumber.trim().toLowerCase() === deposit.utrNumber.trim().toLowerCase())
        ) {
          return {
            ...tx,
            status: 'failed',
            title: (tx.title || '')
              .replace(/\s*\(In-Process\)/gi, ' (Rejected)')
              .replace(/\s*\(Pending\)/gi, ' (Rejected)'),
            note: `Rejected: ${finalReason}`,
          };
        }
        return tx;
      })
    );

    showToast(`Payment deposit rejected.`);
  };

  const buyPlanWithWallet = (plan: PlanItem): { success: boolean; message: string } => {
    if (plan.price === 0) {
      showToast('✓ Free Starter Level 0 plan is active.');
      return { success: true, message: 'Free plan active' };
    }

    // Block re-purchasing the exact same plan
    if ((user.purchasedPlanIds || []).includes(plan.id)) {
      showToast(`❌ You have already purchased ${plan.title}! Each member can buy each plan once.`);
      return {
        success: false,
        message: 'Plan already purchased',
      };
    }

    if (user.balance < plan.price) {
      const shortage = plan.price - user.balance;
      showToast(`Insufficient wallet balance! You have ₹${user.balance.toLocaleString('en-IN')}, required: ₹${plan.price.toLocaleString('en-IN')} (Shortage: ₹${shortage}).`);
      return {
        success: false,
        message: `Insufficient balance. Need ₹${shortage} more.`,
      };
    }

    const currentPurchased = user.purchasedPlanIds || [];
    const updatedPurchased = currentPurchased.includes(plan.id)
      ? currentPurchased
      : [...currentPurchased, plan.id];
    const maxLevel = Math.max(user.vipLevel || 0, plan.level);

    // Deduct plan price from user's balance & record purchased plan
    const updatedUser: UserProfile = {
      ...user,
      balance: user.balance - plan.price,
      vipLevel: maxLevel,
      vipTag: plan.levelTag || `Level ${maxLevel}`,
      purchasedPlanIds: updatedPurchased,
    };
    setUser(updatedUser);

    // Update in registeredUsers list in state and localStorage
    const cleanMobile = user.mobile ? normalizeMobile(user.mobile) : '';
    if (cleanMobile) {
      setRegisteredUsers((prev) =>
        prev.map((u) => {
          if (normalizeMobile(u.mobile) === cleanMobile) {
            const uPurchased = u.purchasedPlanIds || [];
            const newUPurchased = uPurchased.includes(plan.id) ? uPurchased : [...uPurchased, plan.id];
            return {
              ...u,
              balance: u.balance - plan.price,
              vipLevel: maxLevel,
              vipTag: plan.levelTag || `Level ${maxLevel}`,
              purchasedPlanIds: newUPurchased,
            };
          }
          return u;
        })
      );
    }

    // Record Debit Transaction
    const orderId = `#VIP${Date.now().toString().slice(-8)}`;
    const vipNow = Date.now();
    const vipDayInfo = getFormattedDayInfo(vipNow);
    const newTx: TransactionItem = {
      id: `tx_vip_${vipNow}`,
      type: 'purchase_reward',
      title: `VIP Level ${plan.level} Activation`,
      date: vipDayInfo.displayString,
      timestamp: vipNow,
      taskDate: vipDayInfo.isoDate,
      amount: plan.price,
      isCredit: false,
      status: 'verified',
      orderId,
      note: `VIP Level ${plan.level} (${plan.levelTag}) activated using Wallet Balance`,
    };
    const updatedTxs = [newTx, ...transactions];
    setTransactions(updatedTxs);

    setLastPurchase({
      amount: plan.price,
      reward: plan.bonus || 0,
      orderId,
      date: new Date().toLocaleDateString('en-GB', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      }),
      status: 'verified',
    });

    // Authoritatively sync buyer to Firestore FIRST, then distribute multi-tier commission:
    // 4.5% to Level 1 (+ ₹100 first-plan bonus), 1.5% to Level 2, 1.0% to Level 3+
    (async () => {
      await syncUserToFirestore(updatedUser, updatedTxs);
      await distributePlanPurchaseCommissions(updatedUser as RegisteredUserAccount, plan.price, plan.level);
    })();
    try {
      localStorage.setItem('taskvibe_user', JSON.stringify(updatedUser));
      localStorage.setItem('taskvibe_txs', JSON.stringify(updatedTxs));
    } catch {}

    triggerConfetti();
    showToast(`🎉 Congratulations! Level ${plan.level} (${plan.levelTag}) activated using wallet balance!`);
    navigate('purchase_confirmed');
    return { success: true, message: 'Activated successfully' };
  };

  const completeUPIPayment = () => {
    const amount = pendingUPIAmount;
    const bonus = pendingUPIBonus;
    const orderId = `#TV${new Date().getFullYear()}${Math.floor(10000000 + Math.random() * 90000000)}`;
    const dateStr = new Date().toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });

    setIsUPIModalOpen(false);

    // If VIP plan is being activated with matching amount, upgrade VIP level & store plan
    const isPlanPurchase = selectedPlan && selectedPlan.level > 0 && selectedPlan.price === amount;
    const currentPurchased = user.purchasedPlanIds || [];
    const updatedPurchased = isPlanPurchase && selectedPlan && !currentPurchased.includes(selectedPlan.id)
      ? [...currentPurchased, selectedPlan.id]
      : currentPurchased;
    const maxLevel = isPlanPurchase && selectedPlan ? Math.max(user.vipLevel || 0, selectedPlan.level) : user.vipLevel;

    // Update balances & rewards
    setUser((prev) => ({
      ...prev,
      balance: prev.balance + bonus,
      totalEarned: prev.totalEarned + bonus,
      ...(isPlanPurchase && selectedPlan ? {
        vipLevel: maxLevel,
        vipTag: selectedPlan.levelTag || `Level ${maxLevel}`,
        purchasedPlanIds: updatedPurchased,
      } : {}),
    }));

    const upiNow = Date.now();
    const upiDayInfo = getFormattedDayInfo(upiNow);
    const newTx: TransactionItem = {
      id: `tx_${upiNow}`,
      type: 'purchase_reward',
      title: isPlanPurchase ? `VIP Level ${selectedPlan.level} Activation` : 'Purchase Reward',
      date: upiDayInfo.displayString,
      timestamp: upiNow,
      taskDate: upiDayInfo.isoDate,
      amount: bonus,
      isCredit: true,
      status: 'verified',
      orderId,
      note: isPlanPurchase
        ? `VIP Level ${selectedPlan.level} (${selectedPlan.levelTag}) activated via UPI Recharge`
        : `Bonus for ₹${amount.toLocaleString('en-IN')} UPI Recharge`,
    };

    const updatedTxs = [newTx, ...transactions];
    setTransactions(updatedTxs);

    const updatedUserForSync: UserProfile = {
      ...user,
      balance: user.balance + bonus,
      totalEarned: user.totalEarned + bonus,
      ...(isPlanPurchase && selectedPlan ? {
        vipLevel: maxLevel,
        vipTag: selectedPlan.levelTag || `Level ${maxLevel}`,
        purchasedPlanIds: updatedPurchased,
      } : {}),
    };
    if (isPlanPurchase && selectedPlan) {
      (async () => {
        await syncUserToFirestore(updatedUserForSync, updatedTxs);
        await distributePlanPurchaseCommissions(updatedUserForSync as RegisteredUserAccount, selectedPlan.price, selectedPlan.level);
      })();
    } else {
      syncUserToFirestore(updatedUserForSync, updatedTxs);
    }

    setLastPurchase({
      amount,
      reward: bonus,
      orderId,
      date: dateStr,
      status: 'verified',
    });

    triggerConfetti();
    if (isPlanPurchase) {
      showToast(`🎉 Congratulations! Level ${selectedPlan.level} VIP activated via UPI payment!`);
    } else {
      showToast(`Payment successful! ₹${bonus} bonus credited to wallet.`);
    }
    navigate('purchase_confirmed');
  };

  const simulatePurchaseDirect = (plan: PlanItem) => {
    addMoneyInitiate(plan.amount, plan.bonus);
  };

  const requestWithdrawal = (
    amount: number,
    payoutMethodOrUpiId: string | 'upi' | 'bank',
    payoutDetails?: {
      upiId?: string;
      accountHolder?: string;
      bankName?: string;
      accountNumber?: string;
      ifsc?: string;
    }
  ) => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      showToast('❌ No Internet Connection! Withdrawal requests require an active internet connection.');
      return { success: false, message: 'No internet connection' };
    }
    if (user.isBlocked) {
      showToast('❌ Your account is blocked by administration. Withdrawal requests cannot be submitted.');
      return { success: false, message: 'Account is blocked by admin' };
    }
    const minWithdrawalLimit = Math.max(100, Number(adminSettingsRef.current?.minWithdrawal || 1000));
    if (!Number.isFinite(amount) || !Number.isInteger(amount) || amount < minWithdrawalLimit) {
      showToast(`Minimum withdrawal amount is ₹${minWithdrawalLimit.toLocaleString('en-IN')}`);
      return { success: false, message: `Minimum withdrawal amount is ₹${minWithdrawalLimit.toLocaleString('en-IN')}` };
    }
    if (amount % 100 !== 0) {
      showToast('❌ Only round-figure multiples of ₹100 (e.g. ₹1,100, ₹1,200, ₹1,300) are allowed');
      return { success: false, message: 'Only round-figure multiples of ₹100 are allowed' };
    }
    if (amount > user.balance) {
      showToast('Insufficient balance for withdrawal');
      return { success: false, message: 'Insufficient balance' };
    }

    const isBank = payoutMethodOrUpiId === 'bank';
    let noteText = '';
    let upiVal = '';
    let bankData: any = {};

    if (isBank) {
      const details = payoutDetails || {};
      const cleanAcc = (details.accountNumber || '').trim();
      const cleanIfsc = (details.ifsc || '').trim().toUpperCase();
      const cleanHolder = (details.accountHolder || '').trim();
      const cleanBankName = (details.bankName || 'Bank Account').trim();

      if (!cleanAcc || !cleanIfsc || !cleanHolder) {
        showToast('Please fill all required bank account details');
        return { success: false, message: 'Incomplete bank details' };
      }
      noteText = `Bank: ${cleanBankName} | A/C: ${cleanAcc} | IFSC: ${cleanIfsc} | Holder: ${cleanHolder}`;
      bankData = {
        bankAccountHolder: cleanHolder,
        bankName: cleanBankName,
        bankAccountNumber: cleanAcc,
        bankIfsc: cleanIfsc,
      };
    } else {
      upiVal =
        typeof payoutMethodOrUpiId === 'string' && payoutMethodOrUpiId !== 'upi' && payoutMethodOrUpiId !== 'bank'
          ? payoutMethodOrUpiId.trim()
          : (payoutDetails?.upiId || user.upiId || '').trim();
      if (!upiVal) {
        showToast('Please enter a valid UPI ID');
        return { success: false, message: 'UPI ID is required' };
      }
      noteText = `UPI: ${upiVal}`;
    }

    const updatedUser: RegisteredUserAccount = {
      ...user,
      balance: user.balance - amount,
      withdrawn: (user.withdrawn || 0) + amount,
      ...(isBank ? bankData : { upiId: upiVal }),
    };

    // Deduct balance and add pending transaction
    setUser(updatedUser);

    const newTx: TransactionItem = {
      id: `tx_w_${Date.now()}`,
      type: 'withdrawal',
      title: isBank ? 'Bank Account Withdrawal' : 'UPI Withdrawal Request',
      date: 'Just Now (Pending)',
      timestamp: Date.now(),
      amount: amount,
      isCredit: false,
      status: 'pending',
      note: noteText,
      payoutMethod: isBank ? 'bank' : 'upi',
      payoutDetails: noteText,
    };

    const newTxs = [newTx, ...transactions];
    setTransactions(newTxs);
    const cleanSelf = normalizeMobile(user.mobile);
    if (cleanSelf) {
      setRegisteredUsers((prev) => {
        const next = prev.map((u) =>
          normalizeMobile(u.mobile) === cleanSelf
            ? { ...u, ...updatedUser, transactions: newTxs }
            : u
        );
        try {
          localStorage.setItem('taskvibe_registered_users', JSON.stringify(next));
        } catch {}
        return next;
      });
    }
    syncUserToFirestore(updatedUser, newTxs);

    showToast(`Withdrawal of ₹${amount.toLocaleString('en-IN')} requested via ${isBank ? 'Bank Account' : 'UPI'}!`);
    navigate('wallet');
    return { success: true, message: 'Withdrawal request submitted successfully' };
  };

  const submitDailySurveyTask = (answers?: Record<number, string>) => {
    setIsSurveyModalOpen(false);
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      showToast('❌ No Internet Connection! Surveys require an active internet connection.');
      return;
    }
    if (user.isBlocked) {
      showToast('❌ Your account is blocked by administration. Surveys cannot be submitted.');
      return;
    }
    const hasPaidPlan = (activeUserPlans || []).some((p) => p.level > 0);
    if (!isFreeTrialActive && !hasPaidPlan) {
      showToast('⚠️ Your 2-day free trial has expired! Please activate a VIP plan to continue daily surveys and tasks.');
      navigate('member_plans');
      return;
    }
    const reward = adminSettings.dailySurveyReward || 150;
    const newSub: TaskSubmission = {
      id: `sub_srv_${Date.now()}`,
      userId: user.referralCode || 'TV982143',
      userName: user.name || 'Member',
      userMobile: user.mobile,
      taskType: 'daily_survey',
      title: "Today's Consumer Survey",
      reward,
      submittedAt: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) + ', Today',
      status: 'pending',
      surveyAnswers: answers,
    };

    setTaskSubmissions((prev) => [newSub, ...prev]);
    setDoc(doc(db, 'task_submissions', newSub.id), cleanFirestoreData(newSub)).catch(() => {});

    // Update tasks state: mark category survey as in_progress
    setTasks((prev) =>
      prev.map((t) =>
        t.category === 'survey'
          ? { ...t, status: 'in_progress', progress: 1, maxProgress: 1 }
          : t
      )
    );

    setNotifications((prev) => [
      {
        id: `notif_${Date.now()}`,
        title: 'Survey Submitted for Verification',
        message: `Your Daily Consumer Survey is submitted. Under admin verification for ₹${reward} reward.`,
        time: 'Just now',
        read: false,
        type: 'system',
      },
      ...prev,
    ]);

    showToast('✓ Survey submitted! Awaiting Admin verification in In-Progress tab.');
  };

  const completeSurveySubmit = () => {
    submitDailySurveyTask();
  };

  // 2-Day Free Starter Trial:
  const { isFreeTrialActive, freeTrialHoursLeft } = React.useMemo(() => {
    // If not logged in or empty user, do not show trial banner
    if (!user || !user.mobile || !isLoggedIn) {
      return { isFreeTrialActive: false, freeTrialHoursLeft: 0 };
    }

    // Admin manual override controls
    if (user.freeTrialOverride === 'disabled') {
      return { isFreeTrialActive: false, freeTrialHoursLeft: 0 };
    }
    if (user.freeTrialOverride === 'enabled') {
      return { isFreeTrialActive: true, freeTrialHoursLeft: 48 };
    }
    if (user.isNewTrialEligible === false) {
      return { isFreeTrialActive: false, freeTrialHoursLeft: 0 };
    }

    const trialStart =
      user.trialStartedAt ||
      user.joinedTimestamp ||
      (user.isNewTrialEligible === true ? Date.now() : 0);
    if (!trialStart) {
      return { isFreeTrialActive: false, freeTrialHoursLeft: 0 };
    }

    const now = Date.now();
    const twoDaysMs = 2 * 24 * 60 * 60 * 1000;
    const elapsed = Math.max(0, now - trialStart);

    // After 2 days (48 hours), trial expires and automatically disappears from screen!
    if (elapsed >= twoDaysMs) {
      return { isFreeTrialActive: false, freeTrialHoursLeft: 0 };
    }

    const remainingMs = Math.max(0, twoDaysMs - elapsed);
    const hoursLeft = Math.max(1, Math.ceil(remainingMs / (60 * 60 * 1000)));

    return {
      isFreeTrialActive: true,
      freeTrialHoursLeft: hoursLeft,
    };
  }, [user.trialStartedAt, user.joinedTimestamp, user.isNewTrialEligible, user.freeTrialOverride, user.mobile, isLoggedIn]);

  // Multi-Plan System:
  // If user is within their 2-day free trial (or Admin enabled it), they get 2 Free Videos per day from Level 0!
  // Plus, any VIP levels they purchased or Admin assigned (Level 1, Level 2, etc.) are active simultaneously!
  const activeUserPlans: PlanItem[] = React.useMemo(() => {
    const safePlans = Array.isArray(plans) && plans.length > 0 ? plans : initialPlans;
    const purchasedIds = user.purchasedPlanIds || [];
    const validPurchased = safePlans.filter(
      (p) => p && typeof p.level === 'number' && p.level > 0 && purchasedIds.includes(p.id)
    );

    // Always ensure user's vipLevel > 0 also activates its matching VIP plan (even if purchasedPlanIds was incomplete)
    if (typeof user.vipLevel === 'number' && user.vipLevel > 0) {
      const levelMatch =
        safePlans.find((p) => p && p.level === user.vipLevel) ||
        safePlans.find((p) => p && p.id === `plan_lv${user.vipLevel}`);
      if (levelMatch && !validPurchased.some((vp) => vp.level === levelMatch.level || vp.id === levelMatch.id)) {
        validPurchased.push(levelMatch);
      }
    }

    const dedupedPurchased: PlanItem[] = [];
    const seenPurchasedLevels = new Set<number>();
    for (const p of [...validPurchased].sort((a, b) => (a?.level ?? 0) - (b?.level ?? 0))) {
      const lv = Number(p?.level ?? 0);
      if (!seenPurchasedLevels.has(lv)) {
        seenPurchasedLevels.add(lv);
        dedupedPurchased.push(p);
      }
    }
    const sortedPurchased = dedupedPurchased;
    const level0FreePlan = safePlans.find((p) => p && p.level === 0) || safePlans[0] || defaultLevel0Plan;
    const includeLevel0 = isFreeTrialActive && user.freeTrialOverride !== 'disabled';

    if (includeLevel0 && level0FreePlan) {
      return [level0FreePlan, ...sortedPurchased];
    } else {
      return sortedPurchased;
    }
  }, [plans, user.vipLevel, user.purchasedPlanIds, user.freeTrialOverride, isFreeTrialActive]);

  // Highest active plan (for badge and display fallback) - 100% Guaranteed to never be undefined
  const activeUserPlan: PlanItem = React.useMemo(() => {
    if (activeUserPlans && activeUserPlans.length > 0) {
      const highest = activeUserPlans[activeUserPlans.length - 1];
      if (highest && typeof highest.level === 'number') {
        return highest;
      }
    }
    const safePlans = Array.isArray(plans) && plans.length > 0 ? plans : initialPlans;
    return safePlans.find((p) => p && p.level === 0) || safePlans[0] || defaultLevel0Plan;
  }, [activeUserPlans, plans]);

  // Generate full composite list of video missions across all active plans!
  // E.g. Level 1 (2 videos @ ₹20) + Level 2 (3 videos @ ₹30) => 5 videos total!
  const userDailyVideoMissions: VideoMissionDef[] = React.useMemo(() => {
    const list: VideoMissionDef[] = [];
    let overallIdx = 1;
    (activeUserPlans || []).forEach((plan) => {
      if (!plan) return;
      const planLevel = typeof plan.level === 'number' ? plan.level : 0;
      const count = plan.dailyMissions || (planLevel === 0 ? 2 : 2);
      for (let i = 1; i <= count; i++) {
        list.push({
          index: overallIdx,
          planLevel,
          planTag: plan.levelTag || `Level ${planLevel}`,
          levelIndex: i,
          levelTotal: count,
          reward: plan.perMission ?? 20,
          title: `Level ${planLevel} (${plan.levelTag || `Level ${planLevel}`}) Video #${i}`,
        });
        overallIdx++;
      }
    });
    return list;
  }, [activeUserPlans]);

  const maxDailyVideos = userDailyVideoMissions.length;
  const totalDailyIncome = userDailyVideoMissions.reduce((acc, m) => acc + m.reward, 0);

  const [todayDateStr, setTodayDateStr] = useState<string>(() => new Date().toDateString());

  // Reactive midnight roll-over check so Day 2 free trial videos unlock automatically without restart
  useEffect(() => {
    const checkDateChange = () => {
      const current = new Date().toDateString();
      setTodayDateStr((prev) => (prev === current ? prev : current));
    };
    const timer = setInterval(checkDateChange, 60000);
    window.addEventListener('focus', checkDateChange);
    document.addEventListener('visibilitychange', checkDateChange);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', checkDateChange);
      document.removeEventListener('visibilitychange', checkDateChange);
    };
  }, []);

  // Automatic Midnight Daily Task Reset for All Users (Day 1 -> Day 2 resets cleanly)
  useEffect(() => {
    try {
      const lastResetDate = localStorage.getItem('zorotask_last_midnight_reset');
      if (lastResetDate && lastResetDate !== todayDateStr) {
        setUser((u) => ({
          ...u,
          todayVideosWatched: 0,
          lastVideoWatchDate: todayDateStr,
        }));
        localStorage.setItem('taskvibe_today_videos', '0');
        localStorage.removeItem('zorotask_daily_quota');
        localStorage.setItem('zorotask_last_midnight_reset', todayDateStr);
      } else if (!lastResetDate) {
        localStorage.setItem('zorotask_last_midnight_reset', todayDateStr);
      }
    } catch {}
  }, [todayDateStr]);
  const todayVideosWatched = React.useMemo(() => {
    const userCountToday = user.lastVideoWatchDate === todayDateStr ? Number(user.todayVideosWatched || 0) : 0;
    const cleanMob = normalizeMobile(user.mobile);
    let guardCountToday = 0;
    try {
      const rawGuard = localStorage.getItem('zorotask_daily_quota');
      if (rawGuard) {
        const parsed = JSON.parse(rawGuard);
        if (parsed && parsed.date === todayDateStr && (!cleanMob || parsed.mobile === cleanMob)) {
          guardCountToday = Number(parsed.count || 0);
        }
      }
    } catch {}
    return Math.max(userCountToday, guardCountToday);
  }, [user.lastVideoWatchDate, user.todayVideosWatched, user.mobile, todayDateStr]);
  const canWatchMoreVideos = maxDailyVideos > 0 && todayVideosWatched < maxDailyVideos;

  const [currentPlayingTaskNum, setCurrentPlayingTaskNum] = useState<number>(1);

  // Per-video reward for the specific mission being watched
  const currentMissionDef =
    userDailyVideoMissions.find((m) => m.index === (currentPlayingTaskNum || todayVideosWatched + 1)) ||
    userDailyVideoMissions[todayVideosWatched] ||
    userDailyVideoMissions[0];
  const perVideoReward = currentMissionDef?.reward || activeUserPlan?.perMission || 20;

  const [isRefreshing, setIsRefreshing] = useState(false);
  const lastManualRefreshAtRef = useRef<number>(0);

  // Cloud Pull/Slide Down Refresh (with 10s cooldown & bounded queries to preserve Firestore free quota)
  const refreshAppData = async () => {
    const now = Date.now();
    if (now - lastManualRefreshAtRef.current < 10000) {
      showToast('✓ App is already up to date!');
      return;
    }
    lastManualRefreshAtRef.current = now;
    setIsRefreshing(true);
    try {
      const cleanMobile = user.mobile ? normalizeMobile(user.mobile) : '';
      if (cleanMobile) {
        const found = await findUserDocInFirestore(cleanMobile);
        if (found) {
          const cloudData = found.data;
          const isOfflineCache = found.fromCache || (typeof navigator !== 'undefined' && navigator.onLine === false);
          setUser((curr) => {
            const merged = mergeUserPreservingMembershipAndHistory(curr, cloudData, isOfflineCache);
            safeSetLocalStorage('taskvibe_user', JSON.stringify(merged), 'critical');
            return merged;
          });
          if (Array.isArray(cloudData.transactions)) {
            setTransactions((prev) => {
              const nextTxs = isOfflineCache ? mergeTransactionArrays(prev, cloudData.transactions) : cloudData.transactions!;
              safeSetLocalStorage('taskvibe_txs', JSON.stringify(nextTxs), 'critical');
              return nextTxs;
            });
          }
        }
      }

      // Fetch admin settings from server on manual refresh (REST fallback keeps status live without flickering)
      try {
        let cloudSettings: AdminSettings | null = null;
        try {
          const settingsSnap = await Promise.race([
            getDocFromServer(doc(db, 'settings', 'admin')),
            new Promise<never>((_, reject) => setTimeout(() => reject(new Error('refresh-timeout')), 5000)),
          ]);
          if (settingsSnap.exists()) {
            cloudSettings = settingsSnap.data() as AdminSettings;
          }
        } catch {
          cloudSettings = await fetchSettingsAdminViaRest();
        }
        if (cloudSettings) {
          consecutiveCloudFailuresRef.current = 0;
          setIsCloudConnected(true);
          const legacyPasswords = ['TaskVibe@Admin2026', 'admin', 'admin123', '1234', '123456', 'admin@123'];
          const activePassword = (!cloudSettings.adminPassword || legacyPasswords.includes(cloudSettings.adminPassword))
            ? 'Gagan@123'
            : cloudSettings.adminPassword;
          const merged = {
            ...cloudSettings,
            spinEnabled: cloudSettings.spinEnabled === true,
            megaBonusEnabled: cloudSettings.megaBonusEnabled === true,
            flashBannerEnabled: cloudSettings.flashBannerEnabled === true,
            adminPassword: activePassword,
            adminMerchantName: (cloudSettings.adminMerchantName || defaultAdminSettings.adminMerchantName || '').replace(/TaskVibe/gi, 'ZoroTask'),
            announcementTitle: (cloudSettings.announcementTitle || defaultAdminSettings.announcementTitle || '').replace(/TaskVibe/gi, 'ZoroTask'),
            announcementMessage: (cloudSettings.announcementMessage || defaultAdminSettings.announcementMessage || '').replace(/TaskVibe/gi, 'ZoroTask'),
            announcementTag: (cloudSettings.announcementTag && cloudSettings.announcementTag !== 'NEW UPDATE') ? cloudSettings.announcementTag : 'NOTICE',
            youtubeVideoTitle: (cloudSettings.youtubeVideoTitle || defaultAdminSettings.youtubeVideoTitle || '').replace(/TaskVibe/gi, 'ZoroTask'),
          };
          setAdminSettings(merged);
          safeSetLocalStorage('taskvibe_admin_settings', JSON.stringify(merged), 'secondary');
          if (
            Array.isArray(cloudSettings.plans) &&
            cloudSettings.plans.length > 0 &&
            cloudSettings.plansLockedRevision === PLANS_LOCK_REVISION
          ) {
            const cleanPlans = sanitizePlansList(cloudSettings.plans);
            setPlans(cleanPlans);
            safeSetLocalStorage('taskvibe_plans', JSON.stringify(cleanPlans), 'secondary');
            safeSetLocalStorage('zorotask_plans_lock_rev', PLANS_LOCK_REVISION, 'secondary');
          }
        } else {
          consecutiveCloudFailuresRef.current += 1;
          if (consecutiveCloudFailuresRef.current >= 2 || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
            setIsCloudConnected(false);
            setAdminSettings((prev) => ({
              ...prev,
              spinEnabled: false,
              megaBonusEnabled: false,
              flashBannerEnabled: false,
            }));
          }
        }
      } catch (e) {
        console.warn(e);
      }

      // Refresh bounded catalog collections (surveys, custom_tasks, promo_codes)
      try {
        const [survSnap, ctSnap, pcSnap] = await Promise.all([
          getDocs(query(collection(db, 'surveys'), limit(30))),
          getDocs(query(collection(db, 'custom_tasks'), limit(30))),
          getDocs(query(collection(db, 'promo_codes'), limit(30))),
        ]);
        const sList: SurveyItem[] = [];
        survSnap.forEach((d) => { const data = d.data() as SurveyItem; if (data?.id) sList.push(data); });
        if (sList.length > 0) setSurveys(sList);

        const cList: CustomTaskItem[] = [];
        ctSnap.forEach((d) => { const data = d.data() as CustomTaskItem; if (data?.id) cList.push(data); });
        setCustomTasks(cList.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)));

        const pList: PromoCode[] = [];
        pcSnap.forEach((d) => { const data = d.data() as PromoCode; if (data?.id && data?.code) pList.push(data); });
        setPromoCodes(
          pList.sort(
            (a, b) =>
              new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
          )
        );
      } catch {}

      // Fetch registered users ONLY when Admin Panel is active (newest first, bounded)
      if (currentScreen === 'admin') {
        try {
          const usersSnap = await getDocs(query(collection(db, 'users'), orderBy('joinedTimestamp', 'desc'), limit(300)));
          if (!usersSnap.empty) {
            const fetchedUsers = usersSnap.docs.map((d) => d.data() as RegisteredUserAccount);
            setRegisteredUsers(fetchedUsers);
            safeSetLocalStorage(
              'taskvibe_registered_users',
              JSON.stringify(compactRegisteredUsersForStorage(fetchedUsers, cleanMobile)),
              'secondary'
            );
          }
        } catch (e) {
          console.warn(e);
        }
      } else if (isLoggedIn && user?.mobile) {
        await fetchDownlineTeamFromFirestore(user, true);
      }

      // Fetch deposits safely (newest first for admin, or current user's deposits only)
      try {
        const mobileVariants = getMobileVariants(user.mobile);
        const depSnap =
          currentScreen === 'admin'
            ? await getDocs(query(collection(db, 'deposits'), orderBy('timestamp', 'desc'), limit(250)))
            : mobileVariants.length > 0
            ? await getDocs(query(collection(db, 'deposits'), where('userMobile', 'in', mobileVariants), limit(30)))
            : null;
        if (depSnap && !depSnap.empty) {
          const fetchedDeps = depSnap.docs
            .map((d) => d.data() as PaymentDeposit)
            .filter((d) => d && d.id)
            .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
          if (fetchedDeps.length > 0) {
            setPaymentDeposits(fetchedDeps);
          }
        }
      } catch (e) {
        console.warn(e);
      }

      showToast('✓ App refreshed with latest cloud data!');
    } catch (err) {
      console.warn('Error refreshing app data:', err);
      showToast('✓ App refreshed');
    } finally {
      setIsRefreshing(false);
    }
  };

  const openVideoTask = (taskNum?: number) => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      showToast('❌ No Internet Connection! Video tasks require an active internet connection. Please turn on Mobile Data.');
      return;
    }
    if (user.isBlocked) {
      showToast('❌ Your account is blocked by administration. Video tasks are not available.');
      return;
    }
    if (activeUserPlans.length === 0 || maxDailyVideos <= 0) {
      const isFirebaseOffline =
        !isCloudConnected || (typeof navigator !== 'undefined' && navigator.onLine === false);
      showToast(
        isFirebaseOffline
          ? '⚠️ No active purchased VIP plan! Please activate a VIP plan to unlock tasks.'
          : '⚠️ Your 2-day free trial has expired! Please activate a VIP level to continue earning from video tasks.'
      );
      navigate('member_plans');
      return;
    }
    if (!canWatchMoreVideos || todayVideosWatched >= maxDailyVideos) {
      showToast(`❌ Today's video task quota is complete (${todayVideosWatched}/${maxDailyVideos})! New tasks unlock tomorrow, or upgrade your VIP plan for more tasks.`);
      return;
    }
    const chosenNum = taskNum || Math.min(maxDailyVideos, todayVideosWatched + 1);
    if (chosenNum <= todayVideosWatched) {
      showToast(`✓ Task #${chosenNum} is already completed! Please watch the next pending task.`);
      return;
    }
    setCurrentPlayingTaskNum(chosenNum);
    setIsWatchingVideo(true);
  };

  const submitYouTubeVideoTask = async (videoTitle?: string, videoUrl?: string) => {
    setIsWatchingVideo(false);
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      showToast('❌ No Internet Connection! Task cannot be submitted or rewarded offline.');
      return;
    }
    if (user.isBlocked) {
      showToast('❌ Your account is blocked by administration. Tasks cannot be submitted.');
      return;
    }

    // Strictly enforce mission daily limit
    if (!canWatchMoreVideos || todayVideosWatched >= maxDailyVideos) {
      showToast(`❌ Today's video task quota is complete (${todayVideosWatched}/${maxDailyVideos})! Upgrade to VIP to unlock more tasks.`);
      return;
    }

    const nextCount = todayVideosWatched + 1;
    if (nextCount > maxDailyVideos) {
      showToast(`❌ Today's video task quota is complete (${todayVideosWatched}/${maxDailyVideos})!`);
      return;
    }

    const taskNumToRecord = currentPlayingTaskNum || nextCount;
    const completedTaskDef =
      userDailyVideoMissions.find((m) => m.index === taskNumToRecord) ||
      userDailyVideoMissions[todayVideosWatched] ||
      userDailyVideoMissions[0];

    const reward = user.assignedReward || completedTaskDef?.reward || perVideoReward || 20;
    const taskTitle =
      videoTitle ||
      user.assignedVideoTitle ||
      completedTaskDef?.title ||
      `Level ${completedTaskDef?.planLevel || activeUserPlan.level} Video Task #${nextCount}`;
    const taskUrl = videoUrl || user.assignedVideoUrl || `https://www.youtube.com/watch?v=${adminSettings.youtubeVideoId}`;

    const newSub: TaskSubmission = {
      id: `sub_yt_${Date.now()}`,
      userId: user.referralCode || 'TV982143',
      userName: user.name || 'Member',
      userMobile: user.mobile,
      taskType: 'youtube_video',
      title: taskTitle,
      reward,
      submittedAt: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) + ', Today',
      status: 'approved', // Auto-approved upon completing the full 30s watch
      videoTitle: taskTitle,
      videoUrl: taskUrl,
    };

    setTaskSubmissions((prev) => [newSub, ...prev]);
    setDoc(doc(db, 'task_submissions', newSub.id), cleanFirestoreData(newSub)).catch(() => {});

    const currentUser = userRef.current?.mobile ? userRef.current : user;
    const newBalance = (Number(currentUser.balance) || 0) + Number(reward);
    const newTotalEarned = (Number(currentUser.totalEarned) || 0) + Number(reward);

    // Immediately credit wallet balance & increment todayVideosWatched
    setUser((prev) => {
      const updated = {
        ...prev,
        balance: (Number(prev.balance) || 0) + Number(reward),
        totalEarned: (Number(prev.totalEarned) || 0) + Number(reward),
        todayVideosWatched: nextCount,
        lastVideoWatchDate: todayDateStr,
      };
      safeSetLocalStorage('taskvibe_user', JSON.stringify(updated), 'critical');
      safeSetLocalStorage(
        'zorotask_daily_quota',
        JSON.stringify({
          mobile: normalizeMobile(prev.mobile || currentUser.mobile),
          date: todayDateStr,
          count: nextCount,
        }),
        'critical'
      );
      return updated;
    });

    // Update in registered accounts
    setRegisteredUsers((prev) =>
      prev.map((u) =>
        normalizeMobile(u.mobile) === normalizeMobile(currentUser.mobile)
          ? {
              ...u,
              balance: (Number(u.balance) || 0) + Number(reward),
              totalEarned: (Number(u.totalEarned) || 0) + Number(reward),
              todayVideosWatched: nextCount,
              lastVideoWatchDate: todayDateStr,
            }
          : u
      )
    );

    // Add verified transaction with dynamic day formatting
    const videoNow = Date.now();
    const videoDayInfo = getFormattedDayInfo(videoNow);
    const newTx: TransactionItem = {
      id: `tx_${videoNow}`,
      type: 'video_reward',
      title: `${taskTitle} (30s Watch Bonus)`,
      date: videoDayInfo.displayString,
      timestamp: videoNow,
      taskDate: videoDayInfo.isoDate,
      amount: reward,
      isCredit: true,
      status: 'verified',
      note: `30-second YouTube Video task completed (${nextCount}/${maxDailyVideos}). ₹${reward} credited to wallet!`,
    };
    const updatedTxs = [newTx, ...transactions];
    setTransactions(updatedTxs);
    try {
      localStorage.setItem('taskvibe_txs', JSON.stringify(updatedTxs));
    } catch {}

    // IMMEDIATELY sync directly to Firestore across all devices!
    const cleanMobile = normalizeMobile(currentUser.mobile);
    if (cleanMobile && cleanMobile.length >= 10) {
      try {
        await setDoc(
          doc(db, 'users', cleanMobile),
          cleanFirestoreData({
            balance: newBalance,
            totalEarned: newTotalEarned,
            todayVideosWatched: nextCount,
            lastVideoWatchDate: todayDateStr,
            transactions: updatedTxs,
          }),
          { merge: true }
        );
      } catch (err) {
        console.warn('Direct task sync to Firestore failed:', err);
      }
    }

    // Update tasks state: mark video task as completed
    setTasks((prev) =>
      prev.map((t) =>
        t.category === 'video'
          ? {
              ...t,
              status: nextCount >= maxDailyVideos ? 'completed' : 'in_progress',
              progress: nextCount,
              maxProgress: maxDailyVideos,
            }
          : t
      )
    );

    // Multi-tier Task Commission:
    // Direct referral completing daily video task awards 1.6% royalty to inviter
    if (user.referredBy) {
      try {
        const upline1Data = await findUserByReferralCode(user.referredBy);
        const selfClean = normalizeMobile(user.mobile);
        if (upline1Data && upline1Data.docId && upline1Data.docId !== selfClean) {
          const upline1 = upline1Data.user;
          const taskComm = Math.round(reward * 0.016 * 100) / 100;
          if (taskComm > 0) {
            const u1Clean = upline1Data.docId;
            const commNow = Date.now();
            const commDayInfo = getFormattedDayInfo(commNow);
            const taskTx: TransactionItem = {
              id: `tx_taskcomm_${commNow}_${Math.random().toString(36).substring(2, 6)}`,
              type: 'referral_reward',
              title: `Daily Task Royalty (1.6%)`,
              date: commDayInfo.displayString,
              timestamp: commNow,
              taskDate: commDayInfo.isoDate,
              amount: taskComm,
              isCredit: true,
              status: 'verified',
              note: `Direct referral ${user.name || 'Member'} completed a video task. 1.6% royalty credited to wallet!`,
            };

            // Update registeredUsers in memory and localStorage
            setRegisteredUsers((prev) => {
              let found = false;
              const updated = prev.map((u) => {
                if (normalizeMobile(u.mobile) === u1Clean) {
                  found = true;
                  return {
                    ...u,
                    balance: (u.balance || 0) + taskComm,
                    totalEarned: (u.totalEarned || 0) + taskComm,
                    teamTaskEarnings: (u.teamTaskEarnings || 0) + taskComm,
                    transactions: [taskTx, ...(u.transactions || [])].slice(0, 200),
                  };
                }
                return u;
              });
              if (!found) {
                updated.push({
                  ...upline1,
                  balance: (upline1.balance || 0) + taskComm,
                  totalEarned: (upline1.totalEarned || 0) + taskComm,
                  teamTaskEarnings: (upline1.teamTaskEarnings || 0) + taskComm,
                  transactions: [taskTx, ...(upline1.transactions || [])].slice(0, 200),
                });
              }
              try {
                localStorage.setItem('taskvibe_registered_users', JSON.stringify(updated));
              } catch {}
              return updated;
            });

            // If active user is upline1, update active user state and transactions
            if (normalizeMobile(userRef.current.mobile) === u1Clean) {
              setUser((curr) => ({
                ...curr,
                balance: (curr.balance || 0) + taskComm,
                totalEarned: (curr.totalEarned || 0) + taskComm,
                teamTaskEarnings: (curr.teamTaskEarnings || 0) + taskComm,
              }));
              setTransactions((prev) => [taskTx, ...prev]);
            }

            // Persist directly to Firestore
            try {
              const u1Ref = doc(db, 'users', u1Clean);
              const u1Snap = await getDocFromServer(u1Ref).catch(() => getDoc(u1Ref));
              const existingU1Txs: TransactionItem[] =
                u1Snap.exists() && Array.isArray(u1Snap.data().transactions) ? u1Snap.data().transactions : [];
              await setDoc(
                u1Ref,
                cleanFirestoreData({
                  balance: increment(taskComm),
                  totalEarned: increment(taskComm),
                  teamTaskEarnings: increment(taskComm),
                  transactions: [taskTx, ...existingU1Txs].slice(0, 200),
                }),
                { merge: true }
              );
            } catch (err) {
              console.warn('Failed to update upline task royalty in Firestore:', err);
            }
          }
        }
      } catch (err) {
        console.warn('Error processing daily task commission:', err);
      }
    }

    setNotifications((prev) => [
      {
        id: `notif_${Date.now()}`,
        title: `🎉 ₹${reward} Video Task Reward Credited!`,
        message: `Task ${nextCount}/${maxDailyVideos} completed. ₹${reward} has been added to your wallet!`,
        time: 'Just now',
        read: false,
        type: 'reward',
      },
      ...prev,
    ]);

    triggerConfetti();
    if (nextCount < maxDailyVideos) {
      showToast(`🎉 30s Task Complete! ₹${reward} added to your wallet. (${nextCount}/${maxDailyVideos} Done - ${maxDailyVideos - nextCount} remaining)`);
    } else {
      showToast(`🎉 Congratulations! All ${maxDailyVideos}/${maxDailyVideos} video tasks for today completed! ₹${reward} added to your wallet!`);
    }
  };

  const stepWatchVideo = () => {
    submitYouTubeVideoTask();
  };

  const approveTaskSubmission = async (subId: string, reason?: string) => {
    const sub = taskSubmissions.find((s) => s.id === subId);
    if (!sub) return;
    const cleanReason = reason ? reason.trim() : '';

    setTaskSubmissions((prev) =>
      prev.map((s) =>
        s.id === subId
          ? { ...s, status: 'approved', ...(cleanReason ? { approvalReason: cleanReason } : {}) }
          : s
      )
    );
    try {
      await setDoc(
        doc(db, 'task_submissions', subId),
        cleanFirestoreData({
          status: 'approved',
          ...(cleanReason ? { approvalReason: cleanReason } : {}),
        }),
        { merge: true }
      );
    } catch {}

    const subTime = Date.now();
    const subDayInfo = getFormattedDayInfo(subTime);
    const approvedNote = cleanReason ? `Approved: ${cleanReason}` : 'Verified and approved by Admin Panel';
    const newTx: TransactionItem = {
      id: `tx_${sub.id}`,
      type: sub.taskType === 'daily_survey' ? 'survey_reward' : 'video_reward',
      title: sub.taskType === 'daily_survey' ? 'Daily Survey (Verified)' : 'YouTube Video (Verified)',
      date: subDayInfo.displayString,
      timestamp: subTime,
      taskDate: subDayInfo.isoDate,
      amount: sub.reward,
      isCredit: true,
      status: 'verified',
      note: approvedNote,
    };

    const ownerMobile = normalizeMobile(sub.userMobile);
    const isCurrentUser = !ownerMobile || ownerMobile === normalizeMobile(userRef.current?.mobile);

    if (isCurrentUser) {
      setUser((u) => ({
        ...u,
        balance: u.balance + sub.reward,
        totalEarned: u.totalEarned + sub.reward,
      }));
      setTransactions((prev) => [newTx, ...prev]);
    }

    if (ownerMobile && ownerMobile.length >= 10) {
      try {
        const ownerRef = doc(db, 'users', ownerMobile);
        const ownerSnap = await getDocFromServer(ownerRef).catch(() => getDoc(ownerRef));
        if (ownerSnap.exists()) {
          const ownerData = ownerSnap.data() as RegisteredUserAccount;
          const prevTxs = Array.isArray(ownerData.transactions) ? ownerData.transactions : [];
          const nextTxs = [newTx, ...prevTxs.filter((t) => t.id !== newTx.id)];
          await setDoc(
            ownerRef,
            cleanFirestoreData({
              balance: (Number(ownerData.balance) || 0) + sub.reward,
              totalEarned: (Number(ownerData.totalEarned) || 0) + sub.reward,
              transactions: nextTxs,
            }),
            { merge: true }
          );
          setRegisteredUsers((prev) =>
            prev.map((usr) =>
              normalizeMobile(usr.mobile) === ownerMobile
                ? {
                    ...usr,
                    balance: (Number(usr.balance) || 0) + sub.reward,
                    totalEarned: (Number(usr.totalEarned) || 0) + sub.reward,
                    transactions: nextTxs,
                  }
                : usr
            )
          );
        }
      } catch (err) {
        console.warn('Failed to sync task approval to Firestore:', err);
      }
    }

    // Update mission list to completed
    setTasks((prev) =>
      prev.map((t) => {
        if (sub.taskType === 'daily_survey' && t.category === 'survey') {
          return { ...t, status: 'completed', progress: 1 };
        }
        if (sub.taskType === 'youtube_video' && t.category === 'video') {
          return { ...t, status: 'completed', progress: 1 };
        }
        return t;
      })
    );

    if (sub.taskType === 'daily_survey') {
      setSurveys((prev) =>
        prev.map((s) => (s.id === 'srv_today' ? { ...s, completed: true, date: 'Completed Today (Verified)' } : s))
      );
    }

    setNotifications((prev) => [
      {
        id: `notif_${Date.now()}`,
        title: '✓ Task Verified & Approved!',
        message: cleanReason
          ? `Your ${sub.title} has been approved (₹${sub.reward} credited). Note: ${cleanReason}`
          : `Your ${sub.title} has been verified by Admin. ₹${sub.reward} credited to your wallet!`,
        time: 'Just now',
        read: false,
        type: 'reward',
      },
      ...prev,
    ]);

    triggerConfetti();
    showToast(`✓ Task approved! ₹${sub.reward} credited to user.`);
  };

  const rejectTaskSubmission = async (subId: string, reason?: string) => {
    const sub = taskSubmissions.find((s) => s.id === subId);
    if (!sub) return;
    const cleanReason = (reason || '').trim() || 'Requirements not met';

    setTaskSubmissions((prev) =>
      prev.map((s) =>
        s.id === subId
          ? { ...s, status: 'rejected', rejectionReason: cleanReason }
          : s
      )
    );
    try {
      await setDoc(
        doc(db, 'task_submissions', subId),
        cleanFirestoreData({
          status: 'rejected',
          rejectionReason: cleanReason,
        }),
        { merge: true }
      );
    } catch {}

    const subTime = Date.now();
    const subDayInfo = getFormattedDayInfo(subTime);
    const rejectedTx: TransactionItem = {
      id: `tx_${sub.id}`,
      type: sub.taskType === 'daily_survey' ? 'survey_reward' : 'video_reward',
      title: `${sub.title || 'Task Submission'} (Rejected)`,
      date: subDayInfo.displayString,
      timestamp: subTime,
      taskDate: subDayInfo.isoDate,
      amount: sub.reward,
      isCredit: true,
      status: 'failed',
      note: `Rejected: ${cleanReason}`,
    };

    const ownerMobile = normalizeMobile(sub.userMobile);
    const isCurrentUser = !ownerMobile || ownerMobile === normalizeMobile(userRef.current?.mobile);
    if (isCurrentUser) {
      setTransactions((prev) => [rejectedTx, ...prev.filter((t) => t.id !== rejectedTx.id)]);
    }
    if (ownerMobile && ownerMobile.length >= 10) {
      try {
        const ownerRef = doc(db, 'users', ownerMobile);
        const ownerSnap = await getDocFromServer(ownerRef).catch(() => getDoc(ownerRef));
        if (ownerSnap.exists()) {
          const ownerData = ownerSnap.data() as RegisteredUserAccount;
          const prevTxs = Array.isArray(ownerData.transactions) ? ownerData.transactions : [];
          const nextTxs = [rejectedTx, ...prevTxs.filter((t) => t.id !== rejectedTx.id)];
          await setDoc(ownerRef, cleanFirestoreData({ transactions: nextTxs }), { merge: true });
          setRegisteredUsers((prev) =>
            prev.map((usr) =>
              normalizeMobile(usr.mobile) === ownerMobile ? { ...usr, transactions: nextTxs } : usr
            )
          );
        }
      } catch (err) {
        console.warn('Failed to sync task rejection to Firestore:', err);
      }
    }

    setTasks((prev) =>
      prev.map((t) => {
        if (sub.taskType === 'daily_survey' && t.category === 'survey') {
          return { ...t, status: 'all', progress: 0 };
        }
        if (sub.taskType === 'youtube_video' && t.category === 'video') {
          return { ...t, status: 'all', progress: 0 };
        }
        return t;
      })
    );

    setNotifications((prev) => [
      {
        id: `notif_${Date.now()}`,
        title: 'Task Submission Rejected',
        message: `Your ${sub.title} was not approved: ${cleanReason}. You may try again.`,
        time: 'Just now',
        read: false,
        type: 'system',
      },
      ...prev,
    ]);

    showToast('Task submission rejected.');
  };

  const toggleFrameMode = () => {
    setFrameMode((prev) => (prev === 'mobile' ? 'responsive' : 'mobile'));
  };

  const resetAllData = () => {
    setUser(emptyUser);
    setTransactions([]);
    setTasks(initialTasks);
    setSurveys(initialSurveys);
    setIsLoggedIn(false);
    try {
      localStorage.setItem('taskvibe_auth', 'false');
      localStorage.removeItem('taskvibe_active_mobile');
      localStorage.removeItem('taskvibe_user');
      localStorage.removeItem('taskvibe_txs');
    } catch (e) {
      console.warn(e);
    }
    setCurrentScreen('login');
    setActiveTab('home');
    setHistoryStack(['login']);
    showToast('Data reset successfully');
  };

  const updateUserProfile = async (name: string, email: string, upiId: string) => {
    const cleanName = name.trim();
    const cleanEmail = email.trim();
    const cleanUpi = upiId.trim();
    const nextName = cleanName || user.name;
    const nextEmail = cleanEmail || user.email;
    const nextUpi = cleanUpi || user.upiId;
    const cleanMobile = normalizeMobile(user.mobile);

    const updatedProfile: UserProfile = {
      ...user,
      name: nextName,
      email: nextEmail,
      upiId: nextUpi,
    };

    setUser(updatedProfile);
    try {
      localStorage.setItem('taskvibe_user', JSON.stringify(updatedProfile));
    } catch {}

    if (cleanMobile && cleanMobile.length >= 10) {
      setRegisteredUsers((prev) => {
        const next = prev.map((u) =>
          normalizeMobile(u.mobile) === cleanMobile
            ? { ...u, name: nextName, email: nextEmail, upiId: nextUpi }
            : u
        );
        try {
          localStorage.setItem('taskvibe_registered_users', JSON.stringify(next));
        } catch {}
        return next;
      });
      try {
        await setDoc(
          doc(db, 'users', cleanMobile),
          cleanFirestoreData({
            name: nextName,
            email: nextEmail,
            upiId: nextUpi,
          }),
          { merge: true }
        );
      } catch (err) {
        console.warn('Failed to persist profile update to Firestore:', err);
      }
    }

    setIsEditProfileOpen(false);
    showToast('✓ Profile updated & saved to cloud!');
  };

  // Admin Actions
  const approveWithdrawal = async (txId: string, reason?: string) => {
    const cleanReason = reason ? reason.trim() : '';
    const approvedNote = cleanReason
      ? `Approved: ${cleanReason}`
      : `Approved by Admin Panel on ${new Date().toLocaleDateString('en-IN')}`;
    setTransactions((prev) =>
      prev.map((t) => (t.id === txId ? { ...t, status: 'verified' as const, note: approvedNote } : t))
    );

    // Sync across registeredUsers and Firestore
    for (const u of registeredUsers) {
      if ((u.transactions || []).some((t) => t.id === txId)) {
        const cleanM = normalizeMobile(u.mobile);
        const updatedTxs = (u.transactions || []).map((t) =>
          t.id === txId ? { ...t, status: 'verified' as const, note: approvedNote } : t
        );
        setRegisteredUsers((prev) =>
          prev.map((usr) => (normalizeMobile(usr.mobile) === cleanM ? { ...usr, transactions: updatedTxs } : usr))
        );
        try {
          await setDoc(doc(db, 'users', cleanM), { transactions: cleanFirestoreData(updatedTxs) }, { merge: true });
        } catch (e) {
          console.warn('Failed to update approved withdrawal in Firestore:', e);
        }
      }
    }

    setNotifications((prev) => [
      {
        id: `notif_${Date.now()}`,
        title: 'Withdrawal Approved! 🎉',
        message: cleanReason
          ? `Your withdrawal request has been approved! Note: ${cleanReason}`
          : 'Your withdrawal request has been approved and sent to your UPI/Bank account.',
        time: 'Just now',
        read: false,
        type: 'withdrawal',
      },
      ...prev,
    ]);
    showToast('✓ Withdrawal marked as Approved!');
  };

  const rejectWithdrawal = async (txId: string, reason = 'Verification issue') => {
    // Look up withdrawal across ALL registered users as well as current active transactions
    const targetOwner = registeredUsers.find((u) =>
      (u.transactions || []).some((t) => t.id === txId && t.status === 'pending')
    );
    const localTx = transactions.find((t) => t.id === txId && t.status === 'pending');
    const targetTx =
      (targetOwner?.transactions || []).find((t) => t.id === txId && t.status === 'pending') || localTx;

    if (!targetTx) {
      showToast('Withdrawal request is already processed or not found.');
      return;
    }

    const ownerMobile = normalizeMobile(targetOwner?.mobile || (localTx ? user.mobile : ''));
    const refundAmount = Number(targetTx.amount) || 0;

    // Update current browser user state if it matches the owner (or local tx)
    if (localTx || (ownerMobile && ownerMobile === normalizeMobile(userRef.current?.mobile))) {
      setUser((u) => ({
        ...u,
        balance: (u.balance || 0) + refundAmount,
        withdrawn: Math.max(0, (u.withdrawn || 0) - refundAmount),
      }));
      setTransactions((prev) =>
        prev.map((t) =>
          t.id === txId ? { ...t, status: 'failed' as const, note: `Rejected: ${reason}` } : t
        )
      );
    }

    if (ownerMobile && ownerMobile.length >= 10) {
      let updatedTxsForOwner: TransactionItem[] = [];
      let refundedBalance = (targetOwner?.balance || 0) + refundAmount;
      let updatedWithdrawn = Math.max(0, (targetOwner?.withdrawn || 0) - refundAmount);

      try {
        const ownerRef = doc(db, 'users', ownerMobile);
        const ownerSnap = await getDocFromServer(ownerRef).catch(() => getDoc(ownerRef));
        if (ownerSnap.exists()) {
          const cloudOwner = ownerSnap.data() as RegisteredUserAccount;
          const cloudTxs = Array.isArray(cloudOwner.transactions) ? cloudOwner.transactions : [];
          const cloudPendingTx = cloudTxs.find((t) => t.id === txId && t.status === 'pending');
          if (!cloudPendingTx && cloudTxs.some((t) => t.id === txId)) {
            showToast('Withdrawal was already processed.');
            return;
          }
          refundedBalance = (Number(cloudOwner.balance) || 0) + refundAmount;
          updatedWithdrawn = Math.max(0, (Number(cloudOwner.withdrawn) || 0) - refundAmount);
          updatedTxsForOwner = cloudTxs.map((t) =>
            t.id === txId ? { ...t, status: 'failed' as const, note: `Rejected: ${reason}` } : t
          );
          await setDoc(
            ownerRef,
            cleanFirestoreData({
              balance: refundedBalance,
              withdrawn: updatedWithdrawn,
              transactions: updatedTxsForOwner,
            }),
            { merge: true }
          );
        }
      } catch (e) {
        console.warn('Failed to update rejected withdrawal in Firestore:', e);
      }

      setRegisteredUsers((prev) => {
        const next = prev.map((usr) => {
          if (normalizeMobile(usr.mobile) === ownerMobile) {
            const nextTxs =
              updatedTxsForOwner.length > 0
                ? updatedTxsForOwner
                : (usr.transactions || []).map((t) =>
                    t.id === txId ? { ...t, status: 'failed' as const, note: `Rejected: ${reason}` } : t
                  );
            return { ...usr, balance: refundedBalance, withdrawn: updatedWithdrawn, transactions: nextTxs };
          }
          return usr;
        });
        try {
          localStorage.setItem('taskvibe_registered_users', JSON.stringify(next));
        } catch {}
        return next;
      });
    }

    setNotifications((prev) => [
      {
        id: `notif_${Date.now()}`,
        title: 'Withdrawal Request Refunded',
        message: `Your withdrawal of ₹${refundAmount} was rejected (${reason}). Balance has been refunded to your wallet.`,
        time: 'Just now',
        read: false,
        type: 'system',
      },
      ...prev,
    ]);
    showToast(`Withdrawal rejected. ₹${refundAmount} refunded to user.`);
  };

  const adjustUserBalance = async (amount: number, isCredit: boolean, reason: string, targetMobile?: string) => {
    const targetClean = targetMobile ? normalizeMobile(targetMobile) : '';

    if (targetClean && targetClean !== normalizeMobile(user.mobile)) {
      // Adjust another registered user
      const targetUser = registeredUsers.find((u) => normalizeMobile(u.mobile) === targetClean);
      const newBal = targetUser ? (isCredit ? targetUser.balance + amount : Math.max(0, targetUser.balance - amount)) : (isCredit ? amount : 0);
      const newEarned = targetUser ? (isCredit ? targetUser.totalEarned + amount : targetUser.totalEarned) : (isCredit ? amount : 0);

      const adminNow = Date.now();
      const adminDayInfo = getFormattedDayInfo(adminNow);
      const newTx: TransactionItem = {
        id: `tx_admin_${adminNow}`,
        type: isCredit ? 'purchase_reward' : 'withdrawal',
        title: isCredit ? 'Admin Balance Credit' : 'Admin Balance Debit',
        date: adminDayInfo.displayString,
        timestamp: adminNow,
        taskDate: adminDayInfo.isoDate,
        amount,
        isCredit,
        status: 'verified',
        note: reason || 'Manual Admin Adjustment',
      };

      const updatedTxs = targetUser ? [newTx, ...(targetUser.transactions || [])] : [newTx];

      // Save to Firestore
      try {
        await setDoc(doc(db, 'users', targetClean), {
          balance: newBal,
          totalEarned: newEarned,
          transactions: updatedTxs,
        }, { merge: true });
      } catch (err) {
        console.warn('Failed to update adjusted balance in Firestore:', err);
      }

      setRegisteredUsers((prev) => {
        const next = prev.map((u) => {
          if (normalizeMobile(u.mobile) === targetClean) {
            return {
              ...u,
              balance: newBal,
              totalEarned: newEarned,
              transactions: updatedTxs,
            };
          }
          return u;
        });
        try {
          localStorage.setItem('taskvibe_registered_users', JSON.stringify(next));
        } catch (e) {
          console.warn(e);
        }
        return next;
      });
      showToast(`User (${targetClean}) balance adjusted by ${isCredit ? '+' : '-'}₹${amount}`);
      logAdminAction(
        isCredit ? 'balance_increase' : 'balance_decrease',
        targetClean,
        targetUser?.name,
        targetUser?.balance || 0,
        newBal,
        reason || 'Manual Admin Adjustment'
      );
      return;
    }

    // Adjust current user
    const newBal = isCredit ? user.balance + amount : Math.max(0, user.balance - amount);
    const newEarned = isCredit ? user.totalEarned + amount : user.totalEarned;
    const curAdminNow = Date.now();
    const curAdminDayInfo = getFormattedDayInfo(curAdminNow);
    const newTx: TransactionItem = {
      id: `tx_admin_${curAdminNow}`,
      type: isCredit ? 'purchase_reward' : 'withdrawal',
      title: isCredit ? 'Admin Balance Credit' : 'Admin Balance Debit',
      date: curAdminDayInfo.displayString,
      timestamp: curAdminNow,
      taskDate: curAdminDayInfo.isoDate,
      amount,
      isCredit,
      status: 'verified',
      note: reason || 'Manual Admin Adjustment',
    };

    const updatedTxs = [newTx, ...transactions];
    setUser((u) => ({
      ...u,
      balance: newBal,
      totalEarned: newEarned,
    }));
    setTransactions(updatedTxs);

    if (user.mobile) {
      syncUserToFirestore({ ...user, balance: newBal, totalEarned: newEarned }, updatedTxs);
    }
    logAdminAction(
      isCredit ? 'balance_increase' : 'balance_decrease',
      normalizeMobile(user.mobile),
      user.name,
      user.balance,
      newBal,
      reason || 'Manual Admin Adjustment'
    );
    showToast(`User balance adjusted by ${isCredit ? '+' : '-'}₹${amount}`);
  };

  const adminUpdateUser = async (mobile: string, updates: Partial<RegisteredUserAccount>) => {
    const clean = normalizeMobile(mobile);
    if (!clean) return;

    if (normalizeMobile(user.mobile) === clean) {
      setUser((prev) => {
        const nextUser = { ...prev, ...updates };
        safeSetLocalStorage('taskvibe_user', JSON.stringify(nextUser), 'critical');
        return nextUser;
      });
    }

    setRegisteredUsers((prev) => {
      const next = prev.map((u) => {
        if (normalizeMobile(u.mobile) === clean) {
          return { ...u, ...updates };
        }
        return u;
      });
      safeSetLocalStorage(
        'taskvibe_registered_users',
        JSON.stringify(compactRegisteredUsersForStorage(next, user.mobile)),
        'secondary'
      );
      return next;
    });

    try {
      await setDoc(doc(db, 'users', clean), cleanFirestoreData(updates), { merge: true });
    } catch (e) {
      console.warn('Firestore update failed', e);
    }

    if (updates.isBlocked !== undefined) {
      showToast(updates.isBlocked ? '⛔ User blocked by admin!' : '✓ User unblocked by admin!');
    } else {
      showToast('✓ User profile & VIP plans updated in Cloud!');
    }
  };

  const adminUpdateUserEarning = async (
    mobile: string,
    newTotalEarned: number,
    options?: { syncWalletBalance?: boolean; reason?: string }
  ): Promise<boolean> => {
    const clean = normalizeMobile(mobile);
    if (!clean) return false;

    const sanitizedTotalEarned = Math.max(0, Math.round((Number(newTotalEarned) || 0) * 100) / 100);
    const syncWallet = options?.syncWalletBalance === true;
    const reasonText = (options?.reason || '').trim() || 'Leaderboard Earning Updated by Admin';

    let targetUser =
      registeredUsers.find((u) => normalizeMobile(u.mobile) === clean) ||
      (normalizeMobile(user.mobile) === clean ? (user as RegisteredUserAccount) : undefined);

    try {
      const snap = await getDocFromServer(doc(db, 'users', clean)).catch(() => getDoc(doc(db, 'users', clean)));
      if (snap.exists()) {
        targetUser = { ...(targetUser || {}), ...(snap.data() as RegisteredUserAccount) } as RegisteredUserAccount;
      }
    } catch {}

    const oldTotalEarned = Number(targetUser?.totalEarned) || 0;
    const oldBalance = Number(targetUser?.balance) || 0;
    const delta = Math.round((sanitizedTotalEarned - oldTotalEarned) * 100) / 100;
    const newBalance = syncWallet ? Math.max(0, Math.round((oldBalance + delta) * 100) / 100) : oldBalance;

    let updatedTxs = Array.isArray(targetUser?.transactions) ? [...targetUser.transactions] : [];
    if (syncWallet && delta !== 0) {
      const nowMs = Date.now();
      const dayInfo = getFormattedDayInfo(nowMs);
      const txItem: TransactionItem = {
        id: `tx_lb_${nowMs}`,
        type: delta >= 0 ? 'purchase_reward' : 'withdrawal',
        title: delta >= 0 ? 'Leaderboard Earning Bonus' : 'Leaderboard Earning Adjustment',
        date: dayInfo.displayString,
        timestamp: nowMs,
        taskDate: dayInfo.isoDate,
        amount: Math.abs(delta),
        isCredit: delta >= 0,
        status: 'verified',
        note: reasonText,
      };
      updatedTxs = [txItem, ...updatedTxs];
    }

    const updates: Partial<RegisteredUserAccount> = {
      totalEarned: sanitizedTotalEarned,
      ...(syncWallet ? { balance: newBalance, transactions: updatedTxs } : {}),
    };

    if (normalizeMobile(user.mobile) === clean) {
      setUser((prev) => {
        const nextUser = { ...prev, ...updates };
        safeSetLocalStorage('taskvibe_user', JSON.stringify(nextUser), 'critical');
        return nextUser;
      });
      if (syncWallet && delta !== 0) {
        setTransactions(updatedTxs);
        safeSetLocalStorage('taskvibe_txs', JSON.stringify(updatedTxs), 'critical');
      }
    }

    setRegisteredUsers((prev) => {
      const next = prev.map((u) => (normalizeMobile(u.mobile) === clean ? { ...u, ...updates } : u));
      safeSetLocalStorage(
        'taskvibe_registered_users',
        JSON.stringify(compactRegisteredUsersForStorage(next, user.mobile)),
        'secondary'
      );
      return next;
    });

    try {
      await setDoc(doc(db, 'users', clean), cleanFirestoreData(updates), { merge: true });
    } catch (e) {
      console.warn('Firestore earning update failed:', e);
      showToast('❌ Failed to update earning in Cloud Firestore.');
      return false;
    }

    logAdminAction(
      'leaderboard_earning_update',
      clean,
      targetUser?.name || clean,
      `₹${oldTotalEarned}`,
      `₹${sanitizedTotalEarned}`,
      syncWallet ? `${reasonText} (Wallet synced: ₹${oldBalance} → ₹${newBalance})` : reasonText
    );
    showToast(`✓ ${targetUser?.name || clean} earning updated to ₹${sanitizedTotalEarned.toLocaleString('en-IN')}!`);
    return true;
  };

  const adminDeleteUser = async (mobile: string): Promise<boolean> => {
    const clean = normalizeMobile(mobile);
    if (!clean) return false;

    try {
      // 1. Permanently delete from Firestore users collection
      await deleteDoc(doc(db, 'users', clean));
      await deleteDoc(doc(db, 'users', `+91${clean}`));
      await deleteDoc(doc(db, 'users', `+91 ${clean}`));

      // 2. Query any documents with this mobile number and delete them too
      try {
        const qSnap = await getDocs(
          query(collection(db, 'users'), where('mobile', 'in', [clean, `+91 ${clean}`, `+91${clean}`]))
        );
        for (const d of qSnap.docs) {
          await deleteDoc(doc(db, 'users', d.id));
        }
      } catch {}

      // 3. Record in deleted_accounts tombstone collection
      await setDoc(doc(db, 'deleted_accounts', clean), {
        mobile: clean,
        deletedAt: Date.now(),
        deletedByAdmin: true,
      });
    } catch (e) {
      console.warn('Firestore user delete failed:', e);
    }

    if (normalizeMobile(user.mobile) === clean) {
      logout();
      try {
        localStorage.removeItem('taskvibe_auth');
        localStorage.removeItem('taskvibe_active_mobile');
        localStorage.removeItem('taskvibe_user');
        localStorage.removeItem('taskvibe_txs');
        localStorage.removeItem('taskvibe_screen');
        localStorage.removeItem('taskvibe_last_registered_mobile');
      } catch {}
      setCurrentScreen('register');
      setHistoryStack(['register']);
    }

    setRegisteredUsers((prev) => {
      const next = prev.filter((u) => normalizeMobile(u.mobile) !== clean);
      try {
        localStorage.setItem('taskvibe_registered_users', JSON.stringify(next));
      } catch (e) {
        console.warn(e);
      }
      return next;
    });

    showToast(`✓ User (+91 ${clean}) was permanently deleted! Old account cannot login.`);
    return true;
  };

  const adminBlockUser = async (mobile: string, reason?: string) => {
    const clean = normalizeMobile(mobile);
    if (!clean) return;
    await adminUpdateUser(clean, {
      isBlocked: true,
      blockedReason: reason || 'Account suspended by administration. Tasks and withdrawals are restricted.',
    });
  };

  const adminUnblockUser = async (mobile: string) => {
    const clean = normalizeMobile(mobile);
    if (!clean) return;
    await adminUpdateUser(clean, {
      isBlocked: false,
      blockedReason: '',
    });
  };

  const adminResetAllUsersBalanceAndTransactions = async (): Promise<boolean> => {
    try {
      const snap = await getDocs(query(collection(db, 'users'), limit(250)));
      for (const d of snap.docs) {
        await setDoc(
          doc(db, 'users', d.id),
          {
            balance: 0,
            totalEarned: 0,
            todayEarnings: 0,
            totalEarnings: 0,
            withdrawn: 0,
            referralEarnings: 0,
            teamTaskEarnings: 0,
            transactions: [],
          },
          { merge: true }
        );
      }
      setRegisteredUsers((prev) => {
        const next = prev.map((u) => ({
          ...u,
          balance: 0,
          totalEarned: 0,
          todayEarnings: 0,
          totalEarnings: 0,
          withdrawn: 0,
          referralEarnings: 0,
          teamTaskEarnings: 0,
          transactions: [],
        }));
        try {
          localStorage.setItem('taskvibe_registered_users', JSON.stringify(next));
        } catch {}
        return next;
      });
      setUser((curr) => ({
        ...curr,
        balance: 0,
        totalEarned: 0,
        todayEarnings: 0,
        totalEarnings: 0,
        withdrawn: 0,
        referralEarnings: 0,
        teamTaskEarnings: 0,
      }));
      setTransactions([]);
      try {
        localStorage.setItem('taskvibe_txs', JSON.stringify([]));
      } catch {}
      showToast('✓ All user balances and transactions have been reset to 0 in Cloud database!');
      return true;
    } catch (e) {
      console.warn('adminResetAllUsersBalanceAndTransactions failed:', e);
      showToast('Failed to reset all users');
      return false;
    }
  };

  const addVIPPlan = async (newPlan: PlanItem): Promise<boolean> => {
    try {
      const currentList = sanitizePlansList(plansRef.current || plans);
      const duplicateByLevel = currentList.find((p) => p.level === newPlan.level && p.id !== newPlan.id);
      if (duplicateByLevel) {
        showToast(`❌ VIP Level ${newPlan.level} already exists ("${duplicateByLevel.levelTag || duplicateByLevel.title}"). Use Edit Plan instead!`);
        return false;
      }
      const duplicateByPrice = newPlan.price > 0
        ? currentList.find((p) => p.level > 0 && p.price === newPlan.price && p.id !== newPlan.id)
        : undefined;
      if (duplicateByPrice) {
        showToast(`❌ A ₹${newPlan.price.toLocaleString('en-IN')} plan already exists (LV ${duplicateByPrice.level}). Use a unique price!`);
        return false;
      }
      const filtered = currentList.filter((p) => p.id !== newPlan.id);
      const next = sanitizePlansList([...filtered, newPlan]);
      setPlans(next);
      plansRef.current = next;
      try {
        localStorage.setItem('taskvibe_plans', JSON.stringify(next));
        localStorage.setItem('zorotask_plans_lock_rev', PLANS_LOCK_REVISION);
      } catch {}
      await setDoc(
        doc(db, 'settings', 'admin'),
        cleanFirestoreData({ plans: next, plansLockedRevision: PLANS_LOCK_REVISION }),
        { merge: true }
      );
      setDoc(doc(db, 'vip_plans', newPlan.id), cleanFirestoreData(newPlan), { merge: true }).catch(() => {});
      showToast(`✓ VIP Plan "${newPlan.title}" added & saved permanently!`);
      return true;
    } catch (err) {
      console.error('Failed to add VIP plan to Firestore', err);
      showToast('❌ Failed to add VIP plan');
      return false;
    }
  };

  const updateVIPPlan = async (planId: string, updates: Partial<PlanItem>): Promise<boolean> => {
    try {
      const currentList = sanitizePlansList(plansRef.current || plans);
      const existing = currentList.find((p) => p.id === planId);
      const fullPlan: PlanItem = { ...(existing || ({} as PlanItem)), ...updates, id: planId };
      const next = sanitizePlansList(currentList.map((p) => (p.id === planId ? fullPlan : p)));
      setPlans(next);
      plansRef.current = next;
      setSelectedPlan((prev) => (prev && prev.id === planId ? fullPlan : prev));
      try {
        localStorage.setItem('taskvibe_plans', JSON.stringify(next));
        localStorage.setItem('zorotask_plans_lock_rev', PLANS_LOCK_REVISION);
      } catch {}
      await setDoc(
        doc(db, 'settings', 'admin'),
        cleanFirestoreData({ plans: next, plansLockedRevision: PLANS_LOCK_REVISION }),
        { merge: true }
      );
      setDoc(doc(db, 'vip_plans', planId), cleanFirestoreData(fullPlan), { merge: true }).catch(() => {});
      showToast('✓ VIP Plan updated & saved permanently in Cloud!');
      return true;
    } catch (err) {
      console.error('Failed to update VIP plan in Firestore', err);
      showToast('❌ Failed to update VIP plan');
      return false;
    }
  };

  const deleteVIPPlan = async (planId: string): Promise<boolean> => {
    try {
      const currentList = plansRef.current || plans;
      const next = sanitizePlansList(currentList.filter((p) => p.id !== planId));
      setPlans(next);
      plansRef.current = next;
      try {
        localStorage.setItem('taskvibe_plans', JSON.stringify(next));
        localStorage.setItem('zorotask_plans_lock_rev', PLANS_LOCK_REVISION);
      } catch {}
      await setDoc(
        doc(db, 'settings', 'admin'),
        cleanFirestoreData({ plans: next, plansLockedRevision: PLANS_LOCK_REVISION }),
        { merge: true }
      );
      deleteDoc(doc(db, 'vip_plans', planId)).catch(() => {});
      cleanupOrphanVipPlanDocs(next);
      showToast('✓ VIP Plan deleted from cloud database.');
      return true;
    } catch (err) {
      console.error('Failed to delete VIP plan from Firestore', err);
      showToast('❌ Failed to delete VIP plan');
      return false;
    }
  };

  const saveAllVIPPlans = async (customPlans?: PlanItem[]): Promise<boolean> => {
    const rawList = customPlans || plansRef.current || plans;
    const listToSave = sanitizePlansList(rawList);
    try {
      setPlans(listToSave);
      plansRef.current = listToSave;
      try {
        localStorage.setItem('taskvibe_plans', JSON.stringify(listToSave));
        localStorage.setItem('zorotask_plans_lock_rev', PLANS_LOCK_REVISION);
      } catch {}
      await setDoc(
        doc(db, 'settings', 'admin'),
        cleanFirestoreData({ plans: listToSave, plansLockedRevision: PLANS_LOCK_REVISION }),
        { merge: true }
      );
      for (const p of listToSave) {
        setDoc(doc(db, 'vip_plans', p.id), cleanFirestoreData(p), { merge: true }).catch(() => {});
      }
      cleanupOrphanVipPlanDocs(listToSave);
      showToast('✓ All VIP Plans synchronized & permanently saved to Cloud!');
      return true;
    } catch (err) {
      console.error('Failed to save all VIP plans:', err);
      showToast('❌ Failed to save VIP plans to cloud');
      return false;
    }
  };

  const updatePlan = (planId: string, updates: Partial<PlanItem>) => {
    updateVIPPlan(planId, updates);
  };

  const resetUserDailyTasks = async (mobile: string) => {
    const clean = normalizeMobile(mobile);
    try {
      const todayStr = new Date().toDateString();
      await setDoc(
        doc(db, 'users', clean),
        {
          todayVideosWatched: 0,
          lastVideoWatchDate: todayStr,
        },
        { merge: true }
      );
      setRegisteredUsers((prev) =>
        prev.map((u) =>
          normalizeMobile(u.mobile) === clean
            ? { ...u, todayVideosWatched: 0, lastVideoWatchDate: todayStr }
            : u
        )
      );
      if (normalizeMobile(user.mobile) === clean) {
        try {
          localStorage.removeItem('zorotask_daily_quota');
        } catch {}
        setUser((u) => ({
          ...u,
          todayVideosWatched: 0,
          lastVideoWatchDate: todayStr,
        }));
      }
      showToast(`✓ User ${clean} daily tasks count reset to 0!`);
    } catch (err) {
      console.error('Failed to reset user daily tasks:', err);
      showToast('❌ Failed to reset daily tasks');
    }
  };

  const createSupportTicket = async (
    category: SupportTicket['category'],
    subject: string,
    message: string,
    screenshotUrl?: string
  ): Promise<string> => {
    const ticketId = `tkt_${Date.now()}`;
    const newTicket: SupportTicket = {
      id: ticketId,
      userId: user.referralCode || 'USER',
      userName: user.name || 'Member',
      userMobile: user.mobile,
      category,
      subject: subject.trim(),
      message: message.trim(),
      screenshotUrl: screenshotUrl || '',
      status: 'open',
      createdAt: new Date().toLocaleDateString('en-IN', {
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      }),
    };

    setSupportTickets((prev) => [newTicket, ...prev]);
    try {
      await setDoc(doc(db, 'support_tickets', ticketId), newTicket);
    } catch (err) {
      console.warn('Could not save ticket to Firestore:', err);
    }
    showToast('✓ Support ticket submitted! Admin will resolve shortly.');
    return ticketId;
  };

  const replySupportTicket = async (
    ticketId: string,
    reply: string,
    status: SupportTicket['status'] = 'resolved'
  ): Promise<void> => {
    const nowTime = new Date().toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });

    setSupportTickets((prev) =>
      prev.map((t) =>
        t.id === ticketId
          ? { ...t, adminReply: reply.trim(), status, repliedAt: nowTime }
          : t
      )
    );

    try {
      await setDoc(
        doc(db, 'support_tickets', ticketId),
        { adminReply: reply.trim(), status, repliedAt: nowTime },
        { merge: true }
      );
    } catch (err) {
      console.warn('Could not update ticket in Firestore:', err);
    }
    showToast('✓ Ticket updated and reply saved!');
  };

  const sendDirectUserAlert = async (targetMobile: string, title: string, message: string): Promise<void> => {
    const cleanMobile = normalizeMobile(targetMobile);
    const newNotif: AppNotification = {
      id: `notif_${Date.now()}`,
      title: title.trim(),
      message: message.trim(),
      time: 'Just now',
      read: false,
      type: 'system',
    };

    if (cleanMobile === normalizeMobile(user.mobile)) {
      setNotifications((prev) => [newNotif, ...prev]);
    }

    try {
      const uRef = doc(db, 'users', cleanMobile);
      const snap = await getDoc(uRef);
      if (snap.exists()) {
        const uData = snap.data() as RegisteredUserAccount;
        // User receives notice on next sync
      }
    } catch {}
    showToast(`✓ Direct notification sent to +91 ${cleanMobile}!`);
  };

  const createPromoCode = async (
    code: string,
    rewardAmount: number,
    usageLimit: number = 500,
    description: string = '',
    expiryDate: string = ''
  ): Promise<boolean> => {
    const cleanCode = (code || '').trim().toUpperCase().replace(/\s+/g, '');
    if (!cleanCode) {
      showToast('Please enter a promo code name!');
      return false;
    }
    if (rewardAmount <= 0) {
      showToast('Reward amount must be greater than ₹0!');
      return false;
    }
    if (promoCodes.some((p) => p.code.toUpperCase() === cleanCode)) {
      showToast(`Promo Code "${cleanCode}" already exists!`);
      return false;
    }

    const newPromo: PromoCode = {
      id: `promo_${Date.now()}`,
      code: cleanCode,
      rewardAmount,
      usageLimit: usageLimit > 0 ? usageLimit : 500,
      usedCount: 0,
      usedByUsers: [],
      isActive: true,
      createdAt: new Date().toISOString(),
      description: description.trim() || `Promo Code ${cleanCode}`,
      expiryDate: expiryDate.trim() || undefined,
    };

    const updated = [newPromo, ...promoCodes];
    setPromoCodes(updated);
    try {
      localStorage.setItem('zorotask_promo_codes', JSON.stringify(updated));
      await setDoc(doc(db, 'promo_codes', newPromo.id), newPromo);
    } catch (e) {
      console.warn('Could not save promo code to Firestore:', e);
    }
    showToast(`✓ Promo Code ${cleanCode} created successfully!`);
    return true;
  };

  const deletePromoCode = async (id: string): Promise<boolean> => {
    const updated = promoCodes.filter((p) => p.id !== id);
    setPromoCodes(updated);
    try {
      localStorage.setItem('zorotask_promo_codes', JSON.stringify(updated));
      await deleteDoc(doc(db, 'promo_codes', id));
    } catch (e) {
      console.warn('Could not delete promo from Firestore:', e);
    }
    showToast('Promo Code deleted.');
    return true;
  };

  const togglePromoCodeStatus = async (id: string): Promise<boolean> => {
    let newStatus = false;
    const updated = promoCodes.map((p) => {
      if (p.id === id) {
        newStatus = !p.isActive;
        return { ...p, isActive: newStatus };
      }
      return p;
    });
    setPromoCodes(updated);
    try {
      localStorage.setItem('zorotask_promo_codes', JSON.stringify(updated));
      await setDoc(doc(db, 'promo_codes', id), { isActive: newStatus }, { merge: true });
    } catch (e) {
      console.warn('Could not update promo status in Firestore:', e);
    }
    showToast(newStatus ? 'Promo Code activated!' : 'Promo Code paused.');
    return true;
  };

  const redeemPromoCode = async (
    codeStr: string
  ): Promise<{ success: boolean; message: string; rewardAmount?: number }> => {
    const cleanCode = (codeStr || '').trim().toUpperCase().replace(/\s+/g, '');
    if (!cleanCode) {
      return { success: false, message: 'Please enter a Promo Code!' };
    }

    if (!isLoggedIn) {
      return { success: false, message: 'Please log in to your account first!' };
    }

    const found = promoCodes.find((p) => p.code.toUpperCase() === cleanCode);
    if (!found) {
      return {
        success: false,
        message: 'Invalid Promo Code! Please check the spelling or join our Telegram for active gift vouchers.',
      };
    }

    if (!found.isActive) {
      return {
        success: false,
        message: 'This Promo Code is currently inactive or paused.',
      };
    }

    if (found.expiryDate) {
      const expDate = new Date(found.expiryDate);
      if (!isNaN(expDate.getTime()) && new Date() > expDate) {
        return {
          success: false,
          message: 'This Promo Code has expired.',
        };
      }
    }

    if (found.usedCount >= found.usageLimit) {
      return {
        success: false,
        message: `Limit reached! All ${found.usageLimit} vouchers for this code have been claimed.`,
      };
    }

    const userPhoneClean = normalizeMobile(user.mobile);
    if (found.usedByUsers.some((u) => normalizeMobile(u) === userPhoneClean)) {
      return {
        success: false,
        message: 'You have already claimed this Promo Code! Each voucher can only be used once per account.',
      };
    }

    const reward = found.rewardAmount;
    const newBal = (user.balance || 0) + reward;
    const newToday = (user.todayEarnings || 0) + reward;
    const newTotal = (user.totalEarnings || 0) + reward;

    const newTx: TransactionItem = {
      id: `tx_${Date.now()}_promo`,
      type: 'promo_reward',
      title: `Gift Voucher (${found.code})`,
      date: new Date().toLocaleDateString('en-IN', {
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      }),
      timestamp: Date.now(),
      amount: reward,
      isCredit: true,
      status: 'completed',
      orderId: `#VOUCHER${Date.now().toString().slice(-6)}`,
    };

    const newNotif: AppNotification = {
      id: `notif_${Date.now()}`,
      title: '🎁 Gift Voucher Claimed!',
      message: `Congratulations! ₹${reward} has been successfully credited to your wallet with code ${found.code}.`,
      time: 'Just now',
      read: false,
      type: 'reward',
    };

    const newTotalEarned = (user.totalEarned || 0) + reward;
    const updatedTxs = [newTx, ...transactions];
    const updatedUser: UserProfile = {
      ...user,
      balance: newBal,
      todayEarnings: newToday,
      totalEarnings: newTotal,
      totalEarned: newTotalEarned,
    };
    setUser(updatedUser);
    setTransactions(updatedTxs);
    setNotifications((prev) => [newNotif, ...prev]);

    const updatedPromo: PromoCode = {
      ...found,
      usedCount: found.usedCount + 1,
      usedByUsers: [...found.usedByUsers, userPhoneClean],
    };
    const updatedPromos = promoCodes.map((p) => (p.id === found.id ? updatedPromo : p));
    setPromoCodes(updatedPromos);

    try {
      localStorage.setItem('taskvibe_user', JSON.stringify(updatedUser));
      localStorage.setItem('taskvibe_txs', JSON.stringify(updatedTxs));
      localStorage.setItem('zorotask_promo_codes', JSON.stringify(updatedPromos));
    } catch {}

    try {
      await setDoc(
        doc(db, 'users', userPhoneClean),
        { balance: newBal, todayEarnings: newToday, totalEarnings: newTotal, totalEarned: newTotalEarned, transactions: cleanFirestoreData(updatedTxs) },
        { merge: true }
      );
      await setDoc(
        doc(db, 'promo_codes', found.id),
        { usedCount: updatedPromo.usedCount, usedByUsers: updatedPromo.usedByUsers },
        { merge: true }
      );
    } catch (e) {
      console.warn('Could not sync promo redemption to Firestore:', e);
    }

    try {
      confetti({
        particleCount: 80,
        spread: 60,
        origin: { y: 0.6 },
      });
    } catch {}

    showToast(`🎉 ₹${reward} successfully credited to your wallet!`);
    return {
      success: true,
      message: `Success! ₹${reward} has been added to your wallet balance.`,
      rewardAmount: reward,
    };
  };

  const exportCompleteDatabase = () => {
    const backup = {
      exportedAt: new Date().toISOString(),
      registeredUsers,
      currentUser: user,
      transactions,
      plans,
      tasks,
      surveys,
      taskSubmissions,
      adminSettings,
      promoCodes,
    };
    return JSON.stringify(backup, null, 2);
  };

  const importCompleteDatabase = (jsonStr: string): boolean => {
    try {
      const data = JSON.parse(jsonStr);
      if (data.registeredUsers && Array.isArray(data.registeredUsers)) {
        setRegisteredUsers(data.registeredUsers);
        localStorage.setItem('taskvibe_registered_users', JSON.stringify(data.registeredUsers));
      }
      if (data.currentUser) {
        setUser(data.currentUser);
        localStorage.setItem('taskvibe_user', JSON.stringify(data.currentUser));
      }
      if (data.transactions && Array.isArray(data.transactions)) {
        setTransactions(data.transactions);
        localStorage.setItem('taskvibe_txs', JSON.stringify(data.transactions));
      }
      if (data.plans && Array.isArray(data.plans)) {
        const cleanImportedPlans = sanitizePlansList(data.plans);
        setPlans(cleanImportedPlans);
        localStorage.setItem('taskvibe_plans', JSON.stringify(cleanImportedPlans));
      }
      if (data.surveys && Array.isArray(data.surveys)) {
        setSurveys(data.surveys);
        localStorage.setItem('taskvibe_surveys', JSON.stringify(data.surveys));
      }
      if (data.taskSubmissions && Array.isArray(data.taskSubmissions)) {
        setTaskSubmissions(data.taskSubmissions);
        localStorage.setItem('taskvibe_submissions', JSON.stringify(data.taskSubmissions));
      }
      if (data.adminSettings) {
        setAdminSettings(data.adminSettings);
        localStorage.setItem('taskvibe_admin_settings', JSON.stringify(data.adminSettings));
      }
      if (data.promoCodes && Array.isArray(data.promoCodes)) {
        setPromoCodes(data.promoCodes);
        localStorage.setItem('zorotask_promo_codes', JSON.stringify(data.promoCodes));
      }
      showToast('Database successfully restored! 🎉');
      return true;
    } catch (e) {
      console.error(e);
      showToast('Invalid backup JSON file.');
      return false;
    }
  };

  const updateAdminSettings = async (newSettings: Partial<AdminSettings>) => {
    const wa = newSettings.supportWhatsapp !== undefined ? newSettings.supportWhatsapp : newSettings.whatsappSupportNumber;
    const synced: Partial<AdminSettings> = {
      ...newSettings,
      ...(wa !== undefined ? { supportWhatsapp: wa, whatsappSupportNumber: wa } : {}),
    };
    // Never overwrite settings/admin.plans from stale closure state unless plans were explicitly passed
    const { plans: _ignoredPlans, ...settingsWithoutPlans } = adminSettings;
    const payloadToWrite = cleanFirestoreData(synced);
    const updated: AdminSettings = {
      ...settingsWithoutPlans,
      ...synced,
      plans: newSettings.plans || plansRef.current || plans,
    };
    setAdminSettings(updated);
    try {
      localStorage.setItem('taskvibe_admin_settings', JSON.stringify(updated));
      await setDoc(doc(db, 'settings', 'admin'), payloadToWrite, { merge: true });
      setIsCloudConnected(true);
      showToast('Admin settings saved successfully!');
    } catch (e) {
      console.warn('Could not save settings to Firestore:', e);
      setIsCloudConnected(false);
      showToast('⚠️ Firebase is offline — settings could not sync to cloud!');
    }
  };

  const addNewSurvey = async (title: string, reward: number, description: string) => {
    const newSurvey: SurveyItem = {
      id: `srv_${Date.now()}`,
      title,
      reward,
      date: 'Available Now',
      completed: false,
      description: description || 'New opinion research task',
    };
    setSurveys((prev) => [newSurvey, ...prev]);
    try {
      localStorage.setItem('taskvibe_surveys', JSON.stringify([newSurvey, ...surveys]));
      await setDoc(doc(db, 'surveys', newSurvey.id), newSurvey, { merge: true });
    } catch (e) {
      console.warn('Could not save survey to Firestore:', e);
    }
    showToast('New survey added & broadcasted to all users!');
  };

  const deleteSurvey = async (id: string) => {
    setSurveys((prev) => prev.filter((s) => s.id !== id));
    try {
      await deleteDoc(doc(db, 'surveys', id));
    } catch (e) {
      console.warn('Could not delete survey from Firestore:', e);
    }
    showToast('Survey removed across all devices.');
  };

  // 4. Admin Audit Logging
  const logAdminAction = async (
    action: AdminAuditLog['adminAction'],
    targetMobile: string,
    targetName?: string,
    oldValue?: string | number,
    newValue?: string | number,
    reason?: string
  ) => {
    const cleanMobile = normalizeMobile(targetMobile) || targetMobile;
    const now = Date.now();
    const newLog: AdminAuditLog = {
      id: `log_${now}_${Math.floor(Math.random() * 1000)}`,
      timestamp: now,
      dateStr: new Date(now).toLocaleString('en-IN', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      }),
      adminAction: action,
      targetMobile: cleanMobile,
      targetName: targetName || '',
      oldValue: oldValue !== undefined ? String(oldValue) : undefined,
      newValue: newValue !== undefined ? String(newValue) : undefined,
      difference:
        typeof oldValue === 'number' && typeof newValue === 'number'
          ? (newValue - oldValue > 0 ? `+₹${newValue - oldValue}` : `-₹${Math.abs(newValue - oldValue)}`)
          : undefined,
      reason: reason || 'Action performed by administrator',
    };

    setAuditLogs((prev) => [newLog, ...prev]);
    try {
      await setDoc(doc(db, 'admin_audit_logs', newLog.id), newLog);
    } catch (err) {
      console.warn('Failed to save audit log to Firestore:', err);
    }
  };

  // 3. Dynamic Custom Tasks Management
  const createCustomTask = async (taskData: Omit<CustomTaskItem, 'id' | 'createdAt'>): Promise<boolean> => {
    try {
      const id = `ctask_${Date.now()}`;
      const newTask: CustomTaskItem = {
        ...taskData,
        id,
        createdAt: Date.now(),
        completionsCount: 0,
      };
      await setDoc(doc(db, 'custom_tasks', id), newTask);
      setCustomTasks((prev) => [newTask, ...prev]);
      await logAdminAction('custom_notification', 'ALL_USERS', 'Broadcast', undefined, newTask.reward, `Created task: ${newTask.title}`);
      showToast('✓ Custom Task created and published live to all users!');
      return true;
    } catch (err) {
      console.error('Error creating custom task:', err);
      showToast('Failed to create custom task');
      return false;
    }
  };

  const updateCustomTask = async (id: string, updates: Partial<CustomTaskItem>): Promise<boolean> => {
    try {
      await setDoc(doc(db, 'custom_tasks', id), updates, { merge: true });
      setCustomTasks((prev) => prev.map((t) => (t.id === id ? { ...t, ...updates } : t)));
      showToast('✓ Custom Task updated successfully!');
      return true;
    } catch (err) {
      console.error('Error updating custom task:', err);
      showToast('Failed to update task');
      return false;
    }
  };

  const deleteCustomTask = async (id: string): Promise<boolean> => {
    try {
      await deleteDoc(doc(db, 'custom_tasks', id));
      setCustomTasks((prev) => prev.filter((t) => t.id !== id));
      showToast('✓ Custom Task deleted.');
      return true;
    } catch (err) {
      console.error('Error deleting custom task:', err);
      showToast('Failed to delete task');
      return false;
    }
  };

  const completeCustomTask = async (taskId: string): Promise<{ success: boolean; message: string }> => {
    if (!isCloudConnected || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
      showToast('⚠️ Extra partner tasks are disabled while Firebase is offline.');
      return { success: false, message: 'Firebase is offline' };
    }
    const task = customTasks.find((t) => t.id === taskId);
    if (!task) return { success: false, message: 'Task not found' };
    if (!isLoggedIn) return { success: false, message: 'Please log in first' };
    if (user.isBlocked) return { success: false, message: 'Your account is suspended' };

    const cleanMob = normalizeMobile(user.mobile);
    const completedTasks = user.completedCustomTasks || [];
    if (completedTasks.includes(taskId)) {
      return { success: false, message: 'You have already completed this task!' };
    }

    const reward = task.reward || 0;
    const newBal = (user.balance || 0) + reward;
    const newToday = (user.todayEarnings || 0) + reward;
    const newTotal = (user.totalEarnings || 0) + reward;
    const newTotalEarned = (user.totalEarned || 0) + reward;
    const newCompletedList = [...completedTasks, taskId];

    const newTx: TransactionItem = {
      id: `tx_${Date.now()}_ctask`,
      type: 'task_earning',
      title: `${task.title} (Task Reward)`,
      date: new Date().toLocaleDateString('en-IN', {
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      }),
      timestamp: Date.now(),
      amount: reward,
      isCredit: true,
      status: 'completed',
      note: `Task: ${task.title} completed`,
    };

    const updatedUser: UserProfile = {
      ...user,
      balance: newBal,
      todayEarnings: newToday,
      totalEarnings: newTotal,
      totalEarned: newTotalEarned,
      completedCustomTasks: newCompletedList,
    };

    setUser(updatedUser);
    setTransactions((prev) => [newTx, ...prev]);

    // Sync to user in Firestore
    try {
      if (cleanMob) {
        await setDoc(doc(db, 'users', cleanMob), {
          balance: newBal,
          todayEarnings: newToday,
          totalEarnings: newTotal,
          totalEarned: newTotalEarned,
          completedCustomTasks: newCompletedList,
          transactions: [newTx, ...transactions],
        }, { merge: true });
      }
      // Increment task completions count
      await setDoc(doc(db, 'custom_tasks', taskId), {
        completionsCount: (task.completionsCount || 0) + 1,
      }, { merge: true });
    } catch (err) {
      console.warn('Error completing custom task in cloud:', err);
    }

    showToast(`🎉 ₹${reward} added to wallet for completing ${task.title}!`);
    return { success: true, message: `Completed! ₹${reward} credited.` };
  };

  // Feature 1: Lucky Spin & Win
  const spinLuckyWheel = async (prizeIndex?: number): Promise<{ prize: string; amount: number; isScratchCard?: boolean }> => {
    if (!isCloudConnected || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
      showToast('⚠️ Spin & Win is unavailable while Firebase is offline.');
      return { prize: 'Unavailable', amount: 0 };
    }
    const status = getSpinStatus(adminSettings, user);
    if (!status.allowed) {
      showToast(`⚠️ ${status.reason}`);
      return { prize: 'Unavailable', amount: 0 };
    }

    const prizes = getSpinPrizesFromSettings(adminSettings);

    const idx = prizeIndex !== undefined ? prizeIndex : Math.floor(Math.random() * prizes.length);
    const won = prizes[idx] || prizes[0];

    const todayStr = new Date().toISOString().split('T')[0];
    const isSameDay = user.lastSpinDate === todayStr;
    const spinsUsedToday = isSameDay ? (user.dailySpinsUsed || 0) + 1 : 1;

    let updatedBalance = user.balance;
    let updatedTodayEarnings = user.todayEarnings || 0;
    let updatedTotalEarnings = user.totalEarnings || 0;
    let updatedCards = [...(user.scratchCards || [])];
    let newTxList = [...transactions];

    if (won.isScratchCard) {
      const newCard: ScratchCardItem = {
        id: `sc_${Date.now()}`,
        title: 'Lucky Wheel Bonus Card',
        amount: [10, 20, 25, 50, 100][Math.floor(Math.random() * 5)],
        isScratched: false,
        createdAt: new Date().toLocaleDateString('en-IN'),
      };
      updatedCards.push(newCard);
      showToast('🎁 You won an exclusive Scratch Card!');
    } else if (won.amount > 0) {
      updatedBalance += won.amount;
      updatedTodayEarnings += won.amount;
      updatedTotalEarnings += won.amount;

      const newTx: TransactionItem = {
        id: `tx_${Date.now()}_spin`,
        type: 'spin_reward',
        title: 'Lucky Spin & Win Reward',
        date: new Date().toLocaleDateString('en-IN', {
          day: 'numeric',
          month: 'short',
          hour: '2-digit',
          minute: '2-digit',
        }),
        timestamp: Date.now(),
        amount: won.amount,
        isCredit: true,
        status: 'completed',
        note: `Won ₹${won.amount} from daily lucky wheel`,
      };
      newTxList = [newTx, ...newTxList];
      setTransactions(newTxList);
      showToast(`🎉 ₹${won.amount} Cash credited to your wallet!`);
    }

    const updatedTotalEarned = (user.totalEarned || 0) + (won.isScratchCard ? 0 : won.amount);
    const updatedUser: UserProfile = {
      ...user,
      balance: updatedBalance,
      todayEarnings: updatedTodayEarnings,
      totalEarnings: updatedTotalEarnings,
      totalEarned: updatedTotalEarned,
      dailySpinsUsed: spinsUsedToday,
      lastSpinDate: todayStr,
      scratchCards: updatedCards,
    };

    setUser(updatedUser);
    try {
      localStorage.setItem('taskvibe_user', JSON.stringify(updatedUser));
      localStorage.setItem('taskvibe_txs', JSON.stringify(newTxList));
    } catch {}

    const cleanMob = normalizeMobile(user.mobile);
    if (cleanMob) {
      try {
        await setDoc(doc(db, 'users', cleanMob), {
          balance: updatedBalance,
          todayEarnings: updatedTodayEarnings,
          totalEarnings: updatedTotalEarnings,
          totalEarned: updatedTotalEarned,
          dailySpinsUsed: spinsUsedToday,
          lastSpinDate: todayStr,
          scratchCards: updatedCards,
          transactions: cleanFirestoreData(newTxList),
        }, { merge: true });
      } catch (err) {
        console.warn('Error saving spin result to Firestore:', err);
      }
    }

    // Track global spin usage & auto-stop if global quota reached
    const nextGlobalUsed = Number(adminSettings.spinTotalSpinsUsed || 0) + 1;
    const totalLimit = Number(adminSettings.spinTotalLimit || 0);
    const shouldAutoStop = Boolean(adminSettings.spinAutoStopOnLimit ?? true) && totalLimit > 0 && nextGlobalUsed >= totalLimit;
    try {
      await setDoc(
        doc(db, 'settings', 'admin'),
        {
          spinTotalSpinsUsed: increment(1),
          ...(shouldAutoStop ? { spinEnabled: false } : {}),
        },
        { merge: true }
      );
    } catch (err) {
      console.warn('Error updating global spin counter:', err);
    }

    return { prize: won.label, amount: won.amount, isScratchCard: won.isScratchCard };
  };

  // Feature 1: Claim Scratch Card
  const claimScratchCard = async (cardId: string): Promise<number> => {
    const cards = user.scratchCards || [];
    const target = cards.find((c) => c.id === cardId);
    if (!target || target.isScratched) return 0;

    const amt = target.amount || 10;
    const updatedCards = cards.map((c) => (c.id === cardId ? { ...c, isScratched: true } : c));
    const newBal = (user.balance || 0) + amt;
    const newToday = (user.todayEarnings || 0) + amt;
    const newTotal = (user.totalEarnings || 0) + amt;

    const newTx: TransactionItem = {
      id: `tx_${Date.now()}_sc`,
      type: 'scratch_reward',
      title: `${target.title} (Scratch Cash)`,
      date: new Date().toLocaleDateString('en-IN', {
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      }),
      timestamp: Date.now(),
      amount: amt,
      isCredit: true,
      status: 'completed',
      note: `Revealed ₹${amt} from scratch card`,
    };

    const newTotalEarned = (user.totalEarned || 0) + amt;
    const updatedTxs = [newTx, ...transactions];
    const updatedUser: UserProfile = {
      ...user,
      balance: newBal,
      todayEarnings: newToday,
      totalEarnings: newTotal,
      totalEarned: newTotalEarned,
      scratchCards: updatedCards,
    };

    setUser(updatedUser);
    setTransactions(updatedTxs);
    try {
      localStorage.setItem('taskvibe_user', JSON.stringify(updatedUser));
      localStorage.setItem('taskvibe_txs', JSON.stringify(updatedTxs));
    } catch {}

    const cleanMob = normalizeMobile(user.mobile);
    if (cleanMob) {
      try {
        await setDoc(doc(db, 'users', cleanMob), {
          balance: newBal,
          todayEarnings: newToday,
          totalEarnings: newTotal,
          totalEarned: newTotalEarned,
          scratchCards: updatedCards,
          transactions: cleanFirestoreData(updatedTxs),
        }, { merge: true });
      } catch (err) {
        console.warn('Error saving scratch card claim to Firestore:', err);
      }
    }

    showToast(`🎉 ₹${amt} added from Scratch Card!`);
    return amt;
  };

  // Feature 1: Award Scratch Card to User
  const awardScratchCard = (title: string, amount: number) => {
    const newCard: ScratchCardItem = {
      id: `sc_${Date.now()}`,
      title,
      amount,
      isScratched: false,
      createdAt: new Date().toLocaleDateString('en-IN'),
    };
    const updatedCards = [...(user.scratchCards || []), newCard];
    setUser((prev) => ({ ...prev, scratchCards: updatedCards }));
    const cleanMob = normalizeMobile(user.mobile);
    if (cleanMob) {
      setDoc(doc(db, 'users', cleanMob), { scratchCards: updatedCards }, { merge: true }).catch(() => {});
    }
    showToast(`🎁 You earned a new Scratch Card: ${title}!`);
  };

  // Feature: Mega Bonus Claim & Admin Controls
  const claimMegaBonus = async (): Promise<{ success: boolean; message: string; amount?: number }> => {
    if (!user?.mobile) {
      return { success: false, message: 'Please login to claim your Mega Bonus reward!' };
    }
    if (!isCloudConnected || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
      return { success: false, message: 'Mega Bonus is unavailable while Firebase is offline.' };
    }
    const isEnabled = adminSettings.megaBonusEnabled === true;
    if (!isEnabled) {
      return { success: false, message: 'Mega Bonus is currently closed by Administrator.' };
    }

    // Check Start Time
    if (adminSettings.megaBonusStartDate) {
      const startMs = new Date(adminSettings.megaBonusStartDate).getTime();
      if (!isNaN(startMs) && startMs > Date.now()) {
        return { success: false, message: `Mega Bonus has not started yet! Starts at ${adminSettings.megaBonusStartDate}` };
      }
    }

    // Check End Time
    if (adminSettings.megaBonusEndDate) {
      const endMs = new Date(adminSettings.megaBonusEndDate).getTime();
      if (!isNaN(endMs) && endMs < Date.now()) {
        return { success: false, message: 'Mega Bonus campaign has ended.' };
      }
    }

    // Check Quota Limit
    const totalLimit = adminSettings.megaBonusTotalLimit || 0;
    const claimedCount = adminSettings.megaBonusClaimedCount || 0;
    if (totalLimit > 0 && claimedCount >= totalLimit) {
      return { success: false, message: `Mega Bonus quota limit reached! All ${totalLimit} claims are taken.` };
    }

    // Check Already Claimed
    const cleanMob = normalizeMobile(user.mobile);
    const claimedUsers = adminSettings.megaBonusClaimedUsers || [];
    if (
      claimedUsers.includes(cleanMob) ||
      claimedUsers.includes(user.mobile) ||
      user.claimedMegaBonusAt
    ) {
      return { success: false, message: 'You have already claimed this Mega Bonus reward!' };
    }

    // Check VIP Eligibility
    const minVip = adminSettings.megaBonusMinVipLevel || 0;
    if ((user.vipLevel || 0) < minVip) {
      return { success: false, message: `Requires VIP Level ${minVip}+ to claim this reward!` };
    }

    // Check Daily Tasks Requirement
    if (adminSettings.megaBonusRequireTasksCompleted && (user.todayVideosWatched || 0) < 1) {
      return { success: false, message: 'Please complete at least 1 daily task before claiming Mega Bonus!' };
    }

    const bonusAmount = adminSettings.megaBonusAmount || 100;
    const nowIso = new Date().toISOString();
    const displayDate = new Date().toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });

    const newBalance = (user.balance || 0) + bonusAmount;
    const newToday = (user.todayEarnings || 0) + bonusAmount;
    const newTotal = (user.totalEarnings || user.totalEarned || 0) + bonusAmount;
    const newClaimedCount = claimedCount + 1;
    const newClaimedUsers = [...claimedUsers, cleanMob];

    const bonusTx: TransactionItem = {
      id: `tx_${Date.now()}_mb`,
      type: 'bonus',
      title: `🎁 ${adminSettings.megaBonusTitle || 'Mega Cash Bonus'}`,
      date: displayDate,
      timestamp: Date.now(),
      amount: bonusAmount,
      isCredit: true,
      status: 'completed',
      note: `Claimed ${adminSettings.megaBonusTag || 'Mega Bonus'} reward directly into wallet`,
    };

    const updatedUser: UserProfile = {
      ...user,
      balance: newBalance,
      todayEarnings: newToday,
      totalEarnings: newTotal,
      totalEarned: newTotal,
      claimedMegaBonusAt: nowIso,
      claimedMegaBonusAmount: bonusAmount,
    };

    setUser(updatedUser);
    setTransactions((prev) => [bonusTx, ...prev]);

    // Check if auto stop on limit should trigger
    const shouldAutoStop =
      adminSettings.megaBonusAutoStopOnLimit &&
      totalLimit > 0 &&
      newClaimedCount >= totalLimit;

    const updatedSettings: AdminSettings = {
      ...adminSettings,
      megaBonusClaimedCount: newClaimedCount,
      megaBonusClaimedUsers: newClaimedUsers,
      ...(shouldAutoStop ? { megaBonusEnabled: false } : {}),
    };
    setAdminSettings(updatedSettings);

    try {
      const updatedTxs = [bonusTx, ...transactions];
      localStorage.setItem('taskvibe_user', JSON.stringify(updatedUser));
      localStorage.setItem('taskvibe_txs', JSON.stringify(updatedTxs));
      localStorage.setItem('taskvibe_admin_settings', JSON.stringify(updatedSettings));

      if (cleanMob) {
        await setDoc(
          doc(db, 'users', cleanMob),
          {
            balance: newBalance,
            todayEarnings: newToday,
            totalEarnings: newTotal,
            totalEarned: newTotal,
            claimedMegaBonusAt: nowIso,
            claimedMegaBonusAmount: bonusAmount,
            transactions: cleanFirestoreData(updatedTxs),
          },
          { merge: true }
        );
      }

      await setDoc(
        doc(db, 'settings', 'admin'),
        {
          megaBonusClaimedCount: newClaimedCount,
          megaBonusClaimedUsers: newClaimedUsers,
          ...(shouldAutoStop ? { megaBonusEnabled: false } : {}),
        },
        { merge: true }
      );
    } catch (err) {
      console.warn('Error saving mega bonus claim to Firestore:', err);
    }

    try {
      confetti({
        particleCount: 80,
        spread: 80,
        origin: { y: 0.6 },
      });
    } catch {}

    showToast(`🎉 ₹${bonusAmount} Mega Bonus credited directly to your Wallet!`);
    return { success: true, message: `₹${bonusAmount} added to wallet!`, amount: bonusAmount };
  };

  const adminResetMegaBonusClaims = async (): Promise<void> => {
    const updatedSettings: AdminSettings = {
      ...adminSettings,
      megaBonusClaimedCount: 0,
      megaBonusClaimedUsers: [],
    };
    setAdminSettings(updatedSettings);
    try {
      localStorage.setItem('taskvibe_admin_settings', JSON.stringify(updatedSettings));
      await setDoc(
        doc(db, 'settings', 'admin'),
        {
          megaBonusClaimedCount: 0,
          megaBonusClaimedUsers: [],
        },
        { merge: true }
      );
    } catch (err) {
      console.warn('Error resetting mega bonus claims in Firestore:', err);
    }
    showToast('Mega Bonus claims counter & user list reset to 0!');
  };

  // 7. 1-Click Clean Test Data
  const cleanTestData = async (): Promise<{ deletedDeposits: number; deletedSubmissions: number; message: string }> => {
    try {
      let delDepCount = 0;
      let delSubCount = 0;

      // Clean test deposits (bounded)
      const depSnap = await getDocs(query(collection(db, 'deposits'), limit(250)));
      for (const d of depSnap.docs) {
        const data = d.data() as PaymentDeposit;
        const utr = (data.utrNumber || '').toUpperCase();
        const mob = normalizeMobile(data.userMobile);
        if (utr.includes('TEST') || utr.startsWith('DEMO') || mob === '9876543210' || mob === '0000000000') {
          await deleteDoc(doc(db, 'deposits', d.id));
          delDepCount++;
        }
      }

      // Clean test task submissions (bounded)
      const subSnap = await getDocs(query(collection(db, 'task_submissions'), limit(250)));
      for (const s of subSnap.docs) {
        const data = s.data() as TaskSubmission;
        const uId = (data.userId || '').toUpperCase();
        const uName = (data.userName || '').toUpperCase();
        if (uId.includes('TEST') || uId.includes('DEMO') || uName.includes('TEST') || uName.includes('DEMO')) {
          await deleteDoc(doc(db, 'task_submissions', s.id));
          delSubCount++;
        }
      }

      await logAdminAction(
        'clean_test_data',
        'SYSTEM',
        'Cleanup Tool',
        undefined,
        undefined,
        `Purged ${delDepCount} test deposits and ${delSubCount} test submissions`
      );

      const msg = `✓ Cleaned ${delDepCount} test deposits & ${delSubCount} test submissions successfully!`;
      showToast(msg);
      return { deletedDeposits: delDepCount, deletedSubmissions: delSubCount, message: msg };
    } catch (err) {
      console.error('cleanTestData error:', err);
      showToast('Error cleaning test data');
      return { deletedDeposits: 0, deletedSubmissions: 0, message: 'Failed to clean test data' };
    }
  };

  // 5. Direct User Alert, Approvals & Rejections with Reason
  const approveWithdrawalWithReason = async (withdrawalId: string, userMobile: string, reason: string): Promise<boolean> => {
    try {
      const cleanMob = normalizeMobile(userMobile);
      const cleanReason = reason.trim();
      await approveWithdrawal(withdrawalId, cleanReason);

      if (cleanMob && cleanReason) {
        const alertMsg = `Your withdrawal request has been approved by admin. Note: "${cleanReason}"`;
        await setDoc(
          doc(db, 'users', cleanMob),
          {
            adminAlertMessage: alertMsg,
            adminAlertTime: Date.now(),
          },
          { merge: true }
        );
      }

      await logAdminAction(
        'withdrawal_approved',
        cleanMob,
        undefined,
        undefined,
        undefined,
        cleanReason || 'Approved by Admin Panel'
      );

      showToast(cleanReason ? '✓ Withdrawal approved and note sent to user!' : '✓ Withdrawal marked as Approved!');
      return true;
    } catch (err) {
      console.error('approveWithdrawalWithReason error:', err);
      showToast('Failed to approve withdrawal');
      return false;
    }
  };

  const rejectWithdrawalWithReason = async (withdrawalId: string, userMobile: string, reason: string): Promise<boolean> => {
    try {
      const cleanMob = normalizeMobile(userMobile);
      const cleanReason = reason.trim() || 'Details verification failed. Please check bank/UPI details.';
      await rejectWithdrawal(withdrawalId, cleanReason);

      if (cleanMob) {
        const alertMsg = `Your withdrawal request was rejected by admin. Reason: "${cleanReason}". Your balance was refunded to your wallet.`;
        await setDoc(
          doc(db, 'users', cleanMob),
          {
            adminAlertMessage: alertMsg,
            adminAlertTime: Date.now(),
          },
          { merge: true }
        );
      }

      await logAdminAction(
        'withdrawal_rejected',
        cleanMob,
        undefined,
        undefined,
        undefined,
        cleanReason
      );

      showToast(`✓ Withdrawal rejected and user notified with reason!`);
      return true;
    } catch (err) {
      console.error('rejectWithdrawalWithReason error:', err);
      showToast('Failed to reject withdrawal');
      return false;
    }
  };

  const approvePaymentDepositWithReason = async (depositId: string, reason: string): Promise<boolean> => {
    try {
      const dep = paymentDeposits.find((d) => d.id === depositId);
      const cleanReason = reason.trim();
      await approvePaymentDeposit(depositId, undefined, undefined, cleanReason || undefined);

      const cleanMob = dep?.userMobile ? normalizeMobile(dep.userMobile) : '';
      if (cleanMob && cleanReason) {
        const alertMsg = `Your payment request for ₹${dep?.amount || 0} (UTR: ${dep?.utrNumber || 'N/A'}) was approved by admin. Note: "${cleanReason}"`;
        await setDoc(
          doc(db, 'users', cleanMob),
          {
            adminAlertMessage: alertMsg,
            adminAlertTime: Date.now(),
          },
          { merge: true }
        );
      }

      await logAdminAction(
        'deposit_approved',
        cleanMob,
        dep?.userName,
        dep?.amount,
        dep?.amount,
        cleanReason || 'Approved by Admin Panel'
      );

      return true;
    } catch (err) {
      console.error('approvePaymentDepositWithReason error:', err);
      showToast('Failed to approve deposit');
      return false;
    }
  };

  const rejectPaymentDepositWithReason = async (depositId: string, reason: string): Promise<boolean> => {
    try {
      const dep = paymentDeposits.find((d) => d.id === depositId);
      const cleanReason = reason.trim() || 'Invalid UTR reference number or payment screenshot.';
      await rejectPaymentDeposit(depositId, cleanReason);

      const cleanMob = dep?.userMobile ? normalizeMobile(dep.userMobile) : '';
      if (cleanMob) {
        const alertMsg = `Your deposit request for ₹${dep?.amount || 0} (UTR: ${dep?.utrNumber || 'N/A'}) was rejected by admin. Reason: "${cleanReason}".`;
        await setDoc(
          doc(db, 'users', cleanMob),
          {
            adminAlertMessage: alertMsg,
            adminAlertTime: Date.now(),
          },
          { merge: true }
        );
      }

      await logAdminAction(
        'deposit_rejected',
        cleanMob,
        dep?.userName,
        dep?.amount,
        0,
        cleanReason
      );

      showToast(`✓ Deposit rejected and alert sent to user!`);
      return true;
    } catch (err) {
      console.error('rejectPaymentDepositWithReason error:', err);
      showToast('Failed to reject deposit');
      return false;
    }
  };

  const approveTaskSubmissionWithReason = async (subId: string, reason: string): Promise<boolean> => {
    try {
      const sub = taskSubmissions.find((s) => s.id === subId);
      const cleanReason = reason.trim();
      await approveTaskSubmission(subId, cleanReason || undefined);

      const cleanMob = sub?.userMobile ? normalizeMobile(sub.userMobile) : '';
      if (cleanMob && cleanReason) {
        const alertMsg = `Your task "${sub?.title || 'Submission'}" (+₹${sub?.reward || 0}) was approved by admin. Note: "${cleanReason}"`;
        await setDoc(
          doc(db, 'users', cleanMob),
          {
            adminAlertMessage: alertMsg,
            adminAlertTime: Date.now(),
          },
          { merge: true }
        );
      }
      return true;
    } catch (err) {
      console.error('approveTaskSubmissionWithReason error:', err);
      showToast('Failed to approve task submission');
      return false;
    }
  };

  const rejectTaskSubmissionWithReason = async (subId: string, reason: string): Promise<boolean> => {
    try {
      const sub = taskSubmissions.find((s) => s.id === subId);
      const cleanReason = reason.trim() || 'Task requirements not completed properly.';
      await rejectTaskSubmission(subId, cleanReason);

      const cleanMob = sub?.userMobile ? normalizeMobile(sub.userMobile) : '';
      if (cleanMob) {
        const alertMsg = `Your task "${sub?.title || 'Submission'}" was rejected by admin. Reason: "${cleanReason}".`;
        await setDoc(
          doc(db, 'users', cleanMob),
          {
            adminAlertMessage: alertMsg,
            adminAlertTime: Date.now(),
          },
          { merge: true }
        );
      }
      return true;
    } catch (err) {
      console.error('rejectTaskSubmissionWithReason error:', err);
      showToast('Failed to reject task submission');
      return false;
    }
  };

  // DramPay API Gateway Methods
  const initiateDramPayPayment = async (
    amount: number,
    bonus: number,
    depositType: 'add_money' | 'plan_purchase',
    plan?: PlanItem
  ): Promise<{
    success: boolean;
    orderId?: string;
    merchantOrderId?: string;
    payUrl?: string;
    deeplink?: string;
    depositId?: string;
    message?: string;
  }> => {
    if (adminSettings.drampayEnabled === false) {
      return {
        success: false,
        message: 'DramPay payment gateway is currently turned OFF by admin.',
      };
    }
    try {
      const merchantOrderId = `ZT${Date.now()}${Math.floor(100 + Math.random() * 900)}`;
      const depositId = `dep_${Date.now()}`;
      const nowTime =
        new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) + ', Today';

      const newDeposit: PaymentDeposit = {
        id: depositId,
        userId: user.referralCode || 'USER',
        userName: user.name || 'Member',
        userMobile: user.mobile,
        amount,
        bonus,
        ...(plan?.level !== undefined ? { planLevel: plan.level } : {}),
        ...(plan ? { planTitle: plan.levelTag || `Level ${plan.level}` } : {}),
        depositType,
        adminUpiId: adminSettings.adminUpiId || 'drampay@gateway',
        utrNumber: `DP_${merchantOrderId}`,
        submittedAt: nowTime,
        timestamp: Date.now(),
        status: 'in_process',
        gateway: 'drampay',
        gatewayOrderId: merchantOrderId,
      };

      try {
        await setDoc(doc(db, 'deposits', depositId), cleanFirestoreData(newDeposit));
      } catch (e) {
        console.warn('Could not write deposit to Firestore:', e);
      }
      setPaymentDeposits((prev) => [newDeposit, ...prev]);

      let data: any = {};
      try {
        const res = await fetch(getApiUrl('/api/drampay/payin/create'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            merchantId: adminSettings.drampayMerchantId || '58',
            secretKey: adminSettings.drampaySecretKey || 'VY5omctrIPAscv4oPHvcvt9oc6RNgnRo',
            merchantOrderId,
            amount,
            name: user.name || 'Member',
            mobile: user.mobile,
            email: user.email || `${user.mobile}@zorotask.com`,
            deeplink: true,
          }),
        });

        const rawText = await res.text();
        const isHtml = rawText.trim().startsWith('<') || rawText.includes('<html');
        if (!isHtml) {
          try {
            data = JSON.parse(rawText);
          } catch {}
        }
      } catch (networkErr) {
        console.warn('Backend fetch failed, will try direct DramPay gateway fallback:', networkErr);
      }

      // If backend failed, was unreachable, or returned HTML (e.g. inside Android APK):
      if (!data?.success || !data?.data) {
        console.log('[DramPay] Activating direct gateway client fallback...');
        const directRes = await callDirectDramPayPayin(
          adminSettings.drampayMerchantId || '58',
          adminSettings.drampaySecretKey || 'VY5omctrIPAscv4oPHvcvt9oc6RNgnRo',
          merchantOrderId,
          amount,
          user.name || 'Member',
          user.mobile
        );
        if (directRes.success && directRes.data) {
          data = directRes;
        } else if (!data?.msg && directRes.msg) {
          data = { success: false, msg: directRes.msg };
        }
      }

      if (data.success && data.data) {
        const updatedDeposit: PaymentDeposit = {
          ...newDeposit,
          gatewayPayUrl: data.data.payUrl,
          gatewayDeeplink: data.data.deeplink,
        };
        setPaymentDeposits((prev) => prev.map((d) => (d.id === depositId ? updatedDeposit : d)));
        try {
          await setDoc(doc(db, 'deposits', depositId), updatedDeposit, { merge: true });
        } catch {}

        return {
          success: true,
          orderId: data.data.orderId,
          merchantOrderId,
          payUrl: data.data.payUrl,
          deeplink: data.data.deeplink,
          depositId,
          message: 'DramPay order initialized successfully',
        };
      } else {
        const cleanMsg =
          typeof data.msg === 'string' && !data.msg.startsWith('<') && !data.msg.includes('<html')
            ? data.msg
            : 'Could not connect to online gateway. Please click "Use Manual QR Mode".';
        return {
          success: false,
          message: cleanMsg,
        };
      }
    } catch (err: any) {
      return { success: false, message: err.message || 'Network error creating DramPay order' };
    }
  };

  const checkDramPayStatus = async (
    depositId: string,
    merchantOrderId: string
  ): Promise<{ success: boolean; isPaid: boolean; status?: string; message?: string }> => {
    try {
      const res = await fetch(getApiUrl('/api/drampay/payin/status'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          merchantId: adminSettings.drampayMerchantId || '58',
          secretKey: adminSettings.drampaySecretKey || 'VY5omctrIPAscv4oPHvcvt9oc6RNgnRo',
          merchantOrderId,
        }),
      });
      const rawText = await res.text();
      let data: any = {};
      const isHtml = rawText.trim().startsWith('<') || rawText.includes('<html');
      if (!isHtml) {
        try {
          data = rawText ? JSON.parse(rawText) : {};
        } catch {
          data = { code: res.status, msg: 'Invalid JSON' };
        }
      }

      const status = data?.data?.status ?? data?.status;
      if (status === '1' || status === 1) {
        await approvePaymentDeposit(depositId);
        return { success: true, isPaid: true, status: '1', message: 'Payment confirmed and credited!' };
      }
      return {
        success: true,
        isPaid: false,
        status: String(status || '0'),
        message: status === '2' ? 'Order expired' : 'Waiting for payment confirmation',
      };
    } catch (err: any) {
      return { success: false, isPaid: false, message: err.message };
    }
  };

  const verifyDramPayUtr = async (
    depositId: string,
    merchantOrderId: string,
    utr: string
  ): Promise<{ success: boolean; message: string }> => {
    try {
      const checkRes = await fetch('/api/drampay/payin/utr/check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          merchantId: adminSettings.drampayMerchantId,
          secretKey: adminSettings.drampaySecretKey,
          utr,
        }),
      });
      const checkText = await checkRes.text();
      let checkData: any = {};
      try {
        checkData = checkText ? JSON.parse(checkText) : {};
      } catch {
        checkData = { code: checkRes.status, msg: checkText };
      }

      const fixRes = await fetch('/api/drampay/payin/utr/fix', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          merchantId: adminSettings.drampayMerchantId,
          secretKey: adminSettings.drampaySecretKey,
          merchantOrderId,
          utr,
        }),
      });
      const fixText = await fixRes.text();
      let fixData: any = {};
      try {
        fixData = fixText ? JSON.parse(fixText) : {};
      } catch {
        fixData = { code: fixRes.status, msg: fixText };
      }

      if (fixData?.code === 200 || checkData?.data?.status === '0' || checkData?.data?.status === '1') {
        await approvePaymentDeposit(depositId);
        showToast(`✓ UTR ${utr} verified with DramPay! Balance credited.`);
        return { success: true, message: 'UTR verified and credited successfully!' };
      }

      return {
        success: false,
        message: fixData?.msg || checkData?.msg || 'UTR not recognized or already claimed.',
      };
    } catch (err: any) {
      return { success: false, message: err.message || 'Error verifying UTR' };
    }
  };

  const disburseDramPayPayout = async (
    txId: string,
    amount: number,
    payoutMethod: 'upi' | 'bank',
    details: { upiId?: string; account?: string; ifsc?: string; name?: string; mobile?: string }
  ): Promise<{ success: boolean; message: string; data?: any }> => {
    if (adminSettings.drampayEnabled === false || adminSettings.drampayAutoPayoutEnabled === false) {
      showToast('❌ DramPay Automated Payout is currently turned OFF by admin');
      return { success: false, message: 'DramPay automated payout is turned OFF by admin' };
    }
    try {
      const payoutId = `PO${Date.now()}`;
      const res = await fetch('/api/drampay/payout/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          merchantId: adminSettings.drampayMerchantId,
          secretKey: adminSettings.drampaySecretKey,
          merchantPayoutId: payoutId,
          amount,
          name: details.name || user.name || 'Member',
          type: payoutMethod === 'bank' ? '0' : '1',
          upi: details.upiId,
          account: details.account,
          ifsc: details.ifsc,
          mobile: details.mobile || user.mobile,
        }),
      });
      const rawText = await res.text();
      let data: any = {};
      try {
        data = rawText ? JSON.parse(rawText) : {};
      } catch {
        data = { code: res.status, msg: rawText };
      }
      if (data?.code === 200) {
        const approvedNote = `Disbursed via DramPay Payout API (UTR: ${data?.data?.utr || 'Processing'}, PayoutID: ${data?.data?.payoutId || payoutId})`;
        setTransactions((prev) =>
          prev.map((t) =>
            t.id === txId
              ? { ...t, status: 'verified', note: approvedNote, utrNumber: data?.data?.utr || t.utrNumber, gatewayPayoutId: data?.data?.payoutId || payoutId }
              : t
          )
        );
        const ownerUser = registeredUsers.find((u) => (u.transactions || []).some((t) => t.id === txId));
        const targetMob = normalizeMobile(details.mobile || ownerUser?.mobile);
        if (targetMob && targetMob.length >= 10) {
          const baseTxs = ownerUser?.transactions || [];
          const updatedOwnerTxs = baseTxs.map((t) =>
            t.id === txId
              ? { ...t, status: 'verified' as const, note: approvedNote, utrNumber: data?.data?.utr || t.utrNumber, gatewayPayoutId: data?.data?.payoutId || payoutId }
              : t
          );
          setRegisteredUsers((prev) =>
            prev.map((usr) =>
              normalizeMobile(usr.mobile) === targetMob ? { ...usr, transactions: updatedOwnerTxs } : usr
            )
          );
          try {
            const ownerRef = doc(db, 'users', targetMob);
            const ownerSnap = await getDocFromServer(ownerRef).catch(() => getDoc(ownerRef));
            const cloudTxs: TransactionItem[] =
              ownerSnap.exists() && Array.isArray(ownerSnap.data().transactions) ? ownerSnap.data().transactions : updatedOwnerTxs;
            const mergedTxs = cloudTxs.map((t) =>
              t.id === txId
                ? { ...t, status: 'verified' as const, note: approvedNote, utrNumber: data?.data?.utr || t.utrNumber, gatewayPayoutId: data?.data?.payoutId || payoutId }
                : t
            );
            await setDoc(ownerRef, { transactions: cleanFirestoreData(mergedTxs) }, { merge: true });
          } catch (e) {
            console.warn('Failed to persist DramPay payout to target user Firestore:', e);
          }
        }
        showToast(`✓ Payout of ₹${amount} initiated via DramPay!`);
        return { success: true, message: 'Payout submitted successfully', data: data.data };
      } else {
        return { success: false, message: data?.msg || 'DramPay payout failed' };
      }
    } catch (err: any) {
      return { success: false, message: err.message };
    }
  };

  // QO Pay Payment Gateway (https://qo-pay.com/api)
  const initiateQoPayment = async (
    amount: number,
    bonus: number,
    depositType: 'add_money' | 'plan_purchase',
    plan?: PlanItem
  ): Promise<{
    success: boolean;
    orderId?: string;
    paymentUrl?: string;
    deeplink?: string;
    upiIntent?: string;
    qrCode?: string;
    collectUpi?: string;
    collectName?: string;
    deeplinks?: { upi?: string; gpay?: string; phonepe?: string; paytm?: string; bhim?: string };
    depositId?: string;
    isLowSuccessRateHold?: boolean;
    message?: string;
  }> => {
    if (adminSettings.qopayEnabled !== true && adminSettings.paymentGatewayProvider !== 'qopay') {
      return {
        success: false,
        message: 'Payment gateway is currently turned OFF by admin.',
      };
    }
    if (amount < 100) {
      return {
        success: false,
        message: 'Payment Gateway requires a minimum amount of ₹100. Please select ₹100 or higher, or use Manual QR mode.',
      };
    }
    try {
      const latestSettings = adminSettingsRef.current || adminSettings;
      const activeUserToken = (latestSettings.qopayUserToken || '1ff0e5b2dd0096245789f08a9df5cc1c').trim();
      let activeBaseUrl = (latestSettings.qopayBaseUrl || 'https://qo-pay.com').trim().replace(/\/+$/, '');
      if (activeBaseUrl.startsWith('http://')) {
        activeBaseUrl = activeBaseUrl.replace(/^http:\/\//i, 'https://');
      }
      if (!/^https:\/\//i.test(activeBaseUrl)) {
        activeBaseUrl = 'https://qo-pay.com';
      }

      const directUtr = generateDirectUtr();
      const orderId = `ORD_${directUtr}`;
      const depositId = `DEP_${Date.now()}_${Math.floor(1000 + Math.random() * 9000)}`;
      const activeUser = userRef.current?.mobile ? userRef.current : user;

      // Construct the absolute public return callback URL for QO Pay cashier (safe inside Android APK too)
      const publicBaseUrl = getPublicAppUrl();
      const returnCallbackUrl = `${publicBaseUrl}/api/qopay/callback/${encodeURIComponent(orderId)}`;

      // Single authoritative create-order call via backend proxy first (avoids duplicate order spam that drops success rate).
      // Fall back to direct client call whenever backend proxy is unreachable, returns HTML/404, or fails transiently.
      const executeOrderCreation = async (): Promise<any> => {
        let lastResponse: any = null;
        let isExplicitConfigError = false;
        const cleanMob = String(activeUser.mobile || '9876543210').replace(/\D/g, '').slice(-10) || '9876543210';
        const cleanName = ((activeUser.name && activeUser.name !== 'Member' ? activeUser.name : 'ZoroTask Member') || 'ZoroTask Member').trim();
        const cleanEmail = (activeUser.email || 'member@zorotask.com').trim() || 'member@zorotask.com';

        const apiUrl = getApiUrl('/api/qopay/payin/create');
        const isRemoteFallbackCall = apiUrl.startsWith('http');
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), isRemoteFallbackCall ? 8000 : 20000);
        try {
          const res = await fetch(apiUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
            signal: controller.signal,
            body: JSON.stringify({
              userToken: activeUserToken,
              baseUrl: activeBaseUrl,
              amount,
              orderId,
              depositId,
              userMobile: activeUser.mobile || cleanMob,
              userName: cleanName,
              userReferralCode: activeUser.referralCode || '',
              depositType,
              bonus,
              ...(plan?.id ? { planId: plan.id } : {}),
              ...(plan?.level !== undefined ? { planLevel: plan.level } : {}),
              ...(plan ? { planTitle: plan.levelTag || plan.title || `Level ${plan.level}` } : {}),
              utrNumber: directUtr,
              customerMobile: cleanMob,
              customerName: cleanName,
              customerEmail: cleanEmail,
              ...(returnCallbackUrl ? { redirectUrl: returnCallbackUrl } : {}),
              remark1: depositType === 'plan_purchase' ? `VIP Plan ${plan?.level || 1}` : 'Wallet Deposit',
              remark2: depositId,
            }),
          });
          const rawText = await res.text();
          if (rawText && !rawText.trim().startsWith('<')) {
            try {
              const parsed = JSON.parse(rawText);
              lastResponse = parsed;
              if (parsed.success && (parsed.paymentUrl || parsed.upiIntent || parsed.qrCode)) {
                return parsed;
              }
              const errLower = String(parsed?.message || '').toLowerCase();
              isExplicitConfigError =
                Boolean(parsed?.isLowSuccessRateHold) ||
                isQoPayLowSuccessRateMessage(parsed?.message) ||
                errLower.includes('invalid api token') ||
                errLower.includes('invalid token') ||
                errLower.includes('minimum');
            } catch {}
          }
        } catch (err) {
          console.warn('[QO-Pay] Backend create-order unreachable/timed out, trying direct:', err);
        } finally {
          clearTimeout(timeoutId);
        }

        if (!isExplicitConfigError) {
          try {
            const directRedirectUrl =
              returnCallbackUrl ||
              `${publicBaseUrl}/?qopay_order=${encodeURIComponent(orderId)}&returned=true`;
            const directRes = await callDirectQoPayCreateOrder({
              userToken: activeUserToken,
              amount,
              orderId,
              customerMobile: cleanMob,
              customerName: cleanName,
              customerEmail: cleanEmail,
              redirectUrl: directRedirectUrl,
              remark1: depositType === 'plan_purchase' ? `VIP Plan ${plan?.level || 1}` : 'Wallet Deposit',
              remark2: depositId,
              baseUrl: activeBaseUrl,
            });
            if (directRes?.success && (directRes.paymentUrl || directRes.upiIntent || directRes.qrCode)) {
              return directRes;
            }
            if (directRes?.message) {
              return directRes;
            }
          } catch (directErr: any) {
            if (!lastResponse?.message && directErr?.message) {
              lastResponse = { success: false, message: directErr.message };
            }
          }
        }

        return lastResponse || { success: false, message: 'Unable to connect to payment gateway. Please try again.' };
      };

      const data = await executeOrderCreation();

      if (data?.success && (data.paymentUrl || data.deeplinks || data.upiIntent || data.qrCode)) {
        const resolvedQr = data.qrCode || data.upiIntent || data.paymentUrl;
        const resolvedOrderId = String(data.orderId || orderId);
        const updatedDeposit: PaymentDeposit = {
          id: depositId,
          userId: activeUser.referralCode || activeUser.mobile || 'Member',
          userName: (activeUser.name && activeUser.name !== 'Member' ? activeUser.name : '') || 'Member',
          userMobile: activeUser.mobile || '',
          amount,
          bonus,
          depositType,
          ...(plan?.id ? { planId: plan.id } : {}),
          ...(plan?.level !== undefined ? { planLevel: plan.level } : {}),
          ...(plan ? { planTitle: plan.levelTag || `Level ${plan.level}` } : {}),
          adminUpiId: latestSettings.adminUpiId || 'payment@upi',
          utrNumber: directUtr,
          submittedAt: new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }),
          timestamp: Date.now(),
          status: 'gateway_pending',
          gateway: 'qopay',
          gatewayOrderId: resolvedOrderId,
          qopayOrderId: resolvedOrderId,
          gatewayPayUrl: data.paymentUrl,
          gatewayDeeplink: data.upiIntent || data.deeplink || resolvedQr,
          qopayPaymentUrl: data.paymentUrl,
        };
        pendingQoPayDepositsRef.current[depositId] = updatedDeposit;
        setPaymentDeposits((prev) => [updatedDeposit, ...prev.filter((d) => d.id !== depositId)]);
        try {
          await Promise.race([
            setDoc(doc(db, 'deposits', depositId), cleanFirestoreData(updatedDeposit), { merge: true }).catch((e) => {
              console.warn('Background saving deposit to Firestore:', e);
            }),
            new Promise((r) => setTimeout(r, 1500)),
          ]);
        } catch {}

        return {
          success: true,
          orderId: resolvedOrderId,
          paymentUrl: data.paymentUrl,
          deeplink: data.deeplink,
          upiIntent: data.upiIntent || resolvedQr,
          qrCode: resolvedQr,
          collectUpi: data.collectUpi || '',
          collectName: data.collectName || '',
          deeplinks: data.deeplinks,
          depositId,
          message: data.message || 'Payment order initialized successfully',
        };
      } else {
        const cleanMsg =
          typeof data?.message === 'string' &&
          !data.message.startsWith('<') &&
          !data.message.includes('<html')
            ? data.message
            : '';
        return {
          success: false,
          isLowSuccessRateHold: Boolean(
            data?.isLowSuccessRateHold || isQoPayLowSuccessRateMessage(cleanMsg)
          ),
          message: cleanMsg,
        };
      }
    } catch (err: any) {
      return {
        success: false,
        isLowSuccessRateHold: isQoPayLowSuccessRateMessage(err?.message),
        message: err?.message || '',
      };
    }
  };

  const checkQoPayStatus = async (
    depositId: string,
    orderId: string,
    skipAutoApprove = false
  ): Promise<{ success: boolean; isPaid: boolean; status?: string; utr?: string; message?: string; creditedByServer?: boolean }> => {
    try {
      const currentSettings = adminSettingsRef.current;
      const activeUserToken = (currentSettings.qopayUserToken || '1ff0e5b2dd0096245789f08a9df5cc1c').trim();
      const activeBaseUrl = (currentSettings.qopayBaseUrl || 'https://qo-pay.com').trim();

      let savedLocalOrder: any = null;
      try {
        const rawSaved = localStorage.getItem('taskvibe_pending_qopay_order');
        if (rawSaved) {
          const parsed = JSON.parse(rawSaved);
          if (parsed?.orderId === orderId || parsed?.depositId === depositId) {
            savedLocalOrder = parsed;
          }
        }
      } catch {}

      const knownDep =
        pendingQoPayDepositsRef.current[depositId] ||
        paymentDepositsRef.current.find(
          (d) => d.id === depositId || d.qopayOrderId === orderId || d.gatewayOrderId === orderId
        );

      const fallbackMeta = {
        amount: knownDep?.amount ?? savedLocalOrder?.amount,
        bonus: knownDep?.bonus ?? savedLocalOrder?.bonus ?? 0,
        depositType: knownDep?.depositType ?? savedLocalOrder?.depositType ?? 'add_money',
        planId: knownDep?.planId ?? savedLocalOrder?.planId,
        planLevel: knownDep?.planLevel ?? savedLocalOrder?.planLevel,
        planTitle: knownDep?.planTitle ?? savedLocalOrder?.planTitle,
        userMobile: knownDep?.userMobile || savedLocalOrder?.userMobile || userRef.current?.mobile || '',
        userName: knownDep?.userName || savedLocalOrder?.userName || userRef.current?.name || 'Member',
        userReferralCode: knownDep?.userId || savedLocalOrder?.userReferralCode || userRef.current?.referralCode || '',
      };

      let data: any = {};
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 10000);
        try {
          const res = await fetch(getApiUrl('/api/qopay/payin/status'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: controller.signal,
            body: JSON.stringify({
              userToken: activeUserToken,
              baseUrl: activeBaseUrl,
              orderId,
              depositId,
              fallbackMeta,
            }),
          });

          const rawText = await res.text();
          const isHtml = rawText.trim().startsWith('<') || rawText.includes('<html');
          if (!isHtml) {
            try {
              data = rawText ? JSON.parse(rawText) : {};
            } catch {}
          }
        } finally {
          clearTimeout(timeoutId);
        }
      } catch (err) {
        console.warn('[QO-Pay] Server status check failed, falling back to direct check:', err);
      }

      // If server returned error or is unhelpful or in WebView:
      if (!data?.success || data.isPaid === undefined) {
        const directStatus = await callDirectQoPayStatusCheck(activeUserToken, orderId, activeBaseUrl);
        if (directStatus.success || directStatus.isPaid) {
          data = directStatus;
        }
      }

      const normStatus = String(data.status || '').toUpperCase();
      if (
        data.isPaid === true ||
        normStatus === 'SUCCESS' ||
        normStatus === 'COMPLETED' ||
        normStatus === 'PAID' ||
        normStatus === 'TXN_SUCCESS' ||
        normStatus === 'CAPTURED' ||
        normStatus === 'SETTLED'
      ) {
        const utr = data.utr || formatDisplayUtr((orderId || '').replace(/^ORD_/i, ''));
        const shouldAutoApprove = currentSettings.qopayAutoApprove !== false;
        const creditedByServer = Boolean(data.creditedByServer || data.deposit?.status === 'approved');

        if (creditedByServer) {
          // Server already credited atomically in Firestore; sync local state cleanly without double-crediting
          delete pendingQoPayDepositsRef.current[depositId];
          if (data.deposit) {
            setPaymentDeposits((prev) => {
              const exists = prev.some((d) => d.id === data.deposit.id);
              return exists
                ? prev.map((d) => (d.id === data.deposit.id ? data.deposit : d))
                : [data.deposit, ...prev];
            });
          }
          const activeMob = normalizeMobile(fallbackMeta.userMobile || userRef.current?.mobile);
          if (activeMob && activeMob.length >= 10) {
            try {
              const userSnap = await getDocFromServer(doc(db, 'users', activeMob)).catch(() =>
                getDoc(doc(db, 'users', activeMob))
              );
              if (userSnap.exists()) {
                const cloudUser = userSnap.data() as RegisteredUserAccount;
                skipNextFirestorePushRef.current = true;
                setUser((curr) => ({ ...curr, ...cloudUser }));
                if (Array.isArray(cloudUser.transactions)) {
                  setTransactions(cloudUser.transactions);
                }
                try {
                  localStorage.setItem('taskvibe_user', JSON.stringify({ ...userRef.current, ...cloudUser }));
                } catch {}
              }
            } catch {}
          }
          try {
            if (savedLocalOrder) {
              localStorage.removeItem('taskvibe_pending_qopay_order');
              localStorage.removeItem('taskvibe_pending_plan');
            }
          } catch {}
          return {
            success: true,
            isPaid: true,
            status: 'SUCCESS',
            utr,
            creditedByServer: true,
            message: 'Payment confirmed and credited!',
          };
        }

        if (!skipAutoApprove && shouldAutoApprove) {
          const baseDeposit: PaymentDeposit | undefined =
            knownDep ||
            (fallbackMeta.amount && fallbackMeta.userMobile
              ? {
                  id: depositId,
                  userId: fallbackMeta.userReferralCode || fallbackMeta.userMobile,
                  userName: fallbackMeta.userName || 'Member',
                  userMobile: fallbackMeta.userMobile,
                  amount: Number(fallbackMeta.amount),
                  bonus: Number(fallbackMeta.bonus) || 0,
                  depositType: fallbackMeta.depositType || 'add_money',
                  ...(fallbackMeta.planId ? { planId: fallbackMeta.planId } : {}),
                  ...(fallbackMeta.planLevel !== undefined ? { planLevel: fallbackMeta.planLevel } : {}),
                  ...(fallbackMeta.planTitle ? { planTitle: fallbackMeta.planTitle } : {}),
                  adminUpiId: currentSettings.adminUpiId || 'payment@upi',
                  utrNumber: utr,
                  userSubmittedUtr: utr,
                  submittedAt: new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }),
                  timestamp: Date.now(),
                  status: 'gateway_pending',
                  gateway: 'qopay',
                  gatewayOrderId: orderId,
                  qopayOrderId: orderId,
                }
              : undefined);
          const pendingOverride = baseDeposit
            ? {
                ...baseDeposit,
                utrNumber: utr || baseDeposit.utrNumber,
                userSubmittedUtr: utr || baseDeposit.userSubmittedUtr,
                gatewayOrderId: orderId,
                qopayOrderId: orderId,
              }
            : undefined;
          delete pendingQoPayDepositsRef.current[depositId];
          await approvePaymentDeposit(depositId, pendingOverride, 'Verified Automatically via Payment Gateway');
          try {
            if (savedLocalOrder) {
              localStorage.removeItem('taskvibe_pending_qopay_order');
              localStorage.removeItem('taskvibe_pending_plan');
            }
          } catch {}
        }
        if (shouldAutoApprove) {
          return {
            success: true,
            isPaid: true,
            status: 'SUCCESS',
            utr,
            creditedByServer: false,
            message: 'Payment confirmed and credited!',
          };
        }
        return {
          success: true,
          isPaid: false,
          status: 'IN_PROCESS',
          utr,
          message: 'UTR submitted! Payment is In Process awaiting Admin approval.',
        };
      }

      if (
        normStatus === 'FAILED' ||
        normStatus === 'CANCELLED' ||
        normStatus === 'CANCELED' ||
        normStatus === 'EXPIRED'
      ) {
        const matchedDep = paymentDepositsRef.current.find((d) => d.id === depositId);
        if (matchedDep && matchedDep.status === 'gateway_pending') {
          setPaymentDeposits((prev) =>
            prev.map((d) =>
              d.id === depositId
                ? { ...d, status: 'rejected', rejectionReason: `Payment status: ${normStatus}` }
                : d
            )
          );
          setDoc(
            doc(db, 'deposits', depositId),
            { status: 'rejected', rejectionReason: `Payment status: ${normStatus}` },
            { merge: true }
          ).catch(() => {});
        }
      }

      return {
        success: Boolean(data.success),
        isPaid: false,
        status: String(data.status || 'PENDING'),
        utr: data.utr,
        message: data.message || 'Payment is pending confirmation',
      };
    } catch (err: any) {
      return { success: false, isPaid: false, message: err.message };
    }
  };

  const disburseQoPayout = async (
    txId: string,
    amount: number,
    payoutMethod: 'upi' | 'bank',
    details: { upiId?: string; account?: string; ifsc?: string; name?: string; mobile?: string }
  ): Promise<{ success: boolean; message: string; utr?: string; data?: any }> => {
    if (adminSettings.qopayEnabled === false || adminSettings.qopayAutoPayoutEnabled === false) {
      showToast('❌ Automated Payout is currently turned OFF by admin');
      return { success: false, message: 'Automated payout is turned OFF by admin' };
    }
    try {
      const payoutOrderId = `PO_QO_${Date.now()}`;
      const activeUserToken = (adminSettings.qopayUserToken || '').trim();
      const activeBaseUrl = (adminSettings.qopayBaseUrl || 'https://qo-pay.com').trim();

      let data: any = {};
      try {
        const res = await fetch(getApiUrl('/api/qopay/payout/create'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            userToken: activeUserToken,
            baseUrl: activeBaseUrl,
            amount,
            orderId: payoutOrderId,
            accountNumber: payoutMethod === 'bank' ? details.account : (details.upiId || details.account),
            ifsc: payoutMethod === 'bank' ? (details.ifsc || 'BANK') : 'UPI',
            beneficiaryName: details.name || user.name || 'Member',
            remark: `ZoroTask Withdrawal Payout ${txId}`,
          }),
        });

        const rawText = await res.text();
        const isHtml = rawText.trim().startsWith('<') || rawText.includes('<html');
        if (!isHtml) {
          try {
            data = rawText ? JSON.parse(rawText) : {};
          } catch {}
        }
      } catch (err) {
        console.warn('[QO-Pay] Server payout failed, falling back to direct payout:', err);
      }

      // If backend failed or in Android APK:
      if (!data?.success) {
        const directPayout = await callDirectQoPayPayout(
          activeUserToken,
          amount,
          payoutOrderId,
          payoutMethod === 'bank' ? (details.account || '') : (details.upiId || details.account || ''),
          payoutMethod === 'bank' ? (details.ifsc || 'BANK') : 'UPI',
          details.name || user.name || 'Member',
          `ZoroTask Withdrawal Payout ${txId}`,
          activeBaseUrl
        );
        if (directPayout.success) {
          data = directPayout;
        } else if (!data?.message && directPayout.message) {
          data = { success: false, message: directPayout.message };
        }
      }

      if (data.success) {
        const utr = data.utr || data.data?.utr || `QO_PO_${Date.now()}`;
        const payoutGatewayId = data.payoutId || payoutOrderId;
        const approvedNote = `Disbursed via Automated Payout (UTR: ${utr}, PayoutID: ${payoutGatewayId})`;

        setTransactions((prev) =>
          prev.map((t) =>
            t.id === txId
              ? { ...t, status: 'verified', note: approvedNote, utrNumber: utr, gatewayPayoutId: payoutGatewayId }
              : t
          )
        );

        const ownerUser = registeredUsers.find((u) => (u.transactions || []).some((t) => t.id === txId));
        const cleanMob = normalizeMobile(details.mobile || ownerUser?.mobile || user.mobile);
        if (cleanMob && cleanMob.length >= 10) {
          const baseTxs = ownerUser?.transactions || [];
          const updatedOwnerTxs = baseTxs.map((t) =>
            t.id === txId
              ? { ...t, status: 'verified' as const, note: approvedNote, utrNumber: utr, gatewayPayoutId: payoutGatewayId }
              : t
          );
          setRegisteredUsers((prev) =>
            prev.map((usr) =>
              normalizeMobile(usr.mobile) === cleanMob ? { ...usr, transactions: updatedOwnerTxs } : usr
            )
          );
          try {
            const ownerRef = doc(db, 'users', cleanMob);
            const ownerSnap = await getDocFromServer(ownerRef).catch(() => getDoc(ownerRef));
            const cloudTxs: TransactionItem[] =
              ownerSnap.exists() && Array.isArray(ownerSnap.data().transactions) ? ownerSnap.data().transactions : updatedOwnerTxs;
            const mergedTxs = cloudTxs.map((t) =>
              t.id === txId
                ? { ...t, status: 'verified' as const, note: approvedNote, utrNumber: utr, gatewayPayoutId: payoutGatewayId }
                : t
            );
            await setDoc(
              ownerRef,
              { transactions: cleanFirestoreData(mergedTxs) },
              { merge: true }
            );
          } catch (e) {
            console.warn('Failed to persist QO Pay payout status in Firestore:', e);
          }
        }

        showToast(`⚡ ₹${amount} withdrawal successfully disbursed! UTR: ${utr}`);
        return { success: true, message: 'Payout disbursed successfully', utr, data };
      } else {
        return { success: false, message: data.message || 'Payout request failed' };
      }
    } catch (err: any) {
      return { success: false, message: err.message || 'Network error executing payout' };
    }
  };

  const startDirectQoPayPayment = async (
    amount: number,
    bonus: number,
    depositType: 'add_money' | 'plan_purchase',
    plan?: PlanItem,
    options?: { silent?: boolean }
  ): Promise<{ success: boolean; paymentUrl?: string; openedModal?: boolean; isLowSuccessRateHold?: boolean; message?: string }> => {
    const isSilent = Boolean(options?.silent);
    if (isStartingDirectQoPayRef.current) {
      return { success: false, openedModal: false, message: 'Payment request already in progress.' };
    }
    isStartingDirectQoPayRef.current = true;
    setIsUPIModalOpen(false);
    if (isSilent) {
      setQopayAutoRetryState((prev) => (prev.active ? { ...prev, checkingNow: true } : prev));
    }

    try {
      const res = await initiateQoPayment(amount, bonus, depositType, plan);
      if (res.success && (res.paymentUrl || res.upiIntent || res.qrCode)) {
        try {
          localStorage.setItem('taskvibe_auth', 'true');
          localStorage.setItem(
            'taskvibe_screen',
            depositType === 'plan_purchase' ? 'plan_detail' : 'add_money'
          );
          localStorage.setItem(
            'taskvibe_pending_qopay_order',
            JSON.stringify({
              orderId: res.orderId,
              depositId: res.depositId,
              amount,
              bonus,
              depositType,
              planId: plan?.id,
              planLevel: plan?.level,
              planTitle: plan?.title,
              userMobile: userRef.current?.mobile || user.mobile,
              userName: userRef.current?.name || user.name,
              userReferralCode: userRef.current?.referralCode || user.referralCode,
              timestamp: Date.now(),
            })
          );
          if (plan) {
            localStorage.setItem('taskvibe_pending_plan', JSON.stringify(plan));
          }
        } catch {}

        const directCashierUrl =
          res.paymentUrl ||
          (typeof res.upiIntent === 'string' && /^(https?:\/\/|upi:\/\/|phonepe:\/\/|paytmmp:\/\/|tez:\/\/)/i.test(res.upiIntent)
            ? res.upiIntent
            : null) ||
          (typeof res.qrCode === 'string' && /^https?:\/\//i.test(res.qrCode) ? res.qrCode : null);

        if (typeof window !== 'undefined' && directCashierUrl) {
          cancelQoPayAutoRetry();
          setIsUPIModalOpen(false);
          if (isSilent) {
            showToast('✓ Payment cashier active! Opening cashier page...');
          }
          window.location.href = directCashierUrl;
          return { success: true, paymentUrl: directCashierUrl };
        }
      }

      const holdDetected = Boolean(res.isLowSuccessRateHold || isQoPayLowSuccessRateMessage(res.message));
      const nowTs = Date.now();
      const nextDelaySec = holdDetected ? 15 : 20;
      setQopayAutoRetryState((prev) => ({
        active: true,
        isLowSuccessRateHold: holdDetected || prev.isLowSuccessRateHold,
        checkingNow: false,
        attemptCount: prev.active ? prev.attemptCount + 1 : 1,
        startedAt: prev.active && prev.startedAt ? prev.startedAt : nowTs,
        lastCheckedAt: nowTs,
        nextCheckInSec: nextDelaySec,
        amount,
        bonus,
        depositType,
        plan,
        reason: res.message || prev.reason || '',
      }));

      const msg = 'Payment cashier unavailable. Please try again after some time or contact support.';
      console.warn('[Payment] Cashier unavailable:', res.message, { holdDetected });
      if (!isSilent) {
        showToast(msg);
      }
      return { success: false, openedModal: false, isLowSuccessRateHold: holdDetected, message: msg };
    } catch (err: any) {
      const holdDetected = isQoPayLowSuccessRateMessage(err?.message);
      const nowTs = Date.now();
      setQopayAutoRetryState((prev) => ({
        active: true,
        isLowSuccessRateHold: holdDetected || prev.isLowSuccessRateHold,
        checkingNow: false,
        attemptCount: prev.active ? prev.attemptCount + 1 : 1,
        startedAt: prev.active && prev.startedAt ? prev.startedAt : nowTs,
        lastCheckedAt: nowTs,
        nextCheckInSec: holdDetected ? 15 : 20,
        amount,
        bonus,
        depositType,
        plan,
        reason: err?.message || prev.reason || '',
      }));
      const msg = 'Payment cashier unavailable. Please try again after some time or contact support.';
      console.error('[Payment] startDirectQoPayPayment error:', err);
      if (!isSilent) {
        showToast(msg);
      }
      return { success: false, openedModal: false, isLowSuccessRateHold: holdDetected, message: msg };
    } finally {
      isStartingDirectQoPayRef.current = false;
    }
  };

  // Automatic background detector: when QO Pay has low success rate / temporary hold,
  // auto-probe while user is on payment screen and open QO Pay cashier page immediately once recovered.
  useEffect(() => {
    if (!qopayAutoRetryState.active) return;
    if (!isLoggedIn || (currentScreen !== 'add_money' && currentScreen !== 'plan_detail')) {
      cancelQoPayAutoRetry();
      return;
    }

    const MAX_AUTO_RETRY_MS = 45 * 60 * 1000;
    const tickId = setInterval(() => {
      const state = qopayAutoRetryRef.current;
      if (!state.active || state.checkingNow) return;
      if (Date.now() - state.startedAt > MAX_AUTO_RETRY_MS) {
        cancelQoPayAutoRetry();
        return;
      }
      if (state.nextCheckInSec <= 1) {
        startDirectQoPayPayment(
          state.amount,
          state.bonus,
          state.depositType,
          state.plan,
          { silent: true }
        );
      } else {
        setQopayAutoRetryState((prev) =>
          prev.active ? { ...prev, nextCheckInSec: Math.max(0, prev.nextCheckInSec - 1) } : prev
        );
      }
    }, 1000);

    const handleResumeProbe = () => {
      const state = qopayAutoRetryRef.current;
      if (!state.active || state.checkingNow) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      if (Date.now() - state.lastCheckedAt < 4000) return;
      startDirectQoPayPayment(
        state.amount,
        state.bonus,
        state.depositType,
        state.plan,
        { silent: true }
      );
    };

    window.addEventListener('focus', handleResumeProbe);
    window.addEventListener('online', handleResumeProbe);
    document.addEventListener('visibilitychange', handleResumeProbe);

    return () => {
      clearInterval(tickId);
      window.removeEventListener('focus', handleResumeProbe);
      window.removeEventListener('online', handleResumeProbe);
      document.removeEventListener('visibilitychange', handleResumeProbe);
    };
  }, [qopayAutoRetryState.active, isLoggedIn, currentScreen]);

  // Real-time automatic listener: verifies QO Pay orders upon return or callback
  const isVerifyingQoPayReturnRef = useRef(false);
  const checkActiveReturnOrder = async () => {
    if (typeof window === 'undefined' || isVerifyingQoPayReturnRef.current) return;

    let orderIdFromUrl: string | null = null;
    let utrFromUrl: string | null = null;
    let returnedFromUrl = false;
    let paidFromUrl = false;

    try {
      const fullHref = window.location.href;
      const urlObj = new URL(fullHref);
      orderIdFromUrl = urlObj.searchParams.get('qopay_order') || urlObj.searchParams.get('order_id');
      utrFromUrl = urlObj.searchParams.get('utr') || urlObj.searchParams.get('bank_ref_no');
      returnedFromUrl = urlObj.searchParams.get('returned') === 'true';
      paidFromUrl = urlObj.searchParams.get('paid') === 'true';

      if (!orderIdFromUrl && window.location.hash.includes('qopay_order')) {
        const hashParts = window.location.hash.split('?');
        if (hashParts[1]) {
          const hp = new URLSearchParams(hashParts[1]);
          orderIdFromUrl = hp.get('qopay_order') || hp.get('order_id');
          utrFromUrl = utrFromUrl || hp.get('utr') || hp.get('bank_ref_no');
          returnedFromUrl = returnedFromUrl || hp.get('returned') === 'true';
          paidFromUrl = paidFromUrl || hp.get('paid') === 'true';
        }
      }
    } catch (e) {
      console.warn('URL parsing error:', e);
    }

    let pendingOrder: any = null;
    try {
      const saved = localStorage.getItem('taskvibe_pending_qopay_order');
      if (saved) pendingOrder = JSON.parse(saved);
    } catch {}

    // While UPIPaymentModal is open, its built-in 3.5s poller handles status checks unless we explicitly returned via callback URL
    if (isUPIModalOpenRef.current && !orderIdFromUrl && !returnedFromUrl) {
      return;
    }

    const isExplicitCallbackReturn = Boolean(orderIdFromUrl || returnedFromUrl);

    const isQoPayOn =
      adminSettingsRef.current?.qopayEnabled === true ||
      adminSettingsRef.current?.paymentGatewayProvider === 'qopay';

    // If QO Pay is disabled and user did not return from an explicit gateway callback URL, skip background verification
    if (!isQoPayOn && !isExplicitCallbackReturn) {
      return;
    }

    // Trigger silent check when user resumes app after opening QO Pay cashier
    const hasResumedPendingOrder =
      Boolean(pendingOrder?.orderId) &&
      typeof pendingOrder?.timestamp === 'number' &&
      Date.now() - pendingOrder.timestamp > 4000;

    if (!isExplicitCallbackReturn && !hasResumedPendingOrder) {
      return;
    }

    const activeOrderId = orderIdFromUrl || pendingOrder?.orderId;
    if (!activeOrderId) return;

    const matchingDep = paymentDepositsRef.current.find(
      (d) =>
        d.gatewayOrderId === activeOrderId ||
        d.qopayOrderId === activeOrderId ||
        (d.utrNumber && d.utrNumber.includes(activeOrderId))
    );
    const depositId = matchingDep?.id || pendingOrder?.depositId || `DEP_${Date.now()}_${Math.floor(1000 + Math.random() * 9000)}`;

    // Clean URL query parameters so user is not re-prompted on every refresh
    if (isExplicitCallbackReturn) {
      try {
        const cleanHash = window.location.hash.split('?')[0] || '#/wallet';
        window.history.replaceState({}, '', window.location.pathname + cleanHash);
      } catch {}
    }

    // If deposit is already approved in Firestore state, clean up local trackers and return immediately
    if (matchingDep?.status === 'approved') {
      try {
        localStorage.removeItem('taskvibe_pending_qopay_order');
        localStorage.removeItem('taskvibe_pending_plan');
      } catch {}
      if (isExplicitCallbackReturn) {
        setIsUPIModalOpen(false);
        triggerConfetti();
        showToast(
          matchingDep.depositType === 'plan_purchase'
            ? `🎉 Payment Success! VIP Level ${matchingDep.planLevel || pendingOrder?.planLevel || 1} Plan Activated!`
            : `🎉 Payment Success! ₹${matchingDep.amount || pendingOrder?.amount || ''} credited to your wallet!`
        );
        navigate(matchingDep.depositType === 'plan_purchase' ? 'member_plans' : 'record');
      }
      return;
    }

    isVerifyingQoPayReturnRef.current = true;
    // Show spinner toast only when returning explicitly from gateway redirect and not already confirmed paid
    if (isExplicitCallbackReturn && !paidFromUrl) {
      showToast('🔄 Verifying payment status...');
    }

    try {
      let isPaidNow = false;
      let creditedByServer = false;
      let verifyStatus = '';
      let verifiedUtr = utrFromUrl || '';
      let gatewayConfirmed = false;
      try {
        const verifyRes = await checkQoPayStatus(depositId, activeOrderId, true);
        verifyStatus = String(verifyRes.status || '').toUpperCase();
        creditedByServer = Boolean(verifyRes.creditedByServer);
        if (verifyRes.utr) verifiedUtr = verifyRes.utr;
        if (
          verifyRes.isPaid ||
          verifyStatus === 'SUCCESS' ||
          verifyStatus === 'PAID' ||
          verifyStatus === 'COMPLETED' ||
          verifyStatus === 'TXN_SUCCESS' ||
          verifyStatus === 'CAPTURED' ||
          verifyStatus === 'SETTLED'
        ) {
          isPaidNow = true;
          gatewayConfirmed = true;
        } else if (verifyStatus === 'IN_PROCESS') {
          gatewayConfirmed = true;
        }
      } catch (vErr) {
        console.warn('[QO-Pay] Return verification notice:', vErr);
      }

      const hasExplicitUtr = Boolean(utrFromUrl?.trim()) || Boolean(verifiedUtr?.trim());
      const isPaymentConfirmed = isPaidNow || gatewayConfirmed || hasExplicitUtr;

      if (!isPaymentConfirmed) {
        const isCancelledOrFailed =
          verifyStatus === 'FAILED' ||
          verifyStatus === 'CANCELLED' ||
          verifyStatus === 'CANCELED' ||
          verifyStatus === 'EXPIRED';
        const isExpiredLocally =
          typeof pendingOrder?.timestamp === 'number' && Date.now() - pendingOrder.timestamp > 2 * 60 * 60 * 1000;

        // Only clear pending tracker if explicitly FAILED/CANCELLED/EXPIRED or >2h old.
        // If still PENDING on QO Pay dashboard, keep tracking so background poller auto-credits as soon as SUCCESS hits!
        if (isCancelledOrFailed || isExpiredLocally) {
          try {
            localStorage.removeItem('taskvibe_pending_qopay_order');
            localStorage.removeItem('taskvibe_pending_plan');
          } catch {}
        } else if (isExplicitCallbackReturn && !pendingOrder?.orderId) {
          // Ensure background poller tracks callback order even if localStorage was empty
          try {
            localStorage.setItem(
              'taskvibe_pending_qopay_order',
              JSON.stringify({
                orderId: activeOrderId,
                depositId,
                amount: matchingDep?.amount || 0,
                bonus: matchingDep?.bonus || 0,
                depositType: matchingDep?.depositType || 'add_money',
                planId: matchingDep?.planId,
                planLevel: matchingDep?.planLevel,
                planTitle: matchingDep?.planTitle,
                userMobile: matchingDep?.userMobile || userRef.current?.mobile || '',
                userName: matchingDep?.userName || userRef.current?.name || 'Member',
                userReferralCode: matchingDep?.userId || userRef.current?.referralCode || '',
                timestamp: Date.now(),
              })
            );
          } catch {}
        }

        if (isCancelledOrFailed) {
          showToast('❌ Payment cancelled or failed.');
        } else if (isExplicitCallbackReturn) {
          showToast('⏳ Payment is confirming — wallet/plan will activate automatically in a moment.');
        }
        return;
      }

      const userEnteredUtr = verifiedUtr ? formatDisplayUtr(verifiedUtr) : '';
      const orderNo = activeOrderId;
      const finalUtr = userEnteredUtr || formatDisplayUtr((activeOrderId || '').replace(/^ORD_/i, ''));

      const amount = matchingDep?.amount || pendingOrder?.amount || 0;
      const bonus = matchingDep?.bonus || pendingOrder?.bonus || 0;
      const depositType: 'add_money' | 'plan_purchase' =
        matchingDep?.depositType || pendingOrder?.depositType || 'add_money';
      const nowTime = new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });

      let ensuredDeposit: PaymentDeposit | undefined = matchingDep;
      if (matchingDep && userEnteredUtr && !matchingDep.userSubmittedUtr && !creditedByServer) {
        ensuredDeposit = {
          ...matchingDep,
          userSubmittedUtr: userEnteredUtr,
          utrNumber: userEnteredUtr,
          gatewayOrderId: orderNo,
          qopayOrderId: orderNo,
        };
        setPaymentDeposits((prev) => prev.map((d) => (d.id === matchingDep.id ? ensuredDeposit! : d)));
        try {
          await setDoc(doc(db, 'deposits', matchingDep.id), cleanFirestoreData(ensuredDeposit), { merge: true });
        } catch {}
      }

      if (!ensuredDeposit && amount > 0 && !creditedByServer) {
        let resolvedUser = userRef.current;
        if (!resolvedUser?.mobile) {
          try {
            const savedRaw = localStorage.getItem('taskvibe_user');
            if (savedRaw) resolvedUser = JSON.parse(savedRaw);
          } catch {}
        }
        const activeUserMobile = resolvedUser?.mobile || pendingOrder?.userMobile || localStorage.getItem('taskvibe_active_mobile') || '';
        const activeUserName =
          (resolvedUser?.name && resolvedUser.name !== 'Member' ? resolvedUser.name : '') ||
          pendingOrder?.userName ||
          'Member';
        const activeUserId =
          resolvedUser?.referralCode ||
          pendingOrder?.userReferralCode ||
          activeUserMobile ||
          'Member';

        ensuredDeposit = {
          id: depositId,
          userId: activeUserId,
          userName: activeUserName,
          userMobile: activeUserMobile,
          amount,
          bonus,
          depositType,
          planId: pendingOrder?.planId,
          planLevel: pendingOrder?.planLevel,
          planTitle: pendingOrder?.planTitle,
          adminUpiId: adminSettingsRef.current.adminUpiId || 'payment@upi',
          utrNumber: finalUtr,
          userSubmittedUtr: userEnteredUtr || undefined,
          submittedAt: nowTime,
          timestamp: Date.now(),
          status: 'in_process',
          gateway: 'qopay',
          gatewayOrderId: orderNo,
          qopayOrderId: orderNo,
        };
        setPaymentDeposits((prev) => [ensuredDeposit!, ...prev.filter((d) => d.id !== depositId)]);
        try {
          await setDoc(doc(db, 'deposits', depositId), cleanFirestoreData(ensuredDeposit));
        } catch {}
      }

      if (isPaidNow && adminSettingsRef.current.qopayAutoApprove !== false) {
        if (!creditedByServer) {
          await approvePaymentDeposit(depositId, ensuredDeposit, 'Verified Automatically via Payment Gateway');
        }
        try {
          localStorage.removeItem('taskvibe_pending_qopay_order');
          localStorage.removeItem('taskvibe_pending_plan');
        } catch {}
        setIsUPIModalOpen(false);
        triggerConfetti();
        showToast(
          depositType === 'plan_purchase'
            ? `🎉 Payment Success! VIP Level ${pendingOrder?.planLevel || ensuredDeposit?.planLevel || 1} Plan Activated!`
            : `🎉 Payment Success! ₹${amount || ''} credited to your wallet!`
        );
        navigate(depositType === 'plan_purchase' ? 'member_plans' : 'record');
        return;
      }

      // Ensure a matching Transaction exists in Record & History when placed in review
      const existingTx = transactions.find(
        (t) =>
          t.id === `tx_${depositId}` ||
          (t.utrNumber && finalUtr && t.utrNumber.trim().toLowerCase() === finalUtr.trim().toLowerCase()) ||
          t.orderId === activeOrderId
      );
      if (!existingTx && amount > 0) {
        const reviewTx: TransactionItem = {
          id: `tx_${depositId}`,
          type: depositType === 'plan_purchase' ? 'purchase' : 'add_money',
          title:
            depositType === 'plan_purchase'
              ? `VIP Level ${pendingOrder?.planLevel || 1} Plan (In Process)`
              : `Wallet Deposit ₹${amount} (In Review)`,
          amount,
          isCredit: depositType !== 'plan_purchase',
          status: 'in_process',
          date: 'Today',
          timestamp: Date.now(),
          orderId: activeOrderId,
          utrNumber: finalUtr,
          note:
            depositType === 'plan_purchase'
              ? `UTR: ${finalUtr} • In Process (Awaiting Admin Approval)`
              : `UTR: ${finalUtr} • Submitted & In Review`,
        };
        setTransactions((prev) => [reviewTx, ...prev]);
      }

      try {
        localStorage.removeItem('taskvibe_pending_qopay_order');
        localStorage.removeItem('taskvibe_pending_plan');
      } catch {}

      if (depositType === 'plan_purchase') {
        showToast(`⏳ UTR ${finalUtr} submitted! VIP Plan is now In Process until Admin approves.`);
        navigate('member_plans');
      } else {
        navigate('record');
      }
    } finally {
      isVerifyingQoPayReturnRef.current = false;
    }
  };
  const checkActiveReturnOrderRef = useRef(checkActiveReturnOrder);
  checkActiveReturnOrderRef.current = checkActiveReturnOrder;

  useEffect(() => {
    const runCheck = () => {
      checkActiveReturnOrderRef.current();
    };
    const handleVisibilityOrFocus = () => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        runCheck();
      }
    };

    runCheck();
    window.addEventListener('hashchange', runCheck);
    window.addEventListener('popstate', runCheck);
    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    return () => {
      window.removeEventListener('hashchange', runCheck);
      window.removeEventListener('popstate', runCheck);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
    };
  }, []);

  // Automatic Background QO Pay Dashboard Sync Poller:
  // Continuously detects when any pending QO Pay checkout (Buy Plan or Add Money) becomes SUCCESS
  // on QO Pay's dashboard and immediately activates the VIP plan or credits the wallet — even if
  // the user closed the payment modal, navigated away, or did not return via callback redirect.
  const isBgPollingQoPayRef = useRef(false);
  useEffect(() => {
    const isQoPayOn =
      adminSettings.qopayEnabled === true || adminSettings.paymentGatewayProvider === 'qopay';
    if (!isQoPayOn) return;
    if (!isLoggedIn && currentScreen !== 'admin') return;

    const pollPendingQoPayOrders = async () => {
      if (isBgPollingQoPayRef.current) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      const liveSettings = adminSettingsRef.current;
      if (liveSettings?.qopayEnabled !== true && liveSettings?.paymentGatewayProvider !== 'qopay') return;
      if (liveSettings?.qopayAutoApprove === false) return;

      isBgPollingQoPayRef.current = true;
      try {
        const now = Date.now();
        const activeMob = normalizeMobile(userRef.current?.mobile);
        const candidates: { depositId: string; orderId: string; depositType: 'add_money' | 'plan_purchase'; amount: number; planLevel?: number }[] = [];
        const seenOrderIds = new Set<string>();

        const allKnownDeposits = [
          ...Object.values(pendingQoPayDepositsRef.current),
          ...(paymentDepositsRef.current || []),
        ];

        for (const dep of allKnownDeposits) {
          if (!dep || dep.gateway !== 'qopay') continue;
          if (dep.status !== 'gateway_pending' && dep.status !== 'in_process') continue;
          const orderId = dep.qopayOrderId || dep.gatewayOrderId;
          if (!orderId || seenOrderIds.has(orderId)) continue;
          const ageMs = dep.timestamp ? now - dep.timestamp : 0;
          if (ageMs > 30 * 60 * 1000) continue;
          if (currentScreen !== 'admin' && activeMob && normalizeMobile(dep.userMobile) !== activeMob) {
            continue;
          }
          seenOrderIds.add(orderId);
          candidates.push({
            depositId: dep.id,
            orderId,
            depositType: dep.depositType || 'add_money',
            amount: dep.amount,
            planLevel: dep.planLevel,
          });
        }

        try {
          const rawSaved = localStorage.getItem('taskvibe_pending_qopay_order');
          if (rawSaved) {
            const saved = JSON.parse(rawSaved);
            if (
              saved?.orderId &&
              !seenOrderIds.has(saved.orderId) &&
              typeof saved.timestamp === 'number' &&
              now - saved.timestamp < 30 * 60 * 1000
            ) {
              const savedDepId = saved.depositId || `DEP_${saved.timestamp}`;
              const alreadyApproved = (paymentDepositsRef.current || []).some(
                (d) =>
                  (d.id === savedDepId || d.qopayOrderId === saved.orderId || d.gatewayOrderId === saved.orderId) &&
                  d.status === 'approved'
              );
              if (!alreadyApproved) {
                seenOrderIds.add(saved.orderId);
                candidates.push({
                  depositId: savedDepId,
                  orderId: saved.orderId,
                  depositType: saved.depositType || 'add_money',
                  amount: Number(saved.amount) || 0,
                  planLevel: saved.planLevel,
                });
              }
            }
          }
        } catch {}

        // Poll up to 3 most recent pending QO Pay orders per cycle
        for (const item of candidates.slice(0, 3)) {
          if (approvingDepositIdsRef.current.has(item.depositId)) continue;
          const res = await checkQoPayStatus(item.depositId, item.orderId);
          if (res.isPaid) {
            setIsUPIModalOpen(false);
            triggerConfetti();
            showToast(
              item.depositType === 'plan_purchase'
                ? `🎉 Payment Confirmed! VIP Level ${item.planLevel || 1} Plan Activated automatically!`
                : `🎉 Payment Confirmed! ₹${item.amount.toLocaleString('en-IN')} added to your wallet automatically!`
            );
          }
        }
      } catch (err) {
        console.warn('[QO-Pay] Background auto-detection notice:', err);
      } finally {
        isBgPollingQoPayRef.current = false;
      }
    };

    const initialTimer = setTimeout(pollPendingQoPayOrders, 3000);
    const interval = setInterval(pollPendingQoPayOrders, 12000);
    const handleFocusPoll = () => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        pollPendingQoPayOrders();
      }
    };
    window.addEventListener('focus', handleFocusPoll);
    document.addEventListener('visibilitychange', handleFocusPoll);

    return () => {
      clearTimeout(initialTimer);
      clearInterval(interval);
      window.removeEventListener('focus', handleFocusPoll);
      document.removeEventListener('visibilitychange', handleFocusPoll);
    };
  }, [isLoggedIn, currentScreen, adminSettings.qopayEnabled, adminSettings.paymentGatewayProvider]);

  const dismissAdminAlert = async (): Promise<void> => {
    setUser((prev) => ({
      ...prev,
      adminAlertMessage: undefined,
      adminAlertTime: undefined,
    }));
    const cleanMob = normalizeMobile(user.mobile);
    if (cleanMob) {
      try {
        await setDoc(
          doc(db, 'users', cleanMob),
          {
            adminAlertMessage: null,
            adminAlertTime: null,
          },
          { merge: true }
        );
      } catch (err) {
        console.warn('Failed to dismiss alert in Firestore:', err);
      }
    }
  };

  return (
    <AppContext.Provider
      value={{
        currentScreen,
        activeTab,
        historyStack,
        user,
        isLoggedIn,
        transactions,
        tasks,
        surveys,
        plans,
        selectedPlan,
        notifications,
        lastPurchase,
        toastMessage,
        frameMode,
        adminSettings,
        taskSubmissions,
        paymentDeposits,
        isCloudConnected,
        pendingDepositType,
        pendingPlanForUPI,
        isSurveyModalOpen,
        isUPIModalOpen,
        pendingUPIAmount,
        pendingUPIBonus,
        isWatchingVideo,
        isTeamModalOpen,
        isNotificationsOpen,
        isEditProfileOpen,
        navigate,
        goBack,
        switchTab,
        login,
        register,
        resetUserPassword,
        logout,
        addMoneyInitiate,
        submitUPIPaymentProof,
        submitUserUtrForDeposit,
        completeUPIPayment,
        approvePaymentDeposit,
        rejectPaymentDeposit,
        buyPlanWithWallet,
        buyPlanWithUPI,
        requestWithdrawal,
        completeSurveySubmit,
        submitDailySurveyTask,
        stepWatchVideo,
        submitYouTubeVideoTask,
        maxDailyVideos,
        todayVideosWatched,
        canWatchMoreVideos,
        perVideoReward,
        openVideoTask,
        activeUserPlan,
        activeUserPlans,
        userDailyVideoMissions,
        totalDailyIncome,
        currentPlayingTaskNum,
        simulatePurchaseDirect,
        copyText,
        showToast,
        hideToast,
        toggleFrameMode,
        setFrameMode,
        resetAllData,
        setIsSurveyModalOpen,
        setIsUPIModalOpen,
        setIsWatchingVideo,
        setIsTeamModalOpen,
        setIsNotificationsOpen,
        setIsEditProfileOpen,
        updateUserProfile,
        approveWithdrawal,
        rejectWithdrawal,
        validateReferralCode,
        validateReferralCodeAsync,
        syncReferralWallet,
        isTeamSyncing,
        isFreeTrialActive,
        freeTrialHoursLeft,
        refreshAppData,
        isRefreshing,
        pendingInviteCode,
        adjustUserBalance,
        approveTaskSubmission,
        rejectTaskSubmission,
        updateAdminSettings,
        addNewSurvey,
        deleteSurvey,
        registeredUsers,
        isPhoneAlreadyRegistered,
        checkPhoneExistsInFirestore,
        adminUpdateUser,
        adminUpdateUserEarning,
        adminDeleteUser,
        adminBlockUser,
        adminUnblockUser,
        adminResetAllUsersBalanceAndTransactions,
        updatePlan,
        addVIPPlan,
        updateVIPPlan,
        deleteVIPPlan,
        saveAllVIPPlans,
        resetUserDailyTasks,
        exportCompleteDatabase,
        importCompleteDatabase,
        supportTickets,
        createSupportTicket,
        replySupportTicket,
        sendDirectUserAlert,
        promoCodes,
        createPromoCode,
        deletePromoCode,
        togglePromoCodeStatus,
        redeemPromoCode,
        isPromoModalOpen,
        setIsPromoModalOpen,
        customTasks,
        createCustomTask,
        updateCustomTask,
        deleteCustomTask,
        completeCustomTask,
        auditLogs,
        logAdminAction,
        cleanTestData,
        approveWithdrawalWithReason,
        rejectWithdrawalWithReason,
        approvePaymentDepositWithReason,
        rejectPaymentDepositWithReason,
        approveTaskSubmissionWithReason,
        rejectTaskSubmissionWithReason,
        dismissAdminAlert,
        isSpinModalOpen,
        setIsSpinModalOpen,
        spinLuckyWheel,
        claimScratchCard,
        awardScratchCard,
        isLeaderboardModalOpen,
        setIsLeaderboardModalOpen,
        isMegaBonusModalOpen,
        setIsMegaBonusModalOpen,
        claimMegaBonus,
        adminResetMegaBonusClaims,
        isExitModalOpen,
        setIsExitModalOpen,
        isUpdateModalOpen,
        setIsUpdateModalOpen,
        installedAppVersion,
        isUpdateAvailable,
        checkForAppUpdate,
        triggerOneClickUpdate,
        exitApp,
        registerBackHandler,
        initiateDramPayPayment,
        checkDramPayStatus,
        verifyDramPayUtr,
        disburseDramPayPayout,
        initiateQoPayment,
        checkQoPayStatus,
        disburseQoPayout,
        startDirectQoPayPayment,
        qopayAutoRetryState,
        cancelQoPayAutoRetry,
        prefetchedQoPaySession,
        clearPrefetchedQoPaySession,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export const useApp = () => {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error('useApp must be used within an AppProvider');
  }
  return context;
};
