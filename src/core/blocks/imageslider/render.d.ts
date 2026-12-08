/** A point in a picture, as a fraction of its width and height. */
export interface ImageSliderPoint {
  x: number;
  y: number;
}

/** What an image slider says (see render.js). */
export interface ImageSliderRenderProps {
  /** The pictures, the first one is the background. A picture without `src` is left out. */
  items: { id: string; src: string; label: string; points?: ImageSliderPoint[] }[];
  /** Four fixed points instead of three: the pictures are also corrected in perspective. */
  perspective?: boolean;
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

export const DEFAULT_IMAGE_POINTS_4: ImageSliderPoint[];

/** The `count` (3, or 4) fixed points of a picture: its own, a default point for each that is missing. */
export function imageSliderPoints(points: ImageSliderPoint[] | undefined, count?: number): ImageSliderPoint[];

/** The map that takes the three points `from` onto `to` as [a, b, c, d, e, f] of a CSS matrix(); null where `from` lie on a line. */
export function affineFromPoints(from: ImageSliderPoint[], to: ImageSliderPoint[]): [number, number, number, number, number, number] | null;

/** The projective map that takes the four points `from` onto `to` as [h11, h12, h13, h21, h22, h23, h31, h32] (h33 = 1); null where three lie on a line. */
export function homographyFromPoints(from: ImageSliderPoint[], to: ImageSliderPoint[]): number[] | null;

/** The CSS matrix() - with `perspective` matrix3d() - of a picture of `width` by `height` px that takes its points `own` onto `reference`; null: none. */
export function imageSliderTransform(own: ImageSliderPoint[] | undefined, reference: ImageSliderPoint[] | undefined, width: number, height: number, perspective?: boolean): string | null;

export function renderImageSlider(root: HTMLElement, props: ImageSliderRenderProps, ctx: ImageSliderRenderContext): ImageSliderRenderInstance;
