import { beforeEach, describe, expect, it, vi } from "vitest";
import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Sparkles } from "lucide-react";
import { RewardCelebrationDialog, type RewardCelebration } from "@/components/rewards/reward-celebration-dialog";

const links = vi.hoisted(() => [] as { href: unknown; onClick?: () => void }[]);

vi.mock("next/link", () => ({
  default: ({ href, onClick, children }: ComponentProps<"a">) => {
    links.push({ href, onClick: onClick as (() => void) | undefined });
    return createElement("a", { href }, children);
  },
}));

const reward: RewardCelebration = {
  size: "large",
  icon: Sparkles,
  kicker: "Level up",
  title: "You reached Level 2",
  description: "Every lesson and exercise moves you forward.",
  action: { label: "View your profile", href: "/profile" },
};

describe("RewardCelebrationDialog", () => {
  beforeEach(() => {
    links.length = 0;
  });

  it("closes when the learner follows its link, because a shared layout keeps it mounted", () => {
    const onClose = vi.fn();
    renderToStaticMarkup(createElement(RewardCelebrationDialog, { reward, onClose }));

    expect(links).toHaveLength(1);
    expect(links[0].href).toBe("/profile");
    links[0].onClick?.();
    expect(onClose).toHaveBeenCalledOnce();
  });
});
