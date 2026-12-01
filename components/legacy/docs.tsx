"use client";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/legacy/card";
import { Badge } from "@/components/ui/badge";
import { hasSemanticArgumentValidation } from "@/lib/semantic-validation-metadata";
import { SEARCH_SCOPE_OPTIONS } from "@/lib/search";
import { useCatalogSearch } from "@/lib/use-catalog-search";
import { useFunctionCatalog } from "@/lib/use-function-catalog";
import Link from "next/link";
import type { FunctionEntry } from "@/lib/types";

const sortFunctionsById = (first: FunctionEntry, second: FunctionEntry) => first.id - second.id;

export default function LegacyDocs() {
    const { data, error, isLoading } = useFunctionCatalog();

    const {
        query,
        setQuery,
        searchScope: filters,
        setSearchScope: setFilters,
        filteredFunctions: functions,
        activeFilterCount,
    } = useCatalogSearch(data?.functions, { sortEntries: sortFunctionsById });

    return (
        <div className="min-h-screen bg-zinc-900 text-white">
            <aside className="fixed inset-y-0 left-0 w-96 overflow-y-auto border-r border-zinc-700 bg-zinc-950 p-4">
                <div className="mb-4">
                    <h1 className="text-xl font-bold">Classic Wynntils Docs</h1>
                    <div className="mt-2 flex flex-col gap-1">
                        <Link href="/" className="inline-block text-sm text-sky-300 underline underline-offset-4">
                            Back to redesigned UI
                        </Link>
                        <Link href="/ide" className="inline-block text-sm text-sky-300 underline underline-offset-4">
                            Open IDE
                        </Link>
                    </div>
                </div>

                <div className="mb-4">
                    <p className="mb-2 font-bold">Search:</p>
                    <textarea
                        spellCheck={false}
                        value={query}
                        onChange={(event) => setQuery(event.target.value)}
                        className="min-h-24 w-full resize-y rounded border border-zinc-700 bg-zinc-900 p-2 font-mono text-sm text-white outline-none focus:border-sky-500"
                        placeholder="Type your query..."
                    />
                </div>

                <div className="space-y-2 text-sm">
                    <p className="font-bold">Search includes:</p>

                    {SEARCH_SCOPE_OPTIONS.map(({ key, label }) => {
                        const isLastActiveFilter = activeFilterCount === 1 && filters[key];

                        return (
                            <label key={key} className="flex items-center gap-2">
                                <input
                                    type="checkbox"
                                    checked={filters[key]}
                                    disabled={isLastActiveFilter}
                                    onChange={(event) =>
                                        setFilters((previous) => ({
                                            ...previous,
                                            [key]: event.target.checked,
                                        }))
                                    }
                                />
                                <span>{label}</span>
                            </label>
                        );
                    })}
                </div>

                <p className="mt-4 text-xs text-zinc-400">
                    Showing {functions.length} of {data?.count ?? 0} functions.
                </p>
            </aside>

            <main className="ml-96">
                {isLoading ? <p>Loading...</p> : null}
                {error ? <p className="text-red-300">Failed to load: {error}</p> : null}

                <div className="grid grid-cols-1">
                    {functions.map((func) => {
                        const argumentSuffix =
                            func.arguments.length === 0
                                ? ""
                                : `(${func.arguments
                                      .map((argument) => (argument.required ? argument.name : `${argument.name}?`))
                                      .join("; ")})`;

                        return (
                            <Card key={func.id} className="catalog-card bg-zinc-800">
                                <CardTitle>
                                    <code className="ml-2 text-lg">
                                        {func.name}
                                        {argumentSuffix}
                                    </code>
                                    <code className="float-right mr-2 text-lg">{func.returnType}</code>
                                </CardTitle>

                                <CardDescription>{func.description}</CardDescription>

                                <CardHeader>{func.arguments.length === 0 ? "No arguments" : "Arguments:"}</CardHeader>
                                <CardContent>
                                    {func.arguments.map((argument, argumentIndex) => (
                                        <div key={argument.id}>
                                            - <code>{argument.name}</code>{" "}
                                            {hasSemanticArgumentValidation(func.name, argumentIndex) ? (
                                                <Badge variant="outline">IDE validation</Badge>
                                            ) : null}{" "}
                                            (<code>{argument.type}</code>,{" "}
                                            {argument.required ? "required" : "optional"}
                                            {!argument.required && argument.defaultValue && argument.defaultValue !== "null"
                                                ? `, default: ${argument.defaultValue}`
                                                : ""}
                                            ){argument.description ? ` -- ${argument.description}` : ""}
                                        </div>
                                    ))}
                                </CardContent>

                                <CardHeader>{func.aliases.length === 0 ? "No aliases" : "Aliases:"}</CardHeader>
                                <CardContent>
                                    {func.aliases.map((alias) => (
                                        <div key={alias}>
                                            - <code>{alias}</code>
                                        </div>
                                    ))}
                                </CardContent>
                            </Card>
                        );
                    })}
                </div>
            </main>
        </div>
    );
}
