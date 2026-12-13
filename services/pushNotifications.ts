import { Capacitor } from '@capacitor/core';
import { PushNotifications } from '@capacitor/push-notifications';
import type { PermissionState, PluginListenerHandle } from '@capacitor/core';
import { saveUserField } from './supabase';

// Push nativo Android (FCM) via @capacitor/push-notifications.
// Na web nada muda: o Web Push (VAPID + service worker) continua como está.
// O token FCM é guardado em users.profile.fcmToken (JSONB), sem migration;
// o cron (api/cron-push.js) lê esse token e envia via FCM HTTP v1.
// Ativação depende de android/app/google-services.json + env vars na Vercel
// (ver docs/fcm-android.md). Sem isso, register() falha com
// 'registrationError' e o app segue funcionando normalmente.

export const FCM_CHANNEL_ID = 'flow_finance_alerts';
export const OPEN_NOTIFICATIONS_EVENT = 'flow-open-notifications';

export const isNativePushSupported = (): boolean =>
  Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';

let listenersReady = false;
let listenerHandles: PluginListenerHandle[] = [];
let currentEmail: string | null = null;
let lastToken: string | null = null;
// Evita regravar o mesmo token no backend a cada abertura do app.
const savedTokenByEmail = new Map<string, string>();
// Evita prompt de permissão duplicado na mesma sessão (login x modal).
const promptedEmails = new Set<string>();
let tokenWaiters: Array<(token: string | null) => void> = [];

const resolveTokenWaiters = (token: string | null) => {
  const waiters = tokenWaiters;
  tokenWaiters = [];
  waiters.forEach((resolve) => resolve(token));
};

const persistToken = async (email: string, token: string) => {
  if (savedTokenByEmail.get(email) === token) return;
  try {
    const ok = await saveUserField(email, 'fcmToken', token);
    if (ok) savedTokenByEmail.set(email, token);
  } catch (e) {
    // Falha ao salvar o token nunca pode quebrar login/app.
    console.warn('[FCM] Falha ao salvar token no backend:', e);
  }
};

const ensureListeners = async () => {
  if (listenersReady) return;
  listenersReady = true;
  try {
    listenerHandles = await Promise.all([
      PushNotifications.addListener('registration', (token) => {
        lastToken = token.value;
        if (currentEmail) void persistToken(currentEmail, token.value);
        resolveTokenWaiters(token.value);
      }),
      PushNotifications.addListener('registrationError', (error) => {
        // Esperado enquanto o google-services.json não estiver no app.
        console.warn('[FCM] Erro de registro:', error?.error || error);
        resolveTokenWaiters(null);
      }),
      PushNotifications.addListener('pushNotificationReceived', (notification) => {
        // Foreground: NÃO exibimos notificação do sistema aqui — o aviso já
        // aparece na lista interna (tabela notifications + Realtime) e as
        // presentationOptions estão sem 'alert' justamente pra não duplicar.
        console.log('[FCM] Push recebido em foreground:', notification?.title);
      }),
      PushNotifications.addListener('pushNotificationActionPerformed', () => {
        // Toque na notificação da status bar: abre o modal de notificações.
        window.dispatchEvent(new CustomEvent(OPEN_NOTIFICATIONS_EVENT));
      }),
    ]);
  } catch (e) {
    listenersReady = false;
    console.warn('[FCM] Falha ao registrar listeners:', e);
  }
};

const ensureChannel = async () => {
  try {
    await PushNotifications.createChannel({
      id: FCM_CHANNEL_ID,
      name: 'Alertas de contas',
      description: 'Avisos de contas vencendo hoje',
      importance: 5, // IMPORTANCE_HIGH: heads-up na status bar
      visibility: 1, // VISIBILITY_PUBLIC
      vibration: true,
      lights: true,
      lightColor: '#F97316',
    });
  } catch (e) {
    console.warn('[FCM] Falha ao criar canal de notificação:', e);
  }
};

export const checkNativePushPermission = async (): Promise<PermissionState | null> => {
  if (!isNativePushSupported()) return null;
  try {
    const status = await PushNotifications.checkPermissions();
    return status.receive;
  } catch (e) {
    console.warn('[FCM] Falha ao checar permissão:', e);
    return null;
  }
};

export const getNativePushToken = (): string | null => lastToken;

// Registra no FCM e aguarda o token (ou null em erro/timeout).
const registerAndWaitToken = async (): Promise<string | null> => {
  await ensureChannel();
  const tokenPromise = new Promise<string | null>((resolve) => {
    tokenWaiters.push(resolve);
    setTimeout(() => resolve(lastToken), 15000);
  });
  try {
    await PushNotifications.register();
  } catch (e) {
    console.warn('[FCM] Falha no register():', e);
    resolveTokenWaiters(null);
    return null;
  }
  return tokenPromise;
};

export interface NativePushResult {
  permission: PermissionState | null;
  token: string | null;
}

// Fluxo completo de ativação (botão no modal): pede permissão se preciso,
// registra e salva o token associado ao email logado.
export const enableNativePush = async (email: string): Promise<NativePushResult> => {
  if (!isNativePushSupported() || !email) return { permission: null, token: null };
  currentEmail = email;
  await ensureListeners();
  let permission = await checkNativePushPermission();
  if (permission === 'prompt' || permission === 'prompt-with-rationale') {
    promptedEmails.add(email);
    try {
      permission = (await PushNotifications.requestPermissions()).receive;
    } catch (e) {
      console.warn('[FCM] Falha ao pedir permissão:', e);
    }
  }
  if (permission !== 'granted') return { permission, token: null };
  const token = await registerAndWaitToken();
  if (token) await persistToken(email, token);
  return { permission, token };
};

// Pós-login / restauração de sessão: se a permissão já foi concedida,
// registra em silêncio pra renovar o token; se nunca foi pedida, pede uma
// única vez por sessão. Negada: não insiste (o modal mostra o caminho).
export const initNativePush = async (email: string): Promise<void> => {
  if (!isNativePushSupported() || !email) return;
  currentEmail = email;
  await ensureListeners();
  const permission = await checkNativePushPermission();
  if (permission === 'granted') {
    const token = await registerAndWaitToken();
    if (token) await persistToken(email, token);
  } else if (
    (permission === 'prompt' || permission === 'prompt-with-rationale') &&
    !promptedEmails.has(email)
  ) {
    await enableNativePush(email);
  }
};

// Revogar pelo modal: limpa o token no backend e desregistra o aparelho.
export const disableNativePush = async (email: string): Promise<void> => {
  if (!isNativePushSupported()) return;
  try {
    if (email) await saveUserField(email, 'fcmToken', null);
  } catch (e) {
    console.warn('[FCM] Falha ao limpar token no backend:', e);
  }
  savedTokenByEmail.delete(email);
  lastToken = null;
  try {
    await PushNotifications.unregister();
  } catch (e) {
    console.warn('[FCM] Falha no unregister():', e);
  }
};

// Logout/troca de conta: limpa o token da conta que sai (antes do signOut,
// pra escrita passar no RLS), desregistra e remove os listeners. O próximo
// login recria listeners e registra um token novo pra nova conta.
export const teardownNativePush = async (email: string | null): Promise<void> => {
  if (!isNativePushSupported()) return;
  if (email) {
    try {
      await saveUserField(email, 'fcmToken', null);
    } catch (e) {
      console.warn('[FCM] Falha ao limpar token no logout:', e);
    }
    savedTokenByEmail.delete(email);
    promptedEmails.delete(email);
  }
  currentEmail = null;
  lastToken = null;
  try {
    await PushNotifications.unregister();
  } catch {
    // Sem google-services.json o unregister pode falhar; logout segue.
  }
  try {
    await Promise.all(listenerHandles.map((h) => h.remove()));
    await PushNotifications.removeAllListeners();
  } catch {
    // Idem: nunca travar o logout por causa do push.
  }
  listenerHandles = [];
  listenersReady = false;
};
