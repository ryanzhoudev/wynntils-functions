import { GET } from "@/app/api/functions/route";
import { afterEach, describe, expect, it, vi } from "vitest";

const { findFunctions, findVersion } = vi.hoisted(() => ({
    findFunctions: vi.fn(),
    findVersion: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
    getPrismaClient: () => ({
        wynntilsFunction: { findMany: findFunctions },
        wynntilsDataVersion: { findFirst: findVersion },
    }),
}));

afterEach(() => {
    vi.resetAllMocks();
    vi.restoreAllMocks();
});

describe("GET /api/functions", () => {
    it("returns normalized catalog entries and a JSON-safe harvest timestamp", async () => {
        const argument = {
            id: 2,
            name: "value",
            description: "input",
            required: true,
            type: "Number",
            defaultValue: null,
        };
        const fn = { id: 1, name: "absolute", description: "Absolute value", returnType: "Number" };
        findFunctions.mockResolvedValue([
            { ...fn, aliases: [" abs", "abs", ""], arguments: [{ ...argument, functionId: 1 }] },
        ]);
        findVersion.mockResolvedValue({ id: 3, modVersion: "4.2.16", harvestedAt: BigInt(12345) });

        const response = await GET();

        expect(response.status).toBe(200);
        expect(response.headers.get("cache-control")).toBe("no-store");
        expect(await response.json()).toEqual({
            functions: [{ ...fn, aliases: ["abs"], arguments: [argument] }],
            count: 1,
            dataVersion: "4.2.16",
            harvestedAt: 12345,
        });
    });

    it("serves an empty database before the first harvest", async () => {
        findFunctions.mockResolvedValue([]);
        findVersion.mockResolvedValue(null);

        const response = await GET();

        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({ functions: [], count: 0, dataVersion: null, harvestedAt: null });
    });

    it("returns a public error when a database query fails", async () => {
        vi.spyOn(console, "error").mockImplementation(() => undefined);
        findFunctions.mockRejectedValue(new Error("database unavailable"));
        findVersion.mockResolvedValue(null);

        const response = await GET();

        expect(response.status).toBe(500);
        expect(await response.json()).toEqual({
            error: "Failed to load function catalog",
            dataVersion: null,
            harvestedAt: null,
        });
    });
});
