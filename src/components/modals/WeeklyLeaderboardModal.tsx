import React, { useState, useEffect, useMemo } from 'react';
import {
  X,
  Trophy,
  Crown,
  Users,
  TrendingUp,
  Clock,
  ArrowRight,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { LeaderboardUser } from '../../types';
import { defaultLeaderboardEarners, defaultLeaderboardReferrers } from '../../data/initialData';
import { buildTeamHierarchy, normalizeMobile10 } from '../../utils/referralUtils';

const maskMobile = (raw?: string): string => {
  const digits = normalizeMobile10(raw);
  if (digits.length === 10) {
    return `+91 ${digits.slice(0, 2)}*** ${digits.slice(-4)}`;
  }
  return raw || '+91 98*** 0000';
};

export const WeeklyLeaderboardModal: React.FC<{
  isOpen: boolean;
  onClose: () => void;
}> = ({ isOpen, onClose }) => {
  const { user, registeredUsers, adminSettings, navigate } = useApp();
  const [tab, setTab] = useState<'earners' | 'referrers'>('earners');

  // Calculate countdown to upcoming Sunday 23:59:59 IST
  const [timeLeft, setTimeLeft] = useState<{ days: number; hours: number; minutes: number; seconds: number }>({
    days: 0,
    hours: 0,
    minutes: 0,
    seconds: 0,
  });

  useEffect(() => {
    const updateCountdown = () => {
      const now = new Date();
      const dayOfWeek = now.getDay();
      const daysUntilSunday = (7 - dayOfWeek) % 7;
      const target = new Date(now);
      target.setDate(now.getDate() + (daysUntilSunday === 0 ? 7 : daysUntilSunday));
      target.setHours(23, 59, 59, 999);

      const diff = Math.max(0, target.getTime() - now.getTime());
      const days = Math.floor(diff / (1000 * 60 * 60 * 24));
      const hours = Math.floor((diff / (1000 * 60 * 60)) % 24);
      const minutes = Math.floor((diff / 1000 / 60) % 60);
      const seconds = Math.floor((diff / 1000) % 60);

      setTimeLeft({ days, hours, minutes, seconds });
    };

    updateCountdown();
    const interval = setInterval(updateCountdown, 1000);
    return () => clearInterval(interval);
  }, []);

  const topEarners: LeaderboardUser[] = useMemo(() => {
    const configured =
      Array.isArray(adminSettings.leaderboardTopEarners) && adminSettings.leaderboardTopEarners.length > 0
        ? adminSettings.leaderboardTopEarners
        : defaultLeaderboardEarners;

    const myCleanMob = normalizeMobile10(user?.mobile);
    const merged = configured.map((entry) => {
      const entryMob = normalizeMobile10(entry.userMobile || entry.mobile);
      const liveUser =
        myCleanMob && entryMob === myCleanMob
          ? user
          : registeredUsers.find((u) => normalizeMobile10(u.mobile) === entryMob);

      if (liveUser) {
        return {
          ...entry,
          name: liveUser.name || entry.name,
          mobile: maskMobile(liveUser.mobile),
          vipTag: liveUser.vipTag || (liveUser.vipLevel ? `VIP LV ${liveUser.vipLevel}` : entry.vipTag),
          totalEarned: Math.max(0, Number(liveUser.totalEarned ?? entry.totalEarned ?? 0)),
        };
      }
      return entry;
    });

    return [...merged]
      .sort((a, b) => (Number(b.totalEarned) || 0) - (Number(a.totalEarned) || 0))
      .map((item, idx) => ({ ...item, rank: idx + 1 }));
  }, [adminSettings.leaderboardTopEarners, registeredUsers, user]);

  const topReferrers: LeaderboardUser[] = useMemo(() => {
    const configured =
      Array.isArray(adminSettings.leaderboardTopReferrers) && adminSettings.leaderboardTopReferrers.length > 0
        ? adminSettings.leaderboardTopReferrers
        : defaultLeaderboardReferrers;

    return [...configured]
      .sort((a, b) => (Number(b.totalReferrals) || 0) - (Number(a.totalReferrals) || 0))
      .map((item, idx) => ({ ...item, rank: idx + 1 }));
  }, [adminSettings.leaderboardTopReferrers]);

  const myInvitesCount = useMemo(
    () => buildTeamHierarchy(user, registeredUsers).totalMembers,
    [user.referralCode, user.mobile, user.previousReferralCodes, registeredUsers]
  );

  const currentList = tab === 'earners' ? topEarners : topReferrers;
  const myRank = useMemo(() => {
    const myMob = normalizeMobile10(user?.mobile);
    const matched = currentList.find((item) => {
      const itemMob = normalizeMobile10(item.userMobile || item.mobile);
      if (myMob && itemMob && itemMob === myMob) return true;
      return false;
    });
    if (matched) return matched.rank;

    const myScore = tab === 'earners' ? Number(user?.totalEarned) || 0 : myInvitesCount;
    const betterCount = currentList.filter((item) => {
      const score = tab === 'earners' ? Number(item.totalEarned) || 0 : Number(item.totalReferrals) || 0;
      return score > myScore;
    }).length;
    return betterCount + 1;
  }, [currentList, tab, user?.mobile, user?.totalEarned, myInvitesCount]);

  const first = currentList[0];
  const second = currentList[1];
  const third = currentList[2];
  const rest = currentList.slice(3);

  const contestTitle = adminSettings.leaderboardTitle?.trim() || 'Weekly Mega Contest 🏆';
  const prizePoolText = adminSettings.leaderboardPrizePoolText?.trim() || '₹2,500 Prize Pool Every Sunday';

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
      <div className="bg-gradient-to-b from-slate-900 via-indigo-950 to-slate-950 text-white rounded-3xl w-full max-w-sm overflow-hidden shadow-2xl border border-indigo-500/30 my-auto animate-in fade-in zoom-in-95 duration-200 flex flex-col max-h-[92vh]">
        {/* HEADER */}
        <div className="bg-gradient-to-r from-amber-600 via-yellow-600 to-amber-700 p-3.5 flex items-center justify-between border-b border-amber-400/30 shrink-0">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-slate-950 text-amber-300 flex items-center justify-center font-black shadow-md">
              <Trophy className="w-4 h-4 stroke-[2.5]" />
            </div>
            <div>
              <h3 className="text-sm font-black text-slate-950 leading-tight">
                {contestTitle}
              </h3>
              <p className="text-[10px] text-amber-950 font-bold flex items-center gap-1">
                <span>{prizePoolText}</span>
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-full text-slate-950/80 hover:text-slate-950 hover:bg-white/20 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* COUNTDOWN TIMER BANNER */}
        <div className="bg-slate-950 p-2.5 px-4 flex items-center justify-between border-b border-white/10 shrink-0">
          <div className="flex items-center gap-1.5 text-xs text-slate-300 font-bold">
            <Clock className="w-3.5 h-3.5 text-amber-400" />
            <span>Weekly Reset In:</span>
          </div>
          <div className="flex items-center gap-1 font-mono font-black text-xs text-amber-300">
            <span className="bg-white/10 px-1.5 py-0.5 rounded">{timeLeft.days}d</span>:
            <span className="bg-white/10 px-1.5 py-0.5 rounded">{timeLeft.hours}h</span>:
            <span className="bg-white/10 px-1.5 py-0.5 rounded">{timeLeft.minutes}m</span>:
            <span className="bg-white/10 px-1.5 py-0.5 rounded">{timeLeft.seconds}s</span>
          </div>
        </div>

        {/* TABS */}
        <div className="flex p-2 bg-slate-900 border-b border-white/10 gap-2 shrink-0">
          <button
            onClick={() => setTab('earners')}
            className={`flex-1 py-1.5 px-3 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 transition cursor-pointer ${
              tab === 'earners'
                ? 'bg-gradient-to-r from-amber-400 to-yellow-500 text-slate-950 shadow-md font-black'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <TrendingUp className="w-3.5 h-3.5" />
            <span>Top Earners</span>
          </button>
          <button
            onClick={() => setTab('referrers')}
            className={`flex-1 py-1.5 px-3 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 transition cursor-pointer ${
              tab === 'referrers'
                ? 'bg-gradient-to-r from-amber-400 to-yellow-500 text-slate-950 shadow-md font-black'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span>Top Referrers</span>
          </button>
        </div>

        {/* SCROLLABLE BODY */}
        <div className="flex-1 overflow-y-auto p-3 space-y-3.5">
          {/* TOP 3 PODIUM */}
          <div className="grid grid-cols-3 gap-2 pt-2 items-end">
            {/* 2ND PLACE */}
            {second && (
              <div className="bg-gradient-to-t from-slate-900 to-slate-800 border border-slate-700/80 rounded-2xl p-2.5 text-center flex flex-col items-center justify-end relative shadow-md">
                <div className="w-6 h-6 rounded-full bg-slate-300 text-slate-950 text-xs font-black flex items-center justify-center mb-1 shadow-md">
                  2
                </div>
                <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-slate-300 to-slate-100 text-slate-950 font-black text-xs flex items-center justify-center mb-1 shadow-sm">
                  {(second.name || 'M').charAt(0)}
                </div>
                <span className="text-[11px] font-black text-white truncate max-w-full block">
                  {(second.name || 'Member').split(' ')[0]}
                </span>
                <span className="text-[9px] font-mono text-emerald-400 font-bold block mt-0.5">
                  {tab === 'earners' ? `₹${(second.totalEarned || 0).toLocaleString('en-IN')}` : `${second.totalReferrals || 0} Invites`}
                </span>
                <span className="mt-1 text-[8px] font-black bg-slate-700 text-amber-300 px-1.5 py-0.2 rounded-full border border-amber-400/30">
                  Prize ₹{second.prizeAmount}
                </span>
              </div>
            )}

            {/* 1ST PLACE (CENTER, HIGHER) */}
            {first && (
              <div className="bg-gradient-to-t from-amber-950/80 to-amber-900/60 border-2 border-amber-400 rounded-2xl p-3 text-center flex flex-col items-center justify-end relative shadow-xl -mt-2">
                <Crown className="w-5 h-5 text-amber-300 absolute -top-3 left-1/2 -translate-x-1/2 drop-shadow-md" />
                <div className="w-7 h-7 rounded-full bg-gradient-to-tr from-amber-400 to-yellow-300 text-slate-950 text-xs font-black flex items-center justify-center mb-1 shadow-lg">
                  1
                </div>
                <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-amber-400 to-yellow-300 text-slate-950 font-black text-sm flex items-center justify-center mb-1 shadow-md border-2 border-white">
                  {(first.name || 'M').charAt(0)}
                </div>
                <span className="text-xs font-black text-white truncate max-w-full block">
                  {(first.name || 'Member').split(' ')[0]}
                </span>
                <span className="text-[10px] font-mono text-amber-300 font-black block mt-0.5">
                  {tab === 'earners' ? `₹${(first.totalEarned || 0).toLocaleString('en-IN')}` : `${first.totalReferrals || 0} Invites`}
                </span>
                <span className="mt-1 text-[9px] font-black bg-amber-400 text-slate-950 px-2 py-0.5 rounded-full shadow-sm">
                  Prize ₹{first.prizeAmount} 👑
                </span>
              </div>
            )}

            {/* 3RD PLACE */}
            {third && (
              <div className="bg-gradient-to-t from-slate-900 to-slate-800 border border-amber-700/50 rounded-2xl p-2.5 text-center flex flex-col items-center justify-end relative shadow-md">
                <div className="w-6 h-6 rounded-full bg-amber-700 text-amber-100 text-xs font-black flex items-center justify-center mb-1 shadow-md">
                  3
                </div>
                <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-amber-700 to-amber-600 text-white font-black text-xs flex items-center justify-center mb-1 shadow-sm">
                  {(third.name || 'M').charAt(0)}
                </div>
                <span className="text-[11px] font-black text-white truncate max-w-full block">
                  {(third.name || 'Member').split(' ')[0]}
                </span>
                <span className="text-[9px] font-mono text-emerald-400 font-bold block mt-0.5">
                  {tab === 'earners' ? `₹${(third.totalEarned || 0).toLocaleString('en-IN')}` : `${third.totalReferrals || 0} Invites`}
                </span>
                <span className="mt-1 text-[8px] font-black bg-amber-950 text-amber-300 px-1.5 py-0.2 rounded-full border border-amber-400/30">
                  Prize ₹{third.prizeAmount}
                </span>
              </div>
            )}
          </div>

          {/* RANKS 4 TO 10+ LIST */}
          {rest.length > 0 && (
            <div className="space-y-1.5">
              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block px-1">
                Runners Up (Ranks 4 - {currentList.length})
              </span>
              {rest.map((u) => (
                <div
                  key={`${u.rank}_${u.mobile}_${u.name}`}
                  className="bg-white/5 hover:bg-white/10 border border-white/10 rounded-2xl p-2 px-3 flex items-center justify-between text-xs"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-5 text-center font-bold text-slate-400 font-mono text-xs">
                      #{u.rank}
                    </span>
                    <div className="w-7 h-7 rounded-xl bg-slate-800 text-white font-bold text-[11px] flex items-center justify-center shrink-0">
                      {(u.name || 'M').charAt(0)}
                    </div>
                    <div className="min-w-0">
                      <span className="font-bold text-white block truncate text-[11px]">
                        {u.name}
                      </span>
                      <span className="text-[9px] text-slate-400 font-mono">{u.mobile}</span>
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    <span className="font-mono font-black text-emerald-400 text-[11px] block">
                      {tab === 'earners' ? `₹${(u.totalEarned || 0).toLocaleString('en-IN')}` : `${u.totalReferrals || 0} Invites`}
                    </span>
                    <span className="text-[8px] font-bold text-amber-300 bg-amber-400/10 px-1.5 py-0.2 rounded">
                      +₹{u.prizeAmount} Prize
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* STICKY USER RANK FOOTER */}
        <div className="p-3 bg-slate-950 border-t border-white/10 flex items-center justify-between shrink-0">
          <div>
            <span className="text-[9px] text-slate-400 uppercase font-bold block">
              Your Current Status
            </span>
            <div className="text-xs font-black text-white flex items-center gap-1.5">
              <span className="text-amber-400">Rank #{myRank}</span>
              <span>&bull;</span>
              <span className="text-emerald-400 font-mono">
                {tab === 'earners'
                  ? `₹${(Number(user.totalEarned) || 0).toLocaleString('en-IN')} Earned`
                  : `${myInvitesCount} Invites`}
              </span>
            </div>
          </div>

          <button
            onClick={() => {
              onClose();
              if (tab === 'earners') {
                navigate('mission');
              } else {
                navigate('referral_earn');
              }
            }}
            className="py-1.5 px-3 rounded-xl bg-gradient-to-r from-amber-400 to-yellow-500 text-slate-950 font-black text-xs flex items-center gap-1 cursor-pointer active:scale-95 transition shadow-sm"
          >
            <span>Boost Rank</span>
            <ArrowRight className="w-3.5 h-3.5 stroke-[3]" />
          </button>
        </div>
      </div>
    </div>
  );
};
