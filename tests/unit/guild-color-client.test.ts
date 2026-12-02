import { loadGuildColorData, type GuildColorDataPhase } from "@/lib/guild-color-client";
import type { GuildColorApiResponse, GuildColorStatsApiResponse } from "@/lib/guild-colors";
import { afterEach, describe, expect, it, vi } from "vitest";

const colors: GuildColorApiResponse = {
    guilds: [{ name: "Active Guild", prefix: "ACT", color: "#FF0000" }],
    fetchedAt: 1,
    cacheSeconds: 600,
    stats: null,
    source: {
        url: "https://example.com/guilds",
        etag: null,
        freshness: "request-time-only",
    },
};

const stats: GuildColorStatsApiResponse = {
    guilds: [
        {
            name: "Active Guild",
            prefix: "ACT",
            wynncraftIdentityResolved: true,
            stats: {
                currentTerritories: 3,
                currentSeasonRating: 12_500,
                previousSeasonRating: 9_000,
            },
        },
    ],
    fetchedAt: 2,
    cacheSeconds: 60,
    currentSeason: { id: "32", startAt: "start", endAt: "end" },
    previousSeason: { id: "31", startAt: "start", endAt: "end" },
};

function jsonResponse(payload: unknown, ok = true): Response {
    return {
        ok,
        json: async () => payload,
    } as Response;
}

afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe("guild color client loading", () => {
    it("labels the base colors and optional statistics as separate phases", async () => {
        vi.stubGlobal(
            "fetch",
            vi.fn().mockResolvedValueOnce(jsonResponse(colors)).mockResolvedValueOnce(jsonResponse(stats)),
        );
        const updates: Array<{ data: GuildColorApiResponse; phase: GuildColorDataPhase }> = [];

        await loadGuildColorData(new AbortController().signal, (data, phase) => updates.push({ data, phase }));

        expect(updates.map(({ phase }) => phase)).toEqual(["colors", "stats"]);
        expect(updates[0].data).toBe(colors);
        expect(updates[1].data.guilds[0].stats).toEqual(stats.guilds[0].stats);
    });

    it("reports optional statistics failures after returning base colors", async () => {
        vi.spyOn(console, "warn").mockImplementation(() => undefined);
        vi.stubGlobal(
            "fetch",
            vi
                .fn()
                .mockResolvedValueOnce(jsonResponse(colors))
                .mockResolvedValueOnce(jsonResponse({ error: "Statistics are being updated." }, false)),
        );
        const updates: Array<{ data: GuildColorApiResponse; phase: GuildColorDataPhase }> = [];
        const onStatsUnavailable = vi.fn();

        await loadGuildColorData(
            new AbortController().signal,
            (data, phase) => updates.push({ data, phase }),
            onStatsUnavailable,
        );

        expect(updates.map(({ phase }) => phase)).toEqual(["colors"]);
        expect(onStatsUnavailable).toHaveBeenCalledWith("Statistics are being updated.");
    });

    it.each([
        new Response("<html>Bad Gateway</html>", { status: 502 }),
        Response.json({ ...colors, guilds: [] }),
        Response.json({ ...colors, guilds: [{ name: "Bad entry", prefix: "BAD", color: "invalid" }] }),
    ])("rejects an unusable color response before publishing a verdict", async (response) => {
        const fetchMock = vi.fn().mockResolvedValueOnce(response);
        vi.stubGlobal("fetch", fetchMock);
        const onData = vi.fn();

        await expect(loadGuildColorData(new AbortController().signal, onData)).rejects.toThrow(
            "Guild color data is temporarily unavailable.",
        );
        expect(onData).not.toHaveBeenCalled();
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it.each([
        new Response("<html>Gateway Timeout</html>", { status: 504 }),
        Response.json({ ...stats, guilds: [{ ...stats.guilds[0], stats: { currentTerritories: "none" } }] }),
    ])("keeps usable colors when stats cannot be read", async (response) => {
        vi.spyOn(console, "warn").mockImplementation(() => undefined);
        vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(jsonResponse(colors)).mockResolvedValueOnce(response));
        const onData = vi.fn();
        const onStatsUnavailable = vi.fn();

        await loadGuildColorData(new AbortController().signal, onData, onStatsUnavailable);
        expect(onData).toHaveBeenCalledExactlyOnceWith(colors, "colors");
        expect(onStatsUnavailable).toHaveBeenCalledWith("Guild activity statistics are temporarily unavailable.");
    });

    it("does not publish data or a stats error after cancellation", async () => {
        const controller = new AbortController();
        const onData = vi.fn(() => controller.abort());
        const onStatsUnavailable = vi.fn();
        vi.stubGlobal(
            "fetch",
            vi.fn().mockResolvedValueOnce(jsonResponse(colors)).mockResolvedValueOnce(Response.json(stats)),
        );

        await loadGuildColorData(controller.signal, onData, onStatsUnavailable);
        expect(onData).toHaveBeenCalledExactlyOnceWith(colors, "colors");
        expect(onStatsUnavailable).not.toHaveBeenCalled();
    });
});
