import React from 'react';

interface AnsiStyleState {
  color?: string;
  backgroundColor?: string;
  bold?: boolean;
  dim?: boolean;
  italic?: boolean;
  underline?: boolean;
}

const STANDARD_FG: Record<number, string> = {
  30: '#606070', // black / muted dark
  31: '#FF3E3E', // red (error / blocked)
  32: '#4ADE80', // green (MeshBrowser emerald / ok)
  33: '#FACC15', // yellow (warning / BitChat gold)
  34: '#4AA3DE', // blue (SCION blue)
  35: '#C084FC', // magenta (GeoRelays purple)
  36: '#38BDF8', // cyan (headers / Cloudflare / URIs)
  37: '#E0E0F0', // white (primary bright)
};

const BRIGHT_FG: Record<number, string> = {
  90: '#78788A', // bright black / gray labels
  91: '#FF6B6B', // bright red
  92: '#6EE7B7', // bright green
  93: '#FDE047', // bright yellow
  94: '#60A5FA', // bright blue
  95: '#D8B4FE', // bright magenta
  96: '#67E8F9', // bright cyan
  97: '#FFFFFF', // bright white
};

const STANDARD_BG: Record<number, string> = {
  40: '#050506',
  41: '#2A0B0B',
  42: '#0A1F12',
  43: '#241A08',
  44: '#0B1E2E',
  45: '#1C0E2D',
  46: '#08202E',
  47: '#222228',
};

const BRIGHT_BG: Record<number, string> = {
  100: '#181820',
  101: '#3B0F0F',
  102: '#0F2E1A',
  103: '#33250B',
  104: '#102C44',
  105: '#2A1740',
  106: '#0C2F44',
  107: '#343440',
};

export interface AnsiSegment {
  text: string;
  style: AnsiStyleState;
}

const ANSI_SGR_REGEX = /\x1b\[([0-9;]*)m/g;

export function parseAnsiSegments(input: string): AnsiSegment[] {
  if (!input) return [];

  const segments: AnsiSegment[] = [];
  let currentStyle: AnsiStyleState = {};
  let lastIndex = 0;

  let match: RegExpExecArray | null;
  ANSI_SGR_REGEX.lastIndex = 0;

  while ((match = ANSI_SGR_REGEX.exec(input)) !== null) {
    if (match.index > lastIndex) {
      segments.push({
        text: input.slice(lastIndex, match.index),
        style: { ...currentStyle },
      });
    }

    const rawCodes = match[1];
    const codes = rawCodes === '' ? [0] : rawCodes.split(';').map((n) => parseInt(n, 10));

    for (const code of codes) {
      if (Number.isNaN(code) || code === 0) {
        currentStyle = {};
      } else if (code === 1) {
        currentStyle.bold = true;
      } else if (code === 2) {
        currentStyle.dim = true;
      } else if (code === 3) {
        currentStyle.italic = true;
      } else if (code === 4) {
        currentStyle.underline = true;
      } else if (code === 22) {
        currentStyle.bold = false;
        currentStyle.dim = false;
      } else if (code === 23) {
        currentStyle.italic = false;
      } else if (code === 24) {
        currentStyle.underline = false;
      } else if (code === 39) {
        delete currentStyle.color;
      } else if (code === 49) {
        delete currentStyle.backgroundColor;
      } else if (STANDARD_FG[code]) {
        currentStyle.color = STANDARD_FG[code];
      } else if (BRIGHT_FG[code]) {
        currentStyle.color = BRIGHT_FG[code];
      } else if (STANDARD_BG[code]) {
        currentStyle.backgroundColor = STANDARD_BG[code];
      } else if (BRIGHT_BG[code]) {
        currentStyle.backgroundColor = BRIGHT_BG[code];
      }
    }

    lastIndex = ANSI_SGR_REGEX.lastIndex;
  }

  if (lastIndex < input.length) {
    segments.push({
      text: input.slice(lastIndex),
      style: { ...currentStyle },
    });
  }

  return segments;
}

export function stripAnsi(input: string): string {
  return input.replace(/\x1b\[[0-9;]*m/g, '');
}

interface AnsiTextProps {
  text: string;
  className?: string;
}

export const AnsiText: React.FC<AnsiTextProps> = ({ text, className = '' }) => {
  const segments = parseAnsiSegments(text);

  return (
    <span className={className}>
      {segments.map((seg, idx) => {
        const hasStyle =
          seg.style.color ||
          seg.style.backgroundColor ||
          seg.style.bold ||
          seg.style.dim ||
          seg.style.italic ||
          seg.style.underline;

        if (!hasStyle) {
          return <React.Fragment key={idx}>{seg.text}</React.Fragment>;
        }

        const inlineStyle: React.CSSProperties = {
          ...(seg.style.color ? { color: seg.style.color } : {}),
          ...(seg.style.backgroundColor
            ? { backgroundColor: seg.style.backgroundColor, padding: '0 2px', borderRadius: '2px' }
            : {}),
          ...(seg.style.bold ? { fontWeight: 700 } : {}),
          ...(seg.style.dim ? { opacity: 0.65 } : {}),
          ...(seg.style.italic ? { fontStyle: 'italic' } : {}),
          ...(seg.style.underline ? { textDecoration: 'underline' } : {}),
        };

        return (
          <span key={idx} style={inlineStyle}>
            {seg.text}
          </span>
        );
      })}
    </span>
  );
};
