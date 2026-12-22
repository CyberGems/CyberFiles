interface BrandIconProps {
  size?: number;
  className?: string;
}

/**
 * Adaptive in-app CyberFiles brand mark.
 * Geometry is sanitized from C:/CyberGems/_Branding/svg/cyberfiles.svg
 * and reads decoupled --brand-* CSS tokens from C:/CyberGems/_Branding/palette.json.
 */
export function BrandIcon({ size = 22, className }: BrandIconProps) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 477 477"
      fillRule="evenodd"
      clipRule="evenodd"
      aria-hidden="true"
      focusable="false"
      style={{ display: 'block', flexShrink: 0 }}
    >
      <path
        fill="var(--brand-tab, #7bc6d4)"
        d="M447 125c0,-19 3,-43 -26,-43l-206 0c3,9 7,17 10,25 3,9 7,15 17,17 9,2 187,1 205,1z"
      />
      <path
        fill="var(--brand-base, #11161f)"
        d="M435 132c-18,0 -187,1 -197,-1 -9,-2 -13,-8 -17,-17 -3,-8 -7,-16 -10,-25 -5,-9 -12,-12 -26,-12 -25,0 -147,-2 -158,2 -11,4 -14,14 -15,25 0,27 0,54 0,81 0,21 -1,185 1,197 2,11 11,18 23,18 26,1 54,0 80,0 107,0 213,0 319,0 11,0 21,0 28,-12 5,-9 2,-192 2,-214 -1,-22 -3,-43 -30,-42z"
      />
      <path
        fill="var(--brand-mid, #249bb3)"
        fillRule="nonzero"
        d="M435 141c-10,0 -16,0 -23,0 -52,0 -167,1 -175,-1 -7,-1 -12,-4 -16,-9 -4,-3 -6,-8 -8,-13 -1,-2 -2,-5 -3,-7 -3,-6 -5,-12 -7,-18 -2,-2 -3,-4 -5,-5 -3,-1 -8,-1 -13,-1 -6,0 -17,-1 -31,-1 -44,0 -117,-1 -124,2 -3,1 -5,3 -6,5 -1,3 -2,7 -2,12 -1,17 0,35 0,53 0,11 0,22 0,27 0,4 0,7 0,22 0,51 -1,165 1,174 0,3 2,5 4,7 2,2 5,3 9,3 17,1 35,0 53,0 11,0 23,0 27,0 82,0 94,0 107,0 71,0 141,0 212,0 5,0 10,0 13,-1 2,-1 4,-3 6,-6 3,-6 2,-131 1,-186 0,-13 0,-23 0,-24l0 0c0,-10 -1,-19 -4,-25 -2,-5 -7,-8 -16,-8l0 0zm-23 -19c15,0 20,0 23,0l0 0c18,0 28,7 33,18 5,10 6,22 6,34l0 0c0,8 0,15 0,24 1,57 2,185 -3,195 -5,8 -11,12 -17,15 -6,2 -12,2 -19,2 -71,0 -141,0 -212,0 -59,0 -96,0 -107,0 -13,0 -20,0 -27,0 -18,0 -36,0 -54,0 -8,0 -15,-3 -20,-7 -6,-5 -9,-11 -11,-19 -2,-11 -1,-125 -1,-177 0,-6 0,-11 0,-22 0,-13 0,-20 0,-27 0,-18 0,-36 0,-54 0,-7 2,-14 5,-19 3,-7 8,-12 16,-15 10,-3 85,-3 130,-2 14,0 25,0 31,0 8,0 15,1 20,3 6,3 11,7 15,14l0 1 0 0c2,6 5,12 7,17 1,3 2,5 3,8 1,3 3,6 4,8 2,1 4,2 6,3 7,1 120,1 172,0z"
      />
      <path
        fill="var(--brand-bright, #5fd4e8)"
        d="M63 252c0,7 3,12 7,12l66 0c9,0 11,-23 -1,-23l-63 0c-5,0 -9,4 -9,11z"
      />
      <path
        fill="var(--brand-bright, #5fd4e8)"
        d="M63 192c0,7 4,12 8,12l66 0c10,0 11,-24 -1,-24l-64 0c-5,0 -9,5 -9,12z"
      />
      <path
        fill="var(--brand-bright, #5fd4e8)"
        d="M63 312c0,7 4,12 8,12l66 0c10,0 11,-24 -1,-24l-64 0c-5,0 -9,5 -9,12z"
      />
    </svg>
  );
}

interface BrandWordmarkProps {
  title?: string;
  className?: string;
  prefixWeight?: number;
  prefixOpacity?: number;
  suffixWeight?: number;
}

/**
 * Suite-standard two-tone wordmark synced to the active calibrated --brand-* tint.
 */
export function BrandWordmark({
  title = 'CyberFiles',
  className,
  prefixWeight = 550,
  prefixOpacity = 0.8,
  suffixWeight = 600,
}: BrandWordmarkProps) {
  if (title.startsWith('Cyber')) {
    return (
      <span className={className}>
        <span className="branding-prefix" style={{ fontWeight: prefixWeight, opacity: prefixOpacity }}>
          Cyber
        </span>
        <span
          className="branding-suffix"
          style={{ fontWeight: suffixWeight, color: 'var(--brand-wordmark-suffix)' }}
        >
          {title.slice(5)}
        </span>
      </span>
    );
  }
  return <span className={className}>{title}</span>;
}

export default BrandIcon;
