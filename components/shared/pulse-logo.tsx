"use client";

import { Activity } from "lucide-react";
import Link from "next/link";

export function PulseLogo({
  compact = false,
  onClick,
}: {
  compact?: boolean;
  onClick?: (event: React.MouseEvent<HTMLAnchorElement>) => void;
}) {
  return (
    <Link className="pulse-logo" href="/" onClick={onClick} aria-label="Pulse home">
      <span className="pulse-logo-mark" aria-hidden="true">
        <Activity size={17} strokeWidth={2.5} />
      </span>
      {!compact && (
        <span>
          pulse<span className="pulse-logo-dot">.</span>
        </span>
      )}
    </Link>
  );
}
