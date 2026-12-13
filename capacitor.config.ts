import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.nearn.flowfinance',
  appName: 'Flow Finance',
  webDir: 'dist',
  backgroundColor: '#0a0a0b',
  server: {
    androidScheme: 'https'
  },
  android: {
    backgroundColor: '#0a0a0b',
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: false
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 1200,
      launchAutoHide: true,
      backgroundColor: '#0a0a0b',
      androidScaleType: 'CENTER_CROP',
      showSpinner: false,
      splashFullScreen: true,
      splashImmersive: true
    },
    PushNotifications: {
      // Sem 'alert'/'banner': em foreground quem mostra é a lista interna
      // do app (evita duplicar). Com app fechado, o Android exibe na
      // status bar pelo canal flow_finance_alerts normalmente.
      presentationOptions: ['badge', 'sound']
    },
    StatusBar: {
      style: 'DARK',
      backgroundColor: '#0a0a0b',
      overlaysWebView: false
    }
  }
};

export default config;
