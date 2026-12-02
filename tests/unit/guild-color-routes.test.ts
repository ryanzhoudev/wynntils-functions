import { GET as getStats } from "@/app/api/guild-color-stats/route";
import { GET as getColors } from "@/app/api/guild-colors/route";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/server", async (importOriginal) => ({
    ...(await importOriginal<typeof import("next/server")>()),
    connection: async () => undefined,
}));

const athenaUrl = "https://athena.wynntils.com/cache/get/guildList";
const wynncraftUrl = "https://api.wynncraft.com/v3";
const athenaData = { data: [{ _id: "Example Guild", prefix: "EG", color: "#aabbcc" }] };
const now = Date.parse("2026-03-15T00:00:00Z");

afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe("GET /api/guild-colors", () => {
    it.each([
        { timestamp: "12345", fetchedAt: 12345 },
        { timestamp: "invalid", fetchedAt: now },
    ])(
        "returns normalized colors and metadata for the Athena timestamp $timestamp",
        async ({ timestamp, fetchedAt }) => {
            vi.spyOn(Date, "now").mockReturnValue(now);
            const upstream = Response.json(athenaData, { headers: { timestamp, etag: '"example"' } });
            vi.stubGlobal("fetch", vi.fn().mockResolvedValue(upstream));

            const response = await getColors();

            expect(response.status).toBe(200);
            expect(response.headers.get("cache-control")).toContain("s-maxage=600");
            expect(await response.json()).toEqual({
                guilds: [{ name: "Example Guild", prefix: "EG", color: "#AABBCC" }],
                fetchedAt,
                cacheSeconds: 600,
                stats: null,
                source: { url: athenaUrl, etag: '"example"', freshness: "request-time-only" },
            });
        },
    );

    it.each([
        { scenario: "HTTP failure", upstream: new Response(null, { status: 503 }) },
        { scenario: "empty guild list", upstream: Response.json({ data: [] }) },
    ])("returns an uncacheable error for an Athena $scenario", async ({ upstream }) => {
        vi.spyOn(console, "error").mockImplementation(() => undefined);
        vi.stubGlobal("fetch", vi.fn().mockResolvedValue(upstream));

        const response = await getColors();

        expect(response.status).toBe(502);
        expect(response.headers.get("cache-control")).toBe("no-store");
        expect(await response.json()).toEqual({
            error: "Guild color data is temporarily unavailable. No verdict was calculated.",
        });
    });

    it("fails closed when the Athena request times out", async () => {
        vi.spyOn(console, "error").mockImplementation(() => undefined);
        vi.spyOn(AbortSignal, "timeout").mockReturnValue(
            AbortSignal.abort(new DOMException("Timed out", "TimeoutError")),
        );
        vi.stubGlobal(
            "fetch",
            vi.fn<typeof fetch>(async (_url, options) => {
                options?.signal?.throwIfAborted();
                return Response.json(athenaData);
            }),
        );

        const response = await getColors();

        expect(response.status).toBe(502);
        expect(response.headers.get("cache-control")).toBe("no-store");
    });
});

function mockStatsSources(overrides: Record<string, Response> = {}) {
    vi.spyOn(Date, "now").mockReturnValue(now);
    const sources: Record<string, Response> = {
        [athenaUrl]: Response.json(athenaData),
        [`${wynncraftUrl}/guild/list/guild`]: Response.json({ "Example Guild": { prefix: "EG", uuid: "guild-id" } }),
        [`${wynncraftUrl}/guild/list/territory`]: Response.json({ Ragni: { guild: { uuid: "guild-id" } } }),
        [`${wynncraftUrl}/guild/seasons`]: Response.json({
            31: { startDate: "2026-02-01", endDate: "2026-03-01" },
            32: { startDate: "2026-03-01", endDate: "2026-04-01" },
        }),
        [`${wynncraftUrl}/leaderboards/guildSeason31?resultLimit=1000`]: Response.json({
            1: { uuid: "guild-id", score: 9000 },
        }),
        [`${wynncraftUrl}/leaderboards/guildSeason32?resultLimit=1000`]: Response.json({
            1: { uuid: "guild-id", score: 12000 },
        }),
        ...overrides,
    };
    vi.stubGlobal(
        "fetch",
        vi.fn(async (url: string) => sources[url] ?? new Response(null, { status: 404 })),
    );
}

describe("GET /api/guild-color-stats", () => {
    it("joins the color list to the directory, territories, and both seasonal leaderboards", async () => {
        mockStatsSources();

        const response = await getStats();

        expect(response.status).toBe(200);
        expect(fetch).toHaveBeenCalledTimes(6);
        for (const [, options] of vi.mocked(fetch).mock.calls) {
            expect(options?.signal).toBeInstanceOf(AbortSignal);
        }
        expect(response.headers.get("cache-control")).toContain("s-maxage=60,");
        expect(await response.json()).toMatchObject({
            guilds: [
                {
                    name: "Example Guild",
                    prefix: "EG",
                    wynncraftIdentityResolved: true,
                    stats: { currentTerritories: 1, currentSeasonRating: 12000, previousSeasonRating: 9000 },
                },
            ],
            fetchedAt: now,
            cacheSeconds: 60,
            currentSeason: { id: "32" },
            previousSeason: { id: "31" },
        });
    });

    it("retains available stats after an optional source fails in each wave", async () => {
        vi.spyOn(console, "warn").mockImplementation(() => undefined);
        mockStatsSources({
            [`${wynncraftUrl}/guild/list/territory`]: Response.json(null),
            [`${wynncraftUrl}/leaderboards/guildSeason31?resultLimit=1000`]: new Response(null, { status: 503 }),
        });

        const response = await getStats();

        expect(response.status).toBe(200);
        expect((await response.json()).guilds[0]).toMatchObject({
            wynncraftIdentityResolved: true,
            stats: { currentTerritories: null, currentSeasonRating: 12000, previousSeasonRating: null },
        });
    });

    it("fails closed when the required Athena list cannot be loaded", async () => {
        vi.spyOn(console, "error").mockImplementation(() => undefined);
        mockStatsSources({ [athenaUrl]: new Response(null, { status: 503 }) });

        const response = await getStats();

        expect(response.status).toBe(502);
        expect(response.headers.get("cache-control")).toBe("no-store");
        expect(await response.json()).toEqual({ error: "Guild activity statistics are temporarily unavailable." });
    });
});
