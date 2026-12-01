export const ATHENA_GUILD_LIST_URL = "https://athena.wynntils.com/cache/get/guildList";
export const ATHENA_CACHE_SECONDS = 10 * 60;

export function fetchAthenaGuildList() {
    return fetchGuildSource(ATHENA_GUILD_LIST_URL, ATHENA_CACHE_SECONDS, 5_000);
}

export async function fetchGuildSource(url: string, cacheSeconds: number, timeoutMs: number) {
    const response = await fetch(url, {
        headers: { Accept: "application/json" },
        next: { revalidate: cacheSeconds },
        signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) throw new Error(`${url} returned HTTP ${response.status}.`);
    return response;
}
