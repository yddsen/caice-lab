import { pad2 } from '../lib/games';

interface BallProps {
  num: number;
  zone: 'front' | 'back';
  size?: 'xs' | 'sm' | 'md' | 'lg';
  digit?: boolean;
  hit?: boolean;
  dimmed?: boolean;
  locked?: boolean;
  excluded?: boolean;
  onClick?: () => void;
  title?: string;
}

const SIZE_CLASSES: Record<NonNullable<BallProps['size']>, string> = {
  xs: 'h-6 w-6 text-[11px]',
  sm: 'h-7 w-7 text-xs',
  md: 'h-9 w-9 text-sm',
  lg: 'h-11 w-11 text-base',
};

export function Ball({
  num,
  zone,
  size = 'md',
  digit = false,
  hit = false,
  dimmed = false,
  locked = false,
  excluded = false,
  onClick,
  title,
}: BallProps) {
  const baseColor = zone === 'front' ? 'ball-red text-white' : 'ball-blue text-white';

  const visualClass = excluded
    ? 'bg-[#ECEAE3] text-[#9EA4B0] line-through border border-[#DBD7CC]'
    : dimmed
      ? 'bg-[#F0EFEA] text-[#7D8594] border border-[#E0DDD3]'
      : `${baseColor} ${hit ? 'ball-hit-ring scale-105' : ''}`;

  const interactiveClass = onClick
    ? 'cursor-pointer transition-transform duration-150 hover:scale-105 active:scale-95 select-none'
    : 'select-none';

  return (
    <span
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      onClick={onClick}
      onKeyDown={
        onClick
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onClick();
              }
            }
          : undefined
      }
      title={title}
      className={`relative inline-flex items-center justify-center rounded-full font-num font-bold leading-none shrink-0 ${SIZE_CLASSES[size]} ${visualClass} ${interactiveClass}`}
    >
      {digit ? String(num) : pad2(num)}
      {locked && !excluded && (
        <span className="absolute -top-1 -right-1 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-[#14171F] text-[9px] font-sans font-bold text-amber-300 ring-1 ring-white">
          胆
        </span>
      )}
    </span>
  );
}
