/** A point in a picture, as a fraction of its width and height. */
export interface ImageSliderPoint {
  x: number;
  y: number;
}

/** What an image slider says (see render.js). */
export interface ImageSliderRenderProps {
  /** The pictures, the first one is the background. A picture without `src` is left out. */
  items: { id: string; src: string; label: string; points?: ImageSliderPoint[] }[];
}

/** What the place an image slider is drawn in provides. */
export interface ImageSliderRenderContext {
  mode: "play" | "edit" | "thumbnail" | "print";
  /** The name of the n-th picture of `total` for a screen reader (where it has no caption). */
  picture?(n: number, total: number): string;
}

export interface ImageSliderRenderInstance {
  update(props: ImageSliderRenderProps): void;
  destroy(): void;
}

export const DEFAULT_IMAGE_POINTS: ImageSliderPoint[];

/** The three fixed points of a picture: its own if they are well-formed, else DEFAULT_IMAGE_POINTS. */
export function imageSliderPoints(points: ImageSliderPoint[] | undefined): ImageSliderPoint[];

/** The map that takes the three points `from` onto `to` as [a, b, c, d, e, f] of a CSS matrix(); null where `from` lie on a line. */
export function affineFromPoints(from: ImageSliderPoint[], to: ImageSliderPoint[]): [number, number, number, number, number, number] | null;

/** The CSS matrix() of a picture of `width` by `height` px that takes its points `own` onto `reference`; null: none. */
export function imageSliderTransform(own: ImageSliderPoint[] | undefined, reference: ImageSliderPoint[] | undefined, width: number, height: number): string | null;

export function renderImageSlider(root: HTMLElement, props: ImageSliderRenderProps, ctx: ImageSliderRenderContext): ImageSliderRenderInstance;
