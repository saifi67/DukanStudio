/** @type {import('tailwindcss').Config} */

/**
 * Atelier Minimalism design tokens.
 *
 * Color contract (Requirement 15.3):
 * - canvas       #FAFAFA  app background
 * - surface      #FFFFFF  cards
 * - hairline     #EAEAEA  1px card borders (use with `border rounded-xl`)
 * - theater      #0B0B0D  Obsidian Theater panel
 * - cta          #111113  Jet Black primary CTAs
 * - signal.pulse #10B981  Studio Emerald, reserved STRICTLY for live SSE pulses
 * - signal.badge #10B981  Studio Emerald, reserved STRICTLY for "Sovereign AI"
 *                         and "COD Ready" badges
 *
 * Studio Emerald is deliberately NOT exposed as a generic palette color; the
 * only sanctioned Tailwind utilities are `bg-signal-pulse`,
 * `border-signal-pulse`, `text-signal-badge`, `bg-signal-badge`, and
 * `border-signal-badge`, so later components cannot spend emerald on anything
 * other than SSE pulse indicators and Sovereign AI / COD badges.
 */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        canvas: '#FAFAFA',
        surface: '#FFFFFF',
        hairline: '#EAEAEA',
        theater: '#0B0B0D',
        cta: '#111113',
        signal: {
          pulse: '#10B981',
          badge: '#10B981',
        },
      },
      fontFamily: {
        display: ['"Plus Jakarta Sans"', 'Inter', 'system-ui', 'sans-serif'],
        body: ['Inter', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      borderRadius: {
        // Cards and theater panels round at xl (0.75rem).
        xl: '0.75rem',
      },
    },
  },
  plugins: [],
};
