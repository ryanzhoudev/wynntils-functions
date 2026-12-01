// @vitest-environment jsdom

import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { type ReactElement, StrictMode } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import FunctionCatalog from "@/components/function-catalog";
import WynntilsIde from "@/components/ide/wynntils-ide";
import { FUNCTION_CATALOG_REFRESH_ATTEMPTS_KEY } from "@/lib/function-catalog-cache";
import { IDE_STORAGE_KEY } from "@/lib/ide/storage";

vi.mock("@monaco-editor/react", () => ({
    default: ({ defaultValue }: { defaultValue: string }) => <output>{defaultValue}</output>,
}));

function hydratePage(page: ReactElement, seedBrowserStorage?: () => void) {
    const ui = <StrictMode>{page}</StrictMode>;
    const container = document.createElement("div");
    container.innerHTML = renderToString(ui);
    document.body.appendChild(container);
    seedBrowserStorage?.();
    const onRecoverableError = vi.fn();
    const view = render(ui, { container, hydrate: true, onRecoverableError });
    return { ...view, onRecoverableError };
}

describe("page hydration", () => {
    beforeEach(() => {
        localStorage.clear();
        vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>(() => {})));
    });

    afterEach(() => {
        cleanup();
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it("keeps the starter file selectable after adding a second file", async () => {
        const view = hydratePage(<WynntilsIde />);
        const select = view.getByRole("combobox");
        const starter = await view.findByRole("option", { name: "new-function.wynntils" });
        vi.spyOn(window, "prompt").mockReturnValue("second");
        fireEvent.click(view.getByRole("button", { name: "New" }));
        expect(view.getByRole("status")).toHaveTextContent("{}");
        fireEvent.change(select, { target: { value: starter.getAttribute("value") } });
        expect(view.getByRole("status")).toHaveTextContent("to_background_text");
        expect(view.onRecoverableError).not.toHaveBeenCalled();
    });

    it("restores the saved active file and its contents during hydration", async () => {
        const files = [
            { id: "first", name: "first.wynntils", content: "{health}", updatedAt: 1 },
            { id: "second", name: "second.wynntils", content: "{mana}", updatedAt: 2 },
        ];
        const view = hydratePage(<WynntilsIde />, () => {
            localStorage.setItem(IDE_STORAGE_KEY, JSON.stringify({ files, activeFileId: "second" }));
        });
        await waitFor(() => expect(view.getByRole("combobox")).toHaveValue("second"));
        expect(view.getByRole("status")).toHaveTextContent("{mana}");
        expect(view.getAllByRole("option")).toHaveLength(2);
        expect(view.onRecoverableError).not.toHaveBeenCalled();
    });

    it("restores the saved refresh budget during hydration", async () => {
        const view = hydratePage(<FunctionCatalog />, () => {
            localStorage.setItem(FUNCTION_CATALOG_REFRESH_ATTEMPTS_KEY, JSON.stringify([Date.now()]));
        });
        await waitFor(() => expect(view.getByText(/Refresh budget:/)).toHaveTextContent("4/5"));
        expect(view.onRecoverableError).not.toHaveBeenCalled();
    });
});
