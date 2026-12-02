import type { ReactNode } from "react";
import { Database } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { GUILD_ACTIVITY_RATING_THRESHOLD } from "@/lib/guild-colors";
import type { useGuildColorData } from "@/lib/use-guild-color-data";

export default function GuildColorDataCard({
    data,
    view,
    children,
}: {
    data: ReturnType<typeof useGuildColorData>;
    view: "map" | "picker";
    children?: ReactNode;
}) {
    const { guildData, loadError, palette, effectiveGuilds, activityFilterPending, filterStatus, statsError } = data;
    const ignoredGuildCount = guildData ? guildData.guilds.length - effectiveGuilds.length : 0;

    return (
        <Card>
            <CardHeader>
                <CardTitle className="flex items-center gap-2">
                    <Database className="size-4" aria-hidden="true" />
                    Guild color data
                </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4 text-sm">
                {children}
                {guildData ? (
                    <div className="space-y-2">
                        <div className="flex flex-wrap gap-2">
                            {view === "map" && (
                                <Badge variant="secondary">{palette.length.toLocaleString()} unique colors</Badge>
                            )}
                            <Badge variant="secondary">
                                {(activityFilterPending ? guildData.guilds : effectiveGuilds).length.toLocaleString()}{" "}
                                {view === "map" ? "guilds" : "guild colors"}
                            </Badge>
                        </div>
                        {filterStatus === "ready" ? (
                            <p className="text-xs text-muted-foreground" data-testid="activity-filter-status">
                                Ignoring {ignoredGuildCount.toLocaleString()} guild
                                {ignoredGuildCount === 1 ? "" : "s"} missing from Wynncraft&apos;s guild directory or
                                with 0 territories and both season ratings below{" "}
                                {GUILD_ACTIVITY_RATING_THRESHOLD.toLocaleString()} SR.
                            </p>
                        ) : activityFilterPending ? (
                            <p className="text-xs text-amber-200" data-testid="activity-filter-status">
                                Waiting for activity statistics before filtering guild colors.
                            </p>
                        ) : filterStatus === "unavailable" ? (
                            <p className="text-xs text-amber-200" data-testid="activity-filter-status">
                                Activity filtering is unavailable. All guilds remain included
                                {statsError ? `: ${statsError}` : "."}
                            </p>
                        ) : null}
                        <p className="text-muted-foreground">
                            Athena response timestamp: {new Date(guildData.fetchedAt).toLocaleString()}.
                        </p>
                    </div>
                ) : loadError ? (
                    <p className="text-amber-200">
                        {view === "map"
                            ? "Unavailable. No claim map was calculated."
                            : "Unavailable. The tool will not issue a verdict without guild data."}
                    </p>
                ) : (
                    <p className="text-muted-foreground">Loading from the same-origin proxy…</p>
                )}
            </CardContent>
        </Card>
    );
}
