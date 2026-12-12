import React, { useMemo, useState } from 'react';
import { useApp } from '../../context/AppContext';
import { X, Users, RefreshCw, Crown, Phone } from 'lucide-react';
import { buildTeamHierarchy, normalizeMobile10 } from '../../utils/referralUtils';

type TierFilter = 'all' | 'l1' | 'l2' | 'l3';

export const TeamModal: React.FC = () => {
  const { isTeamModalOpen, setIsTeamModalOpen, user, registeredUsers, syncReferralWallet, isTeamSyncing } = useApp();
  const [tierFilter, setTierFilter] = useState<TierFilter>('all');
  const [isSyncing, setIsSyncing] = useState(false);

  const { directTeam, tier2Team, tier3PlusTeam: tier3Team, totalMembers } = useMemo(
    () => buildTeamHierarchy(user, registeredUsers),
    [user.referralCode, user.mobile, user.previousReferralCodes, registeredUsers]
  );

  const memberRows = useMemo(() => {
    const tagged = [
      ...directTeam.map((m) => ({ member: m, tier: 'L1' as const })),
      ...tier2Team.map((m) => ({ member: m, tier: 'L2' as const })),
      ...tier3Team.map((m) => ({ member: m, tier: 'L3+' as const })),
    ];
    const filtered =
      tierFilter === 'l1'
        ? tagged.filter((r) => r.tier === 'L1')
        : tierFilter === 'l2'
        ? tagged.filter((r) => r.tier === 'L2')
        : tierFilter === 'l3'
        ? tagged.filter((r) => r.tier === 'L3+')
        : tagged;

    return filtered.sort((a, b) => (b.member.joinedTimestamp || 0) - (a.member.joinedTimestamp || 0));
  }, [directTeam, tier2Team, tier3Team, tierFilter]);

  if (!isTeamModalOpen) return null;

  const totalCommission = (user.referralEarnings || 0) + (user.teamTaskEarnings || 0);
  const syncingNow = isSyncing || isTeamSyncing;

  const handleRefreshTeam = async () => {
    setIsSyncing(true);
    try {
      await syncReferralWallet();
    } finally {
      setIsSyncing(false);
    }
  };

  const formatMemberMobile = (mob?: string) => {
    const clean = normalizeMobile10(mob);
    if (clean.length === 10) {
      return `+91 ${clean.slice(0, 4)}•••${clean.slice(-3)}`;
    }
    return mob || 'Member';
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-fadeIn">
      <div className="bg-white rounded-3xl w-full max-w-sm max-h-[88vh] flex flex-col overflow-hidden shadow-2xl animate-scaleUp">
        <div className="bg-gradient-to-r from-purple-800 to-indigo-800 text-white p-4 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <Users className="w-5 h-5 text-purple-200" />
            <div>
              <h3 className="text-sm font-bold leading-tight">Team Referral Report</h3>
              <p className="text-[10px] text-purple-200">Live Downstream Royalty Network</p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              onClick={handleRefreshTeam}
              disabled={syncingNow}
              title="Refresh Team"
              className="p-1.5 rounded-full bg-white/10 text-white hover:bg-white/20 cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-4 h-4 ${syncingNow ? 'animate-spin' : ''}`} />
            </button>
            <button
              onClick={() => setIsTeamModalOpen(false)}
              className="p-1 rounded-full text-white/80 hover:text-white cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="p-4 space-y-3.5 overflow-y-auto flex-1">
          {/* Overview */}
          <div className="grid grid-cols-2 gap-2.5">
            <div className="bg-purple-50 p-3 rounded-2xl border border-purple-100 text-center">
              <span className="text-[10px] uppercase font-bold text-purple-600 block">Total Team</span>
              <p className="text-xl font-black text-purple-900 mt-0.5">{totalMembers}</p>
              <span className="text-[9px] text-slate-500">Registered members</span>
            </div>
            <div className="bg-emerald-50 p-3 rounded-2xl border border-emerald-100 text-center">
              <span className="text-[10px] uppercase font-bold text-emerald-600 block">Total Royalty</span>
              <p className="text-xl font-black text-emerald-700 mt-0.5">
                ₹{totalCommission.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
              </p>
              <span className="text-[9px] text-emerald-600">Plan &amp; task earnings</span>
            </div>
          </div>

          {/* Level Breakdown matching user specifications */}
          <div className="space-y-2">
            <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wide">
              Multi-Tier Royalty Levels
            </h4>

            {/* Level 1: 4.5% + 1.6% Daily */}
            <button
              type="button"
              onClick={() => setTierFilter(tierFilter === 'l1' ? 'all' : 'l1')}
              className={`w-full text-left bg-blue-50/70 rounded-xl p-2.5 border transition-all flex items-center justify-between cursor-pointer ${
                tierFilter === 'l1' ? 'border-blue-500 ring-1 ring-blue-400' : 'border-blue-200'
              }`}
            >
              <div>
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-black text-blue-900">Level 1 (Direct Friends)</span>
                  <span className="text-[9px] font-black bg-blue-600 text-white px-1.5 py-0.2 rounded">
                    4.5% + 1.6%
                  </span>
                </div>
                <p className="text-[10px] text-blue-700 mt-0.5">
                  {directTeam.length} direct members &bull; 4.5% plan + 1.6% daily tasks
                </p>
              </div>
              <span className="text-xs font-black text-blue-800 shrink-0">
                {directTeam.length} Active
              </span>
            </button>

            {/* Level 2: 1.5% */}
            <button
              type="button"
              onClick={() => setTierFilter(tierFilter === 'l2' ? 'all' : 'l2')}
              className={`w-full text-left bg-purple-50/70 rounded-xl p-2.5 border transition-all flex items-center justify-between cursor-pointer ${
                tierFilter === 'l2' ? 'border-purple-500 ring-1 ring-purple-400' : 'border-purple-200'
              }`}
            >
              <div>
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-black text-purple-900">Level 2 (Friends of Friends)</span>
                  <span className="text-[9px] font-black bg-purple-600 text-white px-1.5 py-0.2 rounded">
                    1.5%
                  </span>
                </div>
                <p className="text-[10px] text-purple-700 mt-0.5">
                  {tier2Team.length} members &bull; 1.5% on plan purchases
                </p>
              </div>
              <span className="text-xs font-black text-purple-800 shrink-0">
                {tier2Team.length} Active
              </span>
            </button>

            {/* Level 3+: 1.0% */}
            <button
              type="button"
              onClick={() => setTierFilter(tierFilter === 'l3' ? 'all' : 'l3')}
              className={`w-full text-left bg-emerald-50/70 rounded-xl p-2.5 border transition-all flex items-center justify-between cursor-pointer ${
                tierFilter === 'l3' ? 'border-emerald-500 ring-1 ring-emerald-400' : 'border-emerald-200'
              }`}
            >
              <div>
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-black text-emerald-900">Level 3+ (Downstream Team)</span>
                  <span className="text-[9px] font-black bg-emerald-600 text-white px-1.5 py-0.2 rounded">
                    1.0%
                  </span>
                </div>
                <p className="text-[10px] text-emerald-700 mt-0.5">
                  {tier3Team.length} members &bull; 1.0% downstream plan bonus
                </p>
              </div>
              <span className="text-xs font-black text-emerald-800 shrink-0">
                {tier3Team.length} Active
              </span>
            </button>
          </div>

          {/* Invited Team Members List */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wide">
                Invited Members ({memberRows.length})
              </h4>
              <div className="flex items-center gap-1">
                {(['all', 'l1', 'l2', 'l3'] as const).map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setTierFilter(tab)}
                    className={`px-2 py-0.5 rounded-md text-[10px] font-bold cursor-pointer transition-colors ${
                      tierFilter === tab
                        ? 'bg-purple-700 text-white'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    {tab === 'all' ? 'All' : tab.toUpperCase()}
                  </button>
                ))}
              </div>
            </div>

            {memberRows.length === 0 ? (
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 text-center">
                <p className="text-xs font-semibold text-slate-500">
                  No members found in this tier yet.
                </p>
                <p className="text-[10px] text-slate-400 mt-0.5">
                  Share your invite code or tap the refresh icon above to sync latest members.
                </p>
              </div>
            ) : (
              <div className="max-h-52 overflow-y-auto space-y-1.5 pr-0.5">
                {memberRows.map(({ member, tier }) => {
                  const vipLvl = member.vipLevel || 0;
                  const tierBadgeClass =
                    tier === 'L1'
                      ? 'bg-blue-100 text-blue-700 border-blue-200'
                      : tier === 'L2'
                      ? 'bg-purple-100 text-purple-700 border-purple-200'
                      : 'bg-emerald-100 text-emerald-700 border-emerald-200';
                  return (
                    <div
                      key={normalizeMobile10(member.mobile) || member.referralCode || member.name}
                      className="bg-slate-50 border border-slate-200/80 rounded-xl px-3 py-2 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-bold text-slate-800 truncate">
                            {member.name || 'Member'}
                          </span>
                          <span className={`text-[9px] font-black px-1.5 py-0.2 rounded border ${tierBadgeClass}`}>
                            {tier}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 text-[10px] text-slate-500 mt-0.5">
                          <span className="inline-flex items-center gap-0.5 font-mono">
                            <Phone className="w-2.5 h-2.5" />
                            {formatMemberMobile(member.mobile)}
                          </span>
                          {member.joinedDate && <span>&bull; {member.joinedDate}</span>}
                        </div>
                      </div>
                      <span
                        className={`shrink-0 inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-lg border ${
                          vipLvl > 0
                            ? 'bg-amber-50 text-amber-700 border-amber-200'
                            : 'bg-white text-slate-500 border-slate-200'
                        }`}
                      >
                        {vipLvl > 0 && <Crown className="w-2.5 h-2.5 text-amber-500" />}
                        {vipLvl > 0 ? `VIP ${vipLvl}` : 'Free'}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <div className="p-4 pt-2 border-t border-slate-100 shrink-0">
          <button
            onClick={() => setIsTeamModalOpen(false)}
            className="w-full py-2.5 bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs rounded-xl shadow-xs active:scale-98 transition-all cursor-pointer"
          >
            Close Report
          </button>
        </div>
      </div>
    </div>
  );
};
