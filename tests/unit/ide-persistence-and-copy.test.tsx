// @vitest-environment jsdom

import { act, cleanup, render, renderHook } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { StrictMode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { CompiledOutputPanel } from "@/components/ide/compiled-output-panel";
import { useIdeWorkspace } from "@/components/ide/use-ide-workspace";
import { loadWorkspaceFromStorage } from "@/lib/ide/storage";

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.useRealTimers();
    localStorage.clear();
});

it.each(["unmount", "pagehide"])("flushes the latest debounced workspace edit on %s", (event) => {
    vi.useFakeTimers();
    const { result, unmount } = renderHook(() => useIdeWorkspace(vi.fn()), { wrapper: StrictMode });
    vi.advanceTimersByTime(250);
    const setItem = vi.spyOn(Storage.prototype, "setItem");

    act(() => result.current.updateActiveFileContent("first edit"));
    act(() => result.current.updateActiveFileContent("latest edit"));
    expect(setItem).not.toHaveBeenCalled();

    if (event === "unmount") unmount();
    else window.dispatchEvent(new Event("pagehide"));

    const saved = loadWorkspaceFromStorage();
    expect(saved.activeFileId).toBe(result.current.workspace.activeFileId);
    expect(saved.files[0].content).toBe("latest edit");
    vi.advanceTimersByTime(250);
    expect(setItem).toHaveBeenCalledTimes(1);
});

it("allows retry after clipboard denial and confirms copying once the write succeeds", async () => {
    const user = userEvent.setup();
    const write = Promise.withResolvers<void>();
    const writeText = vi
        .spyOn(navigator.clipboard, "writeText")
        .mockRejectedValueOnce(new Error("Clipboard denied"))
        .mockReturnValueOnce(write.promise);
    const view = render(
        <CompiledOutputPanel
            result={{ code: "{health}", errors: [] }}
            status={null}
            containerRef={null}
            onCreateFile={vi.fn()}
        />,
    );

    await user.click(view.getByRole("button", { name: "Copy output" }));
    expect(view.getByRole("alert")).toHaveTextContent("Could not copy");
    await user.click(view.getByRole("button", { name: "Copy output" }));
    expect(view.getByRole("button", { name: "Copying…" })).toBeDisabled();
    expect(writeText).toHaveBeenLastCalledWith("{health}");
    await act(async () => write.resolve());
    expect(view.getByRole("button", { name: "Copied" })).toBeVisible();
    expect(view.queryByRole("alert")).toBeNull();
});
