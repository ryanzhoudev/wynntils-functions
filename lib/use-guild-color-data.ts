"use client";

import { useEffect, useMemo, useState } from "react";
import { loadGuildColorData } from "@/lib/guild-color-client";
import { createGuildColorPalette, filterGuildColorsByActivity, type GuildColorApiResponse } from "@/lib/guild-colors";

type GuildColorStatsStatus = "loading" | "ready" | "unavailable";

export function guildColorRouteHref(path: string, color: string | null, ignoreLowActivity: boolean): string {
    const searchParams = new URLSearchParams();

    if (color) {
        searchParams.set("hex", color.slice(1));
    }

    if (ignoreLowActivity) {
        searchParams.set("ignoreLowActivity", "1");
    }

    const query = searchParams.toString();
    return query ? `${path}?${query}` : path;
}

export function useGuildColorData(initialIgnoreLowActivity: boolean) {
    const [guildData, setGuildData] = useState<GuildColorApiResponse | null>(null);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [loadAttempt, setLoadAttempt] = useState(0);
    const [ignoreLowActivity, setIgnoreLowActivity] = useState(initialIgnoreLowActivity);
    const [statsStatus, setStatsStatus] = useState<GuildColorStatsStatus>("loading");
    const [statsError, setStatsError] = useState<string | null>(null);

    const filterStatus = ignoreLowActivity ? statsStatus : "off";
    const activityFilterPending = filterStatus === "loading";
    const effectiveGuilds = useMemo(() => {
        if (!guildData || activityFilterPending) {
            return [];
        }

        return filterGuildColorsByActivity(guildData.guilds, filterStatus === "ready");
    }, [activityFilterPending, guildData, filterStatus]);
    const palette = useMemo(() => createGuildColorPalette(effectiveGuilds), [effectiveGuilds]);

    useEffect(() => {
        const controller = new AbortController();

        async function loadGuildColors() {
            setLoadError(null);
            setStatsStatus("loading");
            setStatsError(null);

            try {
                await loadGuildColorData(
                    controller.signal,
                    (data, phase) => {
                        if (controller.signal.aborted) return;
                        setGuildData(data);

                        if (phase === "stats") {
                            setStatsStatus("ready");
                        }
                    },
                    (message) => {
                        if (controller.signal.aborted) return;
                        setStatsStatus("unavailable");
                        setStatsError(message);
                    },
                );
            } catch (error) {
                if (controller.signal.aborted) {
                    return;
                }

                setGuildData(null);
                setLoadError(error instanceof Error ? error.message : "Guild color data is temporarily unavailable.");
            }
        }

        void loadGuildColors();

        return () => {
            controller.abort();
        };
    }, [loadAttempt]);

    function toggleActivityFilter() {
        const enabled = !ignoreLowActivity;
        const url = new URL(window.location.href);

        if (enabled) {
            url.searchParams.set("ignoreLowActivity", "1");
        } else {
            url.searchParams.delete("ignoreLowActivity");
        }

        setIgnoreLowActivity(enabled);
        window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
    }

    return {
        guildData,
        loadError,
        retry: () => setLoadAttempt((attempt) => attempt + 1),
        effectiveGuilds,
        palette,
        ignoreLowActivity,
        toggleActivityFilter,
        activityFilterPending,
        filterStatus,
        statsError,
    };
}
