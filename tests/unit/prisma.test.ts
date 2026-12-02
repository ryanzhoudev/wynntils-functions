import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { afterEach, expect, it, vi } from "vitest";
import { getPrismaClient } from "@/lib/prisma";

vi.mock("@prisma/adapter-pg", () => ({ PrismaPg: vi.fn() }));
vi.mock("@prisma/client", () => ({ PrismaClient: vi.fn() }));

afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.clearAllMocks();
});

it("reuses the production client and adapter on subsequent requests", () => {
    vi.stubGlobal("prisma", undefined);
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("DATABASE_URL", "postgresql://db.example/catalog");

    const client = getPrismaClient();

    expect(getPrismaClient()).toBe(client);
    expect(PrismaClient).toHaveBeenCalledTimes(1);
    expect(PrismaPg).toHaveBeenCalledTimes(1);
});

it("uses the direct URL when the database URL is empty", () => {
    vi.stubGlobal("prisma", undefined);
    vi.stubEnv("DATABASE_URL", "");
    vi.stubEnv("DIRECT_URL", "postgresql://direct.example/catalog");

    getPrismaClient();

    expect(PrismaPg).toHaveBeenCalledWith({ connectionString: "postgresql://direct.example/catalog?sslmode=require" });
});
