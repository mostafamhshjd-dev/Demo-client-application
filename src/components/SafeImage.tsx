import { Image as ImageIcon, Map, Store, Truck, User, Warehouse } from 'lucide-react';
import React, { useEffect, useState } from 'react';

interface SafeImageProps {
  src: string;
  alt: string;
  className?: string;
  fallbackIcon?: string;
  fallbackSrc?: string;
}

const FallbackIconMap: Record<string, React.ComponentType<{ className?: string }>> = {
  local_shipping: Truck,
  person: User,
  store: Store,
  map: Map,
  warehouse: Warehouse,
};

export const SafeImage: React.FC<SafeImageProps> = ({
  src,
  alt,
  className = '',
  fallbackIcon = 'image',
  fallbackSrc,
}) => {
  const [errored, setErrored] = useState(false);
  const [fallbackErrored, setFallbackErrored] = useState(false);
  const Icon = FallbackIconMap[fallbackIcon] || ImageIcon;

  useEffect(() => {
    setErrored(false);
  }, [src]);

  useEffect(() => {
    setFallbackErrored(false);
  }, [fallbackSrc]);

  const effectiveSrc =
    !errored && src
      ? src
      : !fallbackErrored && fallbackSrc && fallbackSrc !== src
      ? fallbackSrc
      : '';

  if (!effectiveSrc) {
    return (
      <div
        className={`flex items-center justify-center bg-gradient-to-br from-surface-container-high to-surface-container-lowest text-secondary ${className}`}
        role="img"
        aria-label={alt}
      >
        <Icon className="w-5 h-5" />
      </div>
    );
  }

  return (
    <img
      src={effectiveSrc}
      alt={alt}
      referrerPolicy="no-referrer"
      className={className}
      onError={() => {
        if (!errored && src) {
          setErrored(true);
        } else {
          setFallbackErrored(true);
        }
      }}
    />
  );
};
