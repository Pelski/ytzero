import { describe, expect, test } from "bun:test";
import {
  easterSunday, isSeasonalLogoSetting, isSeasonalParticlePlacement, isSeasonalThemeSetting, normalizeSeasonalThemeHidden, parseSeasonalThemeHidden, normalizeSeasonalThemeSetting, resolveSeasonalTheme, SEASONAL_THEME_SETTINGS, SEASONAL_THEMES,
  DEFAULT_SEASONAL_SCHEDULE, normalizeSeasonalThemeSchedule, parseSeasonalThemeSchedule, SEASONS_BACKDROP_SCHEDULE, seasonalThemeFor, seasonalWindowFor,
  serializeSeasonalThemeSchedule, type SeasonalTheme, type SeasonalThemeSchedule,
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

  test("built-in fixed windows never overlap each other", () => {
    const fixed = (Object.keys(DEFAULT_SEASONAL_SCHEDULE) as SeasonalTheme[]).filter((theme) => theme !== "easter");
    for (const year of [2027, 2028]) { // a regular and a leap year
      for (let dayOfYear = 0; dayOfYear < 366; dayOfYear++) {
        const date = new Date(Date.UTC(year, 0, 1 + dayOfYear));
        if (date.getUTCFullYear() !== year) break;
        const matching = fixed.filter((theme) => seasonalThemeFor(date, "UTC", { hidden: SEASONAL_THEMES.filter((other) => other !== theme) }) === theme);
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
    expect(resolveSeasonalTheme("auto", xmas, "UTC", { hidden: ["christmas"] })).toBe(null);
    expect(resolveSeasonalTheme("auto", xmas, "UTC", { hidden: ["rain"] })).toBe("christmas");
    expect(resolveSeasonalTheme("christmas", xmas, "UTC", { hidden: ["christmas"] })).toBe("christmas");
    // A hidden event falls through to the next one whose window contains today, here Easter on 1 Apr 2018.
    expect(resolveSeasonalTheme("auto", new Date("2018-04-01T12:00:00Z"), "UTC", { hidden: ["aprilfools"] })).toBe("easter");
    expect(resolveSeasonalTheme("auto", new Date("2018-04-01T12:00:00Z"), "UTC", { hidden: ["aprilfools", "easter"] })).toBe(null);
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

describe("custom schedule and layers", () => {
  const at2 = (iso: string, schedule: SeasonalThemeSchedule, hidden: SeasonalTheme[] = []) => seasonalThemeFor(new Date(iso), "UTC", { schedule, hidden });
  const seasons = SEASONS_BACKDROP_SCHEDULE;

  test("atmospheres have no built-in window but can be scheduled, wrapping the year end", () => {
    expect(at2("2027-01-15T12:00:00Z", {})).toBe(null);
    expect(at2("2027-01-15T12:00:00Z", seasons)).toBe("winter");
    expect(at2("2026-12-01T00:00:00Z", seasons)).toBe("winter");
    expect(at2("2026-11-30T23:59:00Z", seasons)).toBe("autumn");
    expect(at2("2027-03-01T00:00:00Z", seasons)).toBe("spring");
    expect(at2("2027-05-31T23:59:00Z", seasons)).toBe("spring");
    expect(at2("2027-06-01T12:00:00Z", { summer: seasons.summer })).toBe("childrensday"); // an event wins on its day
    expect(at2("2027-06-02T00:00:00Z", seasons)).toBe("summer");
    expect(at2("2027-08-31T23:59:00Z", seasons)).toBe("summer");
    expect(at2("2027-09-01T00:00:00Z", seasons)).toBe("autumn");
  });

  test("02-29 is the end of February in every year", () => {
    const winter = { winter: { from: "12-01", to: "02-29" } };
    expect(at2("2028-02-29T12:00:00Z", winter)).toBe("winter"); // leap year
    expect(at2("2028-03-01T00:00:00Z", winter)).toBe(null);
    expect(at2("2027-02-28T23:59:00Z", winter)).toBe("winter"); // 02-29 reads as 02-28 in a non-leap year
    expect(at2("2027-03-01T00:00:00Z", winter)).toBe(null);
    expect(at2("2027-02-28T12:00:00Z", { rain: { from: "02-29", to: "02-29" } })).toBe("rain");
    expect(at2("2027-03-01T12:00:00Z", { rain: { from: "02-29", to: "02-29" } })).toBe(null);
  });

  test("events override atmospheres, which apply only when no event is active", () => {
    expect(at2("2026-12-25T12:00:00Z", seasons)).toBe("christmas");
    expect(at2("2026-12-31T12:00:00Z", seasons)).toBe("newyear");
    expect(at2("2026-12-23T12:00:00Z", seasons)).toBe("winter");
    expect(at2("2026-10-28T12:00:00Z", seasons)).toBe("halloween");
    expect(at2("2026-10-24T12:00:00Z", seasons)).toBe("autumn");
    // A custom event beats the atmosphere too.
    expect(at2("2027-07-10T12:00:00Z", { summer: seasons.summer, pride: { from: "07-01", to: "07-31" } })).toBe("pride");
    expect(at2("2027-08-10T12:00:00Z", { summer: seasons.summer, pride: { from: "07-01", to: "07-31" } })).toBe("summer");
  });

  test("a custom window replaces the built-in one and null disables automatic use", () => {
    expect(at2("2026-12-25T12:00:00Z", { christmas: { from: "12-10", to: "12-12" } })).toBe(null);
    expect(at2("2026-12-11T12:00:00Z", { christmas: { from: "12-10", to: "12-12" } })).toBe("christmas");
    expect(at2("2026-12-25T12:00:00Z", { christmas: null })).toBe(null);
    expect(at2("2026-12-25T12:00:00Z", { christmas: null, winter: seasons.winter })).toBe("winter");
    expect(seasonalWindowFor("christmas", {})).toEqual({ from: "12-24", to: "12-30" });
    expect(seasonalWindowFor("christmas", { christmas: null })).toBe(null);
    expect(seasonalWindowFor("winter", {})).toBe(null);
  });

  test("events inside a layer resolve in a fixed order, Easter last", () => {
    const both = { pride: { from: "06-01", to: "06-30" } };
    expect(at2("2027-06-01T12:00:00Z", both)).toBe("childrensday"); // earlier in the priority list
    expect(at2("2027-06-02T12:00:00Z", both)).toBe("pride");
    // Easter 2018 was 1 April: April Fools wins until it is hidden.
    expect(at2("2018-04-01T12:00:00Z", {})).toBe("aprilfools");
  });

  test("Easter offsets", () => {
    // Easter 2026 is 5 April.
    const wide = { easter: { before: 7, after: 0 } };
    expect(at2("2026-03-28T23:59:00Z", wide)).toBe(null);
    expect(at2("2026-03-29T00:00:00Z", wide)).toBe("easter");
    expect(at2("2026-04-05T23:59:00Z", wide)).toBe("easter");
    expect(at2("2026-04-06T00:00:00Z", wide)).toBe(null);
    expect(at2("2026-04-05T12:00:00Z", { easter: { before: 0, after: 0 } })).toBe("easter");
    expect(at2("2026-04-04T12:00:00Z", { easter: { before: 0, after: 0 } })).toBe(null);
    expect(at2("2026-04-05T12:00:00Z", { easter: null })).toBe(null);
  });

  test("hidden themes are skipped in both layers", () => {
    expect(at2("2027-01-15T12:00:00Z", seasons, ["winter"])).toBe(null);
    expect(at2("2026-12-25T12:00:00Z", seasons, ["christmas"])).toBe("winter");
    expect(resolveSeasonalTheme("auto", new Date("2027-01-15T12:00:00Z"), "UTC", { schedule: seasons })).toBe("winter");
    expect(resolveSeasonalTheme("rain", new Date("2027-01-15T12:00:00Z"), "UTC", { schedule: seasons, hidden: ["rain"] })).toBe("rain");
  });

  test("time zone decides the day for custom windows too", () => {
    const schedule = { rain: { from: "07-02", to: "07-02" } } as const;
    expect(seasonalThemeFor(new Date("2027-07-01T23:30:00Z"), "UTC", { schedule })).toBe(null);
    expect(seasonalThemeFor(new Date("2027-07-01T23:30:00Z"), "Asia/Tokyo", { schedule })).toBe("rain");
  });

  test("validation: strict for requests, lenient for restore", () => {
    const good = { winter: { from: "12-01", to: "02-29" }, easter: { before: 2, after: 14 }, christmas: null };
    expect(parseSeasonalThemeSchedule(good)).toEqual({ christmas: null, easter: { before: 2, after: 14 }, winter: { from: "12-01", to: "02-29" } });
    expect(parseSeasonalThemeSchedule(JSON.stringify(good)) === null).toBe(false);
    expect(parseSeasonalThemeSchedule("{}")).toEqual({});
    for (const bad of [
      { bogus: null }, { winter: { from: "00-10", to: "01-01" } }, { winter: { from: "04-31", to: "05-01" } }, { winter: { from: "12-1", to: "01-01" } },
      { winter: { from: "12-01", to: "01-01", extra: 1 } }, { winter: { before: 1, after: 1 } }, { easter: { from: "04-01", to: "04-02" } },
      { easter: { before: 15, after: 0 } }, { easter: { before: -1, after: 0 } }, { easter: { before: "1", after: 0 } }, { winter: "x" }, { winter: undefined },
      "nope", "[]", [], null, 5,
    ]) expect(parseSeasonalThemeSchedule(bad)).toBe(null);
    expect(normalizeSeasonalThemeSchedule({ bogus: null, winter: { from: "99-99", to: "01-01" }, rain: { from: "01-01", to: "02-29" }, easter: { before: 20, after: 1 }, space: null }))
      .toEqual({ rain: { from: "01-01", to: "02-29" }, space: null });
    expect(normalizeSeasonalThemeSchedule("garbage")).toEqual({});
    expect(serializeSeasonalThemeSchedule({ winter: { from: "12-01", to: "02-29" }, christmas: null, bogus: 1 })).toBe('{"christmas":null,"winter":{"from":"12-01","to":"02-29"}}');
  });
});
