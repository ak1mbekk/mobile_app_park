import { useLayoutEffect, useRef } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { motionValue, useScroll, useTransform, type MotionValue } from "framer-motion";
import { ContainerScroll, ContainerScrollPlane } from "./components/ui/container-scroll-animation";
import { Observation } from "./capybara-observations";

export function mountFactsScroll(host: HTMLElement) {
  const title = host.querySelector("h2")?.textContent;
  const poster = host.querySelector<HTMLImageElement>(".hero-poster")?.src;
  if (!title || !poster) throw new Error("The facts scene needs a title and an illustration.");

  const progress = motionValue(0);
  const root = createRoot(host);
  flushSync(() => {
    root.render(
      <ContainerScroll progress={progress} titleComponent={title}>
        <div className="learn-art" id="learn-art" aria-hidden="true">
          <img className="hero-poster" src={poster} decoding="async" alt="" />
          <canvas aria-hidden="true" />
        </div>
      </ContainerScroll>,
    );
  });
  return progress;
}

interface ArticleIllustrationProps {
  reading: HTMLElement;
  figure: HTMLElement;
  image: HTMLImageElement;
  adjusted: MotionValue<number | null>;
}

function ArticleIllustration({ reading, figure, image, adjusted }: ArticleIllustrationProps) {
  const topic = figure.closest<HTMLElement>(".story-topic");
  const container = useRef(reading);
  const target = useRef(figure);
  const { scrollYProgress } = useScroll({
    container,
    target,
    offset: ["start end", "center center"],
  });
  const progress = useTransform(() => adjusted.get() ?? scrollYProgress.get());
  const rise = useTransform(progress, [0, 0.45, 1], [28, 22, 0]);
  useLayoutEffect(() => {
    if (!topic) return;
    const move = (y: number) => topic.style.setProperty("--fact-rise", y + "px");
    move(rise.get());
    const stop = rise.on("change", move);
    return () => {
      stop();
      topic.style.removeProperty("--fact-rise");
    };
  }, [topic, rise]);
  const loading = image.getAttribute("loading");
  const decoding = image.getAttribute("decoding");
  const priority = image.getAttribute("fetchpriority");

  return (
    <ContainerScrollPlane
      progress={progress}
      cover
      viewportClassName="story-image-viewport"
      planeClassName="story-image-plane"
    >
      <img
        src={image.getAttribute("src") ?? undefined}
        srcSet={image.getAttribute("srcset") ?? undefined}
        sizes={image.getAttribute("sizes") ?? undefined}
        alt={image.alt}
        width={image.getAttribute("width") ?? undefined}
        height={image.getAttribute("height") ?? undefined}
        loading={loading === "eager" || loading === "lazy" ? loading : undefined}
        decoding={decoding === "sync" || decoding === "async" || decoding === "auto" ? decoding : undefined}
        {...(priority ? { fetchpriority: priority } : {})}
      />
      {topic && document.body.dataset.trail === "capybara" && <Observation topic={topic.id} />}
    </ContainerScrollPlane>
  );
}

const articleMounts = new WeakMap<HTMLElement, Omit<ArticleIllustrationProps, "reading" | "image">[]>();

// During the pinned introduction a long swipe can move scrollTop much
// farther than the visible page. Match useScroll's two offsets on screen
// until the guide hands scrolling back to the browser.
export function syncArticleOffset(reading: HTMLElement, bounds: DOMRect, shifted: boolean) {
  for (const { figure, adjusted } of articleMounts.get(reading) ?? []) {
    if (!shifted) {
      if (adjusted.get() !== null) adjusted.set(null);
      continue;
    }
    const rect = figure.getBoundingClientRect();
    const distance = (bounds.height + rect.height) / 2;
    if (distance) adjusted.set(Math.max(0, Math.min(1, (bounds.bottom - rect.top) / distance)));
  }
}

export function mountArticleIllustrations(reading: HTMLElement) {
  if (articleMounts.has(reading)) return;
  const illustrations = Array.from(reading.querySelectorAll<HTMLElement>("figure[data-article-scroll]"))
    .flatMap((figure) => {
      const image = figure.querySelector<HTMLImageElement>("img");
      return image ? [{ figure, image, adjusted: motionValue<number | null>(null) }] : [];
    });
  if (!illustrations.length) return;

  function mount() {
    flushSync(() => {
      for (const item of illustrations) {
        createRoot(item.figure).render(<ArticleIllustration reading={reading} {...item} />);
      }
    });
  }

  if (reading.clientHeight) {
    articleMounts.set(reading, illustrations);
    mount();
  } else if (typeof ResizeObserver !== "undefined") {
    articleMounts.set(reading, illustrations);
    const observer = new ResizeObserver(() => {
      if (!reading.clientHeight) return;
      observer.disconnect();
      mount();
    });
    observer.observe(reading);
  }
}
