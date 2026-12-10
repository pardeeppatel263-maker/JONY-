import React from 'react';
import { useApp } from '../context/AppContext';
import { AppHeader } from '../components/AppHeader';
import { Wallet, ArrowRight, ArrowUpRight, Plus, Clock, Info, Gift, Star } from 'lucide-react';

export const WalletScreen: React.FC = () => {
  const { user, transactions, paymentDeposits, navigate, setIsPromoModalOpen, syncReferralWallet } = useApp();
  const [isSyncing, setIsSyncing] = React.useState(false);
  const recentTransactions = React.useMemo(() => {
    return transactions.slice(0, 4).map((tx) => {
      const matchingDeposit = paymentDeposits.find(
        (d) =>
          d.id === (tx.id || '').replace('tx_', '') ||
          (tx.utrNumber &&
            d.utrNumber &&
            d.utrNumber.trim().toLowerCase() === tx.utrNumber.trim().toLowerCase())
      );

      let displayStatus = tx.status;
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

      return { ...tx, displayStatus, displayTitle, displayNote };
    });
  }, [transactions, paymentDeposits]);

  const handleSync = async () => {
    setIsSyncing(true);
    await syncReferralWallet();
    setIsSyncing(false);
  };

  return (
    <div className="flex flex-col h-full max-h-full overflow-hidden bg-slate-50">
      {/* FIXED TOP HEADER */}
      <div className="shrink-0 z-30">
        <AppHeader title="Wallet" showBack={true} />
      </div>

      {/* SCROLLABLE MIDDLE CONTENT */}
      <div className="flex-1 overflow-y-auto overscroll-contain">
        <main className="p-4 space-y-4 max-w-md mx-auto pb-6">
          {/* Hero Blue Balance Card matching Screenshot 9 */}
          <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-blue-700 via-blue-600 to-indigo-800 text-white p-5 shadow-md">
            <div className="flex items-start justify-between">
              <div>
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] font-bold text-blue-200 uppercase tracking-wide">
                    Total Balance
                  </span>
                  <button
                    onClick={handleSync}
                    disabled={isSyncing}
                    title="Refresh wallet balance from cloud"
                    className="text-[10px] bg-white/15 hover:bg-white/25 px-1.5 py-0.2 rounded text-blue-100 transition cursor-pointer"
                  >
                    {isSyncing ? '...' : '↻'}
                  </button>
                </div>
                <div className="text-2xl font-black tracking-tight text-white mt-1">
                  ₹{user.balance.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                </div>
              </div>

              <button
                onClick={() => navigate('withdraw')}
                className="inline-flex items-center gap-1.5 bg-white text-blue-700 hover:bg-blue-50 px-3.5 py-1.5 rounded-full font-bold text-xs shadow-sm active:scale-95 transition-all"
              >
                <span>Withdraw</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Quick Add Money Link */}
            <div className="mt-4 pt-3 border-t border-white/15 flex justify-between items-center text-xs">
              <span className="text-blue-100">Need more balance for tasks?</span>
              <button
                onClick={() => navigate('add_money')}
                className="text-amber-300 font-bold hover:underline inline-flex items-center gap-0.5"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Money</span>
              </button>
            </div>
          </div>

          {/* Sub Stats Row matching Screenshot 9 */}
          <div className="grid grid-cols-2 gap-3">
            <div className="bg-white rounded-2xl p-3.5 border border-slate-200/80 shadow-xs">
              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wide">
                Total Earned
              </span>
              <p className="text-base font-black text-slate-900 mt-1">
                ₹{user.totalEarned.toLocaleString('en-IN')}
              </p>
            </div>

            <div className="bg-white rounded-2xl p-3.5 border border-slate-200/80 shadow-xs">
              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wide">
                Withdrawn
              </span>
              <p className="text-base font-black text-slate-900 mt-1">
                ₹{user.withdrawn.toLocaleString('en-IN')}
              </p>
            </div>
          </div>

          {/* Redeem Gift Code Banner */}
          <button
            onClick={() => setIsPromoModalOpen(true)}
            className="w-full bg-gradient-to-r from-amber-500/10 via-orange-500/10 to-amber-500/10 border border-amber-500/30 rounded-2xl p-3 flex items-center justify-between gap-3 text-left hover:bg-amber-500/15 transition cursor-pointer active:scale-98 shadow-2xs"
          >
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-gradient-to-tr from-amber-500 to-orange-500 text-slate-950 flex items-center justify-center font-black shrink-0 shadow-xs">
                <Gift className="w-4 h-4 stroke-[2.5]" />
              </div>
              <div>
                <h4 className="text-xs font-black text-slate-800 flex items-center gap-1.5">
                  <span>Redeem Gift Voucher</span>
                  <Star className="w-3 h-3 text-amber-500" />
                </h4>
                <p className="text-[10px] text-slate-500 font-medium">
                  Have a promo code? Claim instant wallet balance
                </p>
              </div>
            </div>
            <span className="text-[11px] font-bold text-amber-600 flex items-center gap-1 shrink-0">
              <span>Claim</span>
              <ArrowRight className="w-3 h-3" />
            </span>
          </button>

          {/* Transaction History Section matching Screenshot 9 */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold text-slate-700 uppercase tracking-wide">
                Transaction History
              </h3>
              <button
                onClick={() => navigate('record')}
                className="text-xs font-bold text-blue-600 hover:underline"
              >
                View All →
              </button>
            </div>

            <div className="space-y-2">
              {recentTransactions.map((tx) => (
                <div
                  key={tx.id}
                  className="bg-white rounded-xl p-3 border border-slate-200/80 shadow-xs flex flex-col gap-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-3 min-w-0 flex-1">
                      <div
                        className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${
                          tx.isCredit
                            ? 'bg-emerald-50 text-emerald-600'
                            : 'bg-rose-50 text-rose-600'
                        }`}
                      >
                        {tx.isCredit ? (
                          <Plus className="w-4 h-4 stroke-[3]" />
                        ) : (
                          <ArrowUpRight className="w-4 h-4 stroke-[2.5]" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <h4 className="text-xs font-bold text-slate-800 break-words leading-snug">
                          {tx.displayTitle}
                        </h4>
                        <p className="text-[10px] text-slate-400">
                          {tx.date}
                        </p>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <span
                        className={`text-xs font-black ${
                          tx.displayStatus === 'failed'
                            ? 'text-slate-400 line-through'
                            : tx.isCredit
                            ? 'text-emerald-600'
                            : 'text-slate-700'
                        }`}
                      >
                        {tx.isCredit ? `+₹${tx.amount}` : `-₹${tx.amount}`}
                      </span>
                      <span
                        className={`block text-[9px] font-semibold mt-0.5 ${
                          tx.displayStatus === 'verified' || tx.displayStatus === 'completed'
                            ? 'text-emerald-600'
                            : tx.displayStatus === 'in_process'
                            ? 'text-purple-600'
                            : tx.displayStatus === 'pending'
                            ? 'text-amber-600'
                            : 'text-rose-600 font-bold'
                        }`}
                      >
                        {tx.displayStatus === 'verified' || tx.displayStatus === 'completed'
                          ? '✓ Approved'
                          : tx.displayStatus === 'in_process'
                          ? 'In Review'
                          : tx.displayStatus === 'pending'
                          ? 'Pending'
                          : '✕ Rejected'}
                      </span>
                    </div>
                  </div>

                  {tx.displayNote && (
                    <div
                      className={`w-full px-2.5 py-1.5 rounded-lg border text-[11px] leading-relaxed break-words whitespace-pre-wrap ${
                        tx.displayStatus === 'failed'
                          ? 'bg-rose-50 border-rose-200 text-rose-700 font-medium'
                          : tx.displayStatus === 'verified' || tx.displayStatus === 'completed'
                          ? 'bg-emerald-50/70 border-emerald-200 text-emerald-900'
                          : 'bg-slate-50 border-slate-200 text-slate-600'
                      }`}
                    >
                      {tx.displayNote}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Minimum Withdrawal Info Note matching Screenshot 9 */}
          <div className="flex items-center gap-2 p-3 bg-blue-50 border border-blue-100 rounded-xl text-blue-800 text-[11px]">
            <Info className="w-4 h-4 text-blue-600 shrink-0" />
            <span>Minimum withdrawal amount is ₹1,000</span>
          </div>
        </main>
      </div>
    </div>
  );
};
