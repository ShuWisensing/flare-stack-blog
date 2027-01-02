import { createFileRoute } from "@tanstack/react-router";
import { ReadingPage } from "@/features/theme/themes/fuwari/pages/post/components/reading";
import { m } from "@/paraglide/messages";
export const Route = createFileRoute("/_public/reading")({
  component: ReadingPage,
  head: () => ({
    meta: [
      { title: m.research_reading() },
      { name: "robots", content: "noindex" },
    ],
  }),
});
