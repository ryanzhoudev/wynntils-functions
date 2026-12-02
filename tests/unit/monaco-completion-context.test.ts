import { describe, expect, it } from "vitest";
import { setupMonacoProviders } from "@/tests/fixtures/monaco";

async function requestsCompletions(source: string) {
    const { complete, requestCompletion } = setupMonacoProviders();
    await complete(source);
    return requestCompletion.mock.calls.length > 0;
}

describe("Monaco expression completions", () => {
    it.each([
        "{|}",
        '{to_background_text("Hello Wynntils!"; @{textColor}; he|)}',
        "{outer(${var}; he|)}",
        '{outer("}"; he|)}',
        '{outer("escaped \\"}"; he|)}',
        '{outer(r"raw \\"; he|)}',
        "{outer( // } and ;\n he|)}",
        "{outer({inner}; he|)}",
        'Player says "{he|}"',
        "let value = he|;",
        "let color = outer(\n @{one}; [1, 2]; he|);",
        "let value = outer('a;b'; he|);",
        "let one = health; let two = he|;",
    ])("requests suggestions at %s", async (source) => {
        expect(await requestsCompletions(source)).toBe(true);
    });

    it.each([
        "Health: he|",
        "{health} he|",
        "{outer(@{col|or})}",
        "{outer(${co|",
        '{outer("a { he|")}',
        '{outer(R"a } he|")}',
        "{health:F2|}",
        "{health():|}",
        "{outer(// he|\n)}",
        "{\\he|}",
        "\\{he|}",
        "let va|lue = health;",
        "let value = 'a;he|';",
        "let value = 'a;b'; he|",
        "let value = outer(health; 2); he|",
        "// let value = he|",
    ])("suppresses suggestions at %s", async (source) => {
        expect(await requestsCompletions(source)).toBe(false);
    });
});
