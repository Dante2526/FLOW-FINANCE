import { createClient } from '@supabase/supabase-js';

// --- CONFIGURAÇÃO DE SEGURANÇA ---
const SUPABASE_URL = (import.meta.env?.VITE_SUPABASE_URL || 'https://xfsmdidfccgptfzjhhui.supabase.co').trim();
const SUPABASE_ANON_KEY = (import.meta.env?.VITE_SUPABASE_ANON_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Inhmc21kaWRmY2NncHRmempoaHVpIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NjQ3MTQ0NjAsImV4cCI6MjA4MDI5MDQ2MH0.4oFJ_L7fdjw2ttYtTko8EdTVhDpBtM5WWXQM4_N7zTU').trim();

export const VAPID_PUBLIC_KEY = (import.meta.env?.VITE_VAPID_PUBLIC_KEY || 'BOabgmhdqm_B03NgjZgZUG4tT6whqH_sfr9-ZmMt1XY-lbI_ADbOzze9pRDU3tnj7oXttv01ZXcNKLhzeXlifC8').trim();

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    persistSession: true, 
    autoRefreshToken: true,
    detectSessionInUrl: true,
    storage: localStorage
  }
});

// Cache em memória do ID do usuário autenticado para evitar chamadas de rede redundantes a getUser()
let cachedAuthUserId: string | null = null;

// Listener automático no nível de módulo para manter o cache sempre sincronizado com o ciclo de vida da sessão
supabase.auth.onAuthStateChange((_event, session) => {
  if (session?.user?.id) {
    cachedAuthUserId = session.user.id;
  } else {
    cachedAuthUserId = null;
  }
});

export const getCachedAuthUserId = (): string | null => cachedAuthUserId;
export const setCachedAuthUserId = (id: string | null): void => { cachedAuthUserId = id; };

// --- HELPERS DE CONVERSÃO ---

export const toCamelCase = (obj: any): any => {
  if (obj === null || obj === undefined) return obj;
  if (Array.isArray(obj)) return obj.map(v => toCamelCase(v));
  if (obj.constructor === Object) {
    return Object.keys(obj).reduce((result, key) => {
      const camelKey = key.replace(/_([a-z])/g, (g) => g[1].toUpperCase());
      result[camelKey] = toCamelCase(obj[key]);
      return result;
    }, {} as any);
  }
  return obj;
};

const toSnakeCase = (obj: any): any => {
  if (obj === null || obj === undefined) return obj;
  if (Array.isArray(obj)) return obj.map(v => toSnakeCase(v));
  if (obj.constructor === Object) {
    return Object.keys(obj).reduce((result, key) => {
      const snakeKey = key.replace(/[A-Z]/g, letter => `_${letter.toLowerCase()}`);
      result[snakeKey] = toSnakeCase(obj[key]);
      return result;
    }, {} as any);
  }
  return obj;
};

// --- AUTH HELPERS ---

export const checkUserExists = async (email: string): Promise<boolean> => {
  if (!email) return false;
  const emailNorm = email.toLowerCase().trim();

  // Tenta primeiro a função RPC segura (compatível com RLS restrito em public.users)
  const { data: rpcData, error: rpcError } = await supabase.rpc('check_user_exists', {
    p_email: emailNorm
  });

  if (!rpcError && typeof rpcData === 'boolean') {
    return rpcData;
  }

  // Fallback para ambientes onde a RPC ainda não foi criada no Supabase
  const { data, error } = await supabase
    .from('users')
    .select('email')
    .eq('email', emailNorm)
    .maybeSingle();

  if (error) {
    console.error("Error checking user existence:", error.message);
    return false; // Fail safely
  }

  return !!data;
};

export const sendAuthOtp = async (email: string) => {
  const { error } = await supabase.auth.signInWithOtp({ email: email.toLowerCase().trim() });
  if (error) throw new Error(error.message);
  return true;
};

export const verifyAuthOtp = async (email: string, token: string) => {
  const { data, error } = await supabase.auth.verifyOtp({ email: email.toLowerCase().trim(), token, type: 'email' });
  if (error) throw new Error("INVALID_CODE");
  return data;
};

// --- USER MANAGEMENT ---

const getAuthUserId = async (): Promise<string> => {
    if (cachedAuthUserId) {
        return cachedAuthUserId;
    }

    // 1. Tentar ler da sessão local (síncrona/local storage no Supabase SDK)
    const { data: { session } } = await supabase.auth.getSession();
    if (session?.user?.id) {
        cachedAuthUserId = session.user.id;
        return cachedAuthUserId;
    }

    // 2. Fallback de rede caso a sessão local não esteja carregada
    const { data: { user } } = await supabase.auth.getUser();
    if (user?.id) {
        cachedAuthUserId = user.id;
        return cachedAuthUserId;
    }

    throw new Error("AUTH_REQUIRED");
};

export const loginUser = async (email: string) => {
  const emailNorm = email.toLowerCase().trim();
  // The check for existence is now done on the client-side before sending the OTP.
  // This function is now only responsible for returning the auth user ID.
  // We remove the automatic profile creation logic as requested.
  const { data, error: checkError } = await supabase.from('users').select('email').eq('email', emailNorm).maybeSingle();

  if (checkError) {
    // This is not a critical error for login flow, just a sanity check.
    console.error("Error during post-login user check:", checkError);
  }

  if (!data) {
    // This case should not be reached with the new client-side checks.
    // If it is, it indicates a data inconsistency (auth user exists but no profile).
    console.warn(`User ${emailNorm} authenticated but has no public user profile. Data loading may fail.`);
  }

  return await getAuthUserId();
};

export const registerUser = async (email: string, name: string, initialData: any) => {
  const emailNorm = email.toLowerCase().trim();
  const { data: exists } = await supabase.from('users').select('email').eq('email', emailNorm).maybeSingle();
  if (exists) throw new Error("EMAIL_ALREADY_REGISTERED");
  
  const { error } = await supabase.from('users').insert({
    email: emailNorm,
    name: name.toUpperCase(),
    profile: { name: name.toUpperCase(), avatarUrl: 'https://api.dicebear.com/9.x/adventurer/svg?seed=Felix', isPro: false },
    cdi_rate: initialData.cdiRate || 11.25,
    app_language: initialData.language || 'pt'
  });
  if (error) throw error;
  return { email: emailNorm, name };
};

export const deleteUser = async (email: string) => {
  const userId = await getAuthUserId();
  await Promise.all([
    supabase.from('transactions').delete().eq('user_id', userId),
    supabase.from('accounts').delete().eq('user_id', userId),
    supabase.from('months').delete().eq('user_id', userId),
    supabase.from('investments').delete().eq('user_id', userId),
    supabase.from('long_term').delete().eq('user_id', userId),
    supabase.from('notifications').delete().eq('user_id', userId),
  ]);
  const { error } = await supabase.from('users').delete().eq('email', email.toLowerCase().trim());
  if (error) throw error;
};

// --- DATA SYNC ---

// Colunas explícitas (sem select('*')): payload menor e sem trazer campos pesados
// que a tela não usa — em especial months.notepad_drawing (base64), buscado
// preguiçosamente só do mês ativo via loadMonthNotepad.
const USER_COLUMNS = 'email, name, profile, cdi_rate, app_language, push_subscription';
const TRANSACTION_COLUMNS = 'id, user_id, name, date, amount, type, payment_method, logo_type, paid, month, year, created_at';
const ACCOUNT_COLUMNS = 'id, user_id, name, balance, color_theme, month, year';
const MONTH_COLUMNS = 'id, user_id, month, year, notepad_content';
const INVESTMENT_COLUMNS = 'id, user_id, name, institution, type, amount, quantity, yield_rate, last_yield_date, created_at';
const LONG_TERM_COLUMNS = 'id, user_id, title, total_amount, installments_count, start_date, installments_paid, monthly_amount, installments_history, installments_dates';
const NOTIFICATION_COLUMNS = 'id, user_id, title, message, date, read, type, created_at';
export const NOTIFICATIONS_LIMIT = 100;

// Extrai do registro de users tudo que o App consome (profile limpo + campos do JSONB).
export const parseUserRow = (user: any) => {
    let profile = user?.profile || {};
    if (profile.profile && typeof profile.profile === 'object') {
        profile = { ...profile, ...profile.profile };
    }

    // *** FIX: Manually read from top-level `push_subscription` column
    // and map it to the `pushSubscription` field inside the app's profile state object.
    profile = { ...profile, pushSubscription: user?.push_subscription || null, fcmToken: profile.fcmToken || null };

    if (profile.isPro && profile.subscriptionExpiry) {
        const expiry = new Date(profile.subscriptionExpiry);
        const now = new Date();
        if (now > expiry) {
            console.log("Assinatura PRO expirada. Revertendo para básico.");
            profile.isPro = false;
        }
    }

    const {
      fuelLogs: _fl,
      selectedVehicle: _sv,
      dashboardOrder: _do,
      theme: _th,
      ...cleanProfile
    } = profile;

    return {
        profile: cleanProfile,
        cdiRate: user?.cdi_rate ?? 11.25,
        appLanguage: user?.app_language,
        theme: user?.theme || user?.profile?.theme || null,
        dashboardOrder: user?.profile?.dashboardOrder || [],
        fuelLogs: Array.isArray(user?.profile?.fuelLogs) ? user.profile.fuelLogs : null,
        selectedVehicle: user?.profile?.selectedVehicle || null,
    };
};

export const loadUserData = async (email: string) => {
  try {
    const userId = await getAuthUserId();
    const [userRes, txRes, accRes, monRes, invRes, ltRes, notRes] = await Promise.all([
      supabase.from('users').select(USER_COLUMNS).eq('email', email.toLowerCase().trim()).single(),
      supabase.from('transactions').select(TRANSACTION_COLUMNS).eq('user_id', userId).order('created_at', { ascending: false }),
      supabase.from('accounts').select(ACCOUNT_COLUMNS).eq('user_id', userId),
      supabase.from('months').select(MONTH_COLUMNS).eq('user_id', userId),
      supabase.from('investments').select(INVESTMENT_COLUMNS).eq('user_id', userId),
      supabase.from('long_term').select(LONG_TERM_COLUMNS).eq('user_id', userId),
      supabase.from('notifications').select(NOTIFICATION_COLUMNS).eq('user_id', userId).order('created_at', { ascending: false }).limit(NOTIFICATIONS_LIMIT)
    ]);

    return {
        ...parseUserRow(userRes.data || {}),
        transactions: toCamelCase(txRes.data || []),
        accounts: toCamelCase(accRes.data || []),
        months: toCamelCase(monRes.data || []),
        investments: toCamelCase(invRes.data || []),
        longTerm: toCamelCase(ltRes.data || []),
        notifications: toCamelCase(notRes.data || [])
    };
  } catch (error) {
    console.error("Load Error:", error);
    return null;
  }
};

// Só a linha de users (fallback quando um payload Realtime de profile vem parcial).
export const loadUserProfile = async (email: string) => {
  try {
    const { data, error } = await supabase
      .from('users')
      .select(USER_COLUMNS)
      .eq('email', email.toLowerCase().trim())
      .single();
    if (error || !data) return null;
    return parseUserRow(data);
  } catch (error) {
    console.error("Load Profile Error:", error);
    return null;
  }
};

// Desenho do bloco de notas de um mês específico (fora do load principal).
// Retorna undefined em erro (desconhecido) vs null (mês sem desenho).
export const loadMonthNotepad = async (monthId: string): Promise<string | null | undefined> => {
  try {
    const userId = await getAuthUserId();
    const { data, error } = await supabase
      .from('months')
      .select('notepad_drawing')
      .eq('user_id', userId)
      .eq('id', monthId)
      .maybeSingle();
    if (error) return undefined;
    return data?.notepad_drawing ?? null;
  } catch {
    return undefined;
  }
};

// --- CRUD GRANULAR ---

export const upsertItem = async (email: string, collection: string, item: any) => {
  try {
    const userId = await getAuthUserId();
    const table = collection === 'longTerm' ? 'long_term' : collection;
    const snake = toSnakeCase(item);
    const { error } = await supabase.from(table).upsert({ ...snake, user_id: userId }, { onConflict: 'id' });
    if (error) {
       console.error(`[Supabase Upsert Error] on table '${table}':`, error);
    }
    return !error;
  } catch (e: any) { 
    console.error(`[JS Upsert Error] on table '${collection}':`, e);
    return false; 
  }
};

export const upsertBatch = async (email: string, collection: string, items: any[]): Promise<boolean> => {
  if (!items || items.length === 0) return true;
  try {
    const userId = await getAuthUserId();
    const table = collection === 'longTerm' ? 'long_term' : collection;
    const rows = items.map(item => {
      const snake = toSnakeCase(item);
      return { ...snake, user_id: userId };
    });
    const { error } = await supabase.from(table).upsert(rows, { onConflict: 'id' });
    if (error) {
      console.error(`[Supabase UpsertBatch Error] on table '${table}':`, error);
      return false;
    }
    return true;
  } catch (e: any) {
    console.error(`[JS UpsertBatch Error] on table '${collection}':`, e);
    return false;
  }
};

export const deleteItem = async (email: string, collection: string, id: string) => {
  try {
    const userId = await getAuthUserId();
    const table = collection === 'longTerm' ? 'long_term' : collection;
    const { error } = await supabase.from(table).delete().eq('user_id', userId).eq('id', id);
    return !error;
  } catch (e) { return false; }
};

export const hardDeleteMonth = async (monthId: string, monthName: string, year: string) => {
    try {
        const userId = await getAuthUserId();
        const deleteTx = supabase.from('transactions').delete().eq('user_id', userId).eq('month', monthName).eq('year', year);
        const deleteAcc = supabase.from('accounts').delete().eq('user_id', userId).eq('month', monthName).eq('year', year);
        const deleteMonth = supabase.from('months').delete().eq('user_id', userId).eq('id', monthId);
        const results = await Promise.all([deleteTx, deleteAcc, deleteMonth]);
        const hasError = results.some(r => r.error);
        if (hasError) console.error("Erro na exclusão atômica:", results.map(r => r.error));
        return !hasError;
    } catch (e) {
        console.error("Exceção na exclusão:", e);
        return false;
    }
};

export const saveCollection = async (email: string, collection: string, data: any[]): Promise<boolean> => {
  try {
    const userId = await getAuthUserId();
    const table = collection === 'longTerm' ? 'long_term' : collection;
    if (collection === 'dashboardOrder') return saveUserField(email, 'dashboardOrder', data);

    const rows = data.map(item => {
        const snake = toSnakeCase(item);
        return { ...snake, user_id: userId };
    });

    const { error: upsertError } = await supabase.from(table).upsert(rows, { onConflict: 'id' });
    if (upsertError) return false;

    const currentIds = rows.map(r => r.id);
    if (currentIds.length > 0) {
        await supabase.from(table).delete().eq('user_id', userId).not('id', 'in', `(${currentIds.join(',')})`);
    } else {
        await supabase.from(table).delete().eq('user_id', userId);
    }
    return true;
  } catch (error) { return false; }
};

// Fila serial com coalescência latest-wins por campo: se já existe um save
// pendente do mesmo campo, o payload é substituído em vez de enfileirar outro
// SELECT+UPDATE. A ordem entre campos diferentes é preservada.
interface PendingSaveOp {
  key: string;
  email: string;
  field: string;
  data: any;
  resolvers: Array<(ok: boolean) => void>;
}
const pendingSaveOps: PendingSaveOp[] = [];
let saveQueueRunning = false;

const executeSaveUserField = async (email: string, field: string, data: any): Promise<boolean> => {
  try {
    let payload: any = {};
    const emailNorm = email.toLowerCase().trim();

    // 'theme', 'dashboardOrder', 'fuelLogs', 'selectedVehicle' e 'fcmToken' são armazenados dentro do JSONB users.profile
    const profileFields = ['dashboardOrder', 'profile', 'fuelLogs', 'theme', 'selectedVehicle', 'fcmToken'];

    if (profileFields.includes(field)) {
      const { data: user } = await supabase.from('users').select('profile').eq('email', emailNorm).maybeSingle();
      const currentProfile = user?.profile || {};

      if (field === 'profile') {
        const {
          fuelLogs: _fl,
          selectedVehicle: _sv,
          dashboardOrder: _do,
          theme: _th,
          pushSubscription: _ps,
          fcmToken: _fcm,
          ...cleanProfileData
        } = data || {};
        payload = { profile: { ...currentProfile, ...cleanProfileData } };
      } else {
        payload = { profile: { ...currentProfile, [field]: data } };
      }
    } else {
      // Apenas colunas reais existentes em public.users
      const map: any = {
        cdiRate: 'cdi_rate',
        appLanguage: 'app_language',
        pushSubscription: 'push_subscription'
      };
      payload = { [map[field] || field.replace(/[A-Z]/g, letter => `_${letter.toLowerCase()}`)]: data };
    }

    const { error } = await supabase.from('users').update(payload).eq('email', emailNorm);

    if (error) {
      console.error(`[Supabase Error] Update failed for field '${field}' on user '${email}':`, error);
      return false;
    }

    return true;
  } catch (error) {
    console.error(`[JS Error] Exception in saveUserField for field '${field}':`, error);
    return false;
  }
};

const pumpSaveQueue = async () => {
  if (saveQueueRunning) return;
  saveQueueRunning = true;
  while (pendingSaveOps.length > 0) {
    const op = pendingSaveOps.shift()!;
    const ok = await executeSaveUserField(op.email, op.field, op.data);
    op.resolvers.forEach(resolve => resolve(ok));
  }
  saveQueueRunning = false;
};

export const saveUserField = (email: string, field: string, data: any): Promise<boolean> => {
  return new Promise<boolean>((resolve) => {
    const key = `${email.toLowerCase().trim()}:${field}`;
    const existing = pendingSaveOps.find(op => op.key === key);
    if (existing) {
      existing.data = data;
      existing.resolvers.push(resolve);
    } else {
      pendingSaveOps.push({ key, email, field, data, resolvers: [resolve] });
    }
    pumpSaveQueue();
  });
};

export interface RealtimeChange {
  table: string;
  eventType: 'INSERT' | 'UPDATE' | 'DELETE';
  new: any;
  old: any;
}

export const subscribeToUserChanges = (email: string, onUpdate: (change: RealtimeChange) => void) => {
  const sanitizedEmail = email.toLowerCase().trim().replace(/[^a-zA-Z0-9]/g, '-');
  const channel = supabase.channel(`db-changes-${sanitizedEmail}`);
  
  getAuthUserId().then(userId => {
    const userTables = ['transactions', 'accounts', 'months', 'investments', 'long_term', 'notifications'];
    
    // Inscrever apenas em linhas que pertencem a este usuário específico
    userTables.forEach(table => {
      channel.on(
        'postgres_changes',
        { event: '*', schema: 'public', table, filter: `user_id=eq.${userId}` },
        (payload: any) => onUpdate({ table, eventType: payload.eventType, new: payload.new, old: payload.old })
      );
    });
    
    // Inscrever apenas na linha do perfil deste usuário específico
    channel.on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'users', filter: `email=eq.${email.toLowerCase().trim()}` },
      (payload: any) => onUpdate({ table: 'users', eventType: payload.eventType, new: payload.new, old: payload.old })
    );
    
    channel.subscribe();
  }).catch(err => {
    console.error("Failed to subscribe to user real-time changes:", err);
  });

  return () => {
    supabase.removeChannel(channel);
  };
};