import React, { useState, useMemo } from 'react';
import { useApp } from '../context/AppContext';
import { AppHeader } from '../components/AppHeader';
import { BottomNav } from '../components/BottomNav';
import {
  Plus,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  AlertCircle,
  Calendar,
  Layers,
  Star,
  TrendingUp,
  X,
  Loader2,
  Send,
} from 'lucide-react';
import { getFormattedDayInfo, FormattedDayInfo } from '../utils/dateUtils';
import { TransactionItem } from '../types';

export const RecordScreen: React.FC = () => {
  const { transactions, paymentDeposits, submitUserUtrForDeposit } = useApp();
  const [activeCategoryTab, setActiveCategoryTab] = useState<
    'all' | 'earning' | 'withdrawal' | 'purchase'
  >('all');
  const [selectedTxForUtr, setSelectedTxForUtr] = useState<any | null>(null);
  const [utrInput, setUtrInput] = useState('');
  const [isSubmittingUtr, setIsSubmittingUtr] = useState(false);

  // Filter by category
  const categoryFiltered = useMemo(() => {
    return transactions.filter((t) => {
      if (activeCategoryTab === 'all') return true;
      if (activeCategoryTab === 'earning') {
        return (
          t.type === 'survey_reward' ||
          t.type === 'video_reward' ||
          t.type === 'referral_reward'
        );
      }
      if (activeCategoryTab === 'withdrawal') return t.type === 'withdrawal';
      if (activeCategoryTab === 'purchase') {
        return (
          t.type === 'purchase_reward' ||
          t.type === 'purchase' ||
          t.type === 'add_money'
        );
      }
      return true;
    });
  }, [transactions, activeCategoryTab]);

  // Enrich transactions with day info
  const enrichedTransactions = useMemo(() => {
    return categoryFiltered.map((tx) => {
      const dayInfo: FormattedDayInfo = getFormattedDayInfo(tx);

      // Cross-reference with live paymentDeposits from cloud
      const matchingDeposit = paymentDeposits.find(
        (d) =>
          d.id === (tx.id || '').replace('tx_', '') ||
          (tx.utrNumber &&
            d.utrNumber &&
            d.utrNumber.trim().toLowerCase() === tx.utrNumber.trim().toLowerCase())
      );

      let displayStatus: 'verified' | 'in_process' | 'pending' | 'failed' | 'completed' = tx.status;
      let displayTitle = tx.title;
      let displayNote = tx.note;

      if (matchingDeposit) {
        if (matchingDeposit.status === 'approved') {
          displayStatus = 'verified';
          if (!displayTitle.includes('Approved')) {
            displayTitle =
              matchingDeposit.depositType === 'plan_purchase'
                ? `VIP Level ${matchingDeposit.planLevel} (Approved & Active)`
                : `Wallet Deposit (Approved +₹${matchingDeposit.bonus || 0} Bonus)`;
          }
          if (matchingDeposit.approvalReason) {
            displayNote = `Approved: ${matchingDeposit.approvalReason}`;
          }
        } else if (matchingDeposit.status === 'rejected') {
          displayStatus = 'failed';
          displayTitle = (displayTitle || '')
            .replace(/\s*\(In-Process\)/gi, ' (Rejected)')
            .replace(/\s*\(Pending\)/gi, ' (Rejected)');
          displayNote = `Rejected: ${matchingDeposit.rejectionReason || 'Invalid UTR'}`;
        }
      } else if (displayStatus === 'failed') {
        displayTitle = (displayTitle || '')
          .replace(/\s*\(In-Process\)/gi, ' (Rejected)')
          .replace(/\s*\(Pending\)/gi, ' (Rejected)');
      }

      return {
        ...tx,
        dayInfo,
        displayStatus,
        displayTitle,
        displayNote,
      };
    });
  }, [categoryFiltered, paymentDeposits]);

  // Helper: Strictly count only approved/verified earnings (never rejected or pending!)
  const isCountableEarning = (tx: (typeof enrichedTransactions)[0]) => {
    if (!tx.isCredit) return false;
    if (
      tx.displayStatus === 'failed' ||
      tx.status === 'failed' ||
      (tx as any).status === 'rejected' ||
      tx.displayStatus === 'in_process' ||
      tx.status === 'in_process' ||
      tx.displayStatus === 'pending' ||
      tx.status === 'pending'
    ) {
      return false;
    }
    return (
      tx.displayStatus === 'verified' ||
      tx.status === 'verified' ||
      tx.displayStatus === 'completed' ||
      tx.type === 'video_reward' ||
      tx.type === 'survey_reward' ||
      tx.type === 'referral_reward' ||
      tx.type === 'bonus' ||
      tx.type === 'mega_bonus'
    );
  };

  const totalApprovedEarnings = useMemo(() => {
    return enrichedTransactions
      .filter(isCountableEarning)
      .reduce((sum, t) => sum + t.amount, 0);
  }, [enrichedTransactions]);

  const totalInProcessCount = useMemo(() => {
    return enrichedTransactions.filter(
      (t) => t.displayStatus === 'in_process' || t.status === 'in_process'
    ).length;
  }, [enrichedTransactions]);

  const totalRejectedCount = useMemo(() => {
    return enrichedTransactions.filter(
      (t) =>
        t.displayStatus === 'failed' ||
        t.status === 'failed' ||
        (t as any).status === 'rejected'
    ).length;
  }, [enrichedTransactions]);

  // Group by day categories for structured display
  const groupedSections = useMemo(() => {
    const todayList = enrichedTransactions.filter(
      (tx) => tx.dayInfo.dayCategory === 'today'
    );
    const yesterdayList = enrichedTransactions.filter(
      (tx) => tx.dayInfo.dayCategory === 'yesterday'
    );
    const earlierList = enrichedTransactions.filter(
      (tx) => tx.dayInfo.dayCategory === 'earlier'
    );

    const sections = [];
    if (todayList.length > 0) {
      const totalTodayEarnings = todayList
        .filter(isCountableEarning)
        .reduce((sum, t) => sum + t.amount, 0);
      sections.push({
        key: 'today',
        title: 'Today',
        badgeText: 'Today',
        badgeColor: 'bg-emerald-100 text-emerald-800 border-emerald-300',
        items: todayList,
        totalEarnings: totalTodayEarnings,
      });
    }

    if (yesterdayList.length > 0) {
      const totalYesterdayEarnings = yesterdayList
        .filter(isCountableEarning)
        .reduce((sum, t) => sum + t.amount, 0);
      sections.push({
        key: 'yesterday',
        title: 'Yesterday',
        badgeText: 'Yesterday',
        badgeColor: 'bg-amber-100 text-amber-900 border-amber-300',
        items: yesterdayList,
        totalEarnings: totalYesterdayEarnings,
      });
    }

    if (earlierList.length > 0) {
      const totalEarlierEarnings = earlierList
        .filter(isCountableEarning)
        .reduce((sum, t) => sum + t.amount, 0);
      sections.push({
        key: 'earlier',
        title: 'Earlier Records',
        badgeText: 'Past Days',
        badgeColor: 'bg-slate-100 text-slate-800 border-slate-300',
        items: earlierList,
        totalEarnings: totalEarlierEarnings,
      });
    }

    return sections;
  }, [enrichedTransactions]);

  return (
    <div className="flex flex-col h-full max-h-full overflow-hidden bg-slate-50">
      {/* FIXED TOP HEADER */}
      <div className="shrink-0 z-30">
        <AppHeader title="Record & History" showBack={true} />
      </div>

      {/* SCROLLABLE MIDDLE CONTENT */}
      <div className="flex-1 overflow-y-auto overscroll-contain">
        <main className="p-4 space-y-3.5 max-w-md mx-auto pb-8">
          {/* CATEGORY TABS: All, Earning, Withdrawal, Purchase */}
          <div className="flex bg-white rounded-xl p-1 border border-slate-200 shadow-xs">
            {(['all', 'earning', 'withdrawal', 'purchase'] as const).map((tab) => (
              <button
                key={tab}
                onClick={() => setActiveCategoryTab(tab)}
                className={`flex-1 py-1.5 text-xs font-bold rounded-lg capitalize transition-all ${
                  activeCategoryTab === tab
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                {tab === 'earning' ? 'Earning' : tab}
              </button>
            ))}
          </div>

          {/* Grouped Day Sections */}
          <div className="space-y-4">
            {groupedSections.length === 0 ? (
              <div className="text-center py-10 bg-white rounded-2xl border border-dashed border-slate-200 p-6 space-y-1">
                <Calendar className="w-8 h-8 text-slate-300 mx-auto" />
                <p className="text-xs font-bold text-slate-600">
                  No records found
                </p>
                <p className="text-[11px] text-slate-400">
                  Complete video tasks or transactions to view your activity history here.
                </p>
              </div>
            ) : (
              groupedSections.map((sec) => (
                <div key={sec.key} className="space-y-2">
                  {/* Day Header with Date & Day Badge */}
                  <div className="flex items-center justify-between px-1">
                    <div className="flex items-center gap-2">
                      <span
                        className={`text-[10px] font-black px-2 py-0.5 rounded-full border ${sec.badgeColor}`}
                      >
                        {sec.badgeText}
                      </span>
                      <h3 className="text-xs font-black text-slate-800 tracking-tight">
                        {sec.title}
                      </h3>
                    </div>
                    {sec.totalEarnings > 0 && (
                      <span className="text-[10px] font-bold text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200">
                        +₹{sec.totalEarnings} Earned
                      </span>
                    )}
                  </div>

                  {/* List of Transactions for this Day */}
                  <div className="space-y-2">
                    {sec.items.map((tx) => {
                      const isReferralReward = tx.type === 'referral_reward';
                      const isVideoReward = tx.type === 'video_reward';
                      const isSurveyReward = tx.type === 'survey_reward';

                      return (
                        <div
                          key={tx.id}
                          className={`bg-white rounded-2xl p-3 border transition-all shadow-xs flex flex-col gap-2 ${
                            tx.displayStatus === 'verified'
                              ? 'border-slate-200/90'
                              : tx.displayStatus === 'in_process'
                              ? 'border-purple-200 bg-purple-50/20 ring-1 ring-purple-300/40'
                              : tx.displayStatus === 'failed'
                              ? 'border-rose-200 bg-rose-50/20'
                              : 'border-slate-200/80'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-start gap-3 min-w-0 flex-1 pr-1">
                              <div
                                className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${
                                  tx.isCredit
                                    ? isVideoReward
                                      ? 'bg-red-50 text-red-600 border border-red-200'
                                      : isReferralReward
                                      ? 'bg-amber-50 text-amber-600 border border-amber-200'
                                      : 'bg-emerald-50 text-emerald-600 border border-emerald-100'
                                    : 'bg-rose-50 text-rose-600 border border-rose-100'
                                }`}
                              >
                                {tx.isCredit ? (
                                  isVideoReward ? (
                                    <span className="text-sm font-black">▶</span>
                                  ) : (
                                    <Plus className="w-4 h-4 stroke-[3]" />
                                  )
                                ) : (
                                  <ArrowUpRight className="w-4 h-4 stroke-[2.5]" />
                                )}
                              </div>

                              <div className="min-w-0 flex-1">
                                <h4 className="text-xs font-bold text-slate-800 break-words leading-snug">
                                  {tx.displayTitle}
                                </h4>

                                {/* Exact Day, Date & Time */}
                                <div className="flex items-center gap-2 text-[10px] text-slate-500 mt-1 flex-wrap">
                                  <span className="inline-flex items-center gap-1 font-semibold text-slate-700 bg-slate-100 px-1.5 py-0.2 rounded">
                                    <Clock className="w-3 h-3 text-slate-400" />
                                    <span>{tx.dayInfo.displayString}</span>
                                  </span>
                                  {tx.orderId && (
                                    <span className="font-mono text-[9px] text-slate-400">
                                      {tx.orderId}
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>

                            <div className="text-right shrink-0">
                              <span
                                className={`text-xs font-black ${
                                  tx.displayStatus === 'failed' || tx.status === 'failed'
                                    ? 'text-slate-400 line-through'
                                    : tx.isCredit
                                    ? 'text-emerald-600'
                                    : 'text-slate-700'
                                }`}
                              >
                                {tx.isCredit ? `+₹${tx.amount}` : `-₹${tx.amount}`}
                              </span>

                              <span
                                className={`block text-[9px] font-bold mt-0.5 px-2 py-0.5 rounded-md ${
                                  tx.displayStatus === 'verified' || tx.displayStatus === 'completed'
                                    ? 'text-emerald-700 bg-emerald-50 border border-emerald-200'
                                    : tx.displayStatus === 'in_process'
                                    ? 'text-purple-700 bg-purple-50 ring-1 ring-purple-300 font-black animate-pulse'
                                    : tx.displayStatus === 'pending'
                                    ? 'text-amber-700 bg-amber-50 border border-amber-200'
                                    : 'text-rose-700 bg-rose-50 border border-rose-200 font-bold'
                                }`}
                              >
                                {tx.displayStatus === 'verified' || tx.displayStatus === 'completed'
                                  ? '✓ Approved'
                                  : tx.displayStatus === 'in_process'
                                  ? '⏳ In Review'
                                  : tx.displayStatus === 'pending'
                                  ? '⏳ Pending'
                                  : '❌ Rejected (Excluded)'}
                              </span>

                              {tx.displayStatus === 'in_process' && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedTxForUtr(tx);
                                    setUtrInput(
                                      tx.utrNumber && !tx.utrNumber.startsWith('ORD_') && !tx.utrNumber.startsWith('QO_')
                                        ? tx.utrNumber
                                        : ''
                                    );
                                  }}
                                  className="mt-1 text-[9px] font-bold text-amber-900 bg-amber-400 hover:bg-amber-500 px-2 py-0.5 rounded shadow-2xs cursor-pointer inline-flex items-center gap-1 active:scale-95 transition"
                                >
                                  <span>Submit UTR</span>
                                </button>
                              )}
                            </div>
                          </div>

                          {tx.displayNote && (
                            <div
                              className={`w-full px-2.5 py-1.5 rounded-xl border text-[11px] leading-relaxed break-words whitespace-pre-wrap ${
                                tx.displayStatus === 'failed'
                                  ? 'bg-rose-50/90 border-rose-200 text-rose-700 font-medium'
                                  : tx.displayStatus === 'verified' || tx.displayStatus === 'completed'
                                  ? 'bg-emerald-50/70 border-emerald-200/80 text-emerald-900 font-medium'
                                  : 'bg-slate-50 border-slate-200/80 text-slate-600'
                              }`}
                            >
                              {tx.displayNote}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))
            )}
          </div>

          {/* User UTR Submission Modal */}
          {selectedTxForUtr && (
            <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in">
              <div className="w-full max-w-sm bg-white rounded-3xl p-5 shadow-2xl border border-slate-200 space-y-4">
                <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                  <div className="flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" />
                    <h3 className="text-sm font-black text-slate-900">Submit 12-Digit Bank UTR</h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedTxForUtr(null)}
                    className="p-1 rounded-full text-slate-400 hover:text-slate-600 hover:bg-slate-100"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="bg-slate-50 p-3 rounded-2xl border border-slate-200 space-y-1 text-xs">
                  <div className="flex justify-between text-slate-500 text-[11px]">
                    <span>Item:</span>
                    <span className="font-bold text-slate-800">{selectedTxForUtr.displayTitle || selectedTxForUtr.title}</span>
                  </div>
                  <div className="flex justify-between text-slate-500 text-[11px]">
                    <span>Amount:</span>
                    <span className="font-black text-slate-900">₹{selectedTxForUtr.amount}</span>
                  </div>
                  {selectedTxForUtr.orderId && (
                    <div className="flex justify-between text-indigo-700 text-[11px]">
                      <span>Gateway Order ID:</span>
                      <span className="font-mono font-bold">{selectedTxForUtr.orderId}</span>
                    </div>
                  )}
                </div>

                <div className="space-y-1.5">
                  <label className="text-[11px] font-bold text-slate-700 block">
                    12-Digit Bank Reference (UTR) Number:
                  </label>
                  <input
                    type="text"
                    maxLength={22}
                    value={utrInput}
                    onChange={(e) => setUtrInput(e.target.value.replace(/\s+/g, ''))}
                    placeholder="e.g. 414387604496"
                    className="w-full px-3.5 py-2.5 bg-white border-2 border-amber-300 rounded-xl text-sm font-mono font-bold text-slate-900 focus:outline-none focus:border-amber-500 shadow-xs"
                    autoFocus
                  />
                  <p className="text-[10px] text-slate-400">
                    Find this 12-digit number in PhonePe, Google Pay, or Paytm payment details.
                  </p>
                </div>

                <div className="flex gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setSelectedTxForUtr(null)}
                    className="flex-1 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-xl cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={isSubmittingUtr || utrInput.trim().length < 8}
                    onClick={async () => {
                      setIsSubmittingUtr(true);
                      const ok = await submitUserUtrForDeposit(
                        selectedTxForUtr.orderId || selectedTxForUtr.id,
                        utrInput
                      );
                      setIsSubmittingUtr(false);
                      if (ok) {
                        setSelectedTxForUtr(null);
                      }
                    }}
                    className="flex-1 py-2.5 bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-slate-950 font-black text-xs rounded-xl shadow-md shadow-amber-500/20 flex items-center justify-center gap-1.5 cursor-pointer active:scale-98 transition"
                  >
                    {isSubmittingUtr ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Send className="w-3.5 h-3.5" />
                    )}
                    <span>Submit to Admin</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </main>
      </div>

      {/* FIXED BOTTOM NAV */}
      <div className="shrink-0 z-30">
        <BottomNav />
      </div>
    </div>
  );
};
