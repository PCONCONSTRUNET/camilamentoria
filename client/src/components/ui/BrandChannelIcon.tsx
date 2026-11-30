import React from 'react';

interface IconProps {
  size?: number;
  className?: string;
}

/** Authentic Google Meet multi-color camera emblem */
export function GoogleMeetIcon({ size = 18, className = '' }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
    >
      <rect width="48" height="48" rx="12" fill="#FFFFFF" />
      <path d="M27.5 24L33 17.75V30.25L27.5 24Z" fill="#00832D" />
      <path d="M11 29.5V35.5C11 36.6 11.9 37.5 13 37.5H19V29.5H11Z" fill="#0066DA" />
      <path d="M19 10.5L11 18.5H19V10.5Z" fill="#E94235" />
      <path d="M19 18.5H11V29.5H19V18.5Z" fill="#2684FC" />
      <path
        d="M36.3 13.7L33 16.4V31.6L36.3 34.3C37.1 35 38.5 34.4 38.5 33.3V14.7C38.5 13.6 37.1 13 36.3 13.7Z"
        fill="#00AC47"
      />
      <path
        d="M27.5 24V29.5H19V37.5H31C32.1 37.5 33 36.6 33 35.5V30.25L27.5 24Z"
        fill="#00AC47"
      />
      <path
        d="M31 10.5H19V18.5H27.5V24L33 17.75V12.5C33 11.4 32.1 10.5 31 10.5Z"
        fill="#FFBA00"
      />
    </svg>
  );
}

/** Authentic WhatsApp brand emblem */
export function WhatsAppIcon({ size = 18, className = '' }: IconProps) {
  return (
    <img
      src="/icons/whatsapp.png"
      alt=""
      width={size}
      height={size}
      style={{ width: size, height: size }}
      aria-hidden="true"
      className={`shrink-0 object-contain ${className}`}
    />
  );
}

/** Crisp original full-color email envelope emblem */
export function EmailIcon({ size = 18, className = '' }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
    >
      <defs>
        <linearGradient id="emailTileGrad" x1="6" y1="6" x2="42" y2="42" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#38BDF8" />
          <stop offset="100%" stopColor="#1D4ED8" />
        </linearGradient>
      </defs>
      <rect x="3" y="3" width="42" height="42" rx="11" fill="url(#emailTileGrad)" />
      <rect x="9.5" y="13.5" width="29" height="21" rx="3.2" fill="#FFFFFF" />
      <path
        d="M10.4 15.2L24 25.4L37.6 15.2"
        stroke="#1D4ED8"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M10.5 32.8L18.6 24.8M37.5 32.8L29.4 24.8"
        stroke="#93C5FD"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** Authentic Mercado Pago handshake brand emblem */
export function MercadoPagoIcon({ size = 24, className = '' }: IconProps) {
  return (
    <img
      src="/icons/mercadopago.svg"
      alt="Mercado Pago"
      width={size}
      height={size}
      style={{ width: size, height: size }}
      aria-hidden="true"
      className={`shrink-0 object-contain ${className}`}
    />
  );
}

export function ChannelBrandIcon({
  channel,
  size = 18,
  className = '',
}: IconProps & { channel: 'meet' | 'whatsapp' }) {
  return channel === 'whatsapp' ? (
    <WhatsAppIcon size={size} className={className} />
  ) : (
    <GoogleMeetIcon size={size} className={className} />
  );
}
