const DEFAULT_APP_ID = '2747a5f5-9052-4558-a8ec-3bd02316f2a8';
const DEFAULT_SAFARI_WEB_ID = 'web.onesignal.auto.15df0189-2d21-4404-bd16-e27bc91473d8';

interface OneSignalPushSubscription {
  optedIn?: boolean;
  id?: string | null;
  token?: string | null;
  optIn: () => Promise<void>;
  optOut: () => Promise<void>;
  addEventListener?: (event: string, listener: () => void) => void;
}

interface OneSignalInstance {
  init: (options: Record<string, unknown>) => Promise<void>;
  login: (externalId: string) => Promise<void>;
  logout: () => Promise<void>;
  Notifications: {
    permission: boolean;
    permissionNative?: NotificationPermission;
    requestPermission: () => Promise<void>;
  };
  User: {
    PushSubscription: OneSignalPushSubscription;
    addTag: (key: string, value: string) => Promise<void>;
  };
}

declare global {
  interface Window {
    OneSignalDeferred?: Array<(oneSignal: OneSignalInstance) => void | Promise<void>>;
    OneSignal?: OneSignalInstance;
  }
}

export interface PushDeviceStatus {
  supported: boolean;
  sdkReady: boolean;
  optedIn: boolean;
  permission: NotificationPermission | 'unsupported';
  requiresIosHomeScreen: boolean;
}

let initPromise: Promise<OneSignalInstance | null> | null = null;
let initializedAppId: string | null = null;
const statusListeners = new Set<() => void>();

function notifyStatusListeners() {
  statusListeners.forEach((cb) => {
    try {
      cb();
    } catch {
      // ignore listener errors
    }
  });
}

export function subscribePushStatusChange(listener: () => void): () => void {
  statusListeners.add(listener);
  return () => {
    statusListeners.delete(listener);
  };
}

export function isIosSafariNeedingHomeScreen(): boolean {
  if (typeof window === 'undefined') return false;
  const ua = window.navigator.userAgent.toLowerCase();
  const isIos = /iphone|ipad|ipod/.test(ua);
  const isStandalone =
    window.matchMedia?.('(display-mode: standalone)').matches ||
    (window.navigator as { standalone?: boolean }).standalone === true;
  return isIos && !isStandalone && !('Notification' in window);
}

export function initOneSignal(
  appId?: string | null,
  safariWebId?: string | null,
): Promise<OneSignalInstance | null> {
  if (typeof window === 'undefined') return Promise.resolve(null);

  const effectiveAppId = (appId || DEFAULT_APP_ID).trim();
  if (!effectiveAppId) return Promise.resolve(null);

  if (initPromise && initializedAppId === effectiveAppId) {
    return initPromise;
  }

  initializedAppId = effectiveAppId;
  initPromise = new Promise<OneSignalInstance | null>((resolve) => {
    let settled = false;
    const timeout = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(window.OneSignal ?? null);
      }
    }, 8000);

    window.OneSignalDeferred = window.OneSignalDeferred || [];
    window.OneSignalDeferred.push(async (OneSignal) => {
      try {
        await OneSignal.init({
          appId: effectiveAppId,
          safari_web_id: (safariWebId || DEFAULT_SAFARI_WEB_ID).trim() || undefined,
          allowLocalhostAsSecureOrigin: true,
          notifyButton: { enable: false },
          serviceWorkerPath: 'OneSignalSDKWorker.js',
          serviceWorkerParam: { scope: '/' },
        });
        window.OneSignal = OneSignal;
        OneSignal.User?.PushSubscription?.addEventListener?.('change', () => {
          notifyStatusListeners();
        });
        if (!settled) {
          settled = true;
          window.clearTimeout(timeout);
          resolve(OneSignal);
        }
        notifyStatusListeners();
      } catch {
        if (!settled) {
          settled = true;
          window.clearTimeout(timeout);
          resolve(null);
        }
      }
    });
  });

  return initPromise;
}

export async function syncOneSignalUser(
  userId: string,
  role: 'admin' | 'member',
  appId?: string | null,
  safariWebId?: string | null,
): Promise<void> {
  const os = await initOneSignal(appId, safariWebId);
  if (!os || !userId) return;
  try {
    await os.login(userId);
    await os.User?.addTag?.('role', role);
  } catch {
    // Non-fatal if device blocked third-party push scripts
  }
}

export async function getOneSignalPushStatus(
  appId?: string | null,
  safariWebId?: string | null,
): Promise<PushDeviceStatus> {
  const requiresIosHomeScreen = isIosSafariNeedingHomeScreen();
  const supported =
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'Notification' in window;

  if (!supported) {
    return {
      supported: false,
      sdkReady: false,
      optedIn: false,
      permission: 'unsupported',
      requiresIosHomeScreen,
    };
  }

  const os = await initOneSignal(appId, safariWebId);
  const permission = Notification.permission;
  const optedIn = Boolean(os?.User?.PushSubscription?.optedIn && permission === 'granted');

  return {
    supported: true,
    sdkReady: Boolean(os),
    optedIn,
    permission,
    requiresIosHomeScreen,
  };
}

export async function enableOneSignalPush(
  userId: string,
  role: 'admin' | 'member',
  appId?: string | null,
  safariWebId?: string | null,
): Promise<{ ok: boolean; status: PushDeviceStatus; message?: string }> {
  const requiresIosHomeScreen = isIosSafariNeedingHomeScreen();
  if (requiresIosHomeScreen) {
    return {
      ok: false,
      status: await getOneSignalPushStatus(appId, safariWebId),
      message: 'No iPhone, adicione o site à Tela de Início pelo Safari antes de ativar.',
    };
  }

  if (typeof window === 'undefined' || !('Notification' in window)) {
    return {
      ok: false,
      status: await getOneSignalPushStatus(appId, safariWebId),
      message: 'Notificações push não são suportadas neste navegador.',
    };
  }

  const os = await initOneSignal(appId, safariWebId);
  if (!os) {
    return {
      ok: false,
      status: await getOneSignalPushStatus(appId, safariWebId),
      message: 'Não foi possível carregar o serviço de notificações (verifique bloqueadores).',
    };
  }

  try {
    await os.Notifications.requestPermission();
    const perm = Notification.permission;
    if (perm !== 'granted') {
      const next = await getOneSignalPushStatus(appId, safariWebId);
      return {
        ok: false,
        status: next,
        message:
          perm === 'denied'
            ? 'As notificações estão bloqueadas nas permissões do navegador.'
            : 'Permissão não concedida no momento.',
      };
    }

    await os.User.PushSubscription.optIn();
    await os.login(userId);
    await os.User?.addTag?.('role', role);

    notifyStatusListeners();
    const next = await getOneSignalPushStatus(appId, safariWebId);
    return { ok: true, status: next };
  } catch {
    const next = await getOneSignalPushStatus(appId, safariWebId);
    return {
      ok: false,
      status: next,
      message: 'Não foi possível ativar as notificações neste dispositivo.',
    };
  }
}

export async function disableOneSignalPush(
  appId?: string | null,
  safariWebId?: string | null,
): Promise<PushDeviceStatus> {
  const os = await initOneSignal(appId, safariWebId);
  try {
    if (os?.User?.PushSubscription) {
      await os.User.PushSubscription.optOut();
    }
  } catch {
    // ignore errors when already opted out
  }
  notifyStatusListeners();
  return getOneSignalPushStatus(appId, safariWebId);
}
