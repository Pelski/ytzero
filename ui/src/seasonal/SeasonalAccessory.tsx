import type { ReactNode } from "react";
import type { SeasonalTheme } from "../../../shared/seasonalTheme";
import "./SeasonalAccessory.css";

/** Party-hat cone with diagonal stripes and a pom-pom; shared by New Year and Party. */
const cone = (fill: string, stripe: string, pom: string): ReactNode => (
  <>
    <path d="M3 23.500 13.500 2.500l8.500 21z" fill={fill} />
    <path d="M6.200 17.500 18 21M8.800 12.500l9 2.800M11 7.500l5.500 1.700" stroke={stripe} strokeWidth="1.700" strokeLinecap="round" fill="none" />
    <circle cx="13.500" cy="3" r="3" fill={pom} />
    <path d="M2 23.500h20.500" stroke={stripe} strokeWidth="2" strokeLinecap="round" />
  </>
);
const balloon = (fill: string, shine = "rgba(255,255,255,.55)"): ReactNode => (
  <>
    <path d="M12 21c-.8 1.500.8 2.200 0 4" stroke="#fff" strokeWidth="1" fill="none" strokeLinecap="round" />
    <path d="M12 18.500 10.300 21.500h3.400z" fill={fill} />
    <ellipse cx="12" cy="9.500" rx="7.800" ry="9" fill={fill} />
    <path d="M7 6.500c.6-2.200 2.400-3.600 4.200-3.800" stroke={shine} strokeWidth="1.800" strokeLinecap="round" fill="none" />
  </>
);
const leaf = (fill: string, vein: string): ReactNode => (
  <>
    <path d="M3 23C2 11 9.500 3 23 2.500c.5 13.500-6.500 21-20 20.500z" fill={fill} />
    <path d="M3.500 22.500C9 15 14 9.500 20 5.500M9 16.800l.6-4.300M12.500 13.200l4.200-.4M8.500 18.800l5 .6" stroke={vein} strokeWidth="1.300" strokeLinecap="round" fill="none" />
  </>
);

/** Every accessory is drawn in a 26x26 box with a thin dark edge so it stays crisp on any logo colour. */
const ACCESSORIES: Record<SeasonalTheme, ReactNode> = {
  christmas: (
    <>
      <path d="M2.500 20.500C3 12 8 5 16 4c3-.4 5.500 1 6 3.500.5 2.500-1 4.500-1 7v6z" fill="#e8323f" />
      <path d="M5.500 18C6.500 12.500 10 8 14.500 6" stroke="rgba(255,255,255,.4)" strokeWidth="1.600" strokeLinecap="round" fill="none" />
      <circle cx="22.500" cy="6.500" r="3.200" fill="#fff" />
      <rect x="1" y="18" width="22.500" height="6.500" rx="3.250" fill="#fff" />
      <g fill="#dfe6ee"><circle cx="5" cy="21.200" r="1" /><circle cx="10.500" cy="21.800" r="1" /><circle cx="16" cy="21.200" r="1" /><circle cx="20.500" cy="21.800" r="1" /></g>
    </>
  ),
  newyear: cone("#f2c230", "#fff7d6", "#e8edf4"),
  valentines: (
    <>
      <path d="M13 23.500C4.500 17 1.500 12.500 1.500 8.200 1.500 4.800 4 2.500 7 2.500c2.600 0 4.500 1.400 6 4 1.500-2.600 3.400-4 6-4 3 0 5.500 2.300 5.500 5.700 0 4.300-3 8.800-11.500 15.300z" fill="#ff4d79" />
      <path d="M5 8.500C5 6.800 6.300 5.500 8 5.500" stroke="rgba(255,255,255,.7)" strokeWidth="1.800" strokeLinecap="round" fill="none" />
    </>
  ),
  halloween: (
    <>
      <path d="M1.500 23c3.500-.5 5-2 5.500-6 .6-4.500 2-9 5.500-13.500 1 2 .5 3.500 1.500 5 1 1.600 3 1.400 3.500 3.500.6 3 2 6 5.500 7.500v4z" fill="#3b2a5c" />
      <path d="M0.500 22.500c4-2.200 18-2.200 24.500 0-1 2-3 2.800-12.500 2.800S1.500 24.500.5 22.500z" fill="#4b3578" />
      <path d="M6.500 18.200c4 1.200 8 1.200 11.500.2v2.600c-3.700 1-7.800 1-11.800-.2z" fill="#f58a1f" />
      <rect x="11" y="17.800" width="3.600" height="3.600" rx=".6" fill="none" stroke="#ffd36b" strokeWidth="1.100" />
    </>
  ),
  easter: (
    <>
      <path d="M13 1.500c5 0 9 8 9 13.500 0 4.800-4 8.500-9 8.500S4 19.800 4 15C4 9.500 8 1.500 13 1.500z" fill="#ffb3d1" />
      <path d="M4.300 12.500l3 2.200 2.800-2.200 2.900 2.200 2.900-2.200 2.800 2.200 3-2.200" stroke="#fff" strokeWidth="1.700" strokeLinejoin="round" strokeLinecap="round" fill="none" />
      <path d="M4.200 19h17.600" stroke="#8fd3ff" strokeWidth="1.800" />
      <g fill="#ffe36b"><circle cx="8.500" cy="8.200" r="1" /><circle cx="14" cy="6.300" r="1" /><circle cx="17.500" cy="9.200" r="1" /></g>
    </>
  ),
  stpatricks: (
    <>
      <g fill="#2fa84f">
        <path d="M13 12C8 11 6 8 7.500 5.500S12.500 4 13 8.500c.5-4.500 3.500-5.500 5.500-3S18 11 13 12z" />
        <path d="M13 13C8 12 4.500 14 4.500 17s4 4.500 8.500-4z" /><path d="M13 13c5-1 8.500 1 8.500 4s-4 4.500-8.500-4z" />
      </g>
      <path d="M13 13c-.3 5 .8 8.500 3.500 11" stroke="#1f7a38" strokeWidth="2" strokeLinecap="round" fill="none" />
      <path d="M13 12 13 5.500M13 13l-5.500 3.500M13 13l5.500 3.500" stroke="#bdf0c8" strokeWidth=".9" strokeLinecap="round" fill="none" opacity=".8" />
    </>
  ),
  aprilfools: (
    <>
      <path d="M2.500 22C1.500 14 3 8 7 3.500c.6 4 2 7 5.500 8.500.5-5 3-8 7-10 1 7-.5 14-3.500 20z" fill="#8a4fd8" />
      <path d="M12.500 12c.5-5 3-8 7-10 1 7-.5 14-3.500 20z" fill="#f2c230" />
      <path d="M2 22.500h17" stroke="#fff" strokeWidth="2.200" strokeLinecap="round" />
      <circle cx="7" cy="3.500" r="2.300" fill="#f2c230" /><circle cx="19.500" cy="2.500" r="2.300" fill="#8a4fd8" /><circle cx="12.500" cy="12" r="1.600" fill="#fff" />
    </>
  ),
  earthday: (
    <>
      <circle cx="13" cy="13" r="10.500" fill="#2a7fd6" />
      <path d="M7 6.500c3-1.200 5 .2 5.500 2.500s-2 3-2.500 5.500-2.800 2-3.500-.5c-.8-2.500-1.500-5.800.5-7.500zM15.500 13c2.200-.8 5 .2 5.500 2.500s-1.800 4.800-4 5-2.800-2.200-2.300-4.200c.2-1.400.1-2.600.8-3.300z" fill="#4cc26a" />
      <path d="M7 5.500c1.500-1.500 3.500-2.300 5.500-2.400" stroke="rgba(255,255,255,.55)" strokeWidth="1.600" strokeLinecap="round" fill="none" />
    </>
  ),
  starwars: (
    <>
      <g transform="rotate(35 13 13)">
        <rect x="9.500" y="-1" width="7" height="19" rx="3.500" fill="#4db8ff" opacity=".35" />
        <rect x="11" y="0" width="4" height="18" rx="2" fill="#4db8ff" />
        <rect x="12" y="1" width="2" height="16" rx="1" fill="#eaf8ff" />
        <rect x="10.500" y="17.500" width="5" height="7.500" rx="1" fill="#a9b2bd" />
        <path d="M10.500 20h5M10.500 22.200h5" stroke="#4a5360" strokeWidth="1" />
      </g>
    </>
  ),
  pride: (
    <g fill="none" strokeWidth="2.200">
      <path d="M1.500 22a11.500 11.500 0 0123 0" stroke="#e40303" /><path d="M3.700 22a9.300 9.300 0 0118.600 0" stroke="#ff8c00" />
      <path d="M5.900 22a7.100 7.100 0 0114.200 0" stroke="#ffed00" /><path d="M8.100 22a4.900 4.900 0 019.800 0" stroke="#008026" />
      <path d="M10.300 22a2.700 2.700 0 015.400 0" stroke="#24408e" />
    </g>
  ),
  childrensday: balloon("#ff5f6e"),
  party: cone("#ff5f8f", "#ffe36b", "#5cc8ff"),
  winter: (
    <g stroke="#e6f2ff" strokeWidth="1.900" strokeLinecap="round" fill="none">
      <path d="M13 1.500v23M3 7.200l20 11.600M3 18.800 23 7.200" />
      <path d="M10.200 4 13 6.600 15.800 4M10.200 22 13 19.400 15.800 22M4.200 11.500l3.800-.5-1-3.600M21.800 14.500l-3.800.5 1 3.600M4.200 14.500l3.800.5-1 3.600M21.800 11.500 18 11l1-3.600" strokeWidth="1.300" />
    </g>
  ),
  spring: (
    <>
      <g fill="#ff9ec0"><circle cx="13" cy="6" r="4.600" /><circle cx="20" cy="11" r="4.600" /><circle cx="17.300" cy="19" r="4.600" /><circle cx="8.700" cy="19" r="4.600" /><circle cx="6" cy="11" r="4.600" /></g>
      <circle cx="13" cy="13.500" r="3.600" fill="#ffd54a" />
      <g fill="#e8a000"><circle cx="12" cy="12.500" r=".7" /><circle cx="14.200" cy="13" r=".7" /><circle cx="12.800" cy="15" r=".7" /></g>
    </>
  ),
  summer: (
    <>
      <circle cx="13" cy="13" r="6.500" fill="#ffc933" />
      <path d="M13 1.500v3.500M13 21v3.500M1.500 13H5M21 13h3.500M4.800 4.800l2.500 2.500M18.700 18.700l2.500 2.500M21.200 4.800l-2.500 2.500M7.300 18.700l-2.500 2.500" stroke="#ffc933" strokeWidth="2" strokeLinecap="round" />
      <path d="M7.800 11.600h4.500v2.600c0 1-.8 1.600-2.200 1.600S7.800 15.200 7.800 14.200zM13.700 11.600h4.500v2.600c0 1-.8 1.600-2.200 1.600s-2.300-.6-2.300-1.600zM12.300 12.200h1.400" fill="#2b2f3a" stroke="#2b2f3a" strokeWidth=".9" strokeLinejoin="round" />
    </>
  ),
  autumn: leaf("#e07a1f", "#fff0c8"),
  rain: (
    <>
      <path d="M1.500 13.500C2.500 6 7.500 2 13 2s10.500 4 11.500 11.500c-1-1.800-2.500-1.800-3.700 0-1.200-1.800-2.600-1.800-3.800 0-1.200-1.800-2.600-1.800-3.800 0-1.200-1.800-2.600-1.800-3.800 0-1.200-1.800-2.600-1.800-3.800 0z" fill="#4a90e2" />
      <path d="M13 2v1.500M13 13.500v7a2.600 2.600 0 01-5.200 0" stroke="#e8f2ff" strokeWidth="1.700" strokeLinecap="round" fill="none" />
      <path d="M8 5C9.500 3.800 11 3.400 13 3.400" stroke="rgba(255,255,255,.45)" strokeWidth="1.400" strokeLinecap="round" fill="none" />
    </>
  ),
  space: (
    <>
      <circle cx="13" cy="13" r="7" fill="#8f7bff" />
      <circle cx="10.800" cy="10.500" r="1.400" fill="#6f5de0" /><circle cx="15.500" cy="15.500" r="1.100" fill="#6f5de0" />
      <path d="M1.500 17c-1-3 3.500-8.500 11.500-9.500s13 .5 11.500 3.500c-1.500 3-7 7-11 8.200" fill="none" stroke="#ffd36b" strokeWidth="2.200" strokeLinecap="round" opacity=".95" />
      <path d="M6.800 8.200 7.600 6l.8 2.200L10.600 9 8.400 9.800 7.600 12l-.8-2.200L4.600 9z" fill="#fff" transform="translate(-3 -3) scale(.8)" />
    </>
  ),
  ocean: (
    <g fill="none">
      <circle cx="10" cy="15" r="8" stroke="#8fd9ff" strokeWidth="1.800" /><circle cx="20" cy="6.500" r="4.200" stroke="#8fd9ff" strokeWidth="1.600" /><circle cx="21" cy="19" r="2.800" stroke="#8fd9ff" strokeWidth="1.400" />
      <path d="M5 13.500C5.600 11 7.400 9.600 9.600 9.200M18 5C18.500 4 19.200 3.700 20.200 3.600" stroke="#fff" strokeWidth="1.500" strokeLinecap="round" />
    </g>
  ),
  retro: (
    <>
      <circle cx="13" cy="12" r="10" fill="#ff46c8" />
      <path d="M2 14h22M3 17.500h20M4.500 21h17" stroke="#1d0b3d" strokeWidth="1.800" />
      <path d="M1 24.500h24" stroke="#46e1ff" strokeWidth="1.600" strokeLinecap="round" />
    </>
  ),
};

export default function SeasonalAccessory({ theme }: { theme: SeasonalTheme }) {
  return (
    <svg className={`seasonal-accessory seasonal-accessory--${theme}`} viewBox="0 0 26 26" aria-hidden="true" focusable="false">
      <g stroke="rgba(0,0,0,.28)" strokeWidth=".7" strokeLinejoin="round" paintOrder="stroke">{ACCESSORIES[theme]}</g>
    </svg>
  );
}
