// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
    createDefaultWorkspace,
    IDE_STORAGE_KEY,
    loadWorkspaceFromStorage,
    saveWorkspaceToStorage,
} from "@/lib/ide/storage";

describe("IDE workspace storage", () => {
    beforeEach(() => {
        localStorage.clear();
        vi.stubGlobal("crypto", { randomUUID: () => "test-id" });
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it("creates a usable default workspace", () => {
        const workspace = createDefaultWorkspace();
        expect(workspace.activeFileId).toBe("test-id");
        expect(workspace.files[0].content).toContain("to_background_text");
    });

    it("round-trips a saved workspace", () => {
        const workspace = {
            activeFileId: "one",
            files: [{ id: "one", name: "one.wynntils", content: "{}", updatedAt: 1 }],
        };
        saveWorkspaceToStorage(workspace);
        expect(loadWorkspaceFromStorage()).toEqual(workspace);
    });

    it("provides a starter file when the browser denies storage access", () => {
        vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
            throw new DOMException("Storage access denied", "SecurityError");
        });
        expect(loadWorkspaceFromStorage()).toMatchObject({
            activeFileId: "test-id",
            files: [{ id: "test-id", name: "new-function.wynntils" }],
        });
    });

    it("falls back safely for malformed or stale active-file data", () => {
        localStorage.setItem(IDE_STORAGE_KEY, "not json");
        expect(loadWorkspaceFromStorage().files).toHaveLength(1);

        localStorage.setItem(
            IDE_STORAGE_KEY,
            JSON.stringify({
                activeFileId: "missing",
                files: [{ id: "one", name: "one.wynntils", content: "{}", updatedAt: 1 }],
            }),
        );
        expect(loadWorkspaceFromStorage().activeFileId).toBe("one");
    });
});
