import React, { createContext, useContext, useEffect, useState } from 'react';
import { apiFetch } from '../lib/api';
import type { CardFeeConfig } from '../lib/cardFees';

export interface PublicConfig {
  platformName: string;
  platformTagline: string;
  logoVariant: 'transparent' | 'solid';
  primaryColor: string;
  accentColor: string;
  contact: {
    whatsappNumber: string;
    contactEmail: string;
    instagramUrl: string;
    youtubeUrl: string;
    otherSocialUrl: string;
    attendanceHours: string;
    supportMessage: string;
  };
  mentorshipJoinLeadMinutes: number;
  activePaymentGateway: string;
  availableGateways: Array<{
    name: 'efi' | 'mercadopago' | 'stripe';
    label: string;
    configured: boolean;
    supportedMethods: ('pix' | 'credit_card')[];
  }>;
  cardFees?: CardFeeConfig;
  termsOfUse: string;
  privacyPolicy: string;
  refundPolicy: string;
  introVideo?: {
    title: string;
    description: string;
    url: string;
  };
  mentorBio?: {
    title: string;
    text: string;
    photoUrl: string;
  };
  mercadoPagoPublicKey?: string | null;
  vapidPublicKey: string | null;
  oneSignalAppId?: string | null;
  oneSignalSafariWebId?: string | null;
  isDevelopment: boolean;
}

interface ConfigContextValue {
  config: PublicConfig | null;
  refreshConfig: () => Promise<void>;
}

const ConfigContext = createContext<ConfigContextValue>({
  config: null,
  refreshConfig: async () => {},
});

export function ConfigProvider({ children }: { children: React.ReactNode }) {
  const [config, setConfig] = useState<PublicConfig | null>(null);

  async function refreshConfig() {
    try {
      const data = await apiFetch<PublicConfig>('/api/public/config');
      setConfig(data);
    } catch {
      // Keep graceful defaults
    }
  }

  useEffect(() => {
    void refreshConfig();
  }, []);

  useEffect(() => {
    const title = config?.platformName?.trim();
    document.title = title || 'Mentoria ELO';
  }, [config?.platformName]);

  return (
    <ConfigContext.Provider value={{ config, refreshConfig }}>
      {children}
    </ConfigContext.Provider>
  );
}

export function useConfig() {
  return useContext(ConfigContext);
}
