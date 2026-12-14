import { useRef } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { motionValue, useScroll } from "framer-motion";
import { ContainerScroll, ContainerScrollPlane } from "./components/ui/container-scroll-animation";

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
}

function ArticleIllustration({ reading, figure, image }: ArticleIllustrationProps) {
  const container = useRef(reading);
  const target = useRef(figure);
  const { scrollYProgress } = useScroll({
    container,
    target,
    offset: ["start end", "center center"],
  });
  const loading = image.getAttribute("loading");
  const decoding = image.getAttribute("decoding");
  const priority = image.getAttribute("fetchpriority");

  return (
    <ContainerScrollPlane
      progress={scrollYProgress}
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
    </ContainerScrollPlane>
  );
}

const articleMounts = new WeakSet<HTMLElement>();

export function mountArticleIllustrations(reading: HTMLElement) {
  if (articleMounts.has(reading)) return;
  const illustrations = Array.from(reading.querySelectorAll<HTMLElement>("figure[data-article-scroll]"))
    .flatMap((figure) => {
      const image = figure.querySelector<HTMLImageElement>("img");
      return image ? [{ figure, image }] : [];
    });
  if (!illustrations.length) return;

  function mount() {
    flushSync(() => {
      for (const { figure, image } of illustrations) {
        createRoot(figure).render(<ArticleIllustration reading={reading} figure={figure} image={image} />);
      }
    });
  }

  if (reading.clientHeight) {
    articleMounts.add(reading);
    mount();
  } else if (typeof ResizeObserver !== "undefined") {
    articleMounts.add(reading);
    const observer = new ResizeObserver(() => {
      if (!reading.clientHeight) return;
      observer.disconnect();
      mount();
    });
    observer.observe(reading);
  }
}
