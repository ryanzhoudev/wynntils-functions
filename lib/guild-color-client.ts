import { type GuildColorApiResponse, type GuildColorStatsApiResponse, mergeGuildColorStats } from "@/lib/guild-colors";

export type GuildColorDataPhase = "colors" | "stats";

const COLORS_UNAVAILABLE = "Guild color data is temporarily unavailable.";
const STATS_UNAVAILABLE = "Guild activity statistics are temporarily unavailable.";

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isCount(value: unknown) {
    return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function isSeason(value: unknown) {
    return (
        value === null ||
        (isRecord(value) &&
            typeof value.id === "string" &&
            typeof value.startAt === "string" &&
            typeof value.endAt === "string")
    );
}

function hasStatsMetadata(value: Record<string, unknown>) {
    return (
        isCount(value.fetchedAt) &&
        isCount(value.cacheSeconds) &&
        isSeason(value.currentSeason) &&
        isSeason(value.previousSeason)
    );
}

function hasGuildIdentity(value: unknown): value is Record<string, unknown> {
    return isRecord(value) && typeof value.name === "string" && typeof value.prefix === "string";
}

function isGuildStats(value: unknown) {
    return (
        isRecord(value) &&
        [value.currentTerritories, value.currentSeasonRating, value.previousSeasonRating].every(
            (stat) => stat === null || isCount(stat),
        )
    );
}

function isIdentityStatus(value: unknown) {
    return value === null || typeof value === "boolean";
}

function isColorsResponse(value: unknown): value is GuildColorApiResponse {
    return (
        isRecord(value) &&
        isCount(value.fetchedAt) &&
        isCount(value.cacheSeconds) &&
        isRecord(value.source) &&
        typeof value.source.url === "string" &&
        (value.source.etag === null || typeof value.source.etag === "string") &&
        value.source.freshness === "request-time-only" &&
        (value.stats === null || (isRecord(value.stats) && hasStatsMetadata(value.stats))) &&
        Array.isArray(value.guilds) &&
        value.guilds.length > 0 &&
        value.guilds.every(
            (guild: unknown) =>
                hasGuildIdentity(guild) &&
                typeof guild.color === "string" &&
                /^#[0-9a-f]{6}$/i.test(guild.color) &&
                (guild.stats === undefined || isGuildStats(guild.stats)) &&
                (guild.wynncraftIdentityResolved === undefined || isIdentityStatus(guild.wynncraftIdentityResolved)),
        )
    );
}

function isStatsResponse(value: unknown): value is GuildColorStatsApiResponse {
    return (
        isRecord(value) &&
        hasStatsMetadata(value) &&
        Array.isArray(value.guilds) &&
        value.guilds.every(
            (guild: unknown) =>
                hasGuildIdentity(guild) &&
                isGuildStats(guild.stats) &&
                isIdentityStatus(guild.wynncraftIdentityResolved),
        )
    );
}

async function fetchGuildResponse<T>(
    url: string,
    signal: AbortSignal,
    matches: (payload: unknown) => payload is T,
    fallback: string,
): Promise<T> {
    let response: Response;
    let payload: unknown;
    try {
        response = await fetch(url, { headers: { Accept: "application/json" }, signal });
        payload = await response.json();
    } catch {
        signal.throwIfAborted();
        throw new Error(fallback);
    }

    if (!response.ok) {
        throw new Error(
            isRecord(payload) && typeof payload.error === "string" && payload.error.trim() ? payload.error : fallback,
        );
    }
    if (!matches(payload)) throw new Error(fallback);
    return payload;
}

export async function loadGuildColorData(
    signal: AbortSignal,
    onData: (data: GuildColorApiResponse, phase: GuildColorDataPhase) => void,
    onStatsUnavailable?: (message: string) => void,
): Promise<void> {
    const colors = await fetchGuildResponse("/api/guild-colors", signal, isColorsResponse, COLORS_UNAVAILABLE);
    signal.throwIfAborted();
    onData(colors, "colors");

    try {
        const stats = await fetchGuildResponse("/api/guild-color-stats", signal, isStatsResponse, STATS_UNAVAILABLE);
        if (!signal.aborted) onData(mergeGuildColorStats(colors, stats), "stats");
    } catch (error) {
        if (!signal.aborted) {
            console.warn("Failed to load optional guild activity statistics", error);
            onStatsUnavailable?.(error instanceof Error ? error.message : STATS_UNAVAILABLE);
        }
    }
}
