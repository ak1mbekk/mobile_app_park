import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { GiftReveal, giftRevealTimeline } from "./components/ui/fancy-gift-reveal";
export { mountFactsScroll, mountArticleIllustrations } from "./ar-facts-scroll";

const speed = 1.15;

export function mountPrize(host: HTMLElement, onReveal: () => void) {
  const root = createRoot(host);
  let timer: number | undefined;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  const size = Math.min(132, Math.round(Math.min(window.innerWidth * .32, window.innerHeight * .19)));
  function reveal() {
    const { total } = giftRevealTimeline("open", { speed, reducedMotion: reduced.matches });
    timer = window.setTimeout(onReveal, total);
  }
  flushSync(() => {
    root.render(
      <GiftReveal once size={size} speed={speed} color="#25533c" ribbonColor="#f4d087"
        glowColor="#f6db8b" label="Открыть подарок" onOpen={reveal}>
        <div className="tracker-award">
          <img alt="" width="90" height="76" src="assets/park-search-raccoon-winter.webp"/>
          <strong>Следопыт</strong>
        </div>
      </GiftReveal>
    );
  });
  return () => {
    window.clearTimeout(timer);
    root.unmount();
  };
}
