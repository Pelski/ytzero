import { describe, expect, test } from "bun:test";
import {
  easterSunday, isSeasonalLogoSetting, isSeasonalParticlePlacement, isSeasonalThemeSetting, normalizeSeasonalThemeHidden, parseSeasonalThemeHidden, normalizeSeasonalThemeSetting, resolveSeasonalTheme, SEASONAL_THEME_SETTINGS, SEASONAL_THEMES,
  SEASONAL_WINDOWS, seasonalThemeFor,
} from "./seasonalTheme";

const at = (iso: string, zone = "UTC"): string | null => seasonalThemeFor(new Date(iso), zone);

describe("fixed windows", () => {
  test("every window includes its first and last minute and excludes the neighbours", () => {
    // Years chosen so no Easter weekend touches the checked days.
    const cases: [string, string, string, string, string][] = [
      ["christmas", "2026-12-23T23:59:00Z", "2026-12-24T00:00:00Z", "2026-12-30T23:59:00Z", "2026-12-31T00:00:00Z"],
      ["valentines", "2027-02-12T23:59:00Z", "2027-02-13T00:00:00Z", "2027-02-14T23:59:00Z", "2027-02-15T00:00:00Z"],
      ["stpatricks", "2027-03-16T23:59:00Z", "2027-03-17T00:00:00Z", "2027-03-17T23:59:00Z", "2027-03-18T00:00:00Z"],
      ["aprilfools", "2027-03-31T23:59:00Z", "2027-04-01T00:00:00Z", "2027-04-01T23:59:00Z", "2027-04-02T00:00:00Z"],
      ["earthday", "2027-04-21T23:59:00Z", "2027-04-22T00:00:00Z", "2027-04-22T23:59:00Z", "2027-04-23T00:00:00Z"],
      ["starwars", "2027-05-03T23:59:00Z", "2027-05-04T00:00:00Z", "2027-05-04T23:59:00Z", "2027-05-05T00:00:00Z"],
      ["childrensday", "2027-05-31T23:59:00Z", "2027-06-01T00:00:00Z", "2027-06-01T23:59:00Z", "2027-06-02T00:00:00Z"],
      ["halloween", "2026-10-24T23:59:00Z", "2026-10-25T00:00:00Z", "2026-10-31T23:59:00Z", "2026-11-01T00:00:00Z"],
    ];
    for (const [theme, before, first, last, after] of cases) {
      expect(at(before) === theme).toBe(false);
      expect(at(first)).toBe(theme);
      expect(at(last)).toBe(theme);
      expect(at(after) === theme).toBe(false);
    }
  });

  test("new year wraps 31 December to 1 January", () => {
    expect(at("2026-12-31T00:00:00Z")).toBe("newyear");
    expect(at("2026-12-31T23:59:00Z")).toBe("newyear");
    expect(at("2027-01-01T00:00:00Z")).toBe("newyear");
    expect(at("2027-01-01T23:59:00Z")).toBe("newyear");
    expect(at("2027-01-02T00:00:00Z")).toBe(null);
  });

  test("uses the calendar date of the time zone, not UTC", () => {
    const instant = "2026-12-23T23:30:00Z";
    expect(at(instant, "UTC")).toBe(null);
    expect(at(instant, "Europe/Warsaw")).toBe("christmas");
    expect(at(instant, "America/New_York")).toBe(null);
    expect(at("2026-12-31T02:00:00Z", "America/New_York")).toBe("christmas");
  });

  test("fixed windows never overlap each other", () => {
    for (const year of [2027, 2028]) { // a regular and a leap year
      for (let dayOfYear = 0; dayOfYear < 366; dayOfYear++) {
        const date = new Date(Date.UTC(year, 0, 1 + dayOfYear));
        if (date.getUTCFullYear() !== year) break;
        const value = (date.getUTCMonth() + 1) * 100 + date.getUTCDate();
        const matching = SEASONAL_WINDOWS.filter(({ from, to }) => {
          const start = from[0] * 100 + from[1];
          const end = to[0] * 100 + to[1];
          return start <= end ? value >= start && value <= end : value >= start || value <= end;
        });
        expect(matching.length <= 1).toBe(true);
      }
    }
  });
});

describe("easter", () => {
  test("computus for known years", () => {
    const known: Record<number, [number, number]> = {
      2000: [4, 23], 2008: [3, 23], 2018: [4, 1], 2019: [4, 21], 2024: [3, 31], 2025: [4, 20], 2026: [4, 5], 2027: [3, 28], 2038: [4, 25], 2285: [3, 22],
    };
    for (const [year, expected] of Object.entries(known)) expect(easterSunday(Number(year))).toEqual(expected);
  });

  test("covers Saturday to Monday around Easter Sunday", () => {
    // Easter 2026 is 5 April.
    expect(at("2026-04-03T23:59:00Z")).toBe(null);
    expect(at("2026-04-04T00:00:00Z")).toBe("easter");
    expect(at("2026-04-05T12:00:00Z")).toBe("easter");
    expect(at("2026-04-06T23:59:00Z")).toBe("easter");
    expect(at("2026-04-07T00:00:00Z")).toBe(null);
  });

  test("a fixed window wins when Easter coincides with it", () => {
    // Easter 2018 was 1 April (April Fools), Easter 2019 was 21 April, so Monday 22 April is Earth Day.
    expect(at("2018-04-01T12:00:00Z")).toBe("aprilfools");
    expect(at("2018-03-31T12:00:00Z")).toBe("easter");
    expect(at("2018-04-02T12:00:00Z")).toBe("easter");
    expect(at("2019-04-22T12:00:00Z")).toBe("earthday");
    expect(at("2019-04-21T12:00:00Z")).toBe("easter");
  });
});

describe("setting resolution", () => {
  const summer = new Date("2026-07-01T12:00:00Z");
  test("explicit themes show any day, off never, auto follows the date", () => {
    expect(resolveSeasonalTheme("halloween", summer, "UTC")).toBe("halloween");
    expect(resolveSeasonalTheme("ocean", summer, "UTC")).toBe("ocean");
    expect(resolveSeasonalTheme("off", new Date("2026-12-25T12:00:00Z"), "UTC")).toBe(null);
    expect(resolveSeasonalTheme("auto", summer, "UTC")).toBe(null);
    expect(resolveSeasonalTheme("auto", new Date("2026-12-25T12:00:00Z"), "UTC")).toBe("christmas");
    expect(resolveSeasonalTheme("garbage", new Date("2026-12-25T12:00:00Z"), "UTC")).toBe("christmas");
  });

  test("validation accepts every id and nothing else", () => {
    expect(SEASONAL_THEMES.length).toBe(20);
    for (const value of SEASONAL_THEME_SETTINGS) expect(isSeasonalThemeSetting(value)).toBe(true);
    for (const value of ["on", "", null, 1, "Christmas", "easterr"]) expect(isSeasonalThemeSetting(value)).toBe(false);
    expect(normalizeSeasonalThemeSetting("bogus")).toBe("auto");
  });

  test("hidden themes never activate automatically but an explicit choice is honoured", () => {
    const xmas = new Date("2026-12-25T12:00:00Z");
    expect(resolveSeasonalTheme("auto", xmas, "UTC", ["christmas"])).toBe(null);
    expect(resolveSeasonalTheme("auto", xmas, "UTC", ["rain"])).toBe("christmas");
    expect(resolveSeasonalTheme("christmas", xmas, "UTC", ["christmas"])).toBe("christmas");
    // A hidden fixed window does not fall through to Easter.
    expect(resolveSeasonalTheme("auto", new Date("2018-04-01T12:00:00Z"), "UTC", ["aprilfools"])).toBe(null);
  });

  test("hidden list parsing", () => {
    expect(parseSeasonalThemeHidden('["rain","christmas","rain"]')).toEqual(["christmas", "rain"]);
    expect(parseSeasonalThemeHidden(["space"])).toEqual(["space"]);
    expect(parseSeasonalThemeHidden("[]")).toEqual([]);
    for (const value of ['["nope"]', "x", "{}", null, 3]) expect(parseSeasonalThemeHidden(value)).toBe(null);
    expect(normalizeSeasonalThemeHidden('["nope","rain","rain"]')).toEqual(["rain"]);
    expect(normalizeSeasonalThemeHidden("garbage")).toEqual([]);
  });

  test("placement and logo values", () => {
    for (const value of ["screen", "background", "topbar", "off"]) expect(isSeasonalParticlePlacement(value)).toBe(true);
    for (const value of ["", "on", 1]) expect(isSeasonalParticlePlacement(value)).toBe(false);
    expect(isSeasonalLogoSetting("0") && isSeasonalLogoSetting("1")).toBe(true);
    expect(isSeasonalLogoSetting("true")).toBe(false);
  });
});
