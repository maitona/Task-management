import type { Genre, Settings } from '../types/domain';

export const GENRE_COLOR_PALETTE: readonly string[] = [
  '#0f766e', // teal
  '#ea580c', // orange
  '#2563eb', // blue
  '#7c3aed', // violet
  '#db2777', // pink
  '#16a34a', // green
  '#ca8a04', // amber
  '#dc2626', // red
  '#0891b2', // cyan
  '#475569', // slate
];

export const DEFAULT_GENRES: readonly Genre[] = [
  { id: 'genre-housework', name: '家事', color: '#0f766e' },
  { id: 'genre-health', name: '健康・運動', color: '#ea580c' },
  { id: 'genre-study', name: '学習・仕事', color: '#2563eb' },
  { id: 'genre-life', name: '生活・手続き', color: '#7c3aed' },
];

export const DEFAULT_SETTINGS: Settings = {
  notifyTime: '07:30',
  remindTimes: [],
  defaultShiftMode: 'ask',
  defaultMissedMode: 'carry',
  notifyEnabled: false,
  workerUrl: '',
  workerToken: '',
  ntfyTopic: '',
  theme: 'system',
  accentColor: 'teal',
  appIcon: 'classic',
};
