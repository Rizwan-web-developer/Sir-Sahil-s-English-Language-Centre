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
  batches: Array<{ id: string; name: string }>;
};

/** Wait this long after the last keystroke before searching. */
const SEARCH_DEBOUNCE_MS = 350;

export function StudentFilters({ batches }: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const [isPending, startTransition] = useTransition();
  const urlQuery = sp.get("q") ?? "";
  const [term, setTerm] = useState(urlQuery);
  const inputRef = useRef<HTMLInputElement | null>(null);

  /** Build the URL for the next filter state and navigate. */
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

  // Search as the user types, but only once they pause.
  useEffect(() => {
    if (term.trim() === urlQuery) return;
    const id = window.setTimeout(() => submitSearch(term), SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [term, urlQuery]);

  // Keep the box in sync with back/forward navigation, unless it is being typed in.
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
          placeholder="Search student ID, name, WhatsApp..."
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
      <Select value={sp.get("status") ?? "all"} onValueChange={(v) => update("status", v ?? "all")}>
        <SelectTrigger className="w-full md:w-44">
          <SelectValue placeholder="Status" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">All statuses</SelectItem>
          <SelectItem value="active">Active</SelectItem>
          <SelectItem value="frozen">Frozen</SelectItem>
          <SelectItem value="left">Left</SelectItem>
          <SelectItem value="completed">Completed</SelectItem>
        </SelectContent>
      </Select>
      <Select value={sp.get("batch") ?? "all"} onValueChange={(v) => update("batch", v ?? "all")}>
        <SelectTrigger className="w-full md:w-52">
          <SelectValue placeholder="Batch" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">All batches</SelectItem>
          {batches.map((b) => (
            <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>
          ))}
        </SelectContent>
      </Select>
      {isPending && <span className="text-xs text-muted-foreground">Searching...</span>}
    </div>
  );
}
