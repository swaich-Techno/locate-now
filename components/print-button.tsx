"use client";

import { Printer } from "lucide-react";

export function PrintButton() {
  return (
    <button type="button" onClick={() => window.print()}>
      <Printer size={17} /> Print invoice
    </button>
  );
}
