"use client";

import { useEffect, useState, type ReactNode } from "react";
import { motion, useReducedMotion, useTransform, type MotionValue } from "framer-motion";

interface ContainerScrollProps {
  progress: MotionValue<number>;
  titleComponent: ReactNode;
  children: ReactNode;
}

interface ContainerScrollPlaneProps {
  progress: MotionValue<number>;
  viewportClassName: string;
  planeClassName: string;
  cover?: boolean;
  children: ReactNode;
}

export function ContainerScrollPlane({
  progress,
  viewportClassName,
  planeClassName,
  cover = false,
  children,
}: ContainerScrollPlaneProps) {
  const [isMobile, setIsMobile] = useState(false);
  const reduceMotion = useReducedMotion();
  const rotate = useTransform(progress, [0, 1], [20, 0]);
  // The field guide is phone-width even in the desktop preview. Complete
  // the mobile zoom all the way to the edges once the photo is ready to read.
  const scale = useTransform(progress, [0, 1], cover ? [0.7, 1] : isMobile ? [0.7, 0.9] : [1.05, 1]);
  const corners = useTransform(progress, [0, 0.65, 1], [19, 13, 0]);

  useEffect(() => {
    if (cover) return;
    const query = window.matchMedia("(max-width: 768px)");
    const update = () => setIsMobile(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, [cover]);

  return (
    <div className={viewportClassName} style={{ perspective: 1000 }}>
      <motion.div
        className={planeClassName}
        style={{
          rotateX: reduceMotion ? 0 : rotate,
          scale: reduceMotion ? 1 : scale,
          borderRadius: cover && !reduceMotion ? corners : undefined,
        }}
      >
        {children}
      </motion.div>
    </div>
  );
}

export function ContainerScroll({ progress, titleComponent, children }: ContainerScrollProps) {
  const reduceMotion = useReducedMotion();
  const translate = useTransform(progress, [0, 1], [0, -100]);

  return (
    <>
      <motion.h2 style={{ y: reduceMotion ? 0 : translate }}>{titleComponent}</motion.h2>
      <ContainerScrollPlane
        progress={progress}
        viewportClassName="container-scroll-viewport"
        planeClassName="container-scroll-plane"
      >
        {children}
      </ContainerScrollPlane>
    </>
  );
}
