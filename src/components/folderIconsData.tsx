import React from 'react';
import {
  Folder,
  FolderOpen,
  Code2,
  Terminal,
  FileCode,
  Cpu,
  GitBranch,
  Boxes,
  Database,
  Server,
  HardDrive,
  Image,
  Camera,
  Palette,
  Music,
  Film,
  Headphones,
  Video,
  Mic,
  FileText,
  BookOpen,
  Archive,
  Briefcase,
  Bookmark,
  Layers,
  Notebook,
  Shield,
  Key,
  Lock,
  Settings,
  Wrench,
  Flame,
  Zap,
  Sparkles,
  Heart,
  Star,
  Gamepad2,
  Coffee,
  ShoppingBag,
  Trophy,
  Rocket,
  Gift,
  Cloud,
  Globe,
  Users,
  Bell,
  Tag,
  Download,
  Upload,
  Eye,
  type LucideIcon,
} from 'lucide-react';
import type { CustomFolderIconConfig, FolderBadgeConfig, FolderBadgeType } from '../utils/folderIconPreferences';
import { useLanguage } from '../locales/LanguageContext';

/* The visible name of every icon and colour preset lives in the shipped
   catalogs under `folderIconModal.icons` and `folderIconModal.presets`. The
   catalog used to carry `nameEn` / `nameEs` pairs here and read them with
   `({ es, en })[language]`, so German, French, Italian and Portuguese always
   showed English. The id is the key; the text is never duplicated in this file. */
export type FolderIconLabels = Record<string, string>;

export interface FolderIconDefinition {
  id: string;
  icon: LucideIcon;
  tags: string[];
  defaultColor: string; // Tailwind text color class
  hexColor: string; // Direct RGB hex to remain vibrant across all themes including gray
}

export interface FolderColorPreset {
  id: string;
  text: string;
  fill: string;
  bg: string;
  border: string;
  hex: string;
}

export const FOLDER_COLOR_PRESETS: FolderColorPreset[] = [
  { id: 'amber', text: 'text-amber-400', fill: 'fill-amber-400/20', bg: 'bg-amber-400', border: 'border-amber-400', hex: '#f59e0b' },
  { id: 'cyan', text: 'text-cyan-400', fill: 'fill-cyan-400/20', bg: 'bg-cyan-400', border: 'border-cyan-400', hex: '#06b6d4' },
  { id: 'emerald', text: 'text-emerald-400', fill: 'fill-emerald-400/20', bg: 'bg-emerald-400', border: 'border-emerald-400', hex: '#10b981' },
  { id: 'purple', text: 'text-purple-400', fill: 'fill-purple-400/20', bg: 'bg-purple-400', border: 'border-purple-400', hex: '#a855f7' },
  { id: 'rose', text: 'text-rose-400', fill: 'fill-rose-400/20', bg: 'bg-rose-400', border: 'border-rose-400', hex: '#f43f5e' },
  { id: 'blue', text: 'text-blue-400', fill: 'fill-blue-400/20', bg: 'bg-blue-400', border: 'border-blue-400', hex: '#3b82f6' },
  { id: 'orange', text: 'text-orange-400', fill: 'fill-orange-400/20', bg: 'bg-orange-400', border: 'border-orange-400', hex: '#f97316' },
  { id: 'red', text: 'text-red-400', fill: 'fill-red-400/20', bg: 'bg-red-400', border: 'border-red-400', hex: '#ef4444' },
  { id: 'neutral', text: 'text-neutral-300', fill: 'fill-neutral-400/20', bg: 'bg-neutral-400', border: 'border-neutral-400', hex: '#9ca3af' },
];

export const FOLDER_ICONS_CATALOG: FolderIconDefinition[] = [
  // Development / Code
  { id: 'code', icon: Code2, tags: ['code', 'dev', 'developer', 'source', 'código', 'desarrollo', 'git'], defaultColor: 'text-cyan-400', hexColor: '#06b6d4' },
  { id: 'terminal', icon: Terminal, tags: ['terminal', 'console', 'cli', 'bash', 'shell', 'consola', 'comandos'], defaultColor: 'text-emerald-400', hexColor: '#10b981' },
  { id: 'file-code', icon: FileCode, tags: ['script', 'source', 'program', 'script', 'programa'], defaultColor: 'text-sky-400', hexColor: '#38bdf8' },
  { id: 'git', icon: GitBranch, tags: ['git', 'version', 'branch', 'vcs', 'repositorio'], defaultColor: 'text-orange-400', hexColor: '#f97316' },
  { id: 'cpu', icon: Cpu, tags: ['cpu', 'processor', 'hardware', 'chip', 'procesador'], defaultColor: 'text-indigo-400', hexColor: '#818cf8' },
  { id: 'database', icon: Database, tags: ['database', 'sql', 'data', 'db', 'datos'], defaultColor: 'text-amber-400', hexColor: '#f59e0b' },
  { id: 'server', icon: Server, tags: ['server', 'backend', 'host', 'network', 'servidor', 'red'], defaultColor: 'text-purple-400', hexColor: '#a855f7' },
  { id: 'boxes', icon: Boxes, tags: ['package', 'npm', 'cargo', 'modules', 'paquetes'], defaultColor: 'text-teal-400', hexColor: '#14b8a6' },

  // Media / Arts
  { id: 'image', icon: Image, tags: ['image', 'photo', 'picture', 'art', 'imagen', 'fotos'], defaultColor: 'text-rose-400', hexColor: '#fb7185' },
  { id: 'camera', icon: Camera, tags: ['camera', 'photo', 'shot', 'cámara', 'capturas'], defaultColor: 'text-pink-400', hexColor: '#f472b6' },
  { id: 'palette', icon: Palette, tags: ['design', 'art', 'ui', 'draw', 'diseño', 'arte', 'paleta'], defaultColor: 'text-violet-400', hexColor: '#8b5cf6' },
  { id: 'music', icon: Music, tags: ['music', 'audio', 'song', 'sound', 'música', 'canción', 'sonido'], defaultColor: 'text-yellow-400', hexColor: '#eab308' },
  { id: 'headphones', icon: Headphones, tags: ['headphones', 'podcast', 'listen', 'auriculares'], defaultColor: 'text-amber-300', hexColor: '#fcd34d' },
  { id: 'film', icon: Film, tags: ['film', 'movie', 'cinema', 'video', 'película', 'cine'], defaultColor: 'text-rose-400', hexColor: '#f43f5e' },
  { id: 'video', icon: Video, tags: ['video', 'record', 'clip', 'stream', 'grabación'], defaultColor: 'text-red-400', hexColor: '#ef4444' },
  { id: 'mic', icon: Mic, tags: ['mic', 'microphone', 'voice', 'audio', 'micrófono', 'voz'], defaultColor: 'text-blue-400', hexColor: '#3b82f6' },

  // Office / Documents
  { id: 'file-text', icon: FileText, tags: ['document', 'text', 'doc', 'pdf', 'documento', 'texto', 'apuntes'], defaultColor: 'text-blue-400', hexColor: '#3b82f6' },
  { id: 'book-open', icon: BookOpen, tags: ['book', 'read', 'guide', 'manual', 'libro', 'lectura', 'guía'], defaultColor: 'text-emerald-400', hexColor: '#10b981' },
  { id: 'briefcase', icon: Briefcase, tags: ['work', 'job', 'business', 'project', 'trabajo', 'negocios', 'proyectos'], defaultColor: 'text-amber-500', hexColor: '#d97706' },
  { id: 'archive', icon: Archive, tags: ['archive', 'zip', 'rar', 'backup', 'comprimido', 'respaldo'], defaultColor: 'text-purple-400', hexColor: '#a855f7' },
  { id: 'notebook', icon: Notebook, tags: ['notebook', 'journal', 'notes', 'cuaderno', 'diario'], defaultColor: 'text-cyan-400', hexColor: '#06b6d4' },
  { id: 'layers', icon: Layers, tags: ['layers', 'stack', 'assets', 'resources', 'capas', 'recursos'], defaultColor: 'text-emerald-300', hexColor: '#6ee7b7' },
  { id: 'bookmark', icon: Bookmark, tags: ['bookmark', 'saved', 'favorito', 'marcador'], defaultColor: 'text-amber-400', hexColor: '#f59e0b' },

  // System / Security / Tools
  { id: 'shield', icon: Shield, tags: ['security', 'shield', 'protect', 'seguridad', 'protegido'], defaultColor: 'text-emerald-400', hexColor: '#10b981' },
  { id: 'lock', icon: Lock, tags: ['lock', 'private', 'secure', 'password', 'candado', 'privado', 'clave'], defaultColor: 'text-red-400', hexColor: '#ef4444' },
  { id: 'key', icon: Key, tags: ['key', 'auth', 'pass', 'llave', 'credenciales'], defaultColor: 'text-yellow-400', hexColor: '#eab308' },
  { id: 'settings', icon: Settings, tags: ['settings', 'config', 'preferences', 'configuración', 'ajustes'], defaultColor: 'text-neutral-300', hexColor: '#9ca3af' },
  { id: 'wrench', icon: Wrench, tags: ['tools', 'wrench', 'fix', 'utilidades', 'herramientas'], defaultColor: 'text-orange-400', hexColor: '#f97316' },
  { id: 'hard-drive', icon: HardDrive, tags: ['drive', 'disk', 'storage', 'disco', 'almacenamiento'], defaultColor: 'text-cyan-400', hexColor: '#06b6d4' },
  { id: 'cloud', icon: Cloud, tags: ['cloud', 'sync', 'drive', 'onedrive', 'nube'], defaultColor: 'text-sky-400', hexColor: '#38bdf8' },
  { id: 'download', icon: Download, tags: ['download', 'descargas', 'bajar'], defaultColor: 'text-emerald-400', hexColor: '#10b981' },
  { id: 'upload', icon: Upload, tags: ['upload', 'subidas', 'enviar'], defaultColor: 'text-blue-400', hexColor: '#3b82f6' },

  // Personal / Leisure / Favorites
  { id: 'star', icon: Star, tags: ['star', 'fav', 'favorite', 'estrella', 'favorito', 'destacado'], defaultColor: 'text-amber-300', hexColor: '#fcd34d' },
  { id: 'heart', icon: Heart, tags: ['heart', 'love', 'like', 'personal', 'corazón'], defaultColor: 'text-rose-400', hexColor: '#f43f5e' },
  { id: 'gamepad', icon: Gamepad2, tags: ['game', 'gaming', 'play', 'juegos', 'videojuegos'], defaultColor: 'text-purple-400', hexColor: '#a855f7' },
  { id: 'coffee', icon: Coffee, tags: ['coffee', 'break', 'cafe', 'ocio'], defaultColor: 'text-amber-600', hexColor: '#d97706' },
  { id: 'shopping', icon: ShoppingBag, tags: ['shop', 'store', 'finance', 'compras', 'facturas'], defaultColor: 'text-teal-400', hexColor: '#14b8a6' },
  { id: 'trophy', icon: Trophy, tags: ['trophy', 'win', 'premio', 'logros'], defaultColor: 'text-yellow-400', hexColor: '#eab308' },
  { id: 'rocket', icon: Rocket, tags: ['rocket', 'launch', 'fast', 'cohete', 'lanzamiento'], defaultColor: 'text-rose-500', hexColor: '#f43f5e' },
  { id: 'gift', icon: Gift, tags: ['gift', 'present', 'regalo', 'obsequio'], defaultColor: 'text-pink-400', hexColor: '#f472b6' },
  { id: 'zap', icon: Zap, tags: ['zap', 'bolt', 'fast', 'rayo', 'rápido'], defaultColor: 'text-amber-400', hexColor: '#f59e0b' },
  { id: 'sparkles', icon: Sparkles, tags: ['sparkles', 'magic', 'special', 'brillo', 'especial'], defaultColor: 'text-cyan-300', hexColor: '#67e8f9' },
  { id: 'flame', icon: Flame, tags: ['fire', 'flame', 'hot', 'fuego', 'urgente'], defaultColor: 'text-orange-500', hexColor: '#f97316' },
  { id: 'globe', icon: Globe, tags: ['web', 'internet', 'global', 'red', 'mundo'], defaultColor: 'text-sky-400', hexColor: '#38bdf8' },
  { id: 'users', icon: Users, tags: ['users', 'team', 'shared', 'equipo', 'compartido', 'personas'], defaultColor: 'text-emerald-400', hexColor: '#10b981' },
  { id: 'tag', icon: Tag, tags: ['tag', 'label', 'etiqueta', 'categoría'], defaultColor: 'text-indigo-400', hexColor: '#818cf8' },
  { id: 'bell', icon: Bell, tags: ['bell', 'alert', 'campana', 'avisos'], defaultColor: 'text-yellow-400', hexColor: '#eab308' },
  { id: 'eye', icon: Eye, tags: ['eye', 'view', 'inspect', 'ojo', 'revisar'], defaultColor: 'text-cyan-400', hexColor: '#06b6d4' },
];

export function getFolderIconDefinition(iconId: string): FolderIconDefinition | undefined {
  return FOLDER_ICONS_CATALOG.find(item => item.id === iconId);
}

export function getFolderColorPreset(presetId?: string): FolderColorPreset {
  return FOLDER_COLOR_PRESETS.find(p => p.id === presetId) ?? FOLDER_COLOR_PRESETS[0];
}

export function getBadgeColor(type: FolderBadgeType, customColor?: string): string {
  if (customColor) return customColor;
  switch (type) {
    case 'in-progress': return '#06b6d4';
    case 'done': return '#10b981';
    case 'important': return '#f59e0b';
    case 'urgent': return '#ef4444';
    case 'archived': return '#737373';
    case 'custom': return '#a855f7';
    default: return '#06b6d4';
  }
}

/* The default badge label is a catalog entry like every other string. The
   table here carried es/en/de and fell back to English for French, Italian and
   Portuguese, which is the same defect the icon names had. */
const BADGE_LABEL_KEYS: Record<string, keyof typeof import('../locales/en.json').folderIconModal> = {
  'in-progress': 'badgeInProgress',
  done: 'badgeDone',
  important: 'badgeImportant',
  urgent: 'badgeUrgent',
  archived: 'badgeArchived',
  custom: 'badgeCustom',
};

/** Text for an icon or colour preset taken from the active catalog. */
export function useFolderIconLabels(): {
  presetLabel: (id: string) => string;
  iconLabel: (id: string) => string;
  badgeLabel: (type: FolderBadgeType, customLabel?: string) => string;
} {
  const { t } = useLanguage();
  /* The read functions are stable for a given catalog so a `useMemo` that lists
     one of them as a dependency does not re-run on every render. */
  const labels = React.useMemo(() => {
    const folderIconModal = t.folderIconModal as unknown as {
      presets: Record<string, string>;
      icons: Record<string, string>;
      [key: string]: unknown;
    };
    return {
      presets: folderIconModal.presets,
      icons: folderIconModal.icons,
      folderIconModal,
    };
  }, [t]);
  const presetLabel = React.useCallback((id: string) => labels.presets[id] ?? id, [labels]);
  const iconLabel = React.useCallback((id: string) => labels.icons[id] ?? id, [labels]);
  const badgeLabel = React.useCallback((type: FolderBadgeType, customLabel?: string) => {
    const trimmed = customLabel?.trim();
    if (trimmed) return trimmed;
    const key = BADGE_LABEL_KEYS[type];
    const value = key ? labels.folderIconModal[key] : undefined;
    return typeof value === 'string' ? value : '';
  }, [labels]);
  return { presetLabel, iconLabel, badgeLabel };
}

export const FolderStatusBadge: React.FC<{
  badge?: FolderBadgeConfig;
  className?: string;
}> = ({ badge, className = '' }) => {
  const { badgeLabel } = useFolderIconLabels();
  if (!badge || badge.type === 'none') return null;
  const color = getBadgeColor(badge.type, badge.color);
  const label = badgeLabel(badge.type, badge.label);

  return (
    <span
      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[9.5px] font-semibold tracking-wide border shadow-sm ${className}`}
      style={{
        backgroundColor: `${color}18`,
        borderColor: `${color}55`,
        color,
      }}
    >
      <span className="w-1.5 h-1.5 rounded-full flex-shrink-0 animate-pulse" style={{ backgroundColor: color }} />
      {label && <span className="truncate max-w-[80px]">{label}</span>}
    </span>
  );
};

interface FolderIconRendererProps {
  config?: CustomFolderIconConfig;
  size?: 'small' | 'medium' | 'large' | 'preview';
  className?: string;
  fallbackIcon?: React.ReactNode;
}

export const FolderIconRenderer: React.FC<FolderIconRendererProps> = ({
  config,
  size = 'small',
  className = '',
  fallbackIcon,
}) => {
  if (!config) {
    if (fallbackIcon) return <>{fallbackIcon}</>;
    const defaultColor = FOLDER_COLOR_PRESETS[0];
    const sizeClasses = size === 'preview' ? 'w-16 h-16' : size === 'large' ? 'w-8 h-8' : size === 'medium' ? 'w-5 h-5' : 'w-4 h-4';
    return (
      <Folder
        className={`${sizeClasses} flex-shrink-0 ${className}`}
        style={{ color: defaultColor.hex, fill: `${defaultColor.hex}33` }}
      />
    );
  }

  const iconDef = getFolderIconDefinition(config.iconId);
  const colorPreset = getFolderColorPreset(config.colorPreset);
  const IconComp = iconDef ? iconDef.icon : FolderOpen;

  const isNeutral = config.category === 'neutral';
  // Compute resolved color with direct hex so themes like 'gray' cannot strip chroma
  const resolvedColor = config.customColor
    ? config.customColor
    : isNeutral
      ? '#d4d4d4'
      : (config.colorPreset && config.colorPreset !== 'amber')
        ? colorPreset.hex
        : (iconDef ? iconDef.hexColor : colorPreset.hex);

  const hasBadge = config.badge && config.badge.type !== 'none';
  const badgeDotColor = hasBadge ? getBadgeColor(config.badge!.type, config.badge!.color) : undefined;

  // 1. Direct Thematic Symbol Style (Recommended default)
  if (config.style === 'symbol') {
    if (size === 'preview') {
      return (
        <div className={`relative flex items-center justify-center p-3 rounded-2xl bg-neutral-900/90 border border-neutral-700 shadow-xl ${className}`}>
          <IconComp
            className="w-14 h-14 flex-shrink-0"
            style={{ color: resolvedColor, filter: `drop-shadow(0 0 10px ${resolvedColor}44)` }}
          />
          {hasBadge && badgeDotColor && (
            <span
              className="absolute bottom-1.5 right-1.5 w-3.5 h-3.5 rounded-full ring-2 ring-neutral-950 shadow-md"
              style={{ backgroundColor: badgeDotColor }}
            />
          )}
        </div>
      );
    }
    if (size === 'large') {
      return (
        <div className={`relative inline-flex items-center justify-center ${className}`}>
          <IconComp className="w-8 h-8 flex-shrink-0" style={{ color: resolvedColor }} />
          {hasBadge && badgeDotColor && (
            <span
              className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full ring-2 ring-neutral-950"
              style={{ backgroundColor: badgeDotColor }}
            />
          )}
        </div>
      );
    }
    if (size === 'medium') {
      return (
        <div className={`relative inline-flex items-center justify-center ${className}`}>
          <IconComp className="w-5 h-5 flex-shrink-0" style={{ color: resolvedColor }} />
          {hasBadge && badgeDotColor && (
            <span
              className="absolute -bottom-0.5 -right-0.5 w-2 h-2 rounded-full ring-1 ring-neutral-950"
              style={{ backgroundColor: badgeDotColor }}
            />
          )}
        </div>
      );
    }
    // small (16px)
    return (
      <div className={`relative inline-flex items-center justify-center ${className}`}>
        <IconComp className="w-4 h-4 flex-shrink-0" style={{ color: resolvedColor }} />
        {hasBadge && badgeDotColor && (
          <span
            className="absolute -bottom-0.5 -right-0.5 w-1.5 h-1.5 rounded-full ring-1 ring-neutral-950"
            style={{ backgroundColor: badgeDotColor }}
          />
        )}
      </div>
    );
  }

  // 2. Folder with centered emblem badge
  const folderHex = config.customColor
    ? config.customColor
    : isNeutral
      ? '#9ca3af'
      : colorPreset.hex;

  if (size === 'preview') {
    return (
      <div className={`relative inline-flex items-center justify-center w-16 h-16 flex-shrink-0 ${className}`}>
        <Folder
          className="w-16 h-16"
          style={{ color: folderHex, fill: `${folderHex}26`, filter: `drop-shadow(0 0 12px ${folderHex}33)` }}
        />
        <div className="absolute inset-0 flex items-center justify-center pt-2.5 pointer-events-none">
          <div className="rounded-full bg-neutral-950/85 p-1.5 shadow-md border border-neutral-700/60 backdrop-blur-sm">
            <IconComp
              className="w-6 h-6"
              style={{ color: isNeutral ? '#e5e5e5' : resolvedColor }}
            />
          </div>
        </div>
        {hasBadge && badgeDotColor && (
          <span
            className="absolute bottom-1 right-1 w-3.5 h-3.5 rounded-full ring-2 ring-neutral-950 shadow-md"
            style={{ backgroundColor: badgeDotColor }}
          />
        )}
      </div>
    );
  }

  if (size === 'large') {
    return (
      <div className={`relative inline-flex items-center justify-center w-8 h-8 flex-shrink-0 ${className}`}>
        <Folder className="w-8 h-8" style={{ color: folderHex, fill: `${folderHex}26` }} />
        <div className="absolute inset-0 flex items-center justify-center pt-1 pointer-events-none">
          <div className="rounded-full bg-neutral-950/85 p-0.5 shadow-sm border border-neutral-800/80">
            <IconComp className="w-3.5 h-3.5" style={{ color: isNeutral ? '#e5e5e5' : resolvedColor }} />
          </div>
        </div>
        {hasBadge && badgeDotColor && (
          <span
            className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full ring-2 ring-neutral-950"
            style={{ backgroundColor: badgeDotColor }}
          />
        )}
      </div>
    );
  }

  if (size === 'medium') {
    return (
      <div className={`relative inline-flex items-center justify-center w-5 h-5 flex-shrink-0 ${className}`}>
        <Folder className="w-5 h-5" style={{ color: folderHex, fill: `${folderHex}26` }} />
        <div className="absolute inset-0 flex items-center justify-center pt-0.5 pointer-events-none">
          <IconComp className="w-2.5 h-2.5 text-neutral-100" />
        </div>
        {hasBadge && badgeDotColor && (
          <span
            className="absolute bottom-0 right-0 w-1.5 h-1.5 rounded-full ring-1 ring-neutral-950"
            style={{ backgroundColor: badgeDotColor }}
          />
        )}
      </div>
    );
  }

  // small (16px)
  return (
    <div className={`relative inline-flex items-center justify-center w-4 h-4 flex-shrink-0 ${className}`}>
      <Folder className="w-4 h-4" style={{ color: folderHex, fill: `${folderHex}26` }} />
      <div className="absolute inset-0 flex items-center justify-center pt-0.5 pointer-events-none">
        <IconComp className="w-2 h-2 text-neutral-100" />
      </div>
      {hasBadge && badgeDotColor && (
        <span
          className="absolute bottom-0 right-0 w-1.5 h-1.5 rounded-full ring-1 ring-neutral-950"
          style={{ backgroundColor: badgeDotColor }}
        />
      )}
    </div>
  );
};
