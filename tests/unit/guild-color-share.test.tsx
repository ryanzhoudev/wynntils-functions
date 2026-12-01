// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import GuildColorTool from "@/components/guild-color-tool";

vi.mock("@/lib/guild-color-client", () => ({ loadGuildColorData: async () => {} }));

afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

it("keeps the newest copy result visible for its full feedback interval", async () => {
    vi.useFakeTimers();
    const writeText = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("Clipboard denied"));
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    render(<GuildColorTool initialColor="#FF0000" initialPrefix="TAG" initialIgnoreLowActivity={false} />);
    const button = screen.getByRole("button", { name: "Copy link" });

    await act(async () => {
        fireEvent.click(button);
    });
    expect(button).toHaveAccessibleName("Copied");
    act(() => vi.advanceTimersByTime(1_000));
    await act(async () => {
        fireEvent.click(button);
    });
    expect(button).toHaveAccessibleName("Copy failed");
    act(() => vi.advanceTimersByTime(1_000));
    expect(button).toHaveAccessibleName("Copy failed");
    act(() => vi.advanceTimersByTime(200));
    expect(button).toHaveAccessibleName("Copy link");
});
