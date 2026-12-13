import React, { useId } from 'react';

interface AnimatedAvatarProps {
  variant?: 'merchant' | 'courier';
  size?: 'sm' | 'md' | 'lg';
  className?: string;
  label?: string;
}

const SIZE_CLASSES: Record<NonNullable<AnimatedAvatarProps['size']>, string> = {
  sm: 'w-9 h-9',
  md: 'w-12 h-12',
  lg: 'w-14 h-14',
};

export const AnimatedAvatar: React.FC<AnimatedAvatarProps> = ({
  variant = 'merchant',
  size = 'md',
  className = '',
  label,
}) => {
  const uid = useId().replace(/:/g, '');
  const isCourier = variant === 'courier';

  const gradBgId = `av-bg-${uid}`;
  const gradAccentId = `av-acc-${uid}`;
  const gradRingId = `av-ring-${uid}`;

  return (
    <div
      role="img"
      aria-label={label || (isCourier ? 'مندوب التوصيل' : 'صورة التاجر')}
      className={`relative inline-flex items-center justify-center shrink-0 select-none ${SIZE_CLASSES[size]} ${className}`}
    >
      <svg
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="w-full h-full overflow-visible"
      >
        <defs>
          <linearGradient id={gradBgId} x1="6" y1="6" x2="58" y2="58" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={isCourier ? '#0d2629' : '#13203d'} />
            <stop offset="100%" stopColor="#091124" />
          </linearGradient>
          <linearGradient id={gradAccentId} x1="16" y1="12" x2="48" y2="54" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={isCourier ? '#4edea3' : '#b4c5ff'} />
            <stop offset="100%" stopColor={isCourier ? '#10b981' : '#4edea3'} />
          </linearGradient>
          <linearGradient id={gradRingId} x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={isCourier ? '#4edea3' : '#60a5fa'} stopOpacity="0.9" />
            <stop offset="50%" stopColor="#4edea3" stopOpacity="0.15" />
            <stop offset="100%" stopColor={isCourier ? '#34d399' : '#b4c5ff'} stopOpacity="0.85" />
          </linearGradient>
        </defs>

        {/* Soft breathing aura */}
        <circle
          cx="32"
          cy="32"
          r="29"
          stroke={`url(#${gradRingId})`}
          strokeWidth="1.75"
          strokeDasharray="10 6"
          opacity="0.85"
        >
          <animateTransform
            attributeName="transform"
            type="rotate"
            from="0 32 32"
            to="360 32 32"
            dur="18s"
            repeatCount="indefinite"
          />
        </circle>

        {/* Main circular container */}
        <circle
          cx="32"
          cy="32"
          r="26"
          fill={`url(#${gradBgId})`}
          stroke={isCourier ? 'rgba(78,222,163,0.35)' : 'rgba(180,197,255,0.3)'}
          strokeWidth="1.5"
        />

        {/* Subtle inner glow pulse */}
        <circle cx="32" cy="24" r="14" fill={isCourier ? '#4edea3' : '#60a5fa'} opacity="0.08">
          <animate attributeName="opacity" values="0.06;0.14;0.06" dur="4s" repeatCount="indefinite" />
        </circle>

        {isCourier ? (
          /* Courier helmet & visor sleek vector avatar */
          <g>
            {/* Shoulders / Jacket */}
            <path
              d="M15.5 50.5C17.8 43.2 24 39.5 32 39.5C40 39.5 46.2 43.2 48.5 50.5"
              fill={`url(#${gradAccentId})`}
              opacity="0.9"
            />
            {/* Helmet dome */}
            <path
              d="M21 27C21 20.4 25.9 15.5 32 15.5C38.1 15.5 43 20.4 43 27V31.2C43 34.8 38.6 37 32 37C25.4 37 21 34.8 21 31.2V27Z"
              fill="#e2e8f0"
            />
            {/* Visor */}
            <path
              d="M23.5 25.5C23.5 23.8 24.9 22.8 26.8 22.8H37.2C39.1 22.8 40.5 23.8 40.5 25.5V28.3C40.5 29.8 39 30.8 36.8 30.8H27.2C25 30.8 23.5 29.8 23.5 28.3V25.5Z"
              fill="#0b1326"
            />
            {/* Visor glint */}
            <path
              d="M26 25.4H33.5"
              stroke="#4edea3"
              strokeWidth="1.6"
              strokeLinecap="round"
              opacity="0.9"
            />
          </g>
        ) : (
          /* Merchant / Store Executive vector avatar */
          <g>
            {/* Shoulders */}
            <path
              d="M15.5 50.5C18 43.2 24.1 39.5 32 39.5C39.9 39.5 46 43.2 48.5 50.5"
              fill={`url(#${gradAccentId})`}
              opacity="0.92"
            />
            {/* Collar accent */}
            <path
              d="M27.5 40L32 45.2L36.5 40"
              stroke="#0b1326"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            {/* Head */}
            <circle cx="32" cy="25.5" r="9.2" fill="#e2e8f0" />
            {/* Hair / Crown accent */}
            <path
              d="M22.8 24.8C23.1 19.6 27 16 32 16C37 16 40.9 19.6 41.2 24.8C38.6 22.2 35.6 21.3 32 21.3C28.4 21.3 25.4 22.2 22.8 24.8Z"
              fill="#1e293b"
            />
          </g>
        )}
      </svg>
    </div>
  );
};
