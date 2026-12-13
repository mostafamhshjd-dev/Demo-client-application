import { Image as ImageIcon, Map, Store, Truck, User, Warehouse } from 'lucide-react';
import React, { useState } from 'react';

interface SafeImageProps {
  src: string;
  alt: string;
  className?: string;
  fallbackIcon?: string;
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
}) => {
  const [errored, setErrored] = useState(false);
  const Icon = FallbackIconMap[fallbackIcon] || ImageIcon;

  if (errored || !src) {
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
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      className={className}
      onError={() => setErrored(true)}
    />
  );
};
