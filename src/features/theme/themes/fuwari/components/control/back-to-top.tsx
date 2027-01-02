import { ArrowUp } from "lucide-react";
import { useEffect, useState } from "react";
import { m } from "@/paraglide/messages";

export function BackToTop() {
  const [isVisible, setIsVisible] = useState(false);

  useEffect(() => {
    const handleScroll = () => {
      setIsVisible(window.scrollY > window.innerHeight * 0.75);
    };

    window.addEventListener("scroll", handleScroll, { passive: true });
    handleScroll();
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  const scrollToTop = () => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  if (!isVisible) return null;
  return (
    <button
      onClick={scrollToTop}
      aria-label={m.post_back_to_top()}
      className="fixed right-5 bottom-8 z-20 hidden lg:grid place-items-center size-11 fuwari-card-base border border-(--libre-rule) hover:bg-(--fuwari-btn-plain-bg-hover) text-(--fuwari-primary)"
    >
      <ArrowUp size={18} />
    </button>
  );
}
