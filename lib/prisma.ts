import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";

function normalizeConnectionString(connectionString: string) {
    try {
        const url = new URL(connectionString);
        const isPostgresProtocol = url.protocol === "postgres:" || url.protocol === "postgresql:";

        if (isPostgresProtocol && !url.searchParams.has("sslmode")) {
            url.searchParams.set("sslmode", "require");
        }

        return url.toString();
    } catch {
        return connectionString;
    }
}

declare global {
    var prisma: PrismaClient | undefined;
}

export function getPrismaClient() {
    if (global.prisma) {
        return global.prisma;
    }

    const connectionString = process.env.DATABASE_URL || process.env.DIRECT_URL;

    if (!connectionString) {
        throw new Error("Missing DATABASE_URL or DIRECT_URL for Prisma connection.");
    }

    global.prisma = new PrismaClient({
        adapter: new PrismaPg({
            connectionString: normalizeConnectionString(connectionString),
        }),
        log: process.env.NODE_ENV === "development" ? ["query", "warn", "error"] : ["error"],
    });

    return global.prisma;
}
