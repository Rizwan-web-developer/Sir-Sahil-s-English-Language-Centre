"use client";

import { DownloadIcon } from "lucide-react";

import { Button } from "@/components/ui/button";

export function IdCardDownloadButton() {
  return (
    <Button
      type="button"
      variant="outline"
      onClick={() => window.print()}
      className="print:hidden"
    >
      <DownloadIcon className="size-4" />
      Download PDF
    </Button>
  );
}
