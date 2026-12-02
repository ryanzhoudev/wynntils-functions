import { AlertTriangle, Check } from "lucide-react";
import { type Ref, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { CompileResult } from "@/lib/ide/types";

export type CompileStatus = { tone: "success" | "warning"; message: string };

function CopyOutputButton({ code }: { code: string }) {
    const [status, setStatus] = useState<"idle" | "copying" | "copied" | "error">("idle");

    useEffect(() => {
        if (status !== "copied") return;
        const timeout = window.setTimeout(() => setStatus("idle"), 1200);
        return () => window.clearTimeout(timeout);
    }, [status]);

    async function copy() {
        setStatus("copying");
        try {
            await navigator.clipboard.writeText(code);
            setStatus("copied");
        } catch {
            setStatus("error");
        }
    }

    return (
        <>
            <Button variant="outline" onClick={copy} disabled={!code || status === "copying" || status === "copied"}>
                {status === "copied" ? "Copied" : status === "copying" ? "Copying…" : "Copy output"}
            </Button>
            {status === "error" && (
                <span className="text-sm text-amber-200" role="alert">
                    Could not copy. Select the output and copy it manually.
                </span>
            )}
        </>
    );
}

export function CompiledOutputPanel({
    result,
    status,
    containerRef,
    onCreateFile,
}: {
    result: CompileResult;
    status: CompileStatus | null;
    containerRef: Ref<HTMLDivElement>;
    onCreateFile(): void;
}) {
    return (
        <Card
            ref={containerRef}
            className={
                status?.tone === "success"
                    ? "border-emerald-500/50"
                    : status?.tone === "warning"
                      ? "border-amber-500/50"
                      : undefined
            }
        >
            <CardHeader className="gap-2">
                <CardTitle className="flex items-center gap-2 text-base">
                    {status?.tone === "success" ? (
                        <Check className="size-4" />
                    ) : status?.tone === "warning" ? (
                        <AlertTriangle className="size-4" />
                    ) : null}
                    Compiled output
                </CardTitle>
                {status ? (
                    <CardDescription className={status.tone === "success" ? "text-emerald-300" : "text-amber-200"}>
                        {status.message}
                    </CardDescription>
                ) : null}
            </CardHeader>
            <CardContent className="space-y-3">
                {result.errors.length > 0 ? (
                    <ul aria-label="Compile errors" className="space-y-1 text-sm text-amber-200">
                        {result.errors.map(({ off, msg, position }, index) => (
                            <li key={`${off}-${index}`}>
                                Line {position.line + 1}, Col {position.character + 1} · {msg}
                            </li>
                        ))}
                    </ul>
                ) : null}
                <textarea
                    value={result.code}
                    readOnly
                    spellCheck={false}
                    className="h-40 w-full resize-y rounded-md border border-input bg-background p-3 font-mono text-xs"
                />
                <div className="flex flex-wrap gap-2">
                    <CopyOutputButton key={result.code} code={result.code} />
                    <Button variant="secondary" onClick={onCreateFile}>
                        Create file from output
                    </Button>
                </div>
            </CardContent>
        </Card>
    );
}
