import { AppTheme } from '../types';

// Extended interface internally to handle UI logic
export interface ThemeOption extends AppTheme {
  isPro?: boolean;
}

export const AVAILABLE_THEMES: ThemeOption[] = [
  // FREE THEMES (4)
  { id: 'sunset-orange', name: 'Sunset', primary: '#f97316', secondary: '#ea580c' },
  { id: 'cyber-yellow', name: 'Cyber', primary: '#eab308', secondary: '#ca8a04' },
  { id: 'crimson-red', name: 'Crimson', primary: '#ef4444', secondary: '#dc2626' },
  { id: 'emerald-green', name: 'Emerald', primary: '#10b981', secondary: '#059669' },

  // PRO THEMES (7)
  { id: 'neon-lime', name: 'Neon', primary: '#84cc16', secondary: '#65a30d', isPro: true },
  { id: 'ocean-blue', name: 'Ocean', primary: '#3b82f6', secondary: '#2563eb', isPro: true },
  { id: 'royal-purple', name: 'Royal', primary: '#a855f7', secondary: '#9333ea', isPro: true },
  { id: 'hot-pink', name: 'Barbie', primary: '#ec4899', secondary: '#db2777', isPro: true },
  { id: 'rose-gold', name: 'Rose', primary: '#f43f5e', secondary: '#e11d48', isPro: true },
  { id: 'lavender', name: 'Soft', primary: '#d8b4fe', secondary: '#c084fc', isPro: true },
  { id: 'aqua', name: 'Aqua', primary: '#22d3ee', secondary: '#0891b2', isPro: true },
];
