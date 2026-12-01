// @vitest-environment jsdom

import { act, render, renderHook, waitFor } from "@testing-library/react";
import { Activity, StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useFunctionCatalog } from "@/lib/use-function-catalog";
import { createRepresentativeCatalog } from "@/tests/fixtures/catalog";

function catalogResponse(catalog: ReturnType<typeof createRepresentativeCatalog>) {
    return {
        ok: true,
        status: 200,
        json: async () => catalog,
    } as Response;
}

describe("useFunctionCatalog", () => {
    beforeEach(() => {
        localStorage.clear();
        vi.restoreAllMocks();
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it("loads an uncached catalog when Strict Mode replays the mount effect", async () => {
        const catalog = createRepresentativeCatalog();
        const fetchMock = vi.fn<typeof fetch>(async (_input, init) => {
            init?.signal?.throwIfAborted();
            return catalogResponse(catalog);
        });
        vi.stubGlobal("fetch", fetchMock);

        const { result, unmount } = renderHook(useFunctionCatalog, { wrapper: StrictMode });

        await waitFor(() => expect(result.current.isLoading).toBe(false));
        expect(result.current.data).toEqual(catalog);
        expect(result.current.error).toBeNull();
        expect(fetchMock).toHaveBeenCalledTimes(1);
        unmount();
    });

    it("replaces an aborted request when a loading view is shown again", async () => {
        const catalog = createRepresentativeCatalog();
        let finishFirstRequest!: (response: Response) => void;
        const fetchMock = vi.fn<typeof fetch>()
            .mockReturnValueOnce(new Promise<Response>((resolve) => {
                finishFirstRequest = resolve;
            }))
            .mockResolvedValueOnce(catalogResponse(catalog));
        vi.stubGlobal("fetch", fetchMock);

        function CatalogVersion() {
            const { data } = useFunctionCatalog();
            return <span>{data?.dataVersion}</span>;
        }

        const view = (mode: "visible" | "hidden") => (
            <Activity mode={mode}>
                <CatalogVersion />
            </Activity>
        );
        const { rerender, findByText, getByText, unmount } = render(view("visible"));
        await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
        rerender(view("hidden"));
        expect(fetchMock.mock.calls[0][1]?.signal?.aborted).toBe(true);
        rerender(view("visible"));
        await findByText("test");

        await act(async () => {
            finishFirstRequest(catalogResponse({ ...catalog, dataVersion: "old" }));
        });
        expect(getByText("test")).toBeInTheDocument();
        unmount();
    });

    it("allows five manual refreshes and blocks the sixth without fetching", async () => {
        const catalog = createRepresentativeCatalog();
        const fetchMock = vi.fn().mockResolvedValue(catalogResponse(catalog));
        vi.stubGlobal("fetch", fetchMock);
        const { result, unmount } = renderHook(useFunctionCatalog);
        await waitFor(() => expect(result.current.data).toEqual(catalog));

        for (let attempt = 1; attempt <= 5; attempt++) {
            await act(async () => {
                expect(await result.current.refresh()).toBe(true);
            });
            expect(result.current.refreshRateLimit.remaining).toBe(5 - attempt);
        }
        expect(result.current.refreshRateLimit.isLimited).toBe(true);
        expect(result.current.error).toBeNull();

        await act(async () => {
            expect(await result.current.refresh()).toBe(false);
        });
        expect(result.current.error).toMatch(/refresh rate limit reached/i);
        expect(fetchMock).toHaveBeenCalledTimes(6);
        unmount();
    });

    it("coalesces concurrent manual refreshes into one request and one budget attempt", async () => {
        const catalog = createRepresentativeCatalog();
        const fetchMock = vi.fn().mockResolvedValueOnce(catalogResponse(catalog));
        vi.stubGlobal("fetch", fetchMock);

        const { result, unmount } = renderHook(() => useFunctionCatalog());
        await waitFor(() => expect(result.current.data).toEqual(catalog));

        let resolveRefresh!: (response: Response) => void;
        fetchMock.mockReturnValueOnce(
            new Promise<Response>((resolve) => {
                resolveRefresh = resolve;
            }),
        );

        let refreshes!: Promise<boolean>[];
        act(() => {
            refreshes = [result.current.refresh(), result.current.refresh()];
        });

        expect(fetchMock).toHaveBeenCalledTimes(2);
        resolveRefresh(catalogResponse(catalog));
        await act(() => Promise.all(refreshes));

        expect(result.current.refreshRateLimit.remaining).toBe(4);
        unmount();
    });
});
