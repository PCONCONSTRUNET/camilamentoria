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
  /** False until the settings arrive (or fail), so nothing is presented as missing too early. */
  configReady: boolean;
  refreshConfig: () => Promise<void>;
}

const ConfigContext = createContext<ConfigContextValue>({
  config: null,
  configReady: false,
  refreshConfig: async () => {},
});

export function ConfigProvider({ children }: { children: React.ReactNode }) {
  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [configReady, setConfigReady] = useState(false);

  async function refreshConfig() {
    try {
      const data = await apiFetch<PublicConfig>('/api/public/config');
      setConfig(data);
    } catch {
      // Keep graceful defaults
    } finally {
      setConfigReady(true);
    }
  }

  useEffect(() => {
    // The CDN copy shows the page at once; the live settings replace it as soon as they arrive
    apiFetch<PublicConfig>('/api/public/config?cached=1')
      .then((data) => {
        setConfig((live) => live ?? data);
        setConfigReady(true);
      })
      .catch(() => {});
    void refreshConfig();
  }, []);

  useEffect(() => {
    const title = config?.platformName?.trim();
    document.title = title || 'Mentoria ELO';
  }, [config?.platformName]);

  return (
    <ConfigContext.Provider value={{ config, configReady, refreshConfig }}>
      {children}
    </ConfigContext.Provider>
  );
}

export function useConfig() {
  return useContext(ConfigContext);
}
