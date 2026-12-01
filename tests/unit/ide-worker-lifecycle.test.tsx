// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import type { OnMount } from "@monaco-editor/react";
import { useEffect, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import WynntilsIde from "@/components/ide/wynntils-ide";
import { FUNCTION_CATALOG_CACHE_KEY } from "@/lib/function-catalog-cache";
import { WynntilsLspClient } from "@/lib/ide/lsp-client";
import { IDE_STORAGE_KEY } from "@/lib/ide/storage";
import { createRepresentativeCatalog } from "@/tests/fixtures/catalog";

const model = { dispose: vi.fn() };
const editor = {
    getModel: vi.fn(() => model),
    setModel: vi.fn(),
    getPosition: () => null,
    onDidChangeCursorPosition: () => ({ dispose: vi.fn() }),
    onDidChangeModelContent: () => ({ dispose: vi.fn() }),
    onDidChangeModel: () => ({ dispose: vi.fn() }),
};
const monaco = {
    Uri: { parse: (uri: string) => uri },
    editor: { getModel: vi.fn(() => model), setModelMarkers: vi.fn() },
};

vi.mock("@monaco-editor/react", () => ({
    default: function Editor({ onMount }: { onMount: OnMount }) {
        const [mount] = useState(() => onMount);
        useEffect(() => {
            mount(editor as unknown as Parameters<OnMount>[0], monaco as unknown as Parameters<OnMount>[1]);
        }, [mount]);
        return null;
    },
}));
vi.mock("@/lib/ide/monaco", () => ({
    WYNNTILS_LANGUAGE: "wynntils",
    ensureWynntilsLanguage: vi.fn(),
    registerWynntilsProviders: () => [],
}));

describe("IDE worker lifecycle", () => {
    const catalog = createRepresentativeCatalog();

    beforeEach(() => {
        localStorage.clear();
        vi.clearAllMocks();
        vi.spyOn(WynntilsLspClient.prototype, "connect").mockResolvedValue();
        vi.spyOn(WynntilsLspClient.prototype, "syncDocument").mockResolvedValue();
        vi.spyOn(WynntilsLspClient.prototype, "updateCatalog").mockResolvedValue();
        vi.spyOn(WynntilsLspClient.prototype, "closeDocument").mockResolvedValue();
    });

    afterEach(() => {
        cleanup();
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it("shows a catalog failure and starts the worker after a successful retry", async () => {
        vi.stubGlobal("fetch", vi.fn()
            .mockResolvedValueOnce(new Response(null, { status: 503 }))
            .mockResolvedValueOnce(Response.json(catalog)));
        const view = render(<WynntilsIde />);
        expect(await view.findByRole("alert")).toHaveTextContent("503");
        expect(WynntilsLspClient.prototype.connect).not.toHaveBeenCalled();
        fireEvent.click(view.getByRole("button", { name: "Retry catalog" }));
        expect(await view.findByTitle("browser worker ready")).toBeVisible();
        expect(view.queryByRole("alert")).toBeNull();
    });

    it("updates the existing worker when a stale cached catalog is refreshed", async () => {
        localStorage.setItem(FUNCTION_CATALOG_CACHE_KEY, JSON.stringify({ savedAt: 0, data: catalog }));
        let finish!: (response: Response) => void;
        vi.stubGlobal("fetch", () => new Promise<Response>((resolve) => { finish = resolve; }));
        const view = render(<WynntilsIde />);
        await view.findByTitle("browser worker ready");
        const updated = { ...catalog, dataVersion: "new" };
        await act(async () => finish(Response.json(updated)));
        await waitFor(() => expect(WynntilsLspClient.prototype.updateCatalog).toHaveBeenCalledWith(updated));
        expect(WynntilsLspClient.prototype.connect).toHaveBeenCalledTimes(1);
    });

    it("detaches and disposes the deleted file's model and closes its worker document", async () => {
        const files = ["first", "second"].map((id) => ({ id, name: id, content: id, updatedAt: 1 }));
        localStorage.setItem(IDE_STORAGE_KEY, JSON.stringify({ files, activeFileId: "first" }));
        vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json(catalog)));
        vi.spyOn(window, "confirm").mockReturnValue(true);
        const view = render(<WynntilsIde />);
        await view.findByTitle("browser worker ready");
        fireEvent.click(view.getByRole("button", { name: "Delete" }));
        expect(monaco.editor.getModel).toHaveBeenCalledWith("inmemory://wynntils/first.wynntils");
        expect(editor.setModel).toHaveBeenCalledWith(null);
        expect(model.dispose).toHaveBeenCalledOnce();
        expect(WynntilsLspClient.prototype.closeDocument).toHaveBeenCalledWith("inmemory://wynntils/first.wynntils");
        expect(view.getByRole("combobox")).toHaveValue("second");
    });
});
