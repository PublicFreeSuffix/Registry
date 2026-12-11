/** src/components/flag-icon.tsx — minimal geometric SVG flags for the language switcher. */

import { cn } from "@/lib/utils";

export type FlagCode = "us" | "cn" | "es" | "fr" | "de" | "jp" | "kr" | "br" | "ru";

export function FlagIcon({ code, className }: { code: FlagCode; className?: string }) {
  return (
    <svg viewBox="0 0 15 10" className={cn("inline-block h-3.5 w-5 rounded-[2px] ring-1 ring-black/10 dark:ring-white/15", className)} aria-hidden="true">
      {FLAGS[code]}
    </svg>
  );
}

const FLAGS: Record<FlagCode, React.ReactNode> = {
  // USA: simplified stripes + canton
  us: (
    <>
      <rect width="15" height="10" fill="#fff" />
      {[0, 2, 4, 6, 8].map((y) => (
        <rect key={y} y={y * 10 / 9} width="15" height={10 / 9} fill="#B22234" />
      ))}
      <rect width="6" height={10 * 5 / 9} fill="#3C3B6E" />
    </>
  ),
  // China: red field + yellow star
  cn: (
    <>
      <rect width="15" height="10" fill="#DE2910" />
      <path d="M3 2 L3.588 3.309 L5 3.427 L3.935 4.336 L4.255 5.618 L3 4.92 L1.745 5.618 L2.065 4.336 L1 3.427 L2.412 3.309 Z" fill="#FFDE00" />
    </>
  ),
  // Spain: red-yellow-red horizontal
  es: (
    <>
      <rect width="15" height="10" fill="#F1BF00" />
      <rect width="15" height="2.5" fill="#AA151B" />
      <rect y="7.5" width="15" height="2.5" fill="#AA151B" />
    </>
  ),
  // France: blue-white-red vertical
  fr: (
    <>
      <rect width="5" height="10" fill="#002395" />
      <rect x="5" width="5" height="10" fill="#fff" />
      <rect x="10" width="5" height="10" fill="#ED2939" />
    </>
  ),
  // Germany: black-red-gold horizontal
  de: (
    <>
      <rect width="15" height="10" fill="#FFCE00" />
      <rect width="15" height={10 / 3} y={10 / 3} fill="#D00" />
      <rect width="15" height={10 / 3} fill="#000" />
    </>
  ),
  // Japan: white field + red disc
  jp: (
    <>
      <rect width="15" height="10" fill="#fff" />
      <circle cx="7.5" cy="5" r="3" fill="#BC002D" />
    </>
  ),
  // South Korea: white + simplified taegeuk (red/blue disc)
  kr: (
    <>
      <rect width="15" height="10" fill="#fff" />
      <path d="M7.5 5 m-2.6 0 a2.6 2.6 0 0 1 5.2 0 a2.6 2.6 0 0 1 -5.2 0 Z" fill="#CD2E3A" />
      <path d="M7.5 5 m-2.6 0 a2.6 2.6 0 0 0 5.2 0 Z" fill="#0047A0" transform="rotate(0)" />
      <rect x="1.2" y="1.5" width="2.6" height="0.5" fill="#000" transform="rotate(-35 2.5 1.75)" />
      <rect x="11.2" y="8" width="2.6" height="0.5" fill="#000" transform="rotate(-35 12.5 8.25)" />
    </>
  ),
  // Brazil: green field + yellow rhombus + blue disc
  br: (
    <>
      <rect width="15" height="10" fill="#009B3A" />
      <path d="M7.5 1 L13 5 L7.5 9 L2 5 Z" fill="#FEDF00" />
      <circle cx="7.5" cy="5" r="1.9" fill="#002776" />
    </>
  ),
  // Russia: white-blue-red horizontal
  ru: (
    <>
      <rect width="15" height="10" fill="#fff" />
      <rect y={10 / 3} width="15" height={10 / 3} fill="#0039A6" />
      <rect y={20 / 3} width="15" height={10 / 3} fill="#D52B1E" />
    </>
  ),
};
