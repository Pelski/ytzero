import type { ReactNode } from "react";
import type { SeasonalTheme } from "../../../shared/seasonalTheme";
import "./SeasonalAccessory.css";

const cone = (fill: string, band: string, ball: string): ReactNode => (
  <>
    <path d="M3 23 14 3l7 19z" fill={fill} />
    <path d="M7.500 15.500 18 17.500M5.500 20l14.500 2" stroke={band} strokeWidth="1.600" strokeLinecap="round" fill="none" />
    <circle cx="14" cy="3" r="3" fill={ball} />
  </>
);
const leaf = (fill: string): ReactNode => (
  <>
    <path d="M3 22C2 11 9 3 23 3c0 13-7 20-17 19z" fill={fill} />
    <path d="M4 21 17 9" stroke="#fff" strokeWidth="1.300" strokeLinecap="round" fill="none" opacity=".7" />
  </>
);

const ACCESSORIES: Record<SeasonalTheme, ReactNode> = {
  christmas: (
    <>
      <path d="M2 21c1-9 6-17 15-18 3-.4 5 .8 5.800 2.800C24 8.500 22 11 21 14c-.5 1.600-.3 3.800-.3 5.500z" fill="#d7263d" />
      <path d="M19 4.500c2.500-1.700 5.500-.8 6 1.500s-1.800 4-4 3.600c-1.600-.3-2.700-3.300-2-5.100z" fill="#fff" />
      <rect x="0" y="17.500" width="23" height="6.500" rx="3.250" fill="#fff" />
    </>
  ),
  newyear: cone("#f2c230", "#fff", "#e8edf4"),
  valentines: <path d="M12 22C4 16 1 11.500 1 7.500 1 4.500 3.300 2.500 6 2.500c2.300 0 4.100 1.300 6 3.800 1.900-2.500 3.700-3.800 6-3.800 2.700 0 5 2 5 5C23 11.500 20 16 12 22z" fill="#ff4d79" stroke="#fff" strokeWidth="1.500" />,
  halloween: (
    <>
      <path d="M4 20c2-1 3-4 4-9 .8-4 2.500-7 4.500-8.500C13 6 15 11 16 16c.5 2 2 3.500 4 4z" fill="#3b2a5c" />
      <rect x="1" y="18.500" width="23" height="4.500" rx="2.250" fill="#4b3578" />
      <rect x="8.500" y="13.500" width="8" height="3" fill="#f58a1f" />
    </>
  ),
  easter: (
    <>
      <ellipse cx="13" cy="14" rx="8" ry="10" fill="#ffb7d0" />
      <path d="M5.500 12.500l3 2 3-2 3 2 3-2 3 2" stroke="#fff" strokeWidth="1.600" strokeLinejoin="round" fill="none" />
      <path d="M5.800 18.500h14.400" stroke="#8fd3ff" strokeWidth="1.600" />
    </>
  ),
  stpatricks: (
    <>
      <g fill="#2fa84f">
        <circle cx="9" cy="8.500" r="5" /><circle cx="17" cy="8.500" r="5" /><circle cx="9" cy="15.500" r="5" /><circle cx="17" cy="15.500" r="5" />
      </g>
      <path d="M13 13c0 5 1 8 4 10" stroke="#1f7a38" strokeWidth="2" strokeLinecap="round" fill="none" />
    </>
  ),
  aprilfools: (
    <>
      <path d="M3 22C2 12 6 5 11 2c-1 6 0 10 2 14 1-5 3-9 7-11 1 7-1 13-5 17z" fill="#8a4fd8" />
      <path d="M13 16c1-5 3-9 7-11 1 7-1 13-5 17z" fill="#f2c230" />
      <circle cx="11" cy="2.500" r="2.500" fill="#f2c230" /><circle cx="20" cy="4.500" r="2.500" fill="#8a4fd8" />
    </>
  ),
  earthday: leaf("#3fae5d"),
  starwars: (
    <>
      <rect x="9" y="1" width="5" height="17" rx="2.500" fill="#4db8ff" transform="rotate(25 11 10)" />
      <rect x="9.600" y="1" width="3.800" height="17" rx="1.900" fill="#e8f6ff" opacity=".8" transform="rotate(25 11 10)" />
      <rect x="8" y="17" width="7" height="7" rx="1.500" fill="#9aa3ad" transform="rotate(25 11 10)" />
    </>
  ),
  pride: (
    <g fill="none" strokeWidth="2.600" strokeLinecap="butt">
      <path d="M2 22a11 11 0 0122 0" stroke="#e40303" /><path d="M5 22a8 8 0 0116 0" stroke="#ffd500" /><path d="M8 22a5 5 0 0110 0" stroke="#2f80ed" />
    </g>
  ),
  childrensday: (
    <>
      <ellipse cx="13" cy="10" rx="7.500" ry="9" fill="#ff5f6e" />
      <path d="M13 19c-1.500 2-1.500 3 0 5" stroke="#fff" strokeWidth="1.200" fill="none" strokeLinecap="round" />
    </>
  ),
  party: cone("#ff5f8f", "#ffe36b", "#5cc8ff"),
  winter: (
    <g stroke="#cfe6ff" strokeWidth="2" strokeLinecap="round">
      <path d="M13 2v22M3.500 7.500l19 11M3.500 18.500l19-11" />
    </g>
  ),
  spring: (
    <>
      <g fill="#ff9ec0"><circle cx="13" cy="6" r="4.500" /><circle cx="20" cy="11" r="4.500" /><circle cx="17.500" cy="19" r="4.500" /><circle cx="8.500" cy="19" r="4.500" /><circle cx="6" cy="11" r="4.500" /></g>
      <circle cx="13" cy="13.500" r="3.500" fill="#ffd54a" />
    </>
  ),
  summer: (
    <>
      <circle cx="13" cy="13" r="6" fill="#ffc933" />
      <path d="M13 1.500v4M13 20.500v4M1.500 13h4M20.500 13h4M5 5l2.800 2.800M18.200 18.200 21 21M21 5l-2.800 2.800M7.800 18.200 5 21" stroke="#ffc933" strokeWidth="1.800" strokeLinecap="round" />
    </>
  ),
  autumn: leaf("#e07a1f"),
  rain: (
    <>
      <path d="M2 14C3 6 8 2 13 2s10 4 11 12z" fill="#4a90e2" />
      <path d="M13 14v7a2.500 2.500 0 01-5 0" stroke="#cfe3ff" strokeWidth="1.800" fill="none" strokeLinecap="round" />
    </>
  ),
  space: (
    <>
      <circle cx="13" cy="13" r="6.500" fill="#8f7bff" />
      <ellipse cx="13" cy="13" rx="12" ry="3.600" fill="none" stroke="#ffd36b" strokeWidth="1.800" transform="rotate(-20 13 13)" />
    </>
  ),
  ocean: (
    <g fill="none" stroke="#8fd9ff" strokeWidth="1.700">
      <circle cx="10" cy="15" r="7" /><circle cx="19" cy="7" r="4" /><circle cx="20" cy="18" r="2.600" />
    </g>
  ),
  retro: (
    <>
      <path d="M13 2 24 22H2z" fill="none" stroke="#ff46c8" strokeWidth="2" strokeLinejoin="round" />
      <path d="M13 9 19 20H7z" fill="none" stroke="#46e1ff" strokeWidth="1.600" strokeLinejoin="round" />
    </>
  ),
};

export default function SeasonalAccessory({ theme }: { theme: SeasonalTheme }) {
  return (
    <svg className={`seasonal-accessory seasonal-accessory--${theme}`} viewBox="0 0 26 26" aria-hidden="true" focusable="false">
      {ACCESSORIES[theme]}
    </svg>
  );
}
