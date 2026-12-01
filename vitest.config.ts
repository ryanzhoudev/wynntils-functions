import { defineConfig } from "vitest/config";
import { vitestResolve } from "./vitest.shared";

export default defineConfig({
    resolve: vitestResolve,
    test: {
        environment: "node",
        include: ["tests/**/*.test.{ts,tsx}"],
        exclude: ["tests/e2e/**", "tests/catalog/**"],
        setupFiles: ["tests/setup.ts"],
        coverage: {
            provider: "v8",
            reporter: ["text", "html", "lcov", "json"],
            reportsDirectory: "coverage",
            include: ["lib/**/*.ts", "app/api/**/route.ts", "components/**/*.{ts,tsx}"],
            exclude: ["lib/prisma.ts", "lib/ide/browser-lsp/worker.ts"],
        },
    },
});
