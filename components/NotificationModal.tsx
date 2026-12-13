
import React, { useState, useEffect } from 'react';
import { X, Bell, Trash2, Mail, CheckCircle2, Send, Share2, DollarSign, MessageSquare, CloudLightning, Loader2, Check } from 'lucide-react';
import { AppNotification, AppLanguage } from '../types';
import { saveUserField, VAPID_PUBLIC_KEY } from '../services/supabase';
import { isNativePushSupported, enableNativePush, disableNativePush, checkNativePushPermission, getNativePushToken } from '../services/pushNotifications';
import { TRANSLATIONS, getLocale } from '../i18n';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  notifications: AppNotification[];
  onMarkAllRead: () => void;
  onDelete: (id: string) => void;
  currentUserEmail: string | null;
  appLanguage: AppLanguage;
  isSubscribedOnBackend: boolean;
}

type TabType = 'inbox' | 'send';

// Helper function to convert VAPID key
function urlBase64ToUint8Array(base64String: string) {
  const padding = '='.repeat((4 - base64String.length % 4) % 4);
  const base64 = (base64String + padding)
    .replace(/-/g, '+')
    .replace(/_/g, '/');

  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);

  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

const NotificationModal: React.FC<Props> = ({
  isOpen,
  onClose,
  notifications,
  onMarkAllRead,
  onDelete,
  currentUserEmail,
  appLanguage,
  isSubscribedOnBackend
}) => {
  const [activeTab, setActiveTab] = useState<TabType>('inbox');
  const [notificationPermission, setNotificationPermission] = useState(
    'Notification' in window ? Notification.permission : 'default'
  );
  // State to track if we have a valid browser subscription
  const [hasBrowserSubscription, setHasBrowserSubscription] = useState(false);
  const [isSubscribing, setIsSubscribing] = useState(false);
  // Android nativo: push é FCM (sem service worker); web segue Web Push.
  const isNativePush = isNativePushSupported();

  const t = TRANSLATIONS[appLanguage].notifications;
  const locale = getLocale(appLanguage);
  const currencySymbol = appLanguage === 'pt' ? 'R$' : appLanguage === 'en' ? '$' : '€';

  // Check permissions and subscription status when modal opens
  useEffect(() => {
    if (isOpen) {
      if (isNativePush) {
        checkNativePushPermission().then((permission) => {
          if (permission) setNotificationPermission(permission);
        });
        setHasBrowserSubscription(!!getNativePushToken());
        return;
      }
      if ('Notification' in window) {
        setNotificationPermission(Notification.permission);
      }

      // Check for existing Push Subscription in the browser without hanging if SW is not registered
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker
          .getRegistration()
          .then(registration => {
            if (registration?.pushManager) {
              return registration.pushManager.getSubscription();
            }
            return null;
          })
          .then(subscription => {
            setHasBrowserSubscription(!!subscription);
          })
          .catch(() => {
            setHasBrowserSubscription(false);
          });
      }
    }
  }, [isOpen]);

  const handleRequestPermission = async () => {
    if (isNativePush) {
      if (!currentUserEmail) return;
      setIsSubscribing(true);
      try {
        const { permission, token } = await enableNativePush(currentUserEmail);
        if (permission) setNotificationPermission(permission);
        setHasBrowserSubscription(!!token);
        if (permission === 'granted' && !token) alert(t.alerts.errorPush);
      } catch (e) {
        console.error(e);
        alert(t.alerts.errorPush);
      } finally {
        setIsSubscribing(false);
      }
      return;
    }
    if (!('Notification' in window)) return;
    setIsSubscribing(true);

    try {
      // 1. Request Permission (or verify if already granted)
      const permission = await Notification.requestPermission();
      setNotificationPermission(permission);

      if (permission === 'granted') {
        // 2. Try to Subscribe to Push Service (if an active Service Worker registration exists)
        if ('serviceWorker' in navigator && currentUserEmail) {
          try {
            const registration = await navigator.serviceWorker.getRegistration();
            if (!registration || !registration.pushManager) {
              alert(t.alerts.errorPush);
              return;
            }

            let subscription = await registration.pushManager.getSubscription();

            if (!subscription) {
              subscription = await registration.pushManager.subscribe({
                userVisibleOnly: true,
                applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY)
              });
            }

            // Save to Supabase (backend)
            if (subscription) {
              const subscriptionJson = JSON.parse(JSON.stringify(subscription));
              await saveUserField(currentUserEmail, 'pushSubscription', subscriptionJson);
              setHasBrowserSubscription(true);
            }

          } catch (pushError) {
            console.warn("Falha ao registrar Push Notification:", pushError);
            alert(t.alerts.errorPush);
          }
        }
      }
    } catch (e) {
      console.error(e);
      alert(t.alerts.errorPermission);
    } finally {
      setIsSubscribing(false);
    }
  };

  const handleRevoke = async () => {
    if (!currentUserEmail) return;
    setIsSubscribing(true);
    if (isNativePush) {
      try {
        await disableNativePush(currentUserEmail);
        setHasBrowserSubscription(false);
        alert(appLanguage === 'pt' ? 'Alertas desativados. Ative novamente para atualizar a credencial!' : 'Alerts disabled.');
      } catch (e) {
        console.error("Erro ao revogar:", e);
      } finally {
        setIsSubscribing(false);
      }
      return;
    }
    try {
        if ('serviceWorker' in navigator) {
            const registration = await navigator.serviceWorker.getRegistration();
            const subscription = await registration?.pushManager?.getSubscription();
            if (subscription) {
                await subscription.unsubscribe();
            }
            setHasBrowserSubscription(false);
        }
        await saveUserField(currentUserEmail, 'pushSubscription', null);
        alert(appLanguage === 'pt' ? 'Alertas desativados. Ative novamente para atualizar a credencial!' : 'Alerts disabled.');
    } catch (e) {
        console.error("Erro ao revogar:", e);
    } finally {
        setIsSubscribing(false);
    }
  };

  // Form States for Sending
  const [recipientName, setRecipientName] = useState('');
  const [messageType, setMessageType] = useState<'cobranca' | 'aviso'>('aviso');
  const [customMessage, setCustomMessage] = useState('');
  const [amount, setAmount] = useState('');

  if (!isOpen) return null;

  const unreadCount = notifications.filter(n => !n.read).length;

  const handleAmountChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const rawValue = e.target.value.replace(/\D/g, '');
    if (!rawValue) {
      setAmount('');
      return;
    }
    const amountValue = parseFloat(rawValue) / 100;
    setAmount(amountValue.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
  };

  const handleShare = async () => {
    if (!recipientName) return;

    let textToSend = '';
    const date = new Date().toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });

    if (messageType === 'cobranca') {
      textToSend = `${t.shareChargeTitle}\n\n${t.shareHello} ${recipientName},\n\n${t.shareChargeBody}\n\n💰 *${t.shareValue}:* ${currencySymbol} ${amount || '0,00'}\n📝 *${t.shareDetail}:* ${customMessage || t.shareDefaultCharge}\n\n${t.shareFooterCharge}\n_${t.generatedAt} ${date}_`;
    } else {
      textToSend = `${t.shareWarningTitle}\n\n${t.shareHello} ${recipientName},\n\n${customMessage || t.shareDefaultWarning}\n\n_${t.generatedAt} ${date}_`;
    }

    // Try Native Share API first (Mobile)
    if (navigator.share) {
      try {
        await navigator.share({
          title: t.shareTitle,
          text: textToSend,
        });
        onClose();
        return;
      } catch (err) {
        console.log('Share canceled or failed', err);
      }
    }

    // Fallback to WhatsApp URL
    const encodedText = encodeURIComponent(textToSend);
    window.open(`https://wa.me/?text=${encodedText}`, '_blank');
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="bg-[#1c1c1e] w-full max-w-sm rounded-[2rem] shadow-2xl border border-white/5 relative flex flex-col h-[85dvh] max-h-[700px] overflow-hidden">

        {/* HEADER SECTION (Fixed) */}
        <div className="flex-shrink-0 p-5 pb-0 bg-[#1c1c1e] z-10">
          <div className="flex justify-between items-center mb-4">
            <div className="flex items-center gap-3">
              <div className="relative">
                <Bell className="w-6 h-6 text-accent" />
                {unreadCount > 0 && activeTab === 'inbox' && (
                  <span className="absolute -top-1 -right-1 w-3 h-3 bg-red-500 rounded-full border border-[#1c1c1e]" />
                )}
              </div>
              <h2 className="text-xl font-bold text-white">{t.title}</h2>
            </div>
            <button
              onClick={onClose}
              className="w-10 h-10 rounded-full bg-[#2c2c2e] flex items-center justify-center hover:bg-white/10 transition-colors"
            >
              <X className="w-5 h-5 text-gray-400" />
            </button>
          </div>

          {/* Tabs */}
          <div className="flex p-1 bg-[#2c2c2e] rounded-xl mb-2">
            <button
              onClick={() => setActiveTab('inbox')}
              className={`flex-1 py-3 rounded-lg text-sm font-bold transition-all flex items-center justify-center gap-2 ${activeTab === 'inbox' ? 'bg-[#3a3a3c] text-white shadow-md' : 'text-gray-500 hover:text-gray-300'
                }`}
            >
              {t.inbox}
              {unreadCount > 0 && (
                <span className="bg-red-500 text-white text-[10px] px-1.5 rounded-full">{unreadCount}</span>
              )}
            </button>
            <button
              onClick={() => setActiveTab('send')}
              className={`flex-1 py-3 rounded-lg text-sm font-bold transition-all flex items-center justify-center gap-2 ${activeTab === 'send' ? 'bg-[#3a3a3c] text-white shadow-md' : 'text-gray-500 hover:text-gray-300'
                }`}
            >
              {t.send}
              <Send className="w-3 h-3" />
            </button>
          </div>
        </div>

        {/* CONTENT AREA - Always scrollable */}
        <div className="flex-1 p-5 pt-2 flex flex-col gap-3 overflow-y-auto no-scrollbar">

          {/* --- TAB: INBOX --- */}
          {activeTab === 'inbox' && (
            <>
              {notifications.length === 0 ? (
                <div className="flex flex-col items-center justify-center h-full text-gray-500 opacity-60 min-h-[200px]">
                  <Mail className="w-16 h-16 mb-4" />
                  <p className="text-sm">{t.empty}</p>
                </div>
              ) : (
                notifications.map((notif) => (
                  <div
                    key={notif.id}
                    className={`p-4 rounded-2xl flex items-start gap-4 border transition-all flex-shrink-0 ${notif.read
                        ? 'bg-[#2c2c2e]/50 border-transparent opacity-70'
                        : 'bg-[#2c2c2e] border-accent/20'
                      }`}
                  >
                    <div className={`mt-1 w-2 h-2 rounded-full flex-shrink-0 ${notif.read ? 'bg-gray-600' : 'bg-red-500 shadow-[0_0_8px_rgba(239,68,68,0.5)]'}`} />

                    <div className="flex-1 min-w-0">
                      <div className="flex justify-between items-start">
                        <h3 className={`text-sm font-bold mb-1 truncate ${notif.read ? 'text-gray-400' : 'text-white'}`}>
                          {notif.title}
                        </h3>
                        <span className="text-[10px] text-gray-500 flex-shrink-0 ml-2">{notif.date}</span>
                      </div>
                      <p className="text-xs text-gray-400 leading-relaxed break-words">
                        {notif.message}
                      </p>
                    </div>

                    <button
                      onClick={() => onDelete(notif.id)}
                      className="text-gray-600 hover:text-red-500 transition-colors p-1"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))
              )}
            </>
          )}

          {/* --- TAB: SEND --- */}
          {activeTab === 'send' && (
            <div className="flex flex-col gap-3 animate-in fade-in slide-in-from-right-4 duration-300 pb-2">

              <div className="bg-[#2c2c2e]/50 p-3 rounded-2xl border border-white/5 flex-shrink-0">
                <p className="text-[10px] text-gray-400 mb-1 font-bold uppercase">{t.howTo}</p>
                <p className="text-xs text-gray-300 leading-relaxed">
                  {t.howToDesc}
                </p>
              </div>

              {/* Recipient */}
              <div className="flex flex-col gap-1 flex-shrink-0">
                <label className="text-[10px] text-gray-400 ml-2 font-bold uppercase">{t.recipientLabel}</label>
                <input
                  type="text"
                  name="notification_recipient_hidden"
                  value={recipientName}
                  onChange={(e) => setRecipientName(e.target.value)}
                  placeholder={t.recipientPlaceholder}
                  className="w-full bg-[#2c2c2e] text-white p-3 rounded-xl outline-none focus:ring-2 focus:ring-accent font-medium text-sm"
                  autoComplete="off"
                  autoCorrect="off"
                  spellCheck="false"
                  data-lpignore="true"
                />
              </div>

              {/* Type Toggle */}
              <div className="flex gap-3 flex-shrink-0">
                <button
                  onClick={() => setMessageType('aviso')}
                  className={`flex-1 h-10 rounded-xl border border-white/10 flex items-center justify-center gap-2 text-[10px] font-bold transition-all ${messageType === 'aviso' ? 'bg-blue-600 text-white border-blue-500' : 'bg-[#2c2c2e] text-gray-400'
                    }`}
                >
                  <MessageSquare className="w-3 h-3" /> {t.typeWarning}
                </button>
                <button
                  onClick={() => setMessageType('cobranca')}
                  className={`flex-1 h-10 rounded-xl border border-white/10 flex items-center justify-center gap-2 text-[10px] font-bold transition-all ${messageType === 'cobranca' ? 'bg-orange-600 text-white border-orange-500' : 'bg-[#2c2c2e] text-gray-400'
                    }`}
                >
                  <DollarSign className="w-3 h-3" /> {t.typeCharge}
                </button>
              </div>

              {/* Amount (Only if Cobranca) */}
              {messageType === 'cobranca' && (
                <div className="flex flex-col gap-1 animate-in fade-in duration-300 flex-shrink-0">
                  <label className="text-[10px] text-gray-400 ml-2 font-bold uppercase">{t.amountLabel}</label>
                  <div className="relative">
                    <span className="absolute left-4 top-1/2 -translate-y-1/2 text-orange-500 font-bold text-sm">{currencySymbol}</span>
                    <input
                      type="text"
                      inputMode="numeric"
                      name="notification_amount_hidden"
                      value={amount}
                      onChange={handleAmountChange}
                      placeholder="0,00"
                      className="w-full bg-[#2c2c2e] text-white p-3 pl-10 rounded-xl outline-none focus:ring-2 focus:ring-orange-500 font-bold text-base"
                      autoComplete="off"
                      data-lpignore="true"
                    />
                  </div>
                </div>
              )}

              {/* Message */}
              <div className="flex flex-col gap-1 flex-shrink-0">
                <label className="text-[10px] text-gray-400 ml-2 font-bold uppercase">{t.messageLabel}</label>
                <textarea
                  name="notification_message_hidden"
                  value={customMessage}
                  onChange={(e) => setCustomMessage(e.target.value)}
                  placeholder={messageType === 'cobranca' ? t.messagePlaceholderCharge : t.messagePlaceholderWarning}
                  className="w-full h-32 bg-[#2c2c2e] text-white p-3 rounded-xl outline-none focus:ring-2 focus:ring-accent font-medium resize-none text-sm"
                  autoComplete="off"
                  autoCorrect="off"
                  spellCheck="false"
                  data-lpignore="true"
                />
              </div>

            </div>
          )}

        </div>

        {/* FOOTER ACTIONS (Fixed) */}
        <div className="flex-shrink-0 p-5 pt-3 border-t border-white/5 bg-[#1c1c1e] z-10">
          {activeTab === 'inbox' ? (
            <div className="flex flex-col gap-3">

              {(isSubscribedOnBackend || (isNativePush && hasBrowserSubscription)) ? (
                <div className="flex flex-col gap-3">
                  <div className="flex items-center justify-between p-3 bg-green-500/10 rounded-2xl border border-green-500/20">
                    <div className="flex items-center gap-2">
                        <div className="w-5 h-5 rounded-full bg-green-500 flex items-center justify-center">
                          <Check className="w-3 h-3 text-black font-bold" />
                        </div>
                        <span className="text-green-500 text-xs font-bold">{t.activeStatus}</span>
                    </div>
                    <button onClick={handleRevoke} disabled={isSubscribing} className="p-2 bg-red-500/10 text-red-500 hover:bg-red-500/20 rounded-xl transition-colors disabled:opacity-50">
                        {isSubscribing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              ) : (
                notificationPermission === 'denied' ? (
                  <div className="p-4 bg-red-500/10 rounded-2xl border border-red-500/20 text-center">
                    <p className="text-red-500 text-xs font-bold mb-1">{t.alerts.errorPermission}</p>
                    <p className="text-[10px] text-gray-500 leading-tight">
                      {isNativePush
                        ? (appLanguage === 'pt' ? 'Você negou as permissões. Vá em Configurações do aparelho > Aplicativos > Flow Finance > Notificações para liberar.' :
                           appLanguage === 'en' ? 'You denied permissions. Go to device Settings > Apps > Flow Finance > Notifications to enable them.' :
                           'Has denegado los permisos. Ve a Ajustes del dispositivo > Aplicaciones > Flow Finance > Notificaciones para habilitarlas.')
                        : appLanguage === 'pt' ? 'Você negou as permissões. Vá nas configurações do navegador/site para liberar as notificações.' :
                       appLanguage === 'en' ? 'You denied permissions. Go to browser/site settings to enable notifications.' :
                       'Has denegado los permisos. Ve a la configuración del navegador/sitio para habilitar las notificaciones.'}
                    </p>
                  </div>
                ) : (
                  <div className="flex flex-col gap-2">
                    <button
                      onClick={handleRequestPermission}
                      disabled={isSubscribing}
                      className="w-full h-14 rounded-[1.5rem] bg-blue-600 text-white font-bold flex items-center justify-center gap-2 hover:bg-blue-500 disabled:opacity-70 disabled:cursor-not-allowed transition-colors shadow-lg"
                    >
                      {isSubscribing ? (
                        <>
                          <Loader2 className="w-5 h-5 animate-spin shrink-0" />
                          <span>{t.registering}</span>
                        </>
                      ) : (
                        <>
                          {notificationPermission === 'granted' ? (
                            <CloudLightning className="w-5 h-5 shrink-0" />
                          ) : (
                            <Bell className="w-5 h-5 shrink-0" />
                          )}
                          <span className="truncate">
                            {notificationPermission === 'granted' ? t.enableBtn : t.permissionBtn}
                          </span>
                        </>
                      )}
                    </button>
                    <p className="text-[10px] text-gray-500 text-center leading-tight px-4">
                      {t.permissionHint}
                    </p>
                  </div>
                )
              )}

              {notifications.length > 0 && (
                <button
                  onClick={onMarkAllRead}
                  className="w-full h-14 rounded-[1.5rem] bg-red-600 text-white font-bold flex items-center justify-center gap-2 hover:bg-red-500 transition-colors shadow-lg"
                >
                  <Trash2 className="w-5 h-5 text-white" />
                  {t.markAllRead}
                </button>
              )}
            </div>
          ) : (
            <button
              onClick={handleShare}
              disabled={!recipientName}
              className="w-full h-14 rounded-[1.5rem] bg-green-600 text-white font-bold flex items-center justify-center gap-2 hover:bg-green-500 disabled:bg-[#2c2c2e] disabled:text-gray-500 transition-colors shadow-lg"
            >
              <Share2 className="w-5 h-5" />
              {t.sendWhatsApp}
            </button>
          )}
        </div>

      </div>
    </div>
  );
};

export default React.memo(NotificationModal);