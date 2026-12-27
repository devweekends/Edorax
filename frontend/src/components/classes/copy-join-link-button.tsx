"use client";

import { useState } from "react";
import { Check, Link2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { copyToClipboard } from "@/lib/clipboard";

export function CopyJoinLinkButton({
  joinUrl,
  size = "xs",
  variant = "outline",
  className,
}: {
  joinUrl: string;
  size?: "xs" | "sm";
  variant?: "outline" | "secondary";
  className?: string;
}) {
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);

  const copy = async () => {
    const ok = await copyToClipboard(joinUrl);
    setCopied(ok);
    setFailed(!ok);
    window.setTimeout(() => {
      setCopied(false);
      setFailed(false);
    }, 2000);
  };

  return (
    <Button type="button" variant={variant} size={size} className={className} onClick={() => void copy()}>
      {copied ? <Check /> : <Link2 />}
      {copied ? "Copied" : failed ? "Could not copy" : "Copy join link"}
    </Button>
  );
}
