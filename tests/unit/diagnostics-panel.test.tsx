// @vitest-environment jsdom

import { fireEvent, render } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { DiagnosticsPanel } from "@/components/ide/diagnostics-panel";

it("lets the user select diagnostics beyond the first twelve", () => {
    const markers = Array.from({ length: 15 }, (_, i) => ({
        severity: 8 as const,
        startLineNumber: i + 1,
        endLineNumber: i + 1,
        startColumn: 1,
        endColumn: 4,
        message: `Unknown function on line ${i + 1}`,
    }));
    const onSelect = vi.fn();
    const view = render(<DiagnosticsPanel markers={markers} onSelect={onSelect} />);

    expect(view.getByRole("heading", { name: "Diagnostics", level: 2 })).toBeInTheDocument();
    fireEvent.click(view.getByRole("button", { name: /Unknown function on line 15/ }));
    expect(onSelect).toHaveBeenCalledWith(markers[14]);
});
