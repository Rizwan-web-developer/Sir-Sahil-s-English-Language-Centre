"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { SearchIcon, XIcon } from "lucide-react";

import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

type Props = {
  actions: string[];
  entities: string[];
};

/** Wait this long after the last keystroke before searching. */
const SEARCH_DEBOUNCE_MS = 350;

export function AuditFilters({ actions, entities }: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const [isPending, startTransition] = useTransition();
  const urlQuery = sp.get("q") ?? "";
  const [term, setTerm] = useState(urlQuery);
  const inputRef = useRef<HTMLInputElement | null>(null);

  function apply(next: URLSearchParams) {
    next.delete("page");
    const qs = next.toString();
    startTransition(() => {
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    });
  }

  function update(key: string, value: string) {
    const next = new URLSearchParams(sp.toString());
    if (value && value !== "all") next.set(key, value);
    else next.delete(key);
    apply(next);
  }

  function submitSearch(value: string) {
    const cleaned = value.trim();
    if (cleaned === urlQuery) return;
    const next = new URLSearchParams(sp.toString());
    if (cleaned) next.set("q", cleaned);
    else next.delete("q");
    apply(next);
  }

  useEffect(() => {
    if (term.trim() === urlQuery) return;
    const id = window.setTimeout(() => submitSearch(term), SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [term, urlQuery]);

  useEffect(() => {
    if (document.activeElement === inputRef.current) return;
    setTerm(urlQuery);
  }, [urlQuery]);

  return (
    <div className="flex flex-col gap-3 md:flex-row md:items-center">
      <div className="relative flex-1">
        <SearchIcon className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          ref={inputRef}
          value={term}
          placeholder="Search table, action or record id..."
          className="pl-9 pr-9"
          autoComplete="off"
          onChange={(e) => setTerm(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              submitSearch(term);
            }
            if (e.key === "Escape") {
              setTerm("");
              submitSearch("");
            }
          }}
          onBlur={() => submitSearch(term)}
        />
        {term && (
          <button
            type="button"
            aria-label="Clear search"
            className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-muted-foreground transition-colors hover:text-foreground"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              setTerm("");
              submitSearch("");
              inputRef.current?.focus();
            }}
          >
            <XIcon className="size-4" />
          </button>
        )}
      </div>
      <Select value={sp.get("action") ?? "all"} onValueChange={(v) => update("action", v ?? "all")}>
        <SelectTrigger className="w-full md:w-40">
          <SelectValue placeholder="Action" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">All actions</SelectItem>
          {actions.map((a) => (
            <SelectItem key={a} value={a} className="capitalize">
              {a}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Select value={sp.get("entity") ?? "all"} onValueChange={(v) => update("entity", v ?? "all")}>
        <SelectTrigger className="w-full md:w-48">
          <SelectValue placeholder="Table" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">All tables</SelectItem>
          {entities.map((e) => (
            <SelectItem key={e} value={e}>
              {e.replaceAll("_", " ")}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {isPending && <span className="text-xs text-muted-foreground">Searching...</span>}
    </div>
  );
}
