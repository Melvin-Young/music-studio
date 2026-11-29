import type { ComponentPropsWithoutRef, CSSProperties } from "react";

type SliderProps = Omit<ComponentPropsWithoutRef<"input">, "type" | "min" | "max" | "value"> & {
  min: number;
  max: number;
  value: number;
};

export function Slider({ className, min, max, value, style, ...props }: SliderProps) {
  const progress = max > min ? Math.min(1, Math.max(0, (value - min) / (max - min))) : 0;
  return (
    <input
      {...props}
      type="range"
      className={className ? `glass-slider ${className}` : "glass-slider"}
      min={min}
      max={max}
      value={value}
      style={{ ...style, "--slider-progress": `${progress * 100}%` } as CSSProperties}
    />
  );
}
