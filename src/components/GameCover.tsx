import { useEffect, useState } from 'react';
import { Box, Compass, Disc3, Shield, Sparkles } from 'lucide-react';
import type { GameEntry } from '../types';

interface GameCoverProps {
  game: GameEntry;
  className?: string;
}

export function GameCover({ game, className = 'aspect-square' }: GameCoverProps) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [game.coverImage]);

  const showImage = Boolean(game.coverImage) && !imgFailed;

  if (showImage) {
    return (
      <div className={`relative overflow-hidden bg-slate-100 ${className}`}>
        <img
          src={game.coverImage}
          alt={`Illustration du jeu ${game.title}`}
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
        />
      </div>
    );
  }

  const isWiiU = game.platform === 'wiiu';
  const gradientStyle = isWiiU
    ? 'from-[#007BA1] via-[#009AC7] to-[#0E3A5C]'
    : 'from-[#1E293B] via-[#334155] to-[#0F172A]';

  const Icon =
    game.coverSymbol === 'shield'
      ? Shield
      : game.coverSymbol === 'planet'
      ? Compass
      : game.coverSymbol === 'star'
      ? Sparkles
      : game.coverSymbol === 'cube' || isWiiU
      ? Box
      : Disc3;

  return (
    <div
      className={`relative flex flex-col items-center justify-center overflow-hidden bg-gradient-to-br ${gradientStyle} p-6 text-white ${className}`}
    >
      <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-white/15">
        <Icon className="h-6 w-6 text-white" aria-hidden="true" />
      </div>
      <span className="font-mono text-xs tracking-wider text-white/85 tabular-nums">
        {game.titleId}
      </span>
      <span className="mt-1 line-clamp-2 text-center text-sm font-semibold leading-snug text-white">
        {game.title}
      </span>
    </div>
  );
}
