import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { GiftReveal, giftRevealTimeline } from "./components/ui/fancy-gift-reveal";
export { mountFactsScroll, mountArticleIllustrations, syncArticleOffset } from "./ar-facts-scroll";

import { StaggerTestimonials } from "./components/ui/stagger-testimonials";
export { nativeAR, nativeEncounter } from "./ar-native";
export { supportsAnimalAR } from "./components/ui/stagger-testimonials";
import TigerTearReveal from "./components/ui/tiger-tear-reveal";
export { caracalFacts } from "./ar-caracal";
export { capybaraFacts } from "./ar-capybara";
export { mountCapybara } from "./capybara-pool";

export function mountPicker(host: HTMLElement) {
  const root = createRoot(host);
  flushSync(() => root.render(<StaggerTestimonials />));
}

export function mountCaracal(host: HTMLElement) {
  const root = createRoot(host);
  const scene = (progress:number) => <TigerTearReveal progress={progress} />;
  let value = matchMedia("(prefers-reduced-motion: reduce)").matches ? 1 : 0;
  flushSync(() => root.render(scene(value)));
  return {
    get: () => value,
    set: (progress:number) => {
      if (value === progress) return;
      value = progress;
      root.render(scene(value));
    },
  };
}

const speed = 1.15;

export function mountPrize(host: HTMLElement, onReveal: () => void, sticker: string) {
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
        <img alt="" className="emerging-sticker" width={size} height={size} src={sticker}/>
      </GiftReveal>
    );
  });
  return () => {
    window.clearTimeout(timer);
    root.unmount();
  };
}
