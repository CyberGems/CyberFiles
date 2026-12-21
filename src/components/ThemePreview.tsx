import type { CSSProperties } from 'react';
import type { AppTheme } from '../themes/ThemeContext';
import { previewAccentFor, type TintId } from '../themes/tints';

/**
 * A three-pane miniature of the CyberFiles window painted from the theme's own
 * surfaces and the live accent tint. Purely decorative: the theme card's label
 * names the option.
 */
export function ThemePreview({ theme, tint, className = '' }: { theme: AppTheme; tint: TintId; className?: string }) {
  const style = { '--preview-accent': previewAccentFor(tint, theme) } as CSSProperties;
  return (
    <div className={`theme-preview theme-preview-${theme} ${className}`.trim()} style={style} aria-hidden="true">
      <span className="theme-preview-sidebar">
        <span className="theme-preview-pip is-accent" />
        <span className="theme-preview-pip" />
        <span className="theme-preview-pip is-short" />
      </span>
      <span className="theme-preview-main">
        <span className="theme-preview-line" />
        <span className="theme-preview-line is-dim" />
        <span className="theme-preview-line is-short" />
        <span className="theme-preview-chip" />
      </span>
      <span className="theme-preview-pane">
        <span className="theme-preview-line" />
        <span className="theme-preview-line is-dim" />
        <span className="theme-preview-line is-short" />
      </span>
    </div>
  );
}
