import { createClient } from '@supabase/supabase-js';
import webpush from 'web-push';
import { createSign } from 'node:crypto';

const SUPABASE_URL = process.env.SUPABASE_URL || 'https://xfsmdidfccgptfzjhhui.supabase.co';
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

const VAPID_PUBLIC_KEY = 'BOabgmhdqm_B03NgjZgZUG4tT6whqH_sfr9-ZmMt1XY-lbI_ADbOzze9pRDU3tnj7oXttv01ZXcNKLhzeXlifC8';
const VAPID_PRIVATE_KEY = process.env.VAPID_PRIVATE_KEY;
const VAPID_SUBJECT = 'mailto:naylanmoreira350@gmail.com';

// --- FCM (push nativo Android) via HTTP v1, sem dependência nova ---
// Ativação: FIREBASE_PROJECT_ID + FIREBASE_CLIENT_EMAIL + FIREBASE_PRIVATE_KEY
// na Vercel (ver docs/fcm-android.md). Sem as env vars, o FCM é pulado com
// log e o Web Push segue normal.
const FCM_CHANNEL_ID = 'flow_finance_alerts';
let fcmAccessTokenCache = { token: null, expiresAt: 0 };

const getFcmConfig = () => {
    const projectId = process.env.FIREBASE_PROJECT_ID;
    const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
    const privateKey = (process.env.FIREBASE_PRIVATE_KEY || '').replace(/\\n/g, '\n');
    if (!projectId || !clientEmail || !privateKey) return null;
    return { projectId, clientEmail, privateKey };
};

const base64Url = (input) => Buffer.from(input).toString('base64url');

// OAuth2 da service account: JWT assinado (RS256) trocado por access token,
// com cache em memória do processo até perto de expirar.
const getFcmAccessToken = async (config) => {
    const now = Math.floor(Date.now() / 1000);
    if (fcmAccessTokenCache.token && fcmAccessTokenCache.expiresAt > now + 60) {
        return fcmAccessTokenCache.token;
    }
    const header = base64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
    const claims = base64Url(JSON.stringify({
        iss: config.clientEmail,
        sub: config.clientEmail,
        aud: 'https://oauth2.googleapis.com/token',
        scope: 'https://www.googleapis.com/auth/firebase.messaging',
        iat: now,
        exp: now + 3600
    }));
    const signer = createSign('RSA-SHA256');
    signer.update(`${header}.${claims}`);
    const signature = signer.sign(config.privateKey).toString('base64url');
    const assertion = `${header}.${claims}.${signature}`;

    const res = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
            grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
            assertion
        }),
        signal: AbortSignal.timeout(10000)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.access_token) {
        throw new Error(`OAuth2 FCM falhou (${res.status}): ${data.error_description || data.error || 'sem access_token'}`);
    }
    fcmAccessTokenCache = {
        token: data.access_token,
        expiresAt: now + (data.expires_in || 3600)
    };
    return data.access_token;
};

// Envia uma notificação FCM. Lança erro com .fcmCode (ex.: UNREGISTERED)
// quando o FCM rejeita, pra quem chama decidir limpar o token.
const sendFcmNotification = async (config, fcmToken, { title, body, txId }) => {
    const accessToken = await getFcmAccessToken(config);
    const res = await fetch(`https://fcm.googleapis.com/v1/projects/${config.projectId}/messages:send`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${accessToken}`
        },
        body: JSON.stringify({
            message: {
                token: fcmToken,
                notification: { title, body },
                android: {
                    priority: 'high',
                    notification: {
                        channel_id: FCM_CHANNEL_ID,
                        tag: `bill-due-${txId}`
                    }
                },
                data: { url: '/', txId: String(txId) }
            }
        }),
        signal: AbortSignal.timeout(10000)
    });
    if (res.ok) return;
    const data = await res.json().catch(() => ({}));
    const details = data?.error?.details || [];
    const fcmCode = details.find(d => d.errorCode)?.errorCode || data?.error?.status || `HTTP_${res.status}`;
    const err = new Error(data?.error?.message || `FCM respondeu ${res.status}`);
    err.fcmCode = fcmCode;
    throw err;
};

// Token FCM morto: remove profile.fcmToken (caminho raro, lê o profile só aqui).
const clearFcmToken = async (supabase, email) => {
    const { data: user } = await supabase.from('users').select('profile').eq('email', email).maybeSingle();
    if (!user?.profile || !('fcmToken' in user.profile)) return;
    const profile = { ...user.profile };
    delete profile.fcmToken;
    await supabase.from('users').update({ profile }).eq('email', email);
};

export default async function handler(req, res) {
    const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const VAPID_PRIVATE_KEY = process.env.VAPID_PRIVATE_KEY;

    if (!SUPABASE_SERVICE_ROLE_KEY || !VAPID_PRIVATE_KEY) {
        console.error("ERRO: Variáveis de ambiente SUPABASE_SERVICE_ROLE_KEY ou VAPID_PRIVATE_KEY não configuradas.");
        return res.status(500).json({ error: 'Configurações VAPID ou Supabase ausentes nas variáveis de ambiente da Vercel.' });
    }

    try {
        webpush.setVapidDetails(
            VAPID_SUBJECT,
            VAPID_PUBLIC_KEY,
            VAPID_PRIVATE_KEY
        );
    } catch (e) {
        return res.status(500).json({ error: 'Erro ao configurar VAPID', details: e.message });
    }

    const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

    console.log("Iniciando verificação diária de contas (Vercel Cron)...");

    const today = new Date();
    const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    
    let processed = 0;
    let sent = 0; // entregas Web Push (formato de resposta preservado)
    let fcmSent = 0; // entregas FCM (Android nativo)
    const errors = [];

    try {
        const isTestMode = req.query?.test === 'true' || req.url?.includes('test=true');
        const isDebugMode = req.query?.debug === 'true' || req.url?.includes('debug=true');

        const fcmConfig = getFcmConfig();
        if (!fcmConfig) {
            console.log('FCM não configurado (FIREBASE_PROJECT_ID/FIREBASE_CLIENT_EMAIL/FIREBASE_PRIVATE_KEY ausentes): pulando push nativo, Web Push segue normal.');
        }

        const { data: allPublicUsers, error: userError } = await supabase
            .from('users')
            .select('email, push_subscription, app_language, fcm_token:profile->>fcmToken');
        if (userError) throw userError;

        // Fora do debug, só quem tem algum canal de entrega (web e/ou FCM).
        const publicUsers = isDebugMode
            ? (allPublicUsers || [])
            : (allPublicUsers || []).filter(u => u.push_subscription || u.fcm_token);

        // 2. Extrair o UID (user_id) oculto cruzando com o banco interno de Auth (Service Role required)
        // listUsers paginado (o padrão retorna só a primeira página) + Map email->usuário.
        const authByEmail = new Map();
        const PER_PAGE = 1000;
        for (let page = 1; ; page++) {
            const { data: authData, error: authError } = await supabase.auth.admin.listUsers({ page, perPage: PER_PAGE });
            if (authError) throw authError;
            const pageUsers = authData?.users || [];
            for (const a of pageUsers) {
                if (a.email) authByEmail.set(a.email.toLowerCase(), a);
            }
            if (pageUsers.length < PER_PAGE) break;
        }

        const users = [];

        for (const pub of publicUsers) {
             const matchedAuth = authByEmail.get(pub.email.toLowerCase());
             if (matchedAuth) {
                 users.push({ ...pub, id: matchedAuth.id });
             } else {
                 console.warn(`Aviso: Usuário ${pub.email} não localizado na tabela Auth original.`);
             }
        }

        if (users.length === 0) {
            return res.status(200).json({ message: "Nenhum vínculo estrutural encontrado.", processed: 0, sent: 0, fcmSent: 0, errors });
        }

        const userIds = users.map(u => u.id);
        
        if (isDebugMode) {
             const { data: debugTxs } = await supabase.from('transactions').select('id, name, date, paid, user_id').in('user_id', userIds).order('date', { ascending: false });
             
             // Filtrando manualmente para encontrar a conta de hoje na memória e ver exatamente como ela está salva!
             const hojeManual = debugTxs?.filter(t => t.date && t.date.includes(todayStr));
             
             return res.status(200).json({ 
                 message: "MODO DEBUG 2", 
                 todayStr_gerado: todayStr,
                 total_transacoes: debugTxs?.length || 0,
                 achei_alguma_com_a_data_de_hoje: hojeManual,
                 ultimas_3_transacoes_salvas: debugTxs?.slice(0, 3) || []
             });
        }

        const { data: allTransactions, error: txError } = await supabase
            .from('transactions')
            .select('id, user_id, name, amount, date')
            .in('user_id', userIds)
            .eq('date', todayStr)
            .eq('paid', false);

        if (txError) throw txError;

        const txByUser = new Map();
        
        if (isTestMode) {
             for (const u of users) {
                 txByUser.set(u.id, [{
                     id: 'test-id',
                     user_id: u.id,
                     name: 'Ping Test (Flow Finance)',
                     amount: 0
                 }]);
             }
        } else {
             for (const tx of allTransactions || []) {
                 if (!txByUser.has(tx.user_id)) {
                     txByUser.set(tx.user_id, []);
                 }
                 txByUser.get(tx.user_id).push(tx);
             }
        }

        // Fila de envios processada com concorrência limitada (antes: sequencial).
        const sendTasks = [];
        for (const user of users) {
            processed++;
            const transactions = txByUser.get(user.id);
            if (!transactions || transactions.length === 0) continue;
            for (const tx of transactions) {
                sendTasks.push({ user, tx });
            }
        }

        const CONCURRENCY = 5;
        let taskIndex = 0;
        const runWorker = async () => {
            while (taskIndex < sendTasks.length) {
                const { user, tx } = sendTasks[taskIndex++];
                const title = `⚠️ Conta Vencendo Hoje!`;
                const body = `${tx.name} no valor de R$ ${(tx.amount || 0).toFixed(2).replace('.', ',')}`;
                
                const payload = JSON.stringify({ title, body, url: '/', tag: `bill-due-${tx.id}` });
                let delivered = false;

                // Canal 1: Web Push (navegador/PWA), como sempre foi.
                if (user.push_subscription) {
                    try {
                        await webpush.sendNotification(user.push_subscription, payload);
                        sent++;
                        delivered = true;
                    } catch (pushError) {
                        if (pushError.statusCode === 410 || pushError.statusCode === 404) {
                            await supabase.from('users').update({ push_subscription: null }).eq('email', user.email);
                            errors.push(`Token expirado revogado para ${user.email}`);
                        } else {
                            errors.push(`Erro VAPID/Push para ${user.email}: ${pushError.message}`);
                        }
                    }
                }

                // Canal 2: FCM (app Android instalado), se configurado.
                if (user.fcm_token && fcmConfig) {
                    try {
                        await sendFcmNotification(fcmConfig, user.fcm_token, { title, body, txId: tx.id });
                        fcmSent++;
                        delivered = true;
                    } catch (fcmError) {
                        if (fcmError.fcmCode === 'UNREGISTERED' || fcmError.fcmCode === 'INVALID_ARGUMENT') {
                            await clearFcmToken(supabase, user.email).catch(() => {});
                            errors.push(`Token FCM inválido removido para ${user.email}`);
                        } else {
                            errors.push(`Erro FCM para ${user.email}: ${fcmError.message}`);
                        }
                    }
                }

                // Notificação interna uma única vez por transação (não por canal),
                // só quando pelo menos um canal entregou — como era antes.
                if (delivered && !isTestMode) {
                    await supabase.from('notifications').upsert({
                        id: `bill-due-${tx.id}`,
                        user_id: user.id,
                        title: title,
                        message: body,
                        date: todayStr,
                        read: false,
                        type: 'alert'
                    }, { onConflict: 'id' });
                }
            }
        };
        await Promise.all(Array.from({ length: Math.min(CONCURRENCY, sendTasks.length) }, runWorker));

        return res.status(200).json({ message: "Processamento diário concluído.", processed, sent, fcmSent, errors });

    } catch (err) {
        console.error("ERRO CRÍTICO no cron:", err);
        return res.status(500).json({ 
            error: 'Erro interno no script de verificação.', 
            details: err?.message || err?.toString() || 'Erro desconhecido' 
        });
    }
}
