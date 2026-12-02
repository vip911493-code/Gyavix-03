import React from 'react';
import { motion } from 'motion/react';
import { Check, Gamepad2, X } from 'lucide-react';
import { GameInviteRecord } from '../game/friendsService';

interface InviteBannerProps {
  invite: GameInviteRecord;
  busy?: boolean;
  onAccept: (invite: GameInviteRecord) => void;
  onDecline: (invite: GameInviteRecord) => void;
}

export const InviteBanner: React.FC<InviteBannerProps> = ({
  invite,
  busy = false,
  onAccept,
  onDecline,
}) => {
  return (
    <motion.div
      initial={{ opacity: 0, y: -16, scale: 0.96 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: -12, scale: 0.96 }}
      className="fixed top-3 left-1/2 -translate-x-1/2 z-50 w-[min(92vw,440px)] rounded-xl bg-[#09152b]/96 border border-cyan-400/70 shadow-[0_0_32px_rgba(34,211,238,0.3)] px-3.5 py-2.5 flex items-center justify-between gap-2.5 pointer-events-auto"
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <div className="w-9 h-9 rounded-lg bg-cyan-500/20 border border-cyan-400/50 flex items-center justify-center shrink-0">
          <Gamepad2 className="w-4 h-4 text-cyan-300" />
        </div>
        <div className="min-w-0">
          <div className="text-[10px] font-display font-bold tracking-wider text-cyan-300">
            GAME INVITATION · SECTOR {String(invite.levelNumber).padStart(2, '0')}
          </div>
          <div className="text-xs sm:text-sm font-display font-bold text-white truncate">
            {invite.fromCallsign}{' '}
            <span className="font-mono-num text-[11px] font-normal text-slate-400">
              ({invite.fromPlayerId})
            </span>
          </div>
        </div>
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          disabled={busy}
          onClick={() => onAccept(invite)}
          className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-display font-bold text-xs cursor-pointer active:scale-95"
        >
          <Check className="w-3.5 h-3.5" />
          <span>Accept</span>
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => onDecline(invite)}
          aria-label="Decline invitation"
          className="flex items-center justify-center w-8 h-8 rounded-lg bg-slate-800 hover:bg-rose-500/25 border border-slate-600 hover:border-rose-400 text-slate-200 cursor-pointer active:scale-95"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </motion.div>
  );
};
